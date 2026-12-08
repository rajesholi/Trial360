// Part 31 — Study Story (docs/part31-plan.md, D122–D129).
// The story is computed on read: steps (story_steps) × the study's countries and sites, with expected dates from
// milestones and evidence from the expected-artifact placeholders and the documents that fulfil them. Nothing here
// writes; linking goes through story_expect + link_placeholder. Runs as the caller, so RLS decides what is seen.
import type { SupabaseClient } from "@supabase/supabase-js";
import type { StudyRef } from "./db";
import { dbError } from "./db";

export type EventStatus = "Completed" | "In Progress" | "Delayed" | "Expected" | "Not used";
export type DocLabel = "Final" | "In QC" | "Draft" | "No file" | "Restricted";

export type StoryDoc = {
  id: string; ref: string; title: string; label: DocLabel; final: boolean;
  effective_date: string | null; expiry_date: string | null;
};
export type StoryRequirement = {
  uid: string; artifact_num: string | null; name: string; required: boolean; enabled: boolean;
  placeholder_id: string | null; document: StoryDoc | null; suggestions: StoryDoc[];
};
export type StoryEvent = {
  key: string; step: string; label: string; level: "country" | "site";
  study_country_id: string; study_site_id: string | null;
  milestone: { id: string; row_version: number } | null;
  milestone_type: string; expected_date: string | null;
  status: EventStatus; completed_on: string | null;
  requirements: StoryRequirement[];
  /** Plain sentences: what is missing or pending. */
  issues: string[];
  /** Plain sentences: documents out of order or expired before they were relied on (D127). */
  sequence: string[];
  /** Linked documents without an effective date, so their order could not be checked. */
  undated: number;
};
export type StorySite = { id: string; site_number: string; name: string; status: string; events: StoryEvent[] };
export type StoryCountry = { id: string; country_code: string; name: string; regulatory: StoryEvent[]; sites: StorySite[] };
export type Story = {
  study: { id: string; study_id: string };
  today: string;
  steps: { code: string; label: string; level: "country" | "site"; depends_on: string[] }[];
  countries: StoryCountry[];
  totals: { events: number; completed: number; attention: number; sequence: number };
};

// ---------- raw inputs (what the loader reads) ----------
export type StepRow = { code: string; label: string; level: "country" | "site"; milestone_type: string; sort_order: number; depends_on: string[] };
export type StepArtifactRow = { step_code: string; artifact_uid: string; label: string; is_required: boolean; sort_order: number };
export type DocRow = {
  id: string; document_number: string | null; custom_file_name: string | null; file_name: string | null; artifact_name: string | null;
  artifact_num: string | null; status: string | null; file_path: string | null; effective_date: string | null; expiry_date: string | null;
  study_country_id: string | null; study_site_id: string | null;
};
export type PlaceholderRow = {
  id: string; artifact_num: string; level: string; study_country_id: string | null; study_site_id: string | null;
  status: string; document_id: string | null; created_at: string;
};
export type StoryInput = {
  study: { id: string; study_id: string };
  steps: StepRow[];
  stepArtifacts: StepArtifactRow[];
  /** taxonomy unique id → artifact number in the study's taxonomy version */
  artifactNums: Record<string, string>;
  enabledArtifacts: Set<string>;
  countries: { id: string; country_code: string; name: string }[];
  sites: { id: string; study_country_id: string; site_number: string; display_name: string; status: string }[];
  milestones: { id: string; row_version: number; scope_type: string; scope_id: string; milestone_type: string; planned_date: string | null }[];
  placeholders: PlaceholderRow[];
  documents: DocRow[];
};

// ---------- pure rules ----------
export const isoDay = (v: string | null | undefined): string | null => {
  const m = /^(\d{4}-\d{2}-\d{2})/.exec((v ?? "").trim());
  return m ? m[1] : null;
};
export const fmtDay = (d: string) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

export function docLabel(status: string | null, hasFile: boolean): DocLabel {
  if (status === "Approved" || status === "Archived") return "Final";
  if (!hasFile) return "No file";
  if (status === "Under Review") return "In QC";
  return "Draft";
}

