import { z } from "zod";
import { EditConflict, TransactionNotFound } from "./service";
import { InputError } from "./validation";

export function parseScope(url: URL) {
  return z.enum(["all", "postgres", "mongo"]).parse(url.searchParams.get("scope") ?? "all");
}

export function failure(error: unknown) {
  if (error instanceof TransactionNotFound) return Response.json({ error: error.message }, { status: 404 });
  if (error instanceof EditConflict) return Response.json({ error: error.message }, { status: 409 });
  if (error instanceof InputError) return Response.json({ error: error.message }, { status: 400 });
  if (error instanceof z.ZodError || error instanceof SyntaxError) {
    return Response.json({ error: "Check the request values and try again." }, { status: 400 });
  }
  console.error("Database request:", error instanceof Error ? error.message : error);
  return Response.json({ error: "A database is unavailable. Check the connection and try again." }, { status: 503 });
}
