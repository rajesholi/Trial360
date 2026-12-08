// ISF server helpers (docs/isf/plan.md). ISF-only: reads and writes isf_* tables, calls shared auth/HTTP helpers.
import { createHash, randomUUID } from "node:crypto";
import type { PostgrestError } from "@supabase/supabase-js";
import { z } from "zod";
import type { RequestContext } from "@/lib/api/auth";
import { ApiError, forbidden, invalidRequest, notFound } from "@/lib/api/http";
import { endCheckSession, lockedUntil, passwordMatches } from "@/lib/api/lockout";
import { serviceClient } from "@/lib/api/service";
import { lockedError } from "@/lib/api/signing";

/** ISF database functions raise user-facing messages; keep them (shared dbError turns 42501 into a bare 404). */
export function isfDbError(error: PostgrestError): ApiError | PostgrestError {
  switch (error.code) {
    case "42501": return forbidden(error.message);
    case "22023": return invalidRequest(error.message);
    case "P0002": return notFound(error.message);
    case "P0001": return invalidRequest(error.message);
    case "23514": return invalidRequest("One or more values are not allowed");
    default: return error;
  }
}

export const uuid = z.string().uuid();

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").nullable().default(null);

/** Editable details of an ISF record (filing and later changes). */
export const recordFields = {
  title: z.string().trim().min(2, "Give the record a title").max(300),
  record_label: z.string().trim().max(200).default(""),
  received_date: date,
  effective_date: date,
  expiry_date: date,
  paper_location: z.string().trim().max(500).default(""),
};

const MAX_FAILED = 5;
const FAILED_WINDOW_MIN = 15;
const FAILED_ACTION = "ISF signature password check failed";

/**
 * Password re-check for an ISF signature. On success the service role writes a single-use isf_reauth_proofs row,
 * which the database function consumes. Failures are logged in the ISF audit trail; 5 in 15 minutes block further tries.
 */
export async function isfReauthenticate(
  ctx: RequestContext, password: string, purpose: string, scope: { orgId: string; siteId: string; studyId: string },
): Promise<string> {
  const email = ctx.user.email;
  if (!email) throw invalidRequest("Your account has no email address to confirm with");
  const until = await lockedUntil(ctx.user.id);
  if (until) throw lockedError(until);

  const since = new Date(Date.now() - FAILED_WINDOW_MIN * 60_000).toISOString();
  const { count } = await serviceClient().from("isf_audit_trail").select("id", { count: "exact", head: true })
    .eq("actor_id", ctx.user.id).eq("action", FAILED_ACTION).gte("created_at", since);
  if ((count ?? 0) >= MAX_FAILED) {
    throw new ApiError("rate_limited", `Too many wrong passwords. Try again in ${FAILED_WINDOW_MIN} minutes.`);
  }

  const check = await passwordMatches(email, password);
  if (check.tokens) await endCheckSession(check.tokens);
  if (!check.ok || check.userId !== ctx.user.id) {
    await ctx.db.from("isf_audit_trail").insert([{ org_id: scope.orgId, site_id: scope.siteId, study_id: scope.studyId, action: FAILED_ACTION, new_value: purpose }]);
    throw invalidRequest("That password is not correct");
  }

  const { data, error } = await serviceClient().from("isf_reauth_proofs").insert([{ user_id: ctx.user.id, purpose }]).select("id").single();
  if (error || !data) throw new Error(`Could not record the password check: ${error?.message}`);
  return data.id as string;
}

// ---------------------------------------------------------------------------------------------------------------
// ISF Index tree: reference model + the study's items, nested Zone > Section > Artifact > Subartifact.
// ---------------------------------------------------------------------------------------------------------------
export type RmZone = { code: string; name: string; sort_order: number };
export type RmSection = { code: string; zone_code: string; name: string; sort_order: number };
export type RmArtifact = { code: string; section_code: string; zone_code: string; name: string; tmf_artifact: string | null; sort_order: number };
export type RmSubartifact = { code: string; artifact_code: string; name: string; inclusion: "Core" | "Recommended"; tmf_artifact: string | null; sort_order: number };
export type IndexItem = {
  id: string; subartifact_code: string; artifact_code: string; section_code: string; zone_code: string;
  inclusion: "Core" | "Recommended"; applicability: "Applicable" | "Not Applicable" | "Provided by Sponsor";
  expected_count: number; na_rationale: string | null; na_proposed_by: string | null; na_proposed_by_email: string | null;
  na_proposed_at: string | null; na_approved_by_email: string | null; na_approved_at: string | null;
  reassess_due: boolean; reassess_reason: string | null; updated_at: string; updated_by_email: string | null;
};

export type Counts = { total: number; core: number; applicable: number; notApplicable: number; sponsor: number; naPending: number; reassessDue: number };
export type TreeSub = IndexItem & { name: string; tmf_artifact: string | null };
export type TreeArtifact = { code: string; name: string; tmf_artifact: string | null; items: TreeSub[]; counts: Counts };
export type TreeSection = { code: string; name: string; artifacts: TreeArtifact[]; counts: Counts };
export type TreeZone = { code: string; name: string; sections: TreeSection[]; counts: Counts };

function count(items: IndexItem[]): Counts {
  return {
    total: items.length,
    core: items.filter((i) => i.inclusion === "Core").length,
    applicable: items.filter((i) => i.applicability === "Applicable").length,
    notApplicable: items.filter((i) => i.applicability === "Not Applicable").length,
    sponsor: items.filter((i) => i.applicability === "Provided by Sponsor").length,
    naPending: items.filter((i) => i.applicability === "Applicable" && !!i.na_proposed_by).length,
    reassessDue: items.filter((i) => i.reassess_due).length,
  };
}

