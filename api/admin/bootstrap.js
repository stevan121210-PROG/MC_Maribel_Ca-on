"use strict";

const { getAdminCollection, isDuplicateKeyError } = require("../../lib/mongodb");
const { hashPassword } = require("../../lib/password");
const { assertSameOrigin, HttpError, readJsonBody, requireMethod, sendJson, withHandler } = require("../../lib/http");
const { publicAdmin, setSessionCookie } = require("../../lib/session");
const { safeEqualText, validatePassword, validateUsername } = require("../../lib/validation");

module.exports = withHandler(async (request, response) => {
  requireMethod(request, ["POST"]);
  assertSameOrigin(request);
  const body = await readJsonBody(request);
  const setupKey = process.env.ADMIN_SETUP_KEY;
  if (typeof setupKey !== "string" || setupKey.length < 16) {
    throw new HttpError(503, "Configura ADMIN_SETUP_KEY con al menos 16 caracteres antes del primer acceso.");
  }
  if (!safeEqualText(body.setupKey, setupKey)) {
    throw new HttpError(403, "La clave de configuración no es correcta.");
  }
  if (typeof process.env.ADMIN_SESSION_SECRET !== "string"
    || Buffer.byteLength(process.env.ADMIN_SESSION_SECRET) < 32) {
    throw new HttpError(503, "Configura ADMIN_SESSION_SECRET con al menos 32 caracteres.");
  }

  const username = validateUsername(body.username);
  const password = validatePassword(body.password);
  const collection = await getAdminCollection();
  if (await collection.findOne({}, { projection: { _id: 1 } })) {
    throw new HttpError(409, "La configuración inicial ya se completó.");
  }

  const admin = {
    username,
    passwordHash: await hashPassword(password),
    createdAt: new Date(),
    sessionVersion: 0,
    setupOwner: true,
  };
  try {
    const result = await collection.insertOne(admin);
    admin._id = result.insertedId;
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new HttpError(409, "La configuración inicial ya se completó.");
    }
    throw error;
  }

  setSessionCookie(response, admin);
  sendJson(response, 201, { user: publicAdmin(admin) });
});
