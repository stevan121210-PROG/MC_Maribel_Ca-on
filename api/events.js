"use strict";

const { listEvents } = require("../lib/blob-events");
const { requireMethod, sendJson, withHandler } = require("../lib/http");

module.exports = withHandler(async (request, response) => {
  requireMethod(request, ["GET"]);
  const events = await listEvents({ activeOnly: true, limit: 6 });
  sendJson(response, 200, {
    events: events.map(({ id, title, description, kind, date, createdAt }) => ({
      id,
      title,
      description,
      kind,
      date,
      createdAt,
    })),
  });
});
