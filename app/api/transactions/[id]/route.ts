import { after } from "next/server";
import { z } from "zod";
import { failure, parseScope } from "@/lib/server/http";
import { replicateNext } from "@/lib/server/replication";
import { detail, edit } from "@/lib/server/service";
import { InputError, parseChanges, validId } from "@/lib/server/validation";

export const runtime = "nodejs";
export const maxDuration = 30;

const editBody = z.strictObject({
  placement: z.enum(["postgres", "mongo", "shared"]),
  revision: z.number().int().min(1).max(2147483646),
  changes: z.record(z.string(), z.string().max(500).nullable()),
});

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    if (!validId(id)) throw new InputError("Invalid transaction ID.");
    return Response.json(await detail(id, parseScope(new URL(request.url))));
  } catch (error) {
    return failure(error);
  }
}

export async function PATCH(request: Request, { params }: Context) {
  try {
    const { id } = await params;
    if (!validId(id)) throw new InputError("Invalid transaction ID.");
    if (request.headers.get("sec-fetch-site") === "cross-site") {
      return Response.json({ error: "Open SalesSync to edit a transaction." }, { status: 403 });
    }
    if (request.headers.get("content-type")?.split(";")[0] !== "application/json") {
      return Response.json({ error: "Use a JSON request body." }, { status: 415 });
    }
    const { placement, revision, changes } = editBody.parse(await request.json());
    const transaction = await edit({ id, placement, revision, changes: parseChanges(changes) });
    if (transaction.placement === "shared") {
      after(async () => { await replicateNext(transaction.id); });
    }
    return Response.json({ transaction });
  } catch (error) {
    return failure(error);
  }
}
