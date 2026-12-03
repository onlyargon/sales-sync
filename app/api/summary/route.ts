import { after } from "next/server";
import { replicateNext } from "@/lib/server/replication";
import { summary } from "@/lib/server/service";

export const runtime = "nodejs";
export const maxDuration = 30;

export async function GET() {
  const status = await summary();
  if ((status.pending ?? 0) > 0) {
    after(async () => {
      const deadline = Date.now() + 5_000;
      for (let count = 0; count < 10 && Date.now() < deadline; count++) {
        const result = await replicateNext();
        if (result !== "delivered") break;
      }
    });
  }
  return Response.json(status);
}
