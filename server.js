"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { promisify } = require("node:util");

const scrypt = promisify(crypto.scrypt);
const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, ".data");
const STORE_PATH = path.join(DATA_DIR, "admin-store.json");
const COOKIE_NAME = "mc_admin_session";
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 16 * 1024;
const LOGIN_ATTEMPTS = new Map();
const SESSIONS = new Map();
const STATIC_FILES = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/index.html": ["index.html", "text/html; charset=utf-8"],
  "/styles.css": ["styles.css", "text/css; charset=utf-8"],
  "/script.js": ["script.js", "text/javascript; charset=utf-8"],
  "/logo.jpeg": ["logo.jpeg", "image/jpeg"],
  "/admin": ["admin.html", "text/html; charset=utf-8"],
  "/admin/": ["admin.html", "text/html; charset=utf-8"],
  "/admin.html": ["admin.html", "text/html; charset=utf-8"],
  "/admin.css": ["admin.css", "text/css; charset=utf-8"],
  "/admin.js": ["admin.js", "text/javascript; charset=utf-8"],
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function readStore() {
  let store;
  try {
    store = JSON.parse(fs.readFileSync(STORE_PATH, "utf8"));
  } catch (error) {
    throw new Error(`No se pudo leer el almacenamiento administrativo: ${error.message}`);
  }

  if (!store || !Array.isArray(store.admins) || !Array.isArray(store.events)) {
    throw new Error("El almacenamiento administrativo tiene un formato inválido.");
  }
  return store;
}

function writeStore(store) {
  const temporaryPath = path.join(
    DATA_DIR,
    `admin-store-${crypto.randomBytes(8).toString("hex")}.tmp`,
  );
  fs.writeFileSync(temporaryPath, JSON.stringify(store, null, 2), {
    encoding: "utf8",
    flag: "wx",
    mode: 0o600,
  });
  fs.renameSync(temporaryPath, STORE_PATH);
}

function initializeStore() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(STORE_PATH)) {
    writeStore({ admins: [], events: [] });
  } else {
    readStore();
  }
}

function validateUsername(value) {
  if (typeof value !== "string") {
    throw new HttpError(400, "Escribe un nombre de usuario.");
  }
  const username = value.trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
    throw new HttpError(400, "El usuario debe tener entre 3 y 32 caracteres: letras, números, punto, guion o guion bajo.");
  }
  return username;
}

function validatePassword(value) {
  if (typeof value !== "string" || value.length < 12 || value.length > 128) {
    throw new HttpError(400, "La contraseña debe tener entre 12 y 128 caracteres.");
  }
  return value;
}

async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const derivedKey = await scrypt(password, salt, 64);
  return `${salt.toString("hex")}:${derivedKey.toString("hex")}`;
}

async function verifyPassword(password, storedHash) {
  if (typeof password !== "string" || typeof storedHash !== "string") {
    return false;
  }

  const [saltHex, keyHex] = storedHash.split(":");
  if (!/^[a-f0-9]{32}$/.test(saltHex || "") || !/^[a-f0-9]{128}$/.test(keyHex || "")) {
    return false;
  }

  const salt = Buffer.from(saltHex, "hex");
  const expectedKey = Buffer.from(keyHex, "hex");
  const actualKey = await scrypt(password, salt, expectedKey.length);
  return crypto.timingSafeEqual(expectedKey, actualKey);
}

function publicAdmin(admin) {
  return {
    id: admin.id,
    username: admin.username,
    createdAt: admin.createdAt,
  };
}

function createAdminRecord(username, passwordHash) {
  return {
    id: crypto.randomBytes(16).toString("hex"),
    username,
    passwordHash,
    createdAt: new Date().toISOString(),
  };
}

function setSecurityHeaders(response) {
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Frame-Options", "DENY");
  response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  response.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  response.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'",
  );
  response.setHeader("Cache-Control", "no-store");
}

function sendJson(response, status, payload, headers) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    ...headers,
  });
  response.end(JSON.stringify(payload));
}