export function toStoryDoc(d: DocRow): StoryDoc {
  const label = docLabel(d.status, !!d.file_path);
  return {
    id: d.id, ref: d.document_number ?? d.id.slice(0, 8).toUpperCase(),
    title: (d.custom_file_name ?? "").trim() || d.file_name || d.artifact_name || "Untitled document",
    label, final: label === "Final", effective_date: isoDay(d.effective_date), expiry_date: isoDay(d.expiry_date),
  };
}

/** D124: status from the documents and the expected date. */
export function eventStatus(reqs: StoryRequirement[], expected: string | null, today: string): { status: EventStatus; completed_on: string | null } {
  const counted = reqs.filter((r) => r.required && r.enabled);
  if (!counted.length) return { status: "Not used", completed_on: null };
  if (counted.every((r) => r.document?.final)) {
    const dates = counted.map((r) => r.document!.effective_date).filter((d): d is string => !!d).sort();
    return { status: "Completed", completed_on: dates.length ? dates[dates.length - 1] : null };
  }
  if (expected && expected < today) return { status: "Delayed", completed_on: null };
  if (reqs.some((r) => r.document)) return { status: "In Progress", completed_on: null };
  return { status: "Expected", completed_on: null };
}

export function eventIssues(e: Pick<StoryEvent, "status" | "label" | "expected_date" | "requirements">, today: string): string[] {
  if (e.status !== "Delayed" && e.status !== "In Progress") return [];
  const out: string[] = [];
  if (e.status === "Delayed" && e.expected_date) {
    const late = daysBetween(e.expected_date, today);
    out.push(`Expected ${fmtDay(e.expected_date)}, ${late} day${late === 1 ? "" : "s"} ago.`);
  }
  for (const r of e.requirements.filter((x) => x.required && x.enabled)) {
    if (!r.document) out.push(r.suggestions.length ? `${r.name} found in the TMF. Confirm the link to complete ${e.label}.` : `${r.name} not yet linked.`);
    else if (!r.document.final) out.push(`${r.name} is linked but still ${r.document.label}. ${e.label} completes when it is Final.`);
  }
  return out;
}

/**
 * D127: order and expiry checks between an event and the events it depends on. `sequence` holds real conflicts
 * between dated documents; `prerequisites` notes events that started before a prerequisite had its documents.
 */
export function sequenceChecks(e: StoryEvent, deps: StoryEvent[]): { sequence: string[]; prerequisites: string[]; undated: number } {
  const linked = e.requirements.map((r) => r.document).filter((d): d is StoryDoc => !!d && d.label !== "Restricted");
  const undated = linked.filter((d) => !d.effective_date).length;
  const dated = linked.filter((d) => d.effective_date).sort((a, b) => a.effective_date!.localeCompare(b.effective_date!));
  if (!dated.length) return { sequence: [], prerequisites: [], undated };
  const start = dated[0];
  const out: string[] = [];
  const prerequisites: string[] = [];
  for (const dep of deps) {
    if (dep.status === "Not used") continue;
    const depDocs = dep.requirements.filter((r) => r.required && r.enabled).map((r) => r.document);
    if (depDocs.some((d) => !d || !d.final)) {
      prerequisites.push(`${e.label} has started (${fmtDay(start.effective_date!)}) but ${dep.label} has no Final document yet.`);
      continue;
    }
    for (const d of depDocs as StoryDoc[]) {
      if (d.effective_date && d.effective_date > start.effective_date!) {
        out.push(`${start.title} (${fmtDay(start.effective_date!)}) is dated before ${d.title} (${fmtDay(d.effective_date)}) for ${dep.label}.`);
      }
      if (d.expiry_date && d.expiry_date < start.effective_date!) {
        out.push(`${d.title} for ${dep.label} expired on ${fmtDay(d.expiry_date)}, before ${e.label} (${fmtDay(start.effective_date!)}).`);
      }
    }
  }
  return { sequence: out, prerequisites, undated };
}

