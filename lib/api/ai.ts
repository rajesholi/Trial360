// Part 12a — AI as recommendations (M17 AI-01..07). Every capability:
//  * runs on the server, only when its switch is on for the organisation (AI-07);
//  * reads the file as the signed-in user (RLS and storage policies apply);
//  * stores its output as an ai_recommendations row (service role) with model + version, prompt
//    version, confidence and evidence pointers (AI-06) — nothing is applied to a record by itself.
// AI never files, approves or rejects; the person decides (business rules, M17).
import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import * as z from "zod/v4";
import type { RequestContext } from "./auth";
import { dbError, type StudyRef } from "./db";
import { forbidden, invalidRequest, notFound } from "./http";
import type { SupabaseClient } from "@supabase/supabase-js";
import { NOT_AVAILABLE, OVERRIDE_REASON_MIN, overrideReasonNeeded, readMode, sortClassification } from "../ai-thresholds";
import { convertToPdfA, pdfaConfigured } from "./pdfa";
import { extractText } from "./textindex";
import { pdfPagesText, similarity, shingleSet } from "./pdftext";
import { serviceClient } from "./service";
import { enforceRateLimit } from "./ratelimit";

export const FEATURES = {
  classification: { label: "Document classification", description: "Top-3 record types from the study's taxonomy, with confidence and the evidence behind each.", default: true },
  metadata_extraction: { label: "Metadata extraction", description: "Title, version, dates, site, investigator and whether signatures are present, each with the page it came from.", default: false },
  pre_qc_checks: { label: "Pre-QC checks", description: "Flags unsigned pages, missing dates, blank or missing pages, illegible scans, several documents in one file, and type/content mismatch.", default: false },
  duplicate_detection: { label: "Content duplicate detection", description: "Compares the text of a new file with the study's Final documents of the same type to find near-duplicates.", default: false },
  summary: { label: "Document summary", description: "A short summary in the viewer, with page references.", default: false },
  ocr: { label: "OCR for scans", description: "Reads the text of scanned PDFs and images that have no text layer, so they can be searched. The original file is not changed.", default: true },
  trinity: { label: "Trinity assistant", description: "Chat about a study, the protocol profile from the Study Vault and inspection simulations on the Trinity page. Trinity never files or approves.", default: true },
  trinity_agent: { label: "Trinity tasks", description: "Trinity prepares follow-up work (for example requests to sites for missing documents) as proposals. Nothing happens until a person with the right permission reviews and confirms each one.", default: false },
} as const;
export type Feature = keyof typeof FEATURES;

/** Model for all AI capabilities; override per deployment with TMF_AI_MODEL. */
export const AI_MODEL = process.env.TMF_AI_MODEL || "claude-opus-5-5";
/** SOP-003 §2: a model override is a controlled change; make an active one visible in the server log (gap A3). */
export function logModelOverride(setting: string) {
  const value = process.env[setting];
  if (value) console.warn(`AI model override active: ${setting}=${value} (a change under SOP-003; AI evaluation must pass first)`);
}
logModelOverride("TMF_AI_MODEL");
export const PROMPT_VERSION: Record<Feature, string> = {
  classification: "classify-v3", metadata_extraction: "metadata-v1", pre_qc_checks: "preqc-v1", duplicate_detection: "shingle-jaccard-v1", summary: "summary-v1", ocr: "ocr-v1", trinity: "trinity-chat-v1", trinity_agent: "trinity-agent-v2",
};
const MAX_PDF_BYTES = 20 * 1024 * 1024;

// ---------------------------------------------------------------------------------------------
// Model access (replaceable in tests so they never spend API credits)
// ---------------------------------------------------------------------------------------------
/** What the model reads: a PDF, or plain text taken out of a Word or text file (Fix 1). */
export type AiInput = { pdf: Uint8Array; text?: undefined } | { text: string; pdf?: undefined };
/** `effort` defaults to "low" (the calls below are short extractions); Part 68c asks for more on a whole protocol. */
export type ModelCall<T> = AiInput & { instructions: string; schema: z.ZodType<T>; maxTokens: number; effort?: "low" | "medium" | "high" };
/** `usage` (token counts) is for the internal cost log only (lib/api/aiCost.ts); never shown to a client. */
export type ModelResult<T> = { output: T; model: string; usage?: Anthropic.Usage };
export type ModelRunner = <T>(call: ModelCall<T>) => Promise<ModelResult<T>>;

