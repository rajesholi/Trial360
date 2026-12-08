import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { handle, invalidRequest } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";
import { safeName, sha256, toCsv } from "@/lib/p360/exports";

// Part 65c (docs/part65-plan.md): the screening log and the enrolment log (identification code list), ICH E6(R3)
// Appendix C. They contain names, so the database lets only site staff of the site's own organisation read them, and
// every print or export is written to the audit trail with its row count and SHA-256.
//   ?site_id=&study_id=&log=screening|enrolment&format=print   rows as JSON for the print view (audited as printed)
//   ...&format=csv                                               CSV file (audited as exported)
const query = z.object({
  site_id: z.string().uuid(),
  study_id: z.string().uuid(),
  log: z.enum(["screening", "enrolment"]),
  format: z.enum(["print", "csv"]),
});

type Row = { participant_code: string | null; full_name: string | null; added_on: string | null; status: string | null; outcome: string;
  outcome_on: string | null; outcome_reason: string | null; enrolled_on: string | null; consent_on: string | null };

const LOG_COLUMNS = {
  screening: [["participant_code", "Participant code"], ["full_name", "Name"], ["added_on", "Screening started"], ["consent_on", "Consent signed"],
    ["outcome", "Outcome"], ["outcome_on", "Outcome date"], ["outcome_reason", "Reason (screen failure or withdrawal)"]],
  enrolment: [["participant_code", "Participant code"], ["full_name", "Name"], ["consent_on", "Consent signed"], ["enrolled_on", "Enrolled"], ["status", "Current status"]],
} as const;

export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const url = new URL(req.url);
  const parsed = query.safeParse(Object.fromEntries(["site_id", "study_id", "log", "format"].map((k) => [k, url.searchParams.get(k)])));
  if (!parsed.success) throw invalidRequest("site_id, study_id, log (screening or enrolment) and format (print or csv) are required");
  const { site_id, study_id, log, format } = parsed.data;

  const { data, error } = await ctx.db.rpc("site360_participant_log", { p_site: site_id, p_study: study_id });
  if (error) throw site360DbError(error);
  const all = (data ?? []) as Row[];
  const rows = log === "enrolment" ? all.filter((r) => r.enrolled_on) : all;
  const cols = LOG_COLUMNS[log];
  const table = rows.map((r) => Object.fromEntries(cols.map(([k, label]) => [label, (r as Record<string, unknown>)[k] ?? ""])));
  const csv = toCsv(cols.map(([, label]) => label), table);
  const hash = sha256(csv);

  const audit = await ctx.db.rpc("site360_log_participant_log", { p_site: site_id, p_study: study_id, p_kind: log, p_format: format, p_rows: rows.length, p_sha256: hash });
  if (audit.error) throw site360DbError(audit.error);

  if (format === "print") return Response.json({ columns: cols.map(([, label]) => label), rows: table, sha256: hash }, { headers: { "Cache-Control": "no-store" } });
  const { data: s } = await ctx.db.from("studies").select("study_id").eq("id", study_id).maybeSingle();
  const name = `${log}_log_${safeName(s?.study_id ?? "study")}_${new Date().toISOString().slice(0, 10)}.csv`;
  return new Response(csv, { headers: {
    "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`,
    "X-Content-SHA256": hash, "Access-Control-Expose-Headers": "X-Content-SHA256, Content-Disposition", "Cache-Control": "no-store",
  } });
});
