import { z } from "zod";
import { requirePermission, requireUser } from "@/lib/api/auth";
import { idParam, reason } from "@/lib/api/db";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { SEVERITIES, changeQuestion } from "@/lib/api/trinity";

const schema = z.object({
  question_text: z.string().trim().min(10).max(1000).optional(),
  category: z.string().trim().min(1).max(100).optional(),
  severity: z.enum(SEVERITIES).optional(),
  retired: z.literal(true).optional(),
  reason,
});

// Edit or retire a question (retired questions stay, so past runs keep their history).
export const PATCH = handle(async (req: Request, { params }: { params: Promise<{ questionId: string }> }) => {
  const ctx = await requireUser(req);
  requirePermission(ctx, "run_quality_checks");
  const body = await parseBody(req, schema);
  if (!body.retired && body.question_text === undefined && body.category === undefined && body.severity === undefined) throw invalidRequest("Nothing to change");
  return Response.json(await changeQuestion(ctx, idParam((await params).questionId), body));
});
