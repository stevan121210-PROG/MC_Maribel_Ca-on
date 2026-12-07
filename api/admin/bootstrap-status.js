"use strict";

const { getAdminCollection } = require("../../lib/mongodb");
const { requireMethod, sendJson, withHandler } = require("../../lib/http");

module.exports = withHandler(async (request, response) => {
  requireMethod(request, ["GET"]);
  const collection = await getAdminCollection();
  const adminExists = await collection.findOne({}, { projection: { _id: 1 } });
  const setupKeyReady = typeof process.env.ADMIN_SETUP_KEY === "string"
    && process.env.ADMIN_SETUP_KEY.length >= 16;
  const sessionSecretReady = typeof process.env.ADMIN_SESSION_SECRET === "string"
    && Buffer.byteLength(process.env.ADMIN_SESSION_SECRET) >= 32;
  const needsBootstrap = !adminExists;
  sendJson(response, 200, {
    needsBootstrap,
    setupAvailable: needsBootstrap && setupKeyReady && sessionSecretReady,
  });
});
