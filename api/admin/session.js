"use strict";

const { requireAdmin, publicAdmin } = require("../../lib/session");
const { requireMethod, sendJson, withHandler } = require("../../lib/http");

module.exports = withHandler(async (request, response) => {
  requireMethod(request, ["GET"]);
  const admin = await requireAdmin(request);
  sendJson(response, 200, { user: publicAdmin(admin) });
});
