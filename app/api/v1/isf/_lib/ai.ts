// ISF AI filing suggestions (docs/isf/plan.md Phase 4). ISF-owned: its own switch (isf_ai_settings) and log
// (isf_ai_suggestions). Reuses the shared model runner (lib/api/ai.ts runModel; tests swap it with setModelRunner) and
// file reading (classificationInput), and the Fix 6 display cut-offs (lib/ai-thresholds.ts). The AI only suggests;
// the person files.
import * as z from "zod/v4";
import type { RequestContext } from "@/lib/api/auth";
import { classificationInput, runModel, type AiInput, type ModelCall } from "@/lib/api/ai";
import { forbidden, invalidRequest, notFound } from "@/lib/api/http";
import { serviceClient } from "@/lib/api/service";
import { CLASSIFY_MIN_SHOWN, CLASSIFY_PREFILL, type ClassifyOutcome } from "@/lib/ai-thresholds";
import { isfDbError, loadRm } from "./isf";

export const ISF_PROMPT_VERSION = "isf-file-v1";
const MAX_AI_BYTES = 20 * 1024 * 1024;

const Evidence = z.object({ page: z.number().int(), quote: z.string() });
const FilingOut = z.object({
  is_trial_record: z.boolean(),
  overall_reason: z.string(),
  overall_evidence: z.array(Evidence),
  suggestions: z.array(z.object({ subartifact_code: z.string(), confidence: z.number(), reason: z.string(), evidence: z.array(Evidence) })),
});
export type FilingOutput = z.infer<typeof FilingOut>;
export type Candidate = { subartifact_code: string; label: string };
export type Suggestion = { subartifact_code: string; label: string; confidence: number; reason: string; evidence: { page: number; quote: string }[] };

// CDISC ISF RM User Guide 3.2 (filing decision tree), as given to the model.
const DECISION_TREE = [
  "1. Is the record about a participant? Yes: zone 03 (consent, participant materials) or 13 (participant data and logs).",
  "2. Is it about an investigational product or device? Yes: zone 08.",
  "3. Is it an ethics board (IRB / IEC) item? Yes: zone 05.",
  "4. Is it a regulator-facing submission or decision kept at the site? Yes: zone 04.",
  "5. Is it about site staff, training or agreements? Yes: zone 07.",
  "Still unsure: zone 14 (correspondence and notes to file).",
].join("\n");

/** The prompt and schema. Shared by the route and the tests. */
export function filingCall(input: AiInput, candidates: Candidate[]): ModelCall<FilingOutput> {
  const list = candidates.map((c) => `${c.subartifact_code} ${c.label}`).join("\n");
  return {
    ...input, schema: FilingOut, maxTokens: 4000,
    instructions: "You help a clinical research site file records in its Investigator Site File (ISF), which follows the CDISC ISF " +
      "Reference Model. Use only what is in the attached document. For every claim give the 1-based page number and a short verbatim " +
      "quote as evidence. Confidence is 0-100. You only suggest: a person decides where the record is filed.\n\n" +
      "First decide whether the document is a clinical trial record kept at a site: made for, by or about a clinical study, its site, " +
      "participants, investigational product, ethics or regulatory oversight, or conduct. Blank trial forms count. Teaching material and " +
      "papers unrelated to a study do not. Set is_trial_record accordingly.\n\n" +
      "In overall_reason write one or two sentences, for the person filing it, on what the document is, without naming codes.\n\n" +
      `How sites choose a zone (ISF Reference Model User Guide 3.2):\n${DECISION_TREE}\n\n` +
      `Then choose the closest placeholders ONLY from this list (code, artifact > record):\n${list}\n\n` +
      "Return up to 3 suggestions, best first. Confidence must honestly reflect the fit: a weak or forced match gets a low confidence, " +
      "and a document that is not a clinical trial record must never get a high one.",
  };
}

