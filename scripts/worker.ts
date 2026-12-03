import { setTimeout as sleep } from "node:timers/promises";
import { loadEnvConfig } from "@next/env";
import { closeConnections } from "../lib/server/connections";
import { replicateNext } from "../lib/server/replication";

loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");

async function main() {
  const stop = new AbortController();
  process.once("SIGINT", () => stop.abort());
  process.once("SIGTERM", () => stop.abort());

  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL before starting the worker.");
  if (!process.env.MONGODB_URI) throw new Error("Set MONGODB_URI before starting the worker.");

  try {
    while (!stop.signal.aborted) {
      let delay = 0;
      try {
        const result = await replicateNext();
        if (result === "idle") delay = 1_000;
        if (result === "retry") delay = 500;
      } catch (error) {
        console.error("Replication worker:", error instanceof Error ? error.message : error);
        delay = 5_000;
      }
      if (delay) await sleep(delay, undefined, { signal: stop.signal }).catch(() => undefined);
    }
  } finally {
    await closeConnections();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
