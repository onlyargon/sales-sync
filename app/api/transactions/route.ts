import { failure, parseScope } from "@/lib/server/http";
import { search } from "@/lib/server/service";
import { InputError, validId } from "@/lib/server/validation";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const query = url.searchParams.get("q") ?? "";
    const after = url.searchParams.get("after") ?? "";
    if (query.length > 120 || query.includes("\0")) throw new InputError("Search accepts up to 120 characters.");
    if (after && !validId(after)) throw new InputError("Invalid page cursor.");
    return Response.json(await search(parseScope(url), query, after));
  } catch (error) {
    return failure(error);
  }
}