let client: Anthropic | null = null;
const realRunner: ModelRunner = async <T,>({ pdf, text, instructions, schema, maxTokens, effort }: ModelCall<T>) => {
  client ??= new Anthropic();
  // Streamed, then read whole: the SDK refuses a non-streamed request whose max_tokens could run past 10 minutes
  // (OCR asks for 32000), so every structured call streams (OCR study 2026-12-06).
  const response = await client.messages.stream({
    model: AI_MODEL,
    max_tokens: maxTokens,
    output_config: { effort: effort ?? "low", format: zodOutputFormat(schema) },
    messages: [{
      role: "user",
      content: [
        pdf
          ? { type: "document", source: { type: "base64", media_type: "application/pdf", data: Buffer.from(pdf).toString("base64") } }
          : { type: "document", source: { type: "text", media_type: "text/plain", data: text ?? "" } },
        { type: "text", text: instructions },
      ],
    }],
  }).finalMessage();
  if (response.stop_reason === "refusal") throw invalidRequest("The AI service declined to analyse this document");
  if (response.stop_reason === "max_tokens" || !response.parsed_output) throw invalidRequest("The AI service did not return a usable answer. Try again.");
  return { output: response.parsed_output as T, model: response.model, usage: response.usage };
};
let runner: ModelRunner = realRunner;
/** Tests only: swap the model call for a stub. */
export function setModelRunner(r: ModelRunner | null) { runner = r ?? realRunner; }

// ---------------------------------------------------------------------------------------------
// Switches and storage
// ---------------------------------------------------------------------------------------------
export async function aiSettings(ctx: RequestContext, orgId: string) {
  const { data, error } = await ctx.db.from("ai_settings").select("feature, enabled").eq("org_id", orgId);
  if (error) throw dbError(error);
  const set = new Map((data ?? []).map((r) => [r.feature as string, r.enabled as boolean]));
  return (Object.keys(FEATURES) as Feature[]).map((f) => ({ feature: f, ...FEATURES[f], enabled: set.get(f) ?? FEATURES[f].default, configured: set.has(f) }));
}

export async function requireFeature(ctx: RequestContext, orgId: string, feature: Feature) {
  const { data, error } = await ctx.db.rpc("ai_feature_enabled", { p_org: orgId, p_feature: feature });
  if (error) throw dbError(error);
  if (!data) throw forbidden(`${FEATURES[feature].label} is switched off for your organisation`);
}

type Target = { study: StudyRef; intakeItemId?: string; documentId?: string; fileHash: string | null };
async function store(requestedBy: string | null, t: Target, feature: Feature, r: { model: string; model_version: string; confidence: number | null; output: unknown; evidence: unknown; config?: unknown }) {
  const { data, error } = await serviceClient().from("ai_recommendations").insert([{
    org_id: t.study.org_id, study_id: t.study.id, feature, intake_item_id: t.intakeItemId ?? null, document_id: t.documentId ?? null, file_hash: t.fileHash,
    model: r.model, model_version: r.model_version, prompt_version: PROMPT_VERSION[feature], config: r.config ?? {},
    confidence: r.confidence, output: r.output, evidence: r.evidence, requested_by: requestedBy,
  }]).select("*").single();
  if (error) throw new Error(`Could not record the AI recommendation: ${error.message}`);
  return data;
}

async function download(ctx: RequestContext, path: string, name: string | null, type: string | null): Promise<Uint8Array> {
  if (!/pdf/i.test(type ?? "") && !/\.pdf$/i.test(name ?? "")) throw invalidRequest("AI assistance works on PDF files only");
  return readStored(ctx.db, path);
}
async function readStored(db: SupabaseClient, path: string): Promise<Uint8Array> {
  const { data: blob, error } = await db.storage.from("Documents").download(path);
  if (error || !blob) throw notFound("The file could not be read");
  if (blob.size > MAX_PDF_BYTES) throw invalidRequest("The file is too large for AI assistance (20 MB maximum)");
  return new Uint8Array(await blob.arrayBuffer());
}

