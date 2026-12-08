import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { isoDate } from "@/lib/api/db";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { site360DbError } from "@/lib/api/site360";

// Part 65b (docs/part65-plan.md): participant consent records for one study at one site.
// GET  ?site_id=&study_id=  the Approved consent forms in the ISF (Blank Forms, ISF_03.03.01), every consent recorded
//                           and every re-consent request. Read as the user, so RLS applies.
// POST                      record a consent for a participant. The database function checks the form, the dates and
//                           access, decides initial or re-consent, closes matching re-consent requests and audits it.
const scope = z.object({ site_id: z.string().uuid(), study_id: z.string().uuid() });

export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const url = new URL(req.url);
  const parsed = scope.safeParse({ site_id: url.searchParams.get("site_id"), study_id: url.searchParams.get("study_id") });
  if (!parsed.success) throw invalidRequest("site_id and study_id are required");
  const { site_id, study_id } = parsed.data;
  const [forms, consents, flags] = await Promise.all([
    ctx.db.from("isf_documents").select("id, title, record_label, version, version_no, effective_date, subartifact_code, artifact_name, approved_at")
      .eq("site_id", site_id).eq("study_id", study_id).eq("status", "Approved").is("archived_at", null)
      .like("subartifact_code", "ISF\\_03.03.01-%").order("approved_at", { ascending: false }),
    ctx.db.from("participant_consents").select("id, participant_id, isf_document_id, form_version_no, form_title, form_version, form_effective_date, signed_on, consent_by, language, kind, reason, notes, created_at, created_by_email, deleted_at, deleted_by, deletion_reason")
      .eq("site_id", site_id).eq("study_id", study_id).order("signed_on", { ascending: false }).order("created_at", { ascending: false }),
    ctx.db.from("participant_reconsent_flags").select("id, participant_id, isf_document_id, form_version_no, form_title, form_version, reason, flagged_at, flagged_by_email, resolved_consent_id, resolved_at, cancelled_at, cancelled_by_email, cancel_reason")
      .eq("site_id", site_id).eq("study_id", study_id).order("flagged_at", { ascending: false }),
  ]);
  for (const r of [forms, consents, flags]) if (r.error) throw site360DbError(r.error);
  return Response.json({ forms: forms.data ?? [], consents: consents.data ?? [], flags: flags.data ?? [] });
});

const schema = z.object({
  participant_id: z.string().uuid(),
  form_id: z.string().uuid(),
  signed_on: isoDate,
  consent_by: z.string().trim().min(2, "Enter the name of the person who took consent").max(200),
  language: z.string().trim().min(2).max(40).default("en"),
  reason: z.string().trim().max(1000).default(""),
  notes: z.string().trim().max(2000).default(""),
});

export const POST = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const body = await parseBody(req, schema);
  const { data, error } = await ctx.db.rpc("site360_record_consent", {
    p_participant: body.participant_id, p_form: body.form_id, p_signed_on: body.signed_on, p_consent_by: body.consent_by,
    p_language: body.language, p_reason: body.reason, p_notes: body.notes,
  });
  if (error) throw site360DbError(error);
  return Response.json({ id: data }, { status: 201 });
});
