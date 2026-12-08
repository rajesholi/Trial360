import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, invalidRequest, notFound, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";
import { sendPendingAlertEmails } from "@/lib/p360/alertMail";

// Site staff: enter a participant's answers on their behalf (Part 49, D22). GET ?activity=<uuid> returns the window
// and the questionnaire to show; POST saves the answers through p360_site_submit_response (rules and audit there).
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const id = new URL(req.url).searchParams.get("activity");
  if (!id || !z.string().uuid().safeParse(id).success) throw invalidRequest("Invalid entry.");
  const { data: act, error } = await ctx.db.from("participant_activities")
    .select("id, participant_id, instrument_version_id, window_start, window_end, status").eq("id", id).maybeSingle();
  if (error) throw p360DbError(error);
  if (!act) throw notFound();
  const { data: ver, error: vErr } = await ctx.db.from("instrument_versions")
    .select("id, version_label, questionnaire, instruments(name)").eq("id", act.instrument_version_id).maybeSingle();
  if (vErr) throw p360DbError(vErr);
  if (!ver) throw notFound();
  const ins = ver.instruments as unknown as { name: string } | null;
  return Response.json({ activity: act, questionnaire: ver.questionnaire, name: ins?.name ?? "Questionnaire", version: ver.version_label });
});

const schema = z.object({
  activity_id: z.string().uuid(),
  answers: z.record(z.string(), z.union([z.number(), z.boolean(), z.string()])),
  answered_at: z.string().datetime({ offset: true }),
  source: z.enum(["paper", "phone", "visit", "no_device", "other"]),
  note: z.string().trim().max(2000).optional(),
});

export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("p360_site_submit_response", {
    p_activity: body.activity_id, p_payload: body.answers, p_answered_at: body.answered_at, p_source: body.source, p_note: body.note ?? null,
  });
  if (error) throw p360DbError(error);
  await sendPendingAlertEmails(20); // Part 50: an answer typed in by the site can raise a safety alert too.
  return Response.json({ ok: true, ...(data as object) }, { status: 201 });
});