/**
 * Fix 1: what the AI reads for classification. Images become a one-page PDF, Word and text files are sent as their
 * text, older Office files go through the document converter when it is set up. The stored file is never changed.
 */
export async function classificationInput(bytes: Uint8Array, name: string | null, type: string | null): Promise<AiInput> {
  const mode = readMode(name, type);
  if (mode === "pdf") return { pdf: bytes };
  if (mode === "image") {
    const { imageToPdf } = await import("./renditions");
    return { pdf: await imageToPdf(bytes, name ?? "image.png") };
  }
  if (mode === "text") {
    const t = await extractText(bytes, name ?? "", type);
    if (t.status !== "indexed") throw invalidRequest("No text was found in this file, so the AI can't suggest a record type.");
    return { text: t.content };
  }
  if (mode === "office" && pdfaConfigured()) return { pdf: await convertToPdfA(bytes, name ?? "file.docx") };
  throw invalidRequest(NOT_AVAILABLE);
}

// ---------------------------------------------------------------------------------------------
// Schemas (structured outputs) and prompts
// ---------------------------------------------------------------------------------------------
const Evidence = z.object({ page: z.number().int(), quote: z.string() });
const ClassificationOut = z.object({
  is_trial_record: z.boolean(), overall_reason: z.string(), overall_evidence: z.array(Evidence),
  suggestions: z.array(z.object({ artifact_num: z.string(), confidence: z.number(), reason: z.string(), evidence: z.array(Evidence) })),
});
const Field = z.object({ value: z.string().nullable(), confidence: z.number(), page: z.number().int().nullable(), quote: z.string().nullable() });
const MetadataOut = z.object({
  fields: z.object({ title: Field, version_label: Field, effective_date: Field, expiry_date: Field, site_number: Field, investigator: Field, signatures_present: Field }),
});
const PreQcOut = z.object({
  flags: z.array(z.object({
    check: z.enum(["unsigned", "missing_dates", "blank_pages", "missing_pages", "illegible_scan", "multiple_documents", "type_mismatch"]),
    severity: z.enum(["high", "medium", "low"]), detail: z.string(), pages: z.array(z.number().int()),
  })),
});
const SummaryOut = z.object({ summary: z.string(), key_points: z.array(z.object({ point: z.string(), page: z.number().int().nullable() })) });

const GROUND_RULES = "You assist a clinical trial master file (TMF) team. Use only what is in the attached document. " +
  "For every claim give the 1-based page number and a short verbatim quote as evidence. Confidence is 0-100. " +
  "You only suggest: a person makes every decision.";

// ---------------------------------------------------------------------------------------------
// Capabilities
// ---------------------------------------------------------------------------------------------
type IntakeRow = { id: string; study_id: string; file_path: string; file_name: string | null; file_type: string | null; file_hash: string | null; artifact_num: string | null };

export async function loadIntake(ctx: RequestContext, study: StudyRef, itemId: string): Promise<IntakeRow> {
  const { data, error } = await ctx.db.from("intake_items").select("id, study_id, file_path, file_name, file_type, file_hash, artifact_num, status")
    .eq("id", itemId).eq("study_id", study.id).maybeSingle();
  if (error) throw dbError(error);
  if (!data) throw notFound();
  if (data.status === "filed" || data.status === "rejected") throw invalidRequest("This intake item is already closed");
  return data as IntakeRow;
}

/**
 * Fix 6: filing against an AI warning ("not a trial record", or one of its hidden weak guesses) needs the person's
 * reason. Checked on the server before filing; returns whether a reason applies (it is then saved by settling).
 */
