"use strict";

const crypto = require("node:crypto");
const { HttpError } = require("./http");

const EVENTS_PATH = "mc-maribel/events.json";
const MAX_EVENTS = 200;
let blobSdkPromise;

async function getBlobSdk() {
  if (!blobSdkPromise) {
    blobSdkPromise = import("@vercel/blob");
  }
  return blobSdkPromise;
}

function ensureBlobConnection() {
  const hasReadWriteToken = Boolean(process.env.BLOB_READ_WRITE_TOKEN);
  const hasOidc = Boolean(process.env.BLOB_STORE_ID && process.env.VERCEL_OIDC_TOKEN);
  if (!hasReadWriteToken && !hasOidc) {
    throw new HttpError(503, "Conecta un almacén Blob privado al proyecto Vercel.");
  }
}

function validateStoredEvents(events) {
  if (!Array.isArray(events) || events.length > MAX_EVENTS) {
    throw new Error("El archivo de promociones de Blob tiene un formato inválido.");
  }
  for (const event of events) {
    if (!event
      || typeof event.id !== "string"
      || !/^[a-f0-9]{32}$/.test(event.id)
      || typeof event.title !== "string"
      || typeof event.description !== "string"
      || !["promotion", "news"].includes(event.kind)
      || typeof event.active !== "boolean"
      || typeof event.createdAt !== "string") {
      throw new Error("Se encontró una promoción con datos inválidos en Blob.");
    }
  }
  return events;
}

async function readSnapshot() {
  ensureBlobConnection();
  const { get } = await getBlobSdk();
  const blob = await get(EVENTS_PATH, { access: "private", useCache: false });
  if (!blob) {
    return { events: [], etag: null };
  }
  if (blob.statusCode !== 200 || !blob.stream) {
    throw new Error("No se pudo leer el archivo de promociones de Blob.");
  }
  const body = await new Response(blob.stream).text();
  let events;
  try {
    events = JSON.parse(body);
  } catch {
    throw new Error("El archivo de promociones de Blob no contiene JSON válido.");
  }
  return { events: validateStoredEvents(events), etag: blob.blob.etag };
}

async function writeSnapshot(events, etag) {
  const { put } = await getBlobSdk();
  try {
    await put(EVENTS_PATH, JSON.stringify(events), {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: etag !== null,
      contentType: "application/json",
      cacheControlMaxAge: 60,
      ...(etag ? { ifMatch: etag } : {}),
    });
  } catch (error) {
    if (error && (error.name === "BlobPreconditionFailedError" || error.status === 412)) {
      throw new HttpError(409, "Otra persona actualizó las publicaciones. Recarga e inténtalo de nuevo.");
    }
    if (error && (error.name === "BlobAlreadyExistsError" || error.status === 409)) {
      throw new HttpError(409, "Otra persona actualizó las publicaciones. Recarga e inténtalo de nuevo.");
    }
    throw error;
  }
}

async function updateEvents(change) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const snapshot = await readSnapshot();
    const events = change(snapshot.events);
    try {
      await writeSnapshot(events, snapshot.etag);
      return events;
    } catch (error) {
      if (!(error instanceof HttpError) || error.status !== 409 || attempt === 2) {
        throw error;
      }
    }
  }
  throw new HttpError(409, "No se pudo guardar por cambios simultáneos. Recarga e inténtalo de nuevo.");
}

async function listEvents(options) {
  const { activeOnly, limit } = options || {};
  const snapshot = await readSnapshot();
  const events = snapshot.events
    .filter((event) => !activeOnly || event.active)
    .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  return Number.isInteger(limit) ? events.slice(0, limit) : events;
}

async function createEvent(details) {
  return updateEvents((events) => {
    if (events.length >= MAX_EVENTS) {
      throw new HttpError(409, `El panel admite hasta ${MAX_EVENTS} publicaciones. Elimina una para añadir otra.`);
    }
    return [{ ...details, id: crypto.randomBytes(16).toString("hex") }, ...events];
  });
}

async function deleteEvent(id) {
  if (typeof id !== "string" || !/^[a-f0-9]{32}$/.test(id)) {
    throw new HttpError(400, "El identificador de la publicación no es válido.");
  }
  return updateEvents((events) => {
    const updatedEvents = events.filter((event) => event.id !== id);
    if (updatedEvents.length === events.length) {
      throw new HttpError(404, "No se encontró esa promoción o novedad.");
    }
    return updatedEvents;
  });
}

module.exports = { createEvent, deleteEvent, listEvents };
