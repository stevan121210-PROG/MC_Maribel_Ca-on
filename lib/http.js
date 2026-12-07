"use strict";

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function setSecurityHeaders(response) {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  response.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'",
  );
}

function sendJson(response, status, payload) {
  response.statusCode = status;
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.end(JSON.stringify(payload));
}

function requireMethod(request, methods) {
  if (!methods.includes(request.method)) {
    throw new HttpError(405, "Método no permitido.");
  }
}

function assertSameOrigin(request) {
  const origin = request.headers.origin;
  const host = request.headers.host;
  if (!origin || !host) {
    throw new HttpError(403, "No se pudo validar el origen de la solicitud.");
  }

  let parsedOrigin;
  try {
    parsedOrigin = new URL(origin);
  } catch {
    throw new HttpError(403, "El origen de la solicitud no es válido.");
  }
  if (parsedOrigin.host.toLowerCase() !== host.toLowerCase()) {
    throw new HttpError(403, "La solicitud debe provenir de este mismo sitio.");
  }
}

async function readJsonBody(request) {
  const contentType = request.headers["content-type"] || "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throw new HttpError(415, "La solicitud debe enviarse como JSON.");
  }

  const contentLength = Number(request.headers["content-length"] || 0);
  if (contentLength > 16 * 1024) {
    throw new HttpError(413, "La solicitud supera el tamaño permitido.");
  }

  let body = request.body;
  if (Buffer.isBuffer(body)) {
    body = body.toString("utf8");
  }
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      throw new HttpError(400, "El cuerpo de la solicitud no contiene JSON válido.");
    }
  }
  if (body !== undefined) {
    if (!body || Array.isArray(body) || typeof body !== "object") {
      throw new HttpError(400, "El cuerpo de la solicitud debe ser un objeto JSON.");
    }
    return body;
  }

  const chunks = [];
  let size = 0;
  return new Promise((resolve, reject) => {
    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > 16 * 1024) {
        reject(new HttpError(413, "La solicitud supera el tamaño permitido."));
        request.resume();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => {
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (!parsed || Array.isArray(parsed) || typeof parsed !== "object") {
          throw new HttpError(400, "El cuerpo de la solicitud debe ser un objeto JSON.");
        }
        resolve(parsed);
      } catch (error) {
        reject(error instanceof HttpError ? error : new HttpError(400, "El cuerpo de la solicitud no contiene JSON válido."));
      }
    });
    request.on("error", reject);
  });
}

function withHandler(handler) {
  return async (request, response) => {
    setSecurityHeaders(response);
    try {
      await handler(request, response);
    } catch (error) {
      if (response.headersSent) {
        response.destroy();
        console.error("Error después de enviar la respuesta:", error);
        return;
      }
      const status = Number.isInteger(error.status) ? error.status : 500;
      const expectedServiceError = error instanceof HttpError && status === 503;
      if (status >= 500 && !expectedServiceError) {
        console.error("Error en una función API:", error);
      }
      sendJson(response, status, {
        error: status >= 500 && !expectedServiceError
          ? "Ocurrió un error interno. Inténtalo más tarde."
          : error.message,
      });
    }
  };
}

module.exports = {
  HttpError,
  assertSameOrigin,
  readJsonBody,
  requireMethod,
  sendJson,
  withHandler,
};
