import { MongoClient } from "mongodb";
import { Pool } from "pg";

const connections = globalThis as typeof globalThis & {
  salesPostgres?: Pool;
  salesMongo?: MongoClient;
};

export function pgPool(url = process.env.DATABASE_URL) {
  if (!url) throw new Error("DATABASE_URL is missing.");
  return new Pool({
    connectionString: url,
    max: 8,
    connectionTimeoutMillis: 8_000,
  }).on("error", (error: Error) => console.error("PostgreSQL pool:", error.message));
}

export function postgres() {
  return (connections.salesPostgres ??= pgPool());
}

export function mongoClient() {
  const uri = process.env.MONGODB_URI;
  if (!uri) throw new Error("MONGODB_URI is missing.");
  return (connections.salesMongo ??= new MongoClient(uri, {
    serverSelectionTimeoutMS: 6_000,
    socketTimeoutMS: 10_000,
    readPreference: "primary",
    writeConcern: { w: "majority" },
  }));
}

export async function closeConnections() {
  await Promise.all([connections.salesPostgres?.end(), connections.salesMongo?.close()]);
}

export function mongoDatabase() {
  return mongoClient().db(process.env.MONGODB_DB || "sales_sync");
}