export async function needsOverrideReason(ctx: RequestContext, itemId: string, artifactNum: string | null): Promise<boolean> {
  const { data, error } = await ctx.db.from("ai_recommendations").select("output").eq("intake_item_id", itemId).eq("feature", "classification")
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw dbError(error);
  return !!data && overrideReasonNeeded(data.output, artifactNum);
}
export async function overrideReasonCheck(ctx: RequestContext, itemId: string, artifactNum: string | null, reason: string | undefined): Promise<string | null> {
  if (!(await needsOverrideReason(ctx, itemId, artifactNum))) return null;
  const r = reason?.trim() ?? "";
  if (r.length < OVERRIDE_REASON_MIN) throw invalidRequest(`The AI flagged this document. Say why you are filing it (at least ${OVERRIDE_REASON_MIN} characters).`);
  return r;
}

// The classification prompt and post-processing, shared by classify() and the accuracy study harness
// (docs/validation/ai-accuracy-protocol.md) so the study measures exactly what production runs.
type Candidate = { artifact_num: string; artifact_name: string };
export function classificationCall(input: Uint8Array | AiInput, candidates: Candidate[]): ModelCall<z.infer<typeof ClassificationOut>> {
  const list = candidates.map((t) => `${t.artifact_num} ${t.artifact_name}`).join("\n");
  return {
    ...(input instanceof Uint8Array ? { pdf: input } : input), schema: ClassificationOut, maxTokens: 4000,
    instructions: `${GROUND_RULES}\n\nFirst decide whether the document is a clinical trial record: made for, by or about a clinical study, ` +
      "its sites, participants, investigational product, oversight or conduct. Blank trial forms and templates count. Teaching " +
      "material, personal or commercial papers unrelated to a study do not. Set is_trial_record accordingly.\n\n" +
      "In overall_reason write one or two sentences, for the person filing it, on what the document is and how clearly it fits a " +
      "record type, without naming artifact numbers. Give evidence for it in overall_evidence.\n\n" +
      `Then list the closest record types, choosing ONLY from this list (artifact number and name):\n${list}\n\n` +
      "Return up to 3 suggestions, best first. Confidence must honestly reflect the fit: a weak or forced match gets a low " +
      "confidence, and a document that is not a clinical trial record must never get a high one.",
  };
}
/** Keeps the study's record types, clamps confidence to 0-100, and splits them into shown suggestions and hidden guesses. */
export function sortSuggestions(output: z.infer<typeof ClassificationOut>, known: Map<string, Candidate>) {
  const all = output.suggestions.filter((s) => known.has(s.artifact_num))
    .map((s) => ({ ...s, artifact_name: known.get(s.artifact_num)!.artifact_name, confidence: Math.max(0, Math.min(100, Math.round(s.confidence))) }));
  return sortClassification(output.is_trial_record, all);
}
/** The model call used by every capability (the accuracy study harness calls it directly). */
export const runModel: ModelRunner = (call) => runner(call);

/** AI-01: top-3 record types of the study's taxonomy (only types that exist in it are kept). */
export async function classify(ctx: RequestContext, study: StudyRef, item: IntakeRow) {
  await requireFeature(ctx, study.org_id, "classification");
  await enforceRateLimit(ctx.user.id, "ai", study.org_id);
  return runClassification(ctx.db, study, item, ctx.user.id, null);
}