export function buildTree(rm: { zones: RmZone[]; sections: RmSection[]; artifacts: RmArtifact[]; subartifacts: RmSubartifact[] }, items: IndexItem[]) {
  const sub = new Map(rm.subartifacts.map((s) => [s.code, s]));
  const byArtifact = new Map<string, TreeSub[]>();
  for (const i of items) {
    const s = sub.get(i.subartifact_code);
    const list = byArtifact.get(i.artifact_code) ?? [];
    list.push({ ...i, name: s?.name ?? i.subartifact_code, tmf_artifact: s?.tmf_artifact ?? null });
    byArtifact.set(i.artifact_code, list);
  }
  const order = (s: string) => sub.get(s)?.sort_order ?? 0;
  const sort = <T extends { sort_order: number }>(a: T[]) => [...a].sort((x, y) => x.sort_order - y.sort_order);
  const zones: TreeZone[] = sort(rm.zones).map((z) => {
    const sections: TreeSection[] = sort(rm.sections.filter((s) => s.zone_code === z.code)).map((s) => {
      const artifacts: TreeArtifact[] = sort(rm.artifacts.filter((a) => a.section_code === s.code)).map((a) => {
        const list = (byArtifact.get(a.code) ?? []).sort((x, y) => order(x.subartifact_code) - order(y.subartifact_code));
        return { code: a.code, name: a.name, tmf_artifact: a.tmf_artifact, items: list, counts: count(list) };
      });
      return { code: s.code, name: s.name, artifacts, counts: count(artifacts.flatMap((a) => a.items)) };
    });
    return { code: z.code, name: z.name, sections, counts: count(sections.flatMap((s) => s.artifacts.flatMap((a) => a.items))) };
  });
  return { zones, counts: count(items) };
}

export async function loadRm(ctx: RequestContext, version: string) {
  const [zones, sections, artifacts, subartifacts] = await Promise.all([
    ctx.db.from("isf_rm_zones").select("code, name, sort_order").eq("version", version),
    ctx.db.from("isf_rm_sections").select("code, zone_code, name, sort_order").eq("version", version),
    ctx.db.from("isf_rm_artifacts").select("code, section_code, zone_code, name, tmf_artifact, sort_order").eq("version", version),
    ctx.db.from("isf_rm_subartifacts").select("code, artifact_code, name, inclusion, tmf_artifact, sort_order").eq("version", version).order("sort_order").limit(5000),
  ]);
  for (const r of [zones, sections, artifacts, subartifacts]) if (r.error) throw isfDbError(r.error);
  return { zones: zones.data as RmZone[], sections: sections.data as RmSection[], artifacts: artifacts.data as RmArtifact[], subartifacts: subartifacts.data as RmSubartifact[] };
}

export const ITEM_COLUMNS = "id, subartifact_code, artifact_code, section_code, zone_code, inclusion, applicability, expected_count, na_rationale, na_proposed_by, na_proposed_by_email, na_proposed_at, na_approved_by_email, na_approved_at, reassess_due, reassess_reason, updated_at, updated_by_email";

const ISF_BUCKET = "isf-documents";
export const ISF_MAX_BYTES = 100 * 1024 * 1024;

/**
 * Stores a file's exact bytes in a study's ISF and returns a single-use upload receipt for isf_add_record /
 * isf_add_version (docs/isf/plan.md ISF-D09). Used by the ISF upload route and by modules that hand a file to the ISF
 * (Part 53b), so the ISF stays the only writer of its storage and receipts. Also lists earlier versions in this ISF
 * with the same content, read as the user.
 */
export async function isfStoreReceipt(ctx: RequestContext, f: { orgId: string; siteId: string; studyId: string; bytes: Buffer; fileName: string; mime: string }) {
  if (f.bytes.length === 0) throw invalidRequest("The file is empty");
  if (f.bytes.length > ISF_MAX_BYTES) throw invalidRequest("Files can be up to 100 MB");
  const hash = createHash("sha256").update(f.bytes).digest("hex");
  const ext = /\.([A-Za-z0-9]{1,8})$/.exec(f.fileName)?.[1]?.toLowerCase();
  const receiptId = randomUUID();
  const path = `${f.siteId}/${f.studyId}/records/${receiptId}/${hash}${ext ? `.${ext}` : ""}`;
  const svc = serviceClient();
  const storage = svc.storage.from(ISF_BUCKET);
  const { error: upErr } = await storage.upload(path, f.bytes, { contentType: f.mime, upsert: false });
  if (upErr) throw new Error(`Could not store the file: ${upErr.message}`);
  const { error: rErr } = await svc.from("isf_upload_receipts").insert([{
    id: receiptId, user_id: ctx.user.id, org_id: f.orgId, site_id: f.siteId, study_id: f.studyId,
    path, file_name: f.fileName, file_size: f.bytes.length, file_hash: hash, mime_type: f.mime,
  }]);
  if (rErr) {
    await storage.remove([path]);
    throw new Error(`Could not record the upload: ${rErr.message}`);
  }
  const { data: dups } = await ctx.db.from("isf_document_versions").select("document_id, version_no, filed_name")
    .eq("site_id", f.siteId).eq("study_id", f.studyId).eq("file_hash", hash).limit(10);
  return { receiptId, hash, size: f.bytes.length, duplicates: (dups ?? []) as { document_id: string; version_no: number; filed_name: string }[] };
}