/** Builds the story from what the loader read. Pure, so it is unit-tested directly. */
export function buildStory(input: StoryInput, today: string): Story {
  const steps = [...input.steps].sort((a, b) => a.sort_order - b.sort_order);
  const docs = new Map(input.documents.map((d) => [d.id, d]));
  const claimed = new Set(input.placeholders.filter((p) => p.status === "fulfilled" && p.document_id).map((p) => p.document_id!));
  const milestoneFor = (type: string, level: string, scopeId: string) =>
    input.milestones.find((m) => m.milestone_type === type && m.scope_type === level && m.scope_id === scopeId) ?? null;

  const makeEvent = (st: StepRow, countryId: string, siteId: string | null): StoryEvent => {
    const scopeId = siteId ?? countryId;
    const atScope = (x: { study_country_id: string | null; study_site_id: string | null }) =>
      st.level === "site" ? x.study_site_id === siteId : x.study_site_id === null && x.study_country_id === countryId;
    const reqs: StoryRequirement[] = input.stepArtifacts
      .filter((a) => a.step_code === st.code).sort((a, b) => a.sort_order - b.sort_order)
      .map((a) => {
        const num = input.artifactNums[a.artifact_uid] ?? null;
        const enabled = !!num && input.enabledArtifacts.has(num);
        const ph = input.placeholders
          .filter((p) => p.artifact_num === num && p.level === st.level && p.status !== "cancelled" && atScope(p))
          .sort((x, y) => Number(y.status === "fulfilled") - Number(x.status === "fulfilled") || x.created_at.localeCompare(y.created_at))[0];
        let document: StoryDoc | null = null;
        if (ph?.status === "fulfilled" && ph.document_id) {
          const d = docs.get(ph.document_id);
          document = d ? toStoryDoc(d)
            : { id: ph.document_id, ref: "-", title: "A document you cannot open", label: "Restricted", final: false, effective_date: null, expiry_date: null };
        }
        const suggestions = document || !num ? [] : input.documents
          .filter((d) => d.artifact_num === num && atScope(d) && !claimed.has(d.id)).map(toStoryDoc);
        return { uid: a.artifact_uid, artifact_num: num, name: a.label, required: a.is_required, enabled, placeholder_id: ph?.id ?? null, document, suggestions };
      });
    const m = milestoneFor(st.milestone_type, st.level, scopeId);
    const expected = m?.planned_date ?? null;
    const { status, completed_on } = eventStatus(reqs, expected, today);
    const e: StoryEvent = {
      key: `${st.code}|${scopeId}`, step: st.code, label: st.label, level: st.level, study_country_id: countryId, study_site_id: siteId,
      milestone: m ? { id: m.id, row_version: m.row_version } : null, milestone_type: st.milestone_type,
      expected_date: expected, status, completed_on, requirements: reqs, issues: [], sequence: [], undated: 0,
    };
    e.issues = eventIssues(e, today);
    return e;
  };

  const countries: StoryCountry[] = input.countries.map((c) => {
    const regulatory = steps.filter((s) => s.level === "country").map((s) => makeEvent(s, c.id, null));
    const sites = input.sites.filter((s) => s.study_country_id === c.id).sort((a, b) => a.site_number.localeCompare(b.site_number, undefined, { numeric: true }))
      .map((s) => {
        const own = new Map(steps.filter((st) => st.level === "site").map((st) => [st.code, makeEvent(st, c.id, s.id)]));
        const all = new Map<string, StoryEvent>([...regulatory.map((e) => [e.step, e] as const), ...own]);
        for (const e of own.values()) {
          const deps = (steps.find((st) => st.code === e.step)?.depends_on ?? []).map((d) => all.get(d)).filter((x): x is StoryEvent => !!x);
          const { sequence, prerequisites, undated } = sequenceChecks(e, deps);
          Object.assign(e, { sequence, undated, issues: [...e.issues, ...prerequisites] });
        }
        return { id: s.id, site_number: s.site_number, name: s.display_name, status: s.status, events: steps.map((st) => all.get(st.code)!).filter(Boolean) };
      });
    return { id: c.id, country_code: c.country_code, name: c.name, regulatory, sites };
  }).filter((c) => c.sites.length || c.regulatory.length);

  const unique = countries.flatMap((c) => [...c.regulatory, ...c.sites.flatMap((s) => s.events.filter((e) => e.level === "site"))]);
  return {
    study: input.study, today,
    steps: steps.map((s) => ({ code: s.code, label: s.label, level: s.level, depends_on: s.depends_on })),
    countries,
    totals: {
      events: unique.filter((e) => e.status !== "Not used").length,
      completed: unique.filter((e) => e.status === "Completed").length,
      attention: unique.filter((e) => e.issues.length || e.sequence.length).length,
      sequence: unique.reduce((n, e) => n + e.sequence.length, 0),
    },
  };
}