type Trigger = "email" | "api";
async function runClassification(db: SupabaseClient, study: StudyRef, item: IntakeRow, requestedBy: string | null, trigger: Trigger | null) {
  const { data: types, error } = await db.from("tmf_config").select("artifact_num, artifact_name, classification")
    .eq("org_id", study.org_id).eq("study_id", study.study_id).eq("type", "artifact").eq("is_enabled", true);
  if (error) throw dbError(error);
  const known = new Map((types ?? []).map((t) => [t.artifact_num as string, t]));
  if (!known.size) throw invalidRequest("This study has no record types configured to classify against");
  const input = await classificationInput(await readStored(db, item.file_path), item.file_name, item.file_type);
  const { output, model } = await runner(classificationCall(input, [...known.values()]));
  // Every outcome is stored, the hidden weak guesses too, so the full AI answer stays on record (Fix 6).
  const { outcome, suggestions, low_confidence_guesses } = sortSuggestions(output, known);
  const brief = (s: (typeof suggestions)[number]) => ({ artifact_num: s.artifact_num, artifact_name: s.artifact_name, confidence: s.confidence, reason: s.reason });
  // Text taken out of a Word or text file has no pages: the quote is the evidence.
  const at = <E extends { page: number }>(e: E) => (input.text !== undefined ? { ...e, page: null } : e);
  return store(requestedBy, { study, intakeItemId: item.id, fileHash: item.file_hash }, "classification", {
    model: AI_MODEL, model_version: model, confidence: suggestions[0]?.confidence ?? null,
    output: { outcome, is_trial_record: output.is_trial_record, overall_reason: output.overall_reason, suggestions: suggestions.map(brief), low_confidence_guesses: low_confidence_guesses.map(brief) },
    evidence: [...output.overall_evidence.map(at), ...[...suggestions, ...low_confidence_guesses].flatMap((s) => s.evidence.map((e) => ({ ...at(e), artifact_num: s.artifact_num })))],
    config: { candidates: known.size, input: readMode(item.file_name, item.file_type), ...(trigger ? { trigger } : {}) },
  });
}

/**
 * Fix 1: files received by email or the ingest API are classified on receipt, in the background, when the
 * organisation's classification switch is on. Nobody asked, so the result records the trigger instead of a person.
 * Server only (service role, scoped to each item's own study). A failure never affects the email or API call: the
 * item then simply has no suggestion and a person can still ask for one.
 */
export async function classifyOnReceipt(itemIds: string[], trigger: Trigger, concurrency = 3): Promise<void> {
  const svc = serviceClient();
  const queue = [...itemIds];
  const one = async (id: string) => {
    const { data: item } = await svc.from("intake_items").select("id, org_id, study_id, file_path, file_name, file_type, file_hash, artifact_num, status").eq("id", id).maybeSingle();
    if (!item || item.status === "filed" || item.status === "rejected" || readMode(item.file_name, item.file_type) === "none") return;
    const { data: on } = await svc.rpc("ai_feature_enabled", { p_org: item.org_id, p_feature: "classification" });
    if (!on) return;
    const { data: study } = await svc.from("studies").select("id, study_id, org_id").eq("id", item.study_id).single();
    if (!study) return;
    await runClassification(svc, study as StudyRef, item as IntakeRow, null, trigger);
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      try { await one(id); } catch (e) { console.error(`Automatic classification of intake item ${id} failed:`, (e as Error).message); }
    }
  }));
}

/** AI-02: metadata with the page and text each value came from. */
export async function extractMetadata(ctx: RequestContext, study: StudyRef, item: IntakeRow) {
  await requireFeature(ctx, study.org_id, "metadata_extraction");
  await enforceRateLimit(ctx.user.id, "ai", study.org_id);
  const pdf = await download(ctx, item.file_path, item.file_name, item.file_type);
  const { output, model } = await runner({
    pdf, schema: MetadataOut, maxTokens: 4000,
    instructions: `${GROUND_RULES}\n\nExtract: title (the document's own title), version_label, effective_date and expiry_date (YYYY-MM-DD), site_number, investigator (name), ` +
      "signatures_present (\"yes\" or \"no\"). Use null for anything not in the document; never guess.",
  });
  const fields = Object.fromEntries(Object.entries(output.fields).map(([k, f]) => [k, { ...f, confidence: Math.max(0, Math.min(100, Math.round(f.confidence))),
    value: f.value && /date$/.test(k) && !/^\d{4}-\d{2}-\d{2}$/.test(f.value) ? null : f.value }]));
  const found = Object.values(fields).filter((f) => f.value != null);
  return store(ctx.user.id, { study, intakeItemId: item.id, fileHash: item.file_hash }, "metadata_extraction", {
    model: AI_MODEL, model_version: model, confidence: found.length ? Math.round(found.reduce((s, f) => s + f.confidence, 0) / found.length) : null,
    output: { fields: Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, { value: f.value, confidence: f.confidence }])) },
    evidence: Object.entries(fields).filter(([, f]) => f.value != null && f.page != null).map(([k, f]) => ({ field: k, page: f.page, quote: f.quote })),
  });
}

