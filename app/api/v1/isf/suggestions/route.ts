import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, parseBody } from "@/lib/api/http";
import { uuid } from "../_lib/isf";
import { suggestFiling } from "../_lib/ai";

export const maxDuration = 120;

const schema = z.object({ receipt_id: uuid }).strict();

// AI filing suggestion for an upload (POST /api/v1/isf/uploads gives the receipt). Only when the site has switched
// it on; the suggestion is logged in isf_ai_suggestions and settled when the record is filed.
export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const b = await parseBody(req, schema);
  return Response.json(await suggestFiling(ctx, b.receipt_id), { status: 201 });
});