// ---------- loader ----------
export async function loadStory(db: SupabaseClient, study: StudyRef, today = new Date().toISOString().slice(0, 10)): Promise<Story> {
  const [st, steps, arts] = await Promise.all([
    db.from("studies").select("taxonomy_version_id").eq("id", study.id).maybeSingle(),
    db.from("story_steps").select("code, label, level, milestone_type, sort_order, depends_on").eq("is_active", true),
    db.from("story_step_artifacts").select("step_code, artifact_uid, label, is_required, sort_order"),
  ]);
  for (const r of [st, steps, arts]) if (r.error) throw dbError(r.error);
  const stepArtifacts = (arts.data ?? []) as StepArtifactRow[];
  const uids = [...new Set(stepArtifacts.map((a) => a.artifact_uid))];

  const tax = await db.from("taxonomy_artifacts").select("unique_id, artifact_num").eq("version_id", st.data?.taxonomy_version_id ?? "").in("unique_id", uids);
  if (tax.error) throw dbError(tax.error);
  const artifactNums = Object.fromEntries((tax.data ?? []).map((t) => [t.unique_id as string, t.artifact_num as string]));
  const nums = Object.values(artifactNums);
  const stepRows = (steps.data ?? []) as StepRow[];

  const [config, countries, sites, milestones, placeholders, documents, scope] = await Promise.all([
    db.from("tmf_config").select("artifact_num").eq("study_id", study.study_id).eq("type", "artifact").eq("is_enabled", true).in("artifact_num", nums.length ? nums : ["-"]),
    db.from("study_country_summary").select("study_country_id, country_code, country_name").eq("study_id", study.id).order("country_name"),
    db.from("study_sites").select("id, study_country_id, site_number, display_name, status").eq("study_id", study.id),
    db.from("milestones").select("id, row_version, scope_type, scope_id, milestone_type, planned_date").eq("study_id", study.id)
      .in("milestone_type", stepRows.map((s) => s.milestone_type)),
    db.from("placeholders").select("id, artifact_num, level, study_country_id, study_site_id, status, document_id, created_at")
      .eq("study_id", study.id).neq("status", "cancelled").in("artifact_num", nums.length ? nums : ["-"]),
    db.from("documents").select("id, document_number, custom_file_name, file_name, artifact_name, artifact_num, status, file_path, effective_date, expiry_date, study_country_id, study_site_id")
      .eq("org_id", study.org_id).eq("study_id", study.study_id).in("artifact_num", nums.length ? nums : ["-"])
      .is("deleted_at", null).is("archived_at", null).neq("status", "Archived"),
    db.rpc("study_site_scope", { p_org: study.org_id, p_study: study.study_id }),
  ]);
  for (const r of [config, countries, sites, milestones, placeholders, documents]) if (r.error) throw dbError(r.error);

  // Part 25: a user restricted to some sites sees only those sites (and their countries).
  const allowed = scope.error ? null : (scope.data as string[] | null);
  const siteRows = ((sites.data ?? []) as StoryInput["sites"]).filter((s) => !allowed || allowed.includes(s.id));
  const countryRows = ((countries.data ?? []) as { study_country_id: string; country_code: string; country_name: string | null }[])
    .filter((c) => !allowed || siteRows.some((s) => s.study_country_id === c.study_country_id))
    .map((c) => ({ id: c.study_country_id, country_code: c.country_code, name: c.country_name ?? c.country_code }));

  return buildStory({
    study: { id: study.id, study_id: study.study_id },
    steps: stepRows, stepArtifacts, artifactNums,
    enabledArtifacts: new Set((config.data ?? []).map((c) => c.artifact_num as string)),
    countries: countryRows, sites: siteRows,
    milestones: (milestones.data ?? []) as StoryInput["milestones"],
    placeholders: (placeholders.data ?? []) as PlaceholderRow[],
    documents: (documents.data ?? []) as DocRow[],
  }, today);
}
