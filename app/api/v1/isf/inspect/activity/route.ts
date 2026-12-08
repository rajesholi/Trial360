import { z } from "zod";
import { handle, parseBody } from "@/lib/api/http";
import { logVisit, requireVisitor } from "../../_lib/inspect";

const schema = z.object({ kind: z.literal("search"), query: z.string().trim().min(2).max(200) }).strict();

// The visitor's searches are part of the activity log the site sees (ISF-D26).
export const POST = handle(async (req: Request) => {
  const s = await requireVisitor(req);
  const b = await parseBody(req, schema);
  await logVisit(s, "search", null, { query: b.query });
  return new Response(null, { status: 204 });
});
