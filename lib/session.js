"use strict";

const crypto = require("node:crypto");
const { ObjectId } = require("mongodb");
const { HttpError } = require("./http");
const { getAdminCollection } = require("./mongodb");

const COOKIE_NAME = "mc_admin_session";
const SESSION_TTL_SECONDS = 8 * 60 * 60;

function sessionSecret() {
  const secret = process.env.ADMIN_SESSION_SECRET;
  if (typeof secret !== "string" || Buffer.byteLength(secret) < 32) {
    throw new HttpError(503, "Falta configurar ADMIN_SESSION_SECRET con al menos 32 caracteres.");
  }
  return secret;
}

function publicAdmin(admin) {
  return {
    id: admin._id.toString(),
    username: admin.username,
    createdAt: admin.createdAt.toISOString(),
  };
}

function signPayload(payload) {
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = crypto.createHmac("sha256", sessionSecret()).update(encodedPayload).digest("base64url");
  return `${encodedPayload}.${signature}`;
}

function readCookie(request) {
  const cookieHeader = request.headers.cookie || "";
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator >= 0 && part.slice(0, separator).trim() === COOKIE_NAME) {
      return part.slice(separator + 1).trim();
    }
  }
  return null;
}

function verifyToken(token) {
  if (typeof token !== "string" || token.length > 2048) {
    return null;
  }
  const separator = token.indexOf(".");
  if (separator <= 0 || separator === token.length - 1) {
    return null;
  }

  const encodedPayload = token.slice(0, separator);
  const signature = token.slice(separator + 1);
  const expectedSignature = crypto.createHmac("sha256", sessionSecret()).update(encodedPayload).digest();
  let providedSignature;
  try {
    providedSignature = Buffer.from(signature, "base64url");
  } catch {
    return null;
  }
  if (providedSignature.length !== expectedSignature.length
    || !crypto.timingSafeEqual(providedSignature, expectedSignature)) {
    return null;
  }

  let payload;
  try {
    payload = JSON.parse(Buffer.from(encodedPayload, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!payload
    || typeof payload.sub !== "string"
    || !/^[a-f0-9]{24}$/.test(payload.sub)
    || typeof payload.username !== "string"
    || !Number.isInteger(payload.version)
    || !Number.isInteger(payload.exp)
    || payload.exp <= Math.floor(Date.now() / 1000)) {
    return null;
  }
  return payload;
}

function cookieOptions(maxAge) {
  const secure = process.env.VERCEL === "1" || process.env.NODE_ENV === "production"
    ? "; Secure"
    : "";
  return `${COOKIE_NAME}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`;
}

function setSessionCookie(response, admin) {
  const now = Math.floor(Date.now() / 1000);
  const token = signPayload({
    sub: admin._id.toString(),
    username: admin.username,
    version: admin.sessionVersion,
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
  });
  const secure = process.env.VERCEL === "1" || process.env.NODE_ENV === "production"
    ? "; Secure"
    : "";
  response.setHeader(
    "Set-Cookie",
    `${COOKIE_NAME}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_SECONDS}${secure}`,
  );
}

function clearSessionCookie(response) {
  response.setHeader("Set-Cookie", cookieOptions(0));
}

async function requireAdmin(request) {
  const payload = verifyToken(readCookie(request));
  if (!payload) {
    throw new HttpError(401, "Tu sesión terminó. Inicia sesión nuevamente.");
  }
  const collection = await getAdminCollection();
  const admin = await collection.findOne({ _id: new ObjectId(payload.sub) });
  if (!admin || admin.sessionVersion !== payload.version) {
    throw new HttpError(401, "La sesión ya no está activa. Inicia sesión nuevamente.");
  }
  return admin;
}

module.exports = {
  clearSessionCookie,
  publicAdmin,
  requireAdmin,
  setSessionCookie,
};
