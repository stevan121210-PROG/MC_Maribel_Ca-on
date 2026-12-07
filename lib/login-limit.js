"use strict";

const { HttpError } = require("./http");

const CACHE_KEY = Symbol.for("mc-maribel.login-limit");
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 5;

function state() {
  return globalThis[CACHE_KEY] || (globalThis[CACHE_KEY] = new Map());
}

function requestKey(request, username) {
  const forwardedFor = request.headers["x-forwarded-for"];
  const address = typeof forwardedFor === "string"
    ? forwardedFor.split(",").pop().trim()
    : request.socket && request.socket.remoteAddress
      ? request.socket.remoteAddress
      : "unknown";
  return `${address}:${username}`;
}

function checkLoginLimit(request, username) {
  const attempts = state();
  const key = requestKey(request, username);
  const entry = attempts.get(key);
  if (entry && entry.resetAt > Date.now() && entry.count >= MAX_ATTEMPTS) {
    throw new HttpError(429, "Demasiados intentos. Espera 15 minutos antes de volver a intentarlo.");
  }
  if (entry && entry.resetAt <= Date.now()) {
    attempts.delete(key);
  }
  if (attempts.size > 1000) {
    for (const [attemptKey, attempt] of attempts) {
      if (attempt.resetAt <= Date.now()) {
        attempts.delete(attemptKey);
      }
    }
  }
  return key;
}

function recordFailedLogin(key) {
  const attempts = state();
  const entry = attempts.get(key);
  if (!entry || entry.resetAt <= Date.now()) {
    attempts.set(key, { count: 1, resetAt: Date.now() + WINDOW_MS });
    return;
  }
  entry.count += 1;
}

function clearLoginLimit(key) {
  state().delete(key);
}

module.exports = { checkLoginLimit, clearLoginLimit, recordFailedLogin };