/** AI-03: pre-QC flags. Flags only — the QC reviewer decides. */
export async function preQc(ctx: RequestContext, study: StudyRef, item: IntakeRow) {
  await requireFeature(ctx, study.org_id, "pre_qc_checks");
  await enforceRateLimit(ctx.user.id, "ai", study.org_id);
  const pdf = await download(ctx, item.file_path, item.file_name, item.file_type);
  let expected = "";
  if (item.artifact_num) {
    const { data } = await ctx.db.from("tmf_config").select("artifact_name").eq("org_id", study.org_id).eq("study_id", study.study_id).eq("artifact_num", item.artifact_num).maybeSingle();
    if (data?.artifact_name) expected = `\nThe person has indexed it as "${item.artifact_num} ${data.artifact_name}"; flag type_mismatch if the content is a different kind of document.`;
  }
  const { output, model } = await runner({
    pdf, schema: PreQcOut, maxTokens: 4000,
    instructions: `${GROUND_RULES}\n\nCheck the document before QC and list only real problems: unsigned signature blocks, missing dates where a date is expected, ` +
      `blank pages, missing pages (page x of y gaps), illegible scans, several separate documents in one file, type/content mismatch.${expected}\nReturn an empty list if there is nothing to flag.`,
  });
  return store(ctx.user.id, { study, intakeItemId: item.id, fileHash: item.file_hash }, "pre_qc_checks", {
    model: AI_MODEL, model_version: model, confidence: null, output: { flags: output.flags.map((f) => ({ check: f.check, severity: f.severity, detail: f.detail })) },
    evidence: output.flags.flatMap((f) => f.pages.map((page) => ({ check: f.check, page }))), config: { indexed_as: item.artifact_num },
  });
}

/** AI-04: content-based near-duplicates among the study's Final documents of the same type (no model call). */
export async function findDuplicates(ctx: RequestContext, study: StudyRef, item: IntakeRow) {
  await requireFeature(ctx, study.org_id, "duplicate_detection");
  const pdf = await download(ctx, item.file_path, item.file_name, item.file_type);
  const mine = shingleSet((await pdfPagesText(pdf)).join(" "));
  if (mine.size < 5) throw invalidRequest("The file has too little text to compare (it may be a scan without a text layer)");
  let q = ctx.db.from("documents").select("id, artifact_num, artifact_name, custom_file_name, file_path, file_name, file_type, file_hash")
    .eq("org_id", study.org_id).eq("study_id", study.study_id).eq("status", "Approved").is("deleted_at", null).not("file_path", "is", null).limit(25);
  if (item.artifact_num) q = q.eq("artifact_num", item.artifact_num);
  const { data: docs, error } = await q;
  if (error) throw dbError(error);
  const matches: { document_id: string; title: string; artifact_num: string; similarity: number; identical_file: boolean }[] = [];
  for (const d of docs ?? []) {
    if (!/pdf/i.test(d.file_type ?? "") && !/\.pdf$/i.test(d.file_name ?? "")) continue;
    const { data: blob } = await ctx.db.storage.from("Documents").download(d.file_path!);
    if (!blob || blob.size > MAX_PDF_BYTES) continue;
    const s = similarity(mine, shingleSet((await pdfPagesText(new Uint8Array(await blob.arrayBuffer()))).join(" ")));
    if (s >= 0.6) matches.push({ document_id: d.id, title: (d.custom_file_name || "").trim() || d.artifact_name, artifact_num: d.artifact_num, similarity: Math.round(s * 100) / 100, identical_file: d.file_hash === item.file_hash });
  }
  matches.sort((a, b) => b.similarity - a.similarity);
  return store(ctx.user.id, { study, intakeItemId: item.id, fileHash: item.file_hash }, "duplicate_detection", {
    model: "tmf360-text-similarity", model_version: "word-5-shingle-jaccard-1", confidence: matches[0] ? Math.round(matches[0].similarity * 100) : null,
    output: { matches, compared: (docs ?? []).length, threshold: 0.6 }, evidence: matches.map((m) => ({ document_id: m.document_id, similarity: m.similarity })),
  });
}