function readJsonBody(request) {
  const contentType = request.headers["content-type"] || "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    throw new HttpError(415, "La solicitud debe enviarse como JSON.");
  }

  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;

    request.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        tooLarge = true;
        chunks.length = 0;
        return;
      }
      if (!tooLarge) {
        chunks.push(chunk);
      }
    });

    request.on("end", () => {
      if (tooLarge) {
        reject(new HttpError(413, "La solicitud supera el tamaño permitido."));
        return;
      }
      try {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (!body || Array.isArray(body) || typeof body !== "object") {
          reject(new HttpError(400, "El cuerpo de la solicitud debe ser un objeto JSON."));
          return;
        }
        resolve(body);
      } catch {
        reject(new HttpError(400, "El cuerpo de la solicitud no contiene JSON válido."));
      }
    });

    request.on("error", reject);
  });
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

function readCookie(request, name) {
  const cookieHeader = request.headers.cookie || "";
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) {
      continue;
    }
    if (part.slice(0, separator).trim() === name) {
      return part.slice(separator + 1).trim();
    }
  }
  return null;
}

function setSessionCookie(response, token, maxAge) {
  const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
  response.setHeader(
    "Set-Cookie",
    `${COOKIE_NAME}=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure}`,
  );
}

function createSession(response, admin) {
  const token = crypto.randomBytes(32).toString("hex");
  SESSIONS.set(token, {
    adminId: admin.id,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  setSessionCookie(response, token, Math.floor(SESSION_TTL_MS / 1000));
}

function clearSession(request, response) {
  const token = readCookie(request, COOKIE_NAME);
  if (token) {
    SESSIONS.delete(token);
  }
  setSessionCookie(response, "", 0);
}

function requireAdmin(request) {
  const token = readCookie(request, COOKIE_NAME);
  const session = token ? SESSIONS.get(token) : null;
  if (!session || session.expiresAt <= Date.now()) {
    if (token) {
      SESSIONS.delete(token);
    }
    throw new HttpError(401, "Tu sesión terminó. Inicia sesión nuevamente.");
  }

  const admin = readStore().admins.find((entry) => entry.id === session.adminId);
  if (!admin) {
    SESSIONS.delete(token);
    throw new HttpError(401, "La cuenta ya no está disponible. Inicia sesión nuevamente.");
  }
  return admin;
}

function checkLoginLimit(request) {
  const key = request.socket.remoteAddress || "unknown";
  const attempt = LOGIN_ATTEMPTS.get(key);
  if (attempt && attempt.resetAt > Date.now() && attempt.count >= 5) {
    throw new HttpError(429, "Demasiados intentos. Espera 15 minutos antes de volver a intentarlo.");
  }
  if (attempt && attempt.resetAt <= Date.now()) {
    LOGIN_ATTEMPTS.delete(key);
  }
  return key;
}

function recordFailedLogin(key) {
  const attempt = LOGIN_ATTEMPTS.get(key);
  if (!attempt || attempt.resetAt <= Date.now()) {
    LOGIN_ATTEMPTS.set(key, { count: 1, resetAt: Date.now() + 15 * 60 * 1000 });
    return;
  }
  attempt.count += 1;
}

function validateEventDate(value) {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new HttpError(400, "La fecha del evento no es válida.");
  }
  const parsedDate = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== value) {
    throw new HttpError(400, "La fecha del evento no es válida.");
  }
  return value;
}

