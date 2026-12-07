"use strict";

const { getAdminCollection, isDuplicateKeyError } = require("../../lib/mongodb");
const { hashPassword, verifyPassword } = require("../../lib/password");
const { assertSameOrigin, HttpError, readJsonBody, requireMethod, sendJson, withHandler } = require("../../lib/http");
const { publicAdmin, requireAdmin, setSessionCookie } = require("../../lib/session");
const { validatePassword, validateUsername } = require("../../lib/validation");

module.exports = withHandler(async (request, response) => {
  requireMethod(request, ["POST"]);
  assertSameOrigin(request);
  const currentAdmin = await requireAdmin(request);
  const body = await readJsonBody(request);
  if (!(await verifyPassword(body.currentPassword, currentAdmin.passwordHash))) {
    throw new HttpError(403, "La contraseña actual no es correcta.");
  }

  const username = body.username ? validateUsername(body.username) : currentAdmin.username;
  const password = body.newPassword ? validatePassword(body.newPassword) : null;
  if (username === currentAdmin.username && !password) {
    throw new HttpError(400, "Escribe un usuario o una contraseña nueva.");
  }

  const updates = {
    username,
    sessionVersion: currentAdmin.sessionVersion + 1,
  };
  if (password) {
    updates.passwordHash = await hashPassword(password);
  }

  const collection = await getAdminCollection();
  let update;
  try {
    update = await collection.updateOne(
      { _id: currentAdmin._id, sessionVersion: currentAdmin.sessionVersion },
      { $set: updates },
    );
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new HttpError(409, "Ese nombre de usuario ya existe.");
    }
    throw error;
  }
  if (update.matchedCount !== 1) {
    throw new HttpError(409, "Las credenciales cambiaron. Inicia sesión nuevamente.");
  }

  const updatedAdmin = await collection.findOne({ _id: currentAdmin._id });
  setSessionCookie(response, updatedAdmin);
  sendJson(response, 200, { user: publicAdmin(updatedAdmin) });
});