/** AI-05: a short summary of a document for the viewer. */
export async function summarise(ctx: RequestContext, documentId: string) {
  const { data: d, error } = await ctx.db.from("documents").select("id, org_id, study_id, file_path, file_name, file_type, file_hash").eq("id", documentId).is("deleted_at", null).maybeSingle();
  if (error) throw dbError(error);
  if (!d || !d.file_path) throw notFound();
  const { data: s } = await ctx.db.from("studies").select("id, study_id, org_id").eq("org_id", d.org_id).eq("study_id", d.study_id).order("created_at").limit(1).maybeSingle();
  if (!s) throw notFound();
  await requireFeature(ctx, d.org_id, "summary");
  // A summary of the same file version is reused rather than paid for again.
  const { data: existing } = await ctx.db.from("ai_recommendations").select("*").eq("document_id", d.id).eq("feature", "summary").eq("file_hash", d.file_hash ?? "")
    .neq("status", "rejected").order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (existing) return existing;
  await enforceRateLimit(ctx.user.id, "ai", d.org_id);
  const pdf = await download(ctx, d.file_path, d.file_name, d.file_type);
  const { output, model } = await runner({
    pdf, schema: SummaryOut, maxTokens: 3000,
    instructions: `${GROUND_RULES}\n\nSummarise the document in at most 120 words for a TMF reviewer, then list up to 5 key points, each with its page.`,
  });
  return store(ctx.user.id, { study: s as StudyRef, documentId: d.id, fileHash: d.file_hash }, "summary", {
    model: AI_MODEL, model_version: model, confidence: null, output, evidence: output.key_points.filter((k) => k.page != null).map((k) => ({ page: k.page, quote: k.point })),
  });
}

// ---------------------------------------------------------------------------------------------
// Part 23 (DI-04): OCR of a scan. Called by the derived-files job (service side, no user) only when the
// organisation's "ocr" switch is on; the text is a derived file, never a change to the original.
// ---------------------------------------------------------------------------------------------
const OcrOut = z.object({ pages: z.array(z.object({ page: z.number().int(), text: z.string() })) });
export async function ocrPdf(pdf: Uint8Array): Promise<{ pages: string[]; model: string }> {
  if (pdf.length > MAX_PDF_BYTES) throw invalidRequest("The file is too large for OCR (20 MB maximum)");
  const { output, model } = await runner({
    pdf, schema: OcrOut, maxTokens: 32000,
    instructions: "Transcribe the text of every page of the attached scanned document exactly as written, in reading order. " +
      "Do not summarise, translate, correct or add anything. Mark text you cannot read as [illegible]. One entry per page, 1-based page numbers.",
  });
  const pages: string[] = [];
  for (const p of [...output.pages].sort((a, b) => a.page - b.page)) pages[p.page - 1] = p.text;
  return { pages: Array.from(pages, (t) => t ?? ""), model };
}

export type PreQcFlags = { flags: { check: string; severity: string; detail: string; pages: number[] }[]; model: string; created_at: string; same_file: boolean } | null;

/** The latest AI pre-QC flags recorded for a document, at intake or on the document (QC-06, VWR-04). */
export async function preQcFlags(ctx: RequestContext, documentId: string, fileHash: string | null): Promise<PreQcFlags> {
  const { data: items } = await ctx.db.from("intake_items").select("id").eq("filed_document_id", documentId);
  const q = ctx.db.from("ai_recommendations").select("output, model, created_at, file_hash").eq("feature", "pre_qc_checks").order("created_at", { ascending: false }).limit(1);
  const { data: recs } = items?.length
    ? await q.or(`document_id.eq.${documentId},intake_item_id.in.(${items.map((i) => i.id).join(",")})`)
    : await q.eq("document_id", documentId);
  const rec = recs?.[0] as { output: { flags?: NonNullable<PreQcFlags>["flags"] }; model: string; created_at: string; file_hash: string | null } | undefined;
  return rec ? { flags: rec.output?.flags ?? [], model: rec.model, created_at: rec.created_at, same_file: !!fileHash && rec.file_hash === fileHash } : null;
}
