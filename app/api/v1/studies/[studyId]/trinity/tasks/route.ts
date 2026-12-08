import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { loadStudy } from "@/lib/api/db";
import { handle, parseBody } from "@/lib/api/http";
import { listAgentWork, startRun } from "@/lib/api/trinity-agent";

// Part 63a: Trinity tasks ("propose, then confirm"). GET: the tasks Trinity can do, recent runs and proposals.
// POST: start a task; Trinity looks things up and saves proposals for a person to review. Nothing is sent or changed.
export const GET = handle(async (req: Request, { params }: { params: Promise<{ studyId: string }> }) => {
  const ctx = await requireUser(req);
  const study = await loadStudy(ctx, (await params).studyId);
  return Response.json(await listAgentWork(ctx, study));
});

const schema = z.object({ skill: z.string().regex(/^[a-z_]{3,60}$/), input: z.record(z.string(), z.unknown()).optional() }).strict();

export const POST = handle(async (req: Request, { params }: { params: Promise<{ studyId: string }> }) => {
  const ctx = await requireUser(req);
  const study = await loadStudy(ctx, (await params).studyId);
  const body = await parseBody(req, schema);
  return Response.json(await startRun(ctx, study, body.skill, body.input ?? {}), { status: 201 });
});
