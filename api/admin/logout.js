"use strict";

const { getAdminCollection } = require("../../lib/mongodb");
const { assertSameOrigin, HttpError, requireMethod, sendJson, withHandler } = require("../../lib/http");
const { clearSessionCookie, requireAdmin } = require("../../lib/session");

module.exports = withHandler(async (request, response) => {
  requireMethod(request, ["POST"]);
  assertSameOrigin(request);
  const admin = await requireAdmin(request);
  const collection = await getAdminCollection();
  const result = await collection.updateOne(
    { _id: admin._id, sessionVersion: admin.sessionVersion },
    { $inc: { sessionVersion: 1 } },
  );
  if (result.matchedCount !== 1) {
    throw new HttpError(401, "La sesión ya no está activa.");
  }
  clearSessionCookie(response);
  sendJson(response, 200, { ok: true });
});
