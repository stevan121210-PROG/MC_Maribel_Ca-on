"use strict";

const { createEvent, listEvents } = require("../../lib/blob-events");
const { assertSameOrigin, HttpError, readJsonBody, requireMethod, sendJson, withHandler } = require("../../lib/http");
const { requireAdmin } = require("../../lib/session");
const { validateEventDate, validateText } = require("../../lib/validation");

module.exports = withHandler(async (request, response) => {
  requireMethod(request, ["GET", "POST"]);
  await requireAdmin(request);

  if (request.method === "GET") {
    sendJson(response, 200, { events: await listEvents() });
    return;
  }

  assertSameOrigin(request);
  const body = await readJsonBody(request);
  const title = validateText(body.title, "El título", 3, 80);
  const description = validateText(body.description, "La descripción", 1, 600);
  if (!["promotion", "news"].includes(body.kind)) {
    throw new HttpError(400, "Selecciona si es una promoción o una novedad.");
  }
  if (body.active !== undefined && typeof body.active !== "boolean") {
    throw new HttpError(400, "El estado de publicación no es válido.");
  }

  const events = await createEvent({
    title,
    description,
    kind: body.kind,
    date: validateEventDate(body.date),
    active: body.active !== false,
    createdAt: new Date().toISOString(),
  });
  sendJson(response, 201, { event: events[0] });
});
