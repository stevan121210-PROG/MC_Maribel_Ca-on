"use strict";

const { HttpError } = require("./http");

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

function safeEqualText(value, expected) {
  if (typeof value !== "string" || typeof expected !== "string") {
    return false;
  }
  const left = Buffer.from(value);
  const right = Buffer.from(expected);
  return left.length === right.length && require("node:crypto").timingSafeEqual(left, right);
}

module.exports = {
  safeEqualText,
  validateEventDate,
  validatePassword,
  validateText,
  validateUsername,
};
