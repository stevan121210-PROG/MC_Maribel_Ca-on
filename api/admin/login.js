"use strict";

const crypto = require("node:crypto");
const { getAdminCollection } = require("../../lib/mongodb");
const { checkLoginLimit, clearLoginLimit, recordFailedLogin } = require("../../lib/login-limit");
const { hashPassword, verifyPassword } = require("../../lib/password");
const { assertSameOrigin, HttpError, readJsonBody, requireMethod, sendJson, withHandler } = require("../../lib/http");
const { setSessionCookie, publicAdmin } = require("../../lib/session");

let dummyPasswordHashPromise;

function getDummyPasswordHash() {
  if (!dummyPasswordHashPromise) {
    dummyPasswordHashPromise = hashPassword(crypto.randomBytes(32).toString("hex"));
  }
  return dummyPasswordHashPromise;
}

module.exports = withHandler(async (request, response) => {
  requireMethod(request, ["POST"]);
  assertSameOrigin(request);
  const body = await readJsonBody(request);
  const usernameInput = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
  const username = /^[a-z0-9._-]{3,32}$/.test(usernameInput) ? usernameInput : "";
  const attemptKey = checkLoginLimit(request, username);
  const collection = await getAdminCollection();
  const admin = username
    ? await collection.findOne({ username })
    : null;
  const password = typeof body.password === "string" && body.password.length <= 128
    ? body.password
    : "";
  const passwordHash = admin ? admin.passwordHash : await getDummyPasswordHash();
  const valid = await verifyPassword(password, passwordHash);
  if (!admin || !valid) {
    recordFailedLogin(attemptKey);
    throw new HttpError(401, "Usuario o contraseña incorrectos.");
  }

  clearLoginLimit(attemptKey);
  setSessionCookie(response, admin);
  sendJson(response, 200, { user: publicAdmin(admin) });
});
