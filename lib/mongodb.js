"use strict";

const { MongoClient } = require("mongodb");
const { HttpError } = require("./http");

const CACHE_KEY = Symbol.for("mc-maribel.mongodb");

async function getAdminCollection() {
  const uri = process.env.MONGODB_URI;
  const databaseName = process.env.MONGODB_DB;
  if (!uri || !databaseName) {
    throw new HttpError(503, "El servidor aún no tiene configuradas sus variables de MongoDB.");
  }

  const cache = globalThis[CACHE_KEY] || (globalThis[CACHE_KEY] = {});
  if (!cache.clientPromise) {
    const client = new MongoClient(uri, {
      maxPoolSize: 5,
      serverSelectionTimeoutMS: 5000,
      maxIdleTimeMS: 60000,
    });
    cache.clientPromise = client.connect().catch((error) => {
      cache.clientPromise = null;
      throw error;
    });
  }

  const client = await cache.clientPromise;
  const collection = client.db(databaseName).collection("admins");
  const indexKey = `${databaseName}.admins`;
  if (!cache.indexPromises) {
    cache.indexPromises = new Map();
  }
  if (!cache.indexPromises.has(indexKey)) {
    const indexesPromise = Promise.all([
      collection.createIndex({ username: 1 }, { unique: true, name: "unique_admin_username" }),
      collection.createIndex(
        { setupOwner: 1 },
        {
          unique: true,
          partialFilterExpression: { setupOwner: true },
          name: "unique_initial_admin",
        },
      ),
    ]).catch((error) => {
      cache.indexPromises.delete(indexKey);
      throw error;
    });
    cache.indexPromises.set(indexKey, indexesPromise);
  }
  await cache.indexPromises.get(indexKey);
  return collection;
}

function isDuplicateKeyError(error) {
  return Boolean(error && error.code === 11000);
}

module.exports = { getAdminCollection, isDuplicateKeyError };