async function handleApi(request, response, pathname) {
  const method = request.method || "GET";
  if (pathname.startsWith("/api/admin/") && ["POST", "DELETE"].includes(method)) {
    assertSameOrigin(request);
  }

  if (pathname === "/api/events" && method === "GET") {
    const events = readStore().events
      .filter((event) => event.active)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt))
      .slice(0, 6)
      .map(({ id, title, description, kind, date }) => ({ id, title, description, kind, date }));
    sendJson(response, 200, { events });
    return;
  }

  if (pathname === "/api/admin/bootstrap-status" && method === "GET") {
    const store = readStore();
    const needsBootstrap = store.admins.length === 0;
    sendJson(response, 200, {
      needsBootstrap,
      setupAvailable: needsBootstrap
        && typeof process.env.ADMIN_SETUP_KEY === "string"
        && process.env.ADMIN_SETUP_KEY.length >= 16,
    });
    return;
  }

  if (pathname === "/api/admin/bootstrap" && method === "POST") {
    const body = await readJsonBody(request);
    const store = readStore();
    if (store.admins.length > 0) {
      throw new HttpError(409, "La configuración inicial ya se completó.");
    }
    if (!process.env.ADMIN_SETUP_KEY || process.env.ADMIN_SETUP_KEY.length < 16) {
      throw new HttpError(503, "Configura ADMIN_SETUP_KEY con al menos 16 caracteres antes de crear el primer administrador.");
    }
    if (!safeEqualText(body.setupKey, process.env.ADMIN_SETUP_KEY)) {
      throw new HttpError(403, "La clave de configuración no es correcta.");
    }

    const username = validateUsername(body.username);
    const password = validatePassword(body.password);
    const passwordHash = await hashPassword(password);
    const latestStore = readStore();
    if (latestStore.admins.length > 0) {
      throw new HttpError(409, "La configuración inicial ya se completó.");
    }
    const admin = createAdminRecord(username, passwordHash);
    latestStore.admins.push(admin);
    writeStore(latestStore);
    delete process.env.ADMIN_SETUP_KEY;
    createSession(response, admin);
    sendJson(response, 201, { user: publicAdmin(admin) });
    return;
  }

  if (pathname === "/api/admin/login" && method === "POST") {
    const body = await readJsonBody(request);
    const key = checkLoginLimit(request);
    const store = readStore();
    const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
    const admin = store.admins.find((entry) => entry.username === username);
    const valid = await verifyPassword(
      typeof body.password === "string" ? body.password : "",
      admin ? admin.passwordHash : DUMMY_PASSWORD_HASH,
    );
    const latestAdmin = admin && readStore().admins.find((entry) => entry.id === admin.id);
    if (!admin || !valid || !latestAdmin || latestAdmin.username !== username || latestAdmin.passwordHash !== admin.passwordHash) {
      recordFailedLogin(key);
      throw new HttpError(401, "Usuario o contraseña incorrectos.");
    }

    LOGIN_ATTEMPTS.delete(key);
    clearSession(request, response);
    createSession(response, latestAdmin);
    sendJson(response, 200, { user: publicAdmin(latestAdmin) });
    return;
  }

  if (pathname === "/api/admin/session" && method === "GET") {
    sendJson(response, 200, { user: publicAdmin(requireAdmin(request)) });
    return;
  }

  if (pathname === "/api/admin/logout" && method === "POST") {
    requireAdmin(request);
    clearSession(request, response);
    sendJson(response, 200, { ok: true });
    return;
  }

  if (pathname === "/api/admin/users" && method === "GET") {
    requireAdmin(request);
    const admins = readStore().admins.map(publicAdmin);
    sendJson(response, 200, { admins });
    return;
  }

  if (pathname === "/api/admin/users" && method === "POST") {
    requireAdmin(request);
    const body = await readJsonBody(request);
    const username = validateUsername(body.username);
    const password = validatePassword(body.password);
    const passwordHash = await hashPassword(password);
    const store = readStore();
    if (store.admins.some((entry) => entry.username === username)) {
      throw new HttpError(409, "Ese nombre de usuario ya existe.");
    }

    const admin = createAdminRecord(username, passwordHash);
    store.admins.push(admin);
    writeStore(store);
    sendJson(response, 201, { admin: publicAdmin(admin) });
    return;
  }

  if (pathname === "/api/admin/credentials" && method === "POST") {
    const currentAdmin = requireAdmin(request);
    const body = await readJsonBody(request);
    if (!(await verifyPassword(body.currentPassword, currentAdmin.passwordHash))) {
      throw new HttpError(403, "La contraseña actual no es correcta.");
    }

    const username = body.username ? validateUsername(body.username) : currentAdmin.username;
    const password = body.newPassword ? validatePassword(body.newPassword) : null;
    if (username === currentAdmin.username && !password) {
      throw new HttpError(400, "Escribe un usuario o una contraseña nueva.");
    }

    const passwordHash = password ? await hashPassword(password) : null;
    const store = readStore();
    if (store.admins.some((entry) => entry.id !== currentAdmin.id && entry.username === username)) {
      throw new HttpError(409, "Ese nombre de usuario ya existe.");
    }

    const admin = store.admins.find((entry) => entry.id === currentAdmin.id);
    if (!admin || admin.passwordHash !== currentAdmin.passwordHash) {
      throw new HttpError(409, "Las credenciales cambiaron. Inicia sesión nuevamente.");
    }
    admin.username = username;
    if (passwordHash) {
      admin.passwordHash = passwordHash;
    }
    writeStore(store);
    clearSession(request, response);
    createSession(response, admin);
    sendJson(response, 200, { user: publicAdmin(admin) });
    return;
  }

  if (pathname === "/api/admin/events" && method === "GET") {
    requireAdmin(request);
    const events = readStore().events.sort(
      (left, right) => right.createdAt.localeCompare(left.createdAt),
    );
    sendJson(response, 200, { events });
    return;
  }

  if (pathname === "/api/admin/events" && method === "POST") {
    const admin = requireAdmin(request);
    const body = await readJsonBody(request);
    const title = validateText(body.title, "El título", 3, 80);
    const description = validateText(body.description, "La descripción", 1, 600);
    if (!["promotion", "news"].includes(body.kind)) {
      throw new HttpError(400, "Selecciona si es una promoción o una novedad.");
    }
    if (body.active !== undefined && typeof body.active !== "boolean") {
      throw new HttpError(400, "El estado de publicación no es válido.");
    }

    const store = readStore();
    const event = {
      id: crypto.randomBytes(16).toString("hex"),
      title,
      description,
      kind: body.kind,
      date: validateEventDate(body.date),
      active: body.active !== false,
      createdAt: new Date().toISOString(),
      createdBy: admin.username,
    };
    store.events.push(event);
    writeStore(store);
    sendJson(response, 201, { event });
    return;
  }

  const eventMatch = pathname.match(/^\/api\/admin\/events\/([a-f0-9]{32})$/);
  if (eventMatch && method === "DELETE") {
    requireAdmin(request);
    const store = readStore();
    const eventIndex = store.events.findIndex((event) => event.id === eventMatch[1]);
    if (eventIndex < 0) {
      throw new HttpError(404, "No se encontró esa promoción o novedad.");
    }
    store.events.splice(eventIndex, 1);
    writeStore(store);
    sendJson(response, 200, { ok: true });
    return;
  }

  throw new HttpError(404, "No se encontró esa ruta.");
}

