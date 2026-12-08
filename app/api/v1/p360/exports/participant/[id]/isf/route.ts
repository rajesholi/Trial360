import { z } from "zod";
import { requireUser, type RequestContext } from "@/lib/api/auth";
import { handle, invalidRequest, notFound, parseBody } from "@/lib/api/http";
import { p360DbError } from "@/lib/api/p360";
import { certifiedCopyZip, safeName } from "@/lib/p360/exports";
import { isfDbError, isfStoreReceipt } from "@/app/api/v1/isf/_lib/isf";

type Params = { params: Promise<{ id: string }> };
const uuid = z.string().uuid();

// Part 53b (docs/part53b-plan.md): file a participant's certified copy into the study's ISF at the participant's site.
// The ISF owns the filing: its helper stores the bytes and issues the receipt, and isf_add_record files the record
// (rights, training, section restrictions and the ISF audit trail all apply). Participant360 only adds its own
// audit entry, which the database checks against the filed version's hash.
export const maxDuration = 120;

/** Placeholders offered (CDISC ISF RM v1.0): Final Participant Data, then Participant Reported Outcome Data. */
const ARTIFACTS = ["ISF_13.03.03", "ISF_03.03.02"];
const DEFAULT_ITEM = "ISF_13.03.03-01";

async function target(ctx: RequestContext, id: string) {
  if (!uuid.safeParse(id).success) throw invalidRequest("Invalid participant.");
  const { data: p, error } = await ctx.db.from("participants").select("id, org_id, study_id, site_id, participant_code").eq("id", id).maybeSingle();
  if (error) throw p360DbError(error);
  if (!p) throw notFound("Participant not found");
  if (!p.site_id) return { p, index: null, reason: "This participant has no site, so there is no ISF to file into." };
  const { data: index, error: iErr } = await ctx.db.from("isf_indexes").select("id, org_id, site_id, study_id").eq("site_id", p.site_id).eq("study_id", p.study_id).maybeSingle();
  if (iErr) throw isfDbError(iErr);
  if (!index) return { p, index: null, reason: "This study's ISF has not been started at this site. Start it in the ISF first." };
  return { p, index, reason: null };
}

export const GET = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  const t = await target(ctx, (await params).id);
  if (!t.index) return Response.json({ ready: false, reason: t.reason, items: [] });
  const { data: items, error } = await ctx.db.from("isf_index_items").select("id, subartifact_code, artifact_code, applicability, rm_version")
    .eq("index_id", t.index.id).in("artifact_code", ARTIFACTS).neq("applicability", "Not Applicable");
  if (error) throw isfDbError(error);
  const codes = (items ?? []).map((i) => i.subartifact_code as string);
  const { data: names } = codes.length
    ? await ctx.db.from("isf_rm_subartifacts").select("code, name").in("code", codes)
    : { data: [] as { code: string; name: string }[] };
  const nameOf = new Map((names ?? []).map((n) => [n.code as string, n.name as string]));
  const list = (items ?? [])
    .map((i) => ({ id: i.id as string, code: i.subartifact_code as string, name: nameOf.get(i.subartifact_code) ?? i.subartifact_code, suggested: i.subartifact_code === DEFAULT_ITEM }))
    .sort((a, b) => ARTIFACTS.indexOf(a.code.slice(0, 12)) - ARTIFACTS.indexOf(b.code.slice(0, 12)) || a.code.localeCompare(b.code));
  if (!list.length) return Response.json({ ready: false, reason: "No placeholder for participant data is Applicable in this study's ISF Index (ISF 13.03.03 or 03.03.02).", items: [] });
  return Response.json({ ready: true, reason: null, items: list });
});

const schema = z.object({
  item_id: uuid,
  title: z.string().trim().min(2, "Give the record a title").max(300),
}).strict();

export const POST = handle(async (req: Request, { params }: Params) => {
  const ctx = await requireUser(req);
  const id = (await params).id;
  const body = await parseBody(req, schema);
  const t = await target(ctx, id);
  if (!t.index) throw invalidRequest(t.reason ?? "There is no ISF to file into.");
  const { data: item, error: itErr } = await ctx.db.from("isf_index_items").select("id, index_id, subartifact_code, artifact_code").eq("id", body.item_id).maybeSingle();
  if (itErr) throw isfDbError(itErr);
  if (!item || item.index_id !== t.index.id || !ARTIFACTS.includes(item.artifact_code)) throw invalidRequest("Choose a participant data placeholder in this study's ISF.");

  const { data: copy, error } = await ctx.db.rpc("p360_participant_copy", { p_participant: id });
  if (error) throw p360DbError(error);
  const zip = await certifiedCopyZip(copy);
  const fileName = `certified-copy_${safeName(copy.participant.study)}_${safeName(t.p.participant_code)}.zip`;
  const receipt = await isfStoreReceipt(ctx, { orgId: t.index.org_id, siteId: t.index.site_id, studyId: t.index.study_id, bytes: Buffer.from(zip.bytes), fileName, mime: "application/zip" });

  const { data: recordId, error: fErr } = await ctx.db.rpc("isf_add_record", {
    p_item: item.id, p_receipt: receipt.receiptId, p_title: body.title, p_record_label: t.p.participant_code, p_received_date: null,
    p_effective_date: null, p_expiry_date: null, p_paper_location: "",
    p_note: `Participant360 certified copy. SHA-256 ${zip.sha256}. ${zip.rows} rows.`, p_ai_override_reason: null,
  });
  if (fErr) throw isfDbError(fErr);
  const log = await ctx.db.rpc("p360_log_isf_filing", { p_participant: id, p_sha256: zip.sha256, p_rows: zip.rows, p_record: recordId, p_placeholder: item.subartifact_code });
  if (log.error) throw p360DbError(log.error);
  return Response.json({ record_id: recordId, placeholder: item.subartifact_code, sha256: zip.sha256, file_name: fileName,
    already_filed: receipt.duplicates.filter((d) => d.document_id !== recordId).length > 0 }, { status: 201 });
});
