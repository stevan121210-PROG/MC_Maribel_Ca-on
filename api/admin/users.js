"use strict";

const { getAdminCollection, isDuplicateKeyError } = require("../../lib/mongodb");
const { hashPassword } = require("../../lib/password");
const { assertSameOrigin, HttpError, readJsonBody, requireMethod, sendJson, withHandler } = require("../../lib/http");
const { publicAdmin, requireAdmin } = require("../../lib/session");
const { validatePassword, validateUsername } = require("../../lib/validation");

module.exports = withHandler(async (request, response) => {
  requireMethod(request, ["GET", "POST"]);
  await requireAdmin(request);
  const collection = await getAdminCollection();

  if (request.method === "GET") {
    const admins = await collection
      .find({}, { projection: { username: 1, createdAt: 1 } })
      .sort({ createdAt: 1 })
      .toArray();
    sendJson(response, 200, { admins: admins.map(publicAdmin) });
    return;
  }

  assertSameOrigin(request);
  const body = await readJsonBody(request);
  const username = validateUsername(body.username);
  const password = validatePassword(body.password);
  const admin = {
    username,
    passwordHash: await hashPassword(password),
    createdAt: new Date(),
    sessionVersion: 0,
  };
  try {
    const result = await collection.insertOne(admin);
    admin._id = result.insertedId;
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw new HttpError(409, "Ese nombre de usuario ya existe.");
    }
    throw error;
  }
  sendJson(response, 201, { admin: publicAdmin(admin) });
});