function validateText(value, label, minLength, maxLength) {
  if (typeof value !== "string") {
    throw new HttpError(400, `${label} es obligatorio.`);
  }
  const text = value.trim();
  if (text.length < minLength || text.length > maxLength) {
    throw new HttpError(400, `${label} debe tener entre ${minLength} y ${maxLength} caracteres.`);
  }
  return text;
}

function safeEqualText(value, expected) {
  if (typeof value !== "string" || typeof expected !== "string") {
    return false;
  }
  const left = Buffer.from(value);
  const right = Buffer.from(expected);
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function serveStatic(request, response, pathname) {
  const entry = STATIC_FILES[pathname];
  if (!entry || !["GET", "HEAD"].includes(request.method)) {
    throw new HttpError(entry ? 405 : 404, entry ? "Método no permitido." : "No se encontró esa página.");
  }

  const [filename, contentType] = entry;
  const content = fs.readFileSync(path.join(ROOT, filename));
  response.writeHead(200, {
    "Content-Type": contentType,
    "Content-Length": content.length,
  });
  response.end(request.method === "HEAD" ? undefined : content);
}

let DUMMY_PASSWORD_HASH;

const server = http.createServer((request, response) => {
  setSecurityHeaders(response);
  let pathname;
  try {
    pathname = new URL(request.url, "http://localhost").pathname;
  } catch {
    sendJson(response, 400, { error: "La dirección solicitada no es válida." });
    return;
  }

  const operation = pathname.startsWith("/api/")
    ? handleApi(request, response, pathname)
    : Promise.resolve().then(() => serveStatic(request, response, pathname));

  operation.catch((error) => {
    if (response.headersSent) {
      response.destroy();
      console.error("Error después de enviar la respuesta:", error);
      return;
    }
    const status = error instanceof HttpError ? error.status : 500;
    const message = error instanceof HttpError
      ? error.message
      : "Ocurrió un error interno. Revisa el registro del servidor.";
    if (status >= 500) {
      console.error("Error al procesar una solicitud:", error);
    }
    sendJson(response, status, { error: message });
  });
});

function validatePort(value) {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT debe ser un número entre 1 y 65535.");
  }
  return port;
}

async function startServer() {
  initializeStore();
  DUMMY_PASSWORD_HASH = await hashPassword(crypto.randomBytes(32).toString("hex"));
  const port = validatePort(process.env.PORT || "3000");
  const host = process.env.HOST || "127.0.0.1";
  server.listen(port, host, () => {
    console.log(`Sitio disponible en http://${host}:${port}`);
    console.log(`Panel de administración: http://${host}:${port}/admin`);
  });
}

startServer().catch((error) => {
  console.error("No se pudo iniciar el servidor:", error);
  process.exitCode = 1;
});
