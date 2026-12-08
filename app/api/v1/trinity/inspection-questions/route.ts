import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { handle, parseBody } from "@/lib/api/http";
import { SEVERITIES, addQuestion, listQuestions } from "@/lib/api/trinity";

// The organisation's inspection question bank (Part 42b). Defaults are seeded once by the server.
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "view_document");
  return Response.json({ data: await listQuestions(ctx) });
});

const schema = z.object({
  question_text: z.string().trim().min(10, "Write the question in at least 10 characters").max(1000),
  category: z.string().trim().min(1).max(100),
  severity: z.enum(SEVERITIES),
});

export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "run_quality_checks");
  return Response.json(await addQuestion(ctx, await parseBody(req, schema)), { status: 201 });
});