/** Keeps known placeholders, clamps confidence, and applies the Fix 6 cut-offs (shown >= 20, pre-filled >= 70). */
export function sortFiling(output: FilingOutput, known: Map<string, Candidate>): { outcome: ClassifyOutcome; suggestions: Suggestion[]; low_confidence_guesses: Suggestion[] } {
  const all = output.suggestions.filter((s) => known.has(s.subartifact_code))
    .map((s) => ({ subartifact_code: s.subartifact_code, label: known.get(s.subartifact_code)!.label, confidence: Math.max(0, Math.min(100, Math.round(s.confidence))), reason: s.reason, evidence: s.evidence }))
    .sort((a, b) => b.confidence - a.confidence);
  if (!output.is_trial_record) return { outcome: "not_trial_record", suggestions: [], low_confidence_guesses: all.slice(0, 3) };
  const suggestions = all.filter((s) => s.confidence >= CLASSIFY_MIN_SHOWN).slice(0, 3);
  const low = all.filter((s) => s.confidence < CLASSIFY_MIN_SHOWN).slice(0, 3);
  if (!suggestions.length) return { outcome: "no_clear_match", suggestions, low_confidence_guesses: low };
  return { outcome: suggestions[0].confidence >= CLASSIFY_PREFILL ? "prefill" : "suggest", suggestions, low_confidence_guesses: low };
}

/** Suggest placeholders for the caller's unused upload receipt; the suggestion is stored and returned. */
export async function suggestFiling(ctx: RequestContext, receiptId: string) {
  const svc = serviceClient();
  const { data: receipt } = await svc.from("isf_upload_receipts").select("*").eq("id", receiptId).maybeSingle();
  if (!receipt || receipt.user_id !== ctx.user.id) throw notFound("Upload not found");
  if (receipt.used_at) throw invalidRequest("This upload is already filed");

  const { data: index, error } = await ctx.db.from("isf_indexes").select("id, rm_version").eq("site_id", receipt.site_id).eq("study_id", receipt.study_id).maybeSingle();
  if (error) throw isfDbError(error);
  if (!index) throw notFound("This study's ISF has not been started");
  const { data: setting } = await ctx.db.from("isf_ai_settings").select("filing_suggestions").eq("site_id", receipt.site_id).maybeSingle();
  if (!setting?.filing_suggestions) throw forbidden("AI filing suggestions are switched off for this site");
  if (receipt.file_size > MAX_AI_BYTES) throw invalidRequest("The file is too large for AI suggestions (20 MB maximum)");

  const [rm, items] = await Promise.all([
    loadRm(ctx, index.rm_version),
    ctx.db.from("isf_index_items").select("subartifact_code, artifact_code").eq("index_id", index.id).neq("applicability", "Not Applicable").limit(5000),
  ]);
  if (items.error) throw isfDbError(items.error);
  const sub = new Map(rm.subartifacts.map((s) => [s.code, s]));
  const art = new Map(rm.artifacts.map((a) => [a.code, a]));
  const candidates: Candidate[] = (items.data ?? []).map((i) => ({ subartifact_code: i.subartifact_code, label: `${art.get(i.artifact_code)?.name ?? i.artifact_code} > ${sub.get(i.subartifact_code)?.name ?? ""}` }))
    .sort((a, b) => (sub.get(a.subartifact_code)?.sort_order ?? 0) - (sub.get(b.subartifact_code)?.sort_order ?? 0));

  const { data: blob, error: dlErr } = await svc.storage.from("isf-documents").download(receipt.path);
  if (dlErr || !blob) throw notFound("The uploaded file could not be read");
  const input = await classificationInput(new Uint8Array(await blob.arrayBuffer()), receipt.file_name, receipt.mime_type);
  const { output, model } = await runModel(filingCall(input, candidates));
  const sorted = sortFiling(output, new Map(candidates.map((c) => [c.subartifact_code, c])));

  const { data: row, error: insErr } = await svc.from("isf_ai_suggestions").insert([{
    org_id: receipt.org_id, site_id: receipt.site_id, study_id: receipt.study_id, receipt_id: receipt.id, file_hash: receipt.file_hash,
    model, prompt_version: ISF_PROMPT_VERSION, outcome: sorted.outcome, is_trial_record: output.is_trial_record,
    overall_reason: output.overall_reason, overall_evidence: output.overall_evidence, suggestions: sorted.suggestions,
    low_confidence_guesses: sorted.low_confidence_guesses, requested_by: ctx.user.id,
  }]).select("id, outcome, is_trial_record, overall_reason, overall_evidence, suggestions, low_confidence_guesses, model, prompt_version").single();
  if (insErr || !row) throw new Error(`Could not record the AI suggestion: ${insErr?.message}`);
  return row;
}
