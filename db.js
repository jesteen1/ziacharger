import mongoose from "mongoose";

/**
 * db.js — server-only MongoDB connection helper for ziacharger (Mongoose).
 *
 * The only code file outside app/. It reads MONGODB_URL (or MONGODB_URI) and
 * MONGODB_DB from the server environment and is never imported by browser code.
 *
 * Usage (in app/api routes / server code):
 *   import { connect } from "@/db";
 *   await connect();                       // connect to MongoDB once (cached)
 *   const stations = await Station.find(); // then use Mongoose models
 */

const uri = process.env.MONGODB_URL || process.env.MONGODB_URI;
const dbName = process.env.MONGODB_DB || "ziacharger";

/** @type {Promise<typeof mongoose> | null} */
let connectionPromise = null;

/** @returns {boolean} */
export function isMongoConfigured() {
  return Boolean(uri);
}

/**
 * Connect to MongoDB with Mongoose. Safe to call repeatedly — the connection
 * is created once and reused. Always call `await connect()` before model queries.
 * @returns {Promise<typeof mongoose>}
 */
export async function connect() {
  if (!uri) throw new Error("MONGODB_URL is not configured");
  if (mongoose.connection.readyState === 1) return mongoose;

  if (!connectionPromise) {
    connectionPromise = mongoose
      .connect(uri, {
        dbName,
        serverSelectionTimeoutMS: 2000,
      })
      .catch((error) => {
        connectionPromise = null;
        throw error;
      });
  }

  await connectionPromise;
  return mongoose;
}

/**
 * Verify the MongoDB connection with a ping. Never throws.
 * @returns {Promise<{ connected: boolean, error?: string }>}
 */
export async function verifyMongoConnection() {
  if (!uri) return { connected: false, error: "MONGODB_URL is not configured" };
  try {
    await connect();
    await mongoose.connection.db.admin().command({ ping: 1 });
    return { connected: true };
  } catch (error) {
    await resetMongoConnection();
    return {
      connected: false,
      error: error instanceof Error ? error.message : "Unable to connect to MongoDB",
    };
  }
}

/** Close the cached Mongoose connection (used after a failure). */
export async function resetMongoConnection() {
  connectionPromise = null;
  try {
    await mongoose.disconnect();
  } catch {
    // ignore disconnect failures
  }
}
