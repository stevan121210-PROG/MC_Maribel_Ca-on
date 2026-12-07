"use strict";

const { deleteEvent } = require("../../../lib/blob-events");
const { assertSameOrigin, requireMethod, sendJson, withHandler } = require("../../../lib/http");
const { requireAdmin } = require("../../../lib/session");

module.exports = withHandler(async (request, response) => {
  requireMethod(request, ["DELETE"]);
  assertSameOrigin(request);
  await requireAdmin(request);
  const id = Array.isArray(request.query.id) ? request.query.id[0] : request.query.id;
  await deleteEvent(id);
  sendJson(response, 200, { ok: true });
});
