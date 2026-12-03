import { summary } from "@/lib/server/service";

export const runtime = "nodejs";

export async function GET() {
  return Response.json(await summary());
}
