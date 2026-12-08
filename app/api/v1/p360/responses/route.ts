import { z } from "zod";
import { requireAccount } from "@/lib/api/auth";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";
import { sendPendingAlertEmails } from "@/lib/p360/alertMail";
import { serviceClient } from "@/lib/api/service";
import { bankFromVersion, toCatAnswers } from "@/lib/p360/adaptive";
import { CAT_ENGINE, replay, type CatScore } from "@/lib/p360/cat";
import type { Answers } from "@/lib/p360/questionnaire";

const schema = z.object({
  activity_id: z.string().uuid(),
  payload: z.record(z.string(), z.unknown()),
  entered_at_device: z.string().datetime({ offset: true }),
  device_timezone: z.string().max(80).optional(),
  timezone_offset: z.number().int().min(-900).max(900).optional(),
  submitted_offline: z.boolean().optional(),
});

// Participant: save one diary answer. The database decides the received time, the window result and the clock
// check (Rule 10; Part 45 D10/D11); the browser sends only the answers and its own device time.
export const POST = handle(async (req: Request) => {
  const ctx = await requireAccount(req);
  const body = await parseBody(req, schema);
  // Part 60: an adaptive questionnaire is replayed from the answers before saving: exactly the questions the test
  // would ask must be answered. The score is worked out here, the same way the screen did.
  let cat: { score: CatScore; asked: string[] } | null = null;
  const { data: act } = await ctx.db.from("participant_activities").select("instrument_version_id").eq("id", body.activity_id).maybeSingle();
  if (act?.instrument_version_id) {
    const { data: ver } = await ctx.db.from("instrument_versions").select("questionnaire, adaptive").eq("id", act.instrument_version_id).maybeSingle();
    if (ver?.adaptive) {
      const { bank, items } = bankFromVersion(ver.questionnaire, ver.adaptive);
      const answers = bank ? toCatAnswers(items, body.payload as Answers) : null;
      const r = bank && answers ? replay(bank, answers) : null;
      if (!r || !r.ok) throw invalidRequest("These answers don't match the questions this questionnaire asks. Please start it again.");
      cat = { score: r.score, asked: r.asked };
    }
  }
  const { data, error } = await ctx.db.rpc("p360_submit_response", {
    p_activity: body.activity_id,
    p_payload: body.payload,
    p_entered_at_device: body.entered_at_device,
    p_device_timezone: body.device_timezone ?? null,
    p_timezone_offset: body.timezone_offset ?? null,
    p_submitted_offline: body.submitted_offline ?? false,
  });
  if (error) throw p360DbError(error);
  // Part 50: did this answer raise a safety alert? Then the portal shows the safety message and the alert emails go
  // out now (the outbox is also drained every 15 minutes, so a failure here only delays them).
  const id = (data as { id?: string } | null)?.id;
  if (id && cat) {
    const { error: scoreErr } = await serviceClient().rpc("p360_record_cat_score", { p_response: id, p_engine: CAT_ENGINE,
      p_theta: cat.score.theta, p_se: cat.score.se, p_t: cat.score.t_score, p_items: cat.asked });
    // The answers are saved; the score can be worked out again from them, so a failure here is logged, not shown.
    if (scoreErr) console.error(`Participant360: adaptive score not saved for response ${id}: ${scoreErr.message}`);
  }
  let alert = false;
  if (id) {
    const { data: raised } = await ctx.db.rpc("p360_response_raised_alert", { p_response: id });
    alert = !!raised;
    if (alert) await sendPendingAlertEmails(20);
  }
  return Response.json({ ...(data as object), alert }, { status: 201 });
});
