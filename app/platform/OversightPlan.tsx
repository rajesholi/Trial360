"use client";
// Oversight selection and sampling (OVS-02/03) and review tasks with queries (OVS-04), Part 28.
// The criteria form sits in "New activity"; the review list sits under each activity.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../../lib/api/client";

const C = { primary: "#F97316", primaryLight: "#FFF7ED", text: "#111827", textSec: "#374151", textTert: "#6B7280", border: "#E5E7EB", bg: "#FFFFFF", bgSec: "#F9FAFB", danger: "#991B1B", dangerBg: "#FEF2F2", ok: "#065F46", okBg: "#ECFDF5", warn: "#92400E", warnBg: "#FEF3C7" };
const btn: React.CSSProperties = { fontSize: "12px", padding: "6px 12px", borderRadius: "7px", border: `0.5px solid ${C.border}`, background: C.bg, color: C.textSec, cursor: "pointer" };
const primary: React.CSSProperties = { ...btn, background: C.primary, color: "#fff", border: "none", fontWeight: 600 };
const input: React.CSSProperties = { fontSize: "12px", padding: "7px 9px", border: `0.5px solid ${C.border}`, borderRadius: "7px", width: "100%", boxSizing: "border-box" };
const label: React.CSSProperties = { fontSize: "11px", fontWeight: 600, color: C.textSec, display: "flex", flexDirection: "column", gap: "4px" };
const chip = (on: boolean): React.CSSProperties => ({ ...btn, padding: "3px 9px", fontSize: "11px", background: on ? C.primaryLight : C.bg, color: on ? C.primary : C.textSec, fontWeight: on ? 600 : 400 });

export type Criteria = { zones: string[]; artifacts: string[]; levels: string[]; countries: string[]; sites: string[]; statuses: string[] };
export type Plan = { rationale_type: "" | "planned" | "ad_hoc"; description: string; review_days: string; sample_percent: string; criteria: Criteria };
export const EMPTY_PLAN: Plan = { rationale_type: "", description: "", review_days: "10", sample_percent: "100",
  criteria: { zones: [], artifacts: [], levels: [], countries: [], sites: [], statuses: ["Approved"] } };
export const planBody = (p: Plan) => ({
  rationale_type: p.rationale_type || null, description: p.description.trim() || null,
  review_days: Number(p.review_days), sample_percent: Number(p.sample_percent), criteria: p.criteria,
});
export const planValid = (p: Plan) => {
  const d = Number(p.review_days), s = Number(p.sample_percent);
  return Number.isInteger(d) && d >= 1 && d <= 365 && Number.isInteger(s) && s >= 1 && s <= 100 && p.criteria.statuses.length > 0;
};

const ZONES = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "10", "11"];
const STATUSES: [string, string][] = [["Approved", "Final"], ["Under Review", "Under review"], ["Draft", "Draft"], ["Rejected", "Rejected"]];
const LEVELS: [string, string][] = [["study", "Study"], ["country", "Country"], ["site", "Site"]];
type Country = { id: string; country_code: string; sites: { id: string; site_number: string; display_name: string }[] };

const toggle = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

// Selection criteria, review duration and sample size, with "Check targeted artifacts" (OVS-02/03).
export function PlanFields({ studyId, plan, onChange }: { studyId: string; plan: Plan; onChange: (p: Plan) => void }) {
  const [countries, setCountries] = useState<Country[]>([]);
  const [artifacts, setArtifacts] = useState(plan.criteria.artifacts.join(", "));
  const [preview, setPreview] = useState<{ matching: number; sample: number } | null>(null);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    apiFetch<{ countries: Country[] }>(`/studies/${studyId}/hierarchy`).then((h) => setCountries(h.countries)).catch(() => setCountries([]));
  }, [studyId]);
  const set = (c: Partial<Criteria>) => { setPreview(null); onChange({ ...plan, criteria: { ...plan.criteria, ...c } }); };

  async function check() {
    setChecking(true); setError("");
    try {
      setPreview(await apiFetch<{ matching: number; sample: number }>(`/studies/${studyId}/oversight/preview`, {
        method: "POST", body: JSON.stringify({ criteria: plan.criteria, sample_percent: Number(plan.sample_percent) }),
      }));
    } catch (e) { setError((e as Error).message); }
    setChecking(false);
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "8px", borderTop: `0.5px solid ${C.border}`, paddingTop: "8px" }}>
      <div style={{ fontSize: "12px", fontWeight: 700, color: C.text }}>Selection and sample</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "8px" }}>
        <label style={label}>Rationale type<select aria-label="Rationale type" value={plan.rationale_type} onChange={(e) => onChange({ ...plan, rationale_type: e.target.value as Plan["rationale_type"] })} style={input}>
          <option value="">Not set</option><option value="planned">Planned</option><option value="ad_hoc">Ad hoc</option>
        </select></label>
        <label style={label}>Review duration (days)<input aria-label="Review duration (days)" type="number" min={1} max={365} value={plan.review_days} onChange={(e) => onChange({ ...plan, review_days: e.target.value })} style={input} /></label>
        <label style={label}>Sample (% of matching)<input aria-label="Sample percentage" type="number" min={1} max={100} value={plan.sample_percent} onChange={(e) => { setPreview(null); onChange({ ...plan, sample_percent: e.target.value }); }} style={input} /></label>
      </div>
      <label style={label}>Description<textarea aria-label="Oversight description" value={plan.description} maxLength={4000} onChange={(e) => onChange({ ...plan, description: e.target.value })} rows={2} style={{ ...input, resize: "vertical" }} /></label>
      <div style={{ fontSize: "11px", fontWeight: 600, color: C.textSec }}>Zones (none selected = all)</div>
      <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
        {ZONES.map((z) => <button type="button" key={z} aria-pressed={plan.criteria.zones.includes(z)} onClick={() => set({ zones: toggle(plan.criteria.zones, z) })} style={chip(plan.criteria.zones.includes(z))}>Zone {z}</button>)}
      </div>
      <label style={label}>Artifacts (numbers, comma-separated; empty = all)
        <input aria-label="Artifact numbers" value={artifacts} placeholder="e.g. 05.02.01, 05.03.04" onChange={(e) => {
          setArtifacts(e.target.value);
          set({ artifacts: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) });
        }} style={input} />
      </label>
      <div style={{ display: "flex", gap: "16px", flexWrap: "wrap" }}>
        <div>
          <div style={{ fontSize: "11px", fontWeight: 600, color: C.textSec, marginBottom: "4px" }}>Levels</div>
          <div style={{ display: "flex", gap: "4px" }}>{LEVELS.map(([k, l]) => <button type="button" key={k} aria-pressed={plan.criteria.levels.includes(k)} onClick={() => set({ levels: toggle(plan.criteria.levels, k) })} style={chip(plan.criteria.levels.includes(k))}>{l}</button>)}</div>
        </div>
        <div>
          <div style={{ fontSize: "11px", fontWeight: 600, color: C.textSec, marginBottom: "4px" }}>Statuses *</div>
          <div style={{ display: "flex", gap: "4px" }}>{STATUSES.map(([k, l]) => <button type="button" key={k} aria-pressed={plan.criteria.statuses.includes(k)} onClick={() => set({ statuses: toggle(plan.criteria.statuses, k) })} style={chip(plan.criteria.statuses.includes(k))}>{l}</button>)}</div>
        </div>
      </div>
      {countries.length > 0 && (
        <div>
          <div style={{ fontSize: "11px", fontWeight: 600, color: C.textSec, marginBottom: "4px" }}>Countries and sites (none selected = all)</div>
          <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
            {countries.map((c) => (
              <span key={c.id} style={{ display: "inline-flex", gap: "4px", flexWrap: "wrap" }}>
                <button type="button" aria-pressed={plan.criteria.countries.includes(c.id)} onClick={() => set({ countries: toggle(plan.criteria.countries, c.id) })} style={chip(plan.criteria.countries.includes(c.id))}>{c.country_code}</button>
                {c.sites.map((s) => <button type="button" key={s.id} aria-pressed={plan.criteria.sites.includes(s.id)} onClick={() => set({ sites: toggle(plan.criteria.sites, s.id) })} style={chip(plan.criteria.sites.includes(s.id))}>Site {s.site_number}</button>)}
              </span>
            ))}
          </div>
        </div>
      )}
      <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
        <button type="button" onClick={check} disabled={checking || !planValid(plan)} style={{ ...btn, opacity: checking || !planValid(plan) ? 0.6 : 1 }}><i className="ti ti-target" /> Check targeted artifacts</button>
        {preview && <span role="status" style={{ fontSize: "12px", color: preview.matching ? C.text : C.danger }}>
          {preview.matching
            ? `${preview.matching} document${preview.matching === 1 ? "" : "s"} match; the sample takes ${preview.sample}.`
            : "No documents match these criteria."}
        </span>}
        {error && <span role="alert" style={{ fontSize: "12px", color: C.danger }}>{error}</span>}
      </div>
    </div>
  );
}

type Review = { id: string; status: string; outcome: string | null; comment: string | null; due_at: string; overdue: boolean; mine: boolean; assignee_name: string;
  completed_by_name: string | null; completed_at: string | null; document: { id: string; number: string | null; artifact_num: string; title: string; status: string } | null };
type Query = { id: string; status: string; body: string; raised_by_name: string; raised_at: string; closed_by_name: string | null; close_note: string | null;
  document: { number: string | null; title: string } | null };

const fmt = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });

// Initiate, the review tasks and the queries of one activity (OVS-04).
export function ActivityReviews({ activity, canManage, isAssignee, onChanged }: {
  activity: { id: string; ref: string; status: string; initiated_at: string | null; reviews_total: number; reviews_open: number; queries_open: number };
  canManage: boolean; isAssignee: boolean; onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<{ reviews: Review[]; queries: Query[] } | null>(null);
  const [form, setForm] = useState<{ id: string; kind: "finding" | "close" } | null>(null);
  const [text, setText] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const live = activity.status === "open" || activity.status === "in_review";

  const load = useCallback(() => {
    apiFetch<{ reviews: Review[]; queries: Query[] }>(`/oversight/${activity.id}/reviews`).then(setData).catch((e) => setError((e as Error).message));
  }, [activity.id]);
  useEffect(() => { if (open) load(); }, [open, load]);

  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true); setError(""); setNotice("");
    try { await fn(); setForm(null); setText(""); setConfirming(false); setNotice(done); load(); onChanged(); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  const initiate = () => run(async () => {
    const r = await apiFetch<{ sampled: number }>(`/oversight/${activity.id}/initiate`, { method: "POST", body: "{}" });
    setOpen(true);
    return r;
  }, "Oversight initiated: review tasks created.");
  const review = (id: string, outcome: "no_issue" | "finding", comment: string) =>
    run(() => apiFetch(`/oversight-reviews/${id}/complete`, { method: "POST", body: JSON.stringify({ outcome, comment }) }), outcome === "finding" ? "Finding recorded; a query was raised." : "Review recorded.");
  const close = (id: string, note: string) =>
    run(() => apiFetch(`/oversight-queries/${id}/close`, { method: "POST", body: JSON.stringify({ note }) }), "Query closed.");

  return (
    <div style={{ marginTop: "8px" }}>
      <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
        {activity.initiated_at ? (
          <button onClick={() => setOpen(!open)} style={btn}><i className={`ti ti-chevron-${open ? "up" : "down"}`} /> Reviews {activity.reviews_total - activity.reviews_open}/{activity.reviews_total} done{activity.queries_open ? ` · ${activity.queries_open} open quer${activity.queries_open === 1 ? "y" : "ies"}` : ""}</button>
        ) : canManage && live && !confirming ? (
          <button onClick={() => setConfirming(true)} style={btn}><i className="ti ti-player-play" /> Initiate</button>
        ) : null}
        {notice && <span style={{ fontSize: "12px", color: C.ok }}>{notice}</span>}
        {error && <span role="alert" style={{ fontSize: "12px", color: C.danger }}>{error}</span>}
      </div>
      {confirming && (
        <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "6px", background: C.bgSec, borderRadius: "8px", padding: "8px" }}>
          <div style={{ fontSize: "11px", color: C.textTert }}>What happens next: the sample is drawn at random from the matching documents and each sampled document becomes a review task, shared among the assignees in turn and due after the review duration. The selection can no longer change. This is audited.</div>
          <div style={{ display: "flex", gap: "6px" }}>
            <button disabled={busy} onClick={initiate} style={{ ...primary, opacity: busy ? 0.6 : 1 }}>Initiate {activity.ref}</button>
            <button onClick={() => setConfirming(false)} style={btn}>Back</button>
          </div>
        </div>
      )}
      {open && !data && <div style={{ fontSize: "12px", color: C.textTert, marginTop: "6px" }}>Loading reviews…</div>}
      {open && data && (
        <div style={{ marginTop: "6px", display: "flex", flexDirection: "column", gap: "4px" }}>
          {data.reviews.length === 0 && <div style={{ fontSize: "12px", color: C.textTert }}>No review tasks.</div>}
          {[...data.reviews].sort((a, b) => Number(b.mine && b.status === "open") - Number(a.mine && a.status === "open")).map((r) => (
            <div key={r.id} style={{ borderTop: `0.5px solid ${C.bgSec}`, padding: "6px 0" }}>
              <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", fontSize: "12px" }}>
                <span style={{ fontFamily: "monospace", fontSize: "11px", color: C.textTert }}>{r.document?.number ?? r.document?.artifact_num ?? "-"}</span>
                <span style={{ flex: 1, color: C.text }}>{r.document?.title ?? "Document not visible to you"}</span>
                <span style={{ fontSize: "11px", color: C.textTert }}>{r.assignee_name} · due {fmt(r.due_at)}</span>
                {r.overdue && <span style={{ fontSize: "10px", padding: "2px 8px", borderRadius: "10px", background: C.dangerBg, color: C.danger }}>Overdue</span>}
                {r.status === "done"
                  ? <span style={{ fontSize: "10px", padding: "2px 8px", borderRadius: "10px", background: r.outcome === "finding" ? C.warnBg : C.okBg, color: r.outcome === "finding" ? C.warn : C.ok, fontWeight: 600 }}>{r.outcome === "finding" ? "Finding" : "No issue"}</span>
                  : live && (r.mine || canManage) && form?.id !== r.id && (
                    <span style={{ display: "flex", gap: "4px" }}>
                      <button disabled={busy} onClick={() => review(r.id, "no_issue", "")} style={btn} aria-label={`No issue for ${r.document?.title ?? r.id}`}>No issue</button>
                      <button disabled={busy} onClick={() => { setForm({ id: r.id, kind: "finding" }); setText(""); }} style={btn} aria-label={`Finding for ${r.document?.title ?? r.id}`}>Finding</button>
                    </span>
                  )}
              </div>
              {r.comment && <div style={{ fontSize: "11px", color: C.textSec, marginTop: "2px" }}>{r.comment}{r.completed_by_name ? ` (${r.completed_by_name})` : ""}</div>}
              {form?.id === r.id && (
                <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "6px", background: C.bgSec, borderRadius: "8px", padding: "8px" }}>
                  <label style={label}>Describe the finding *<textarea aria-label="Describe the finding" value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} rows={2} style={{ ...input, resize: "vertical" }} /></label>
                  <div style={{ fontSize: "11px", color: C.textTert }}>What happens next: the review is recorded as a finding and a query is raised on this document. The activity cannot be completed until the query is closed.</div>
                  <div style={{ display: "flex", gap: "6px" }}>
                    <button disabled={busy || text.trim().length < 3} onClick={() => review(r.id, "finding", text.trim())} style={{ ...primary, opacity: busy || text.trim().length < 3 ? 0.6 : 1 }}>Record finding</button>
                    <button onClick={() => setForm(null)} style={btn}>Back</button>
                  </div>
                </div>
              )}
            </div>
          ))}
          {data.queries.length > 0 && <div style={{ fontSize: "12px", fontWeight: 700, color: C.text, marginTop: "6px" }}>Queries</div>}
          {data.queries.map((q) => (
            <div key={q.id} style={{ borderTop: `0.5px solid ${C.bgSec}`, padding: "6px 0", fontSize: "12px" }}>
              <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                <span style={{ flex: 1, color: C.text }}><strong>{q.document?.number ?? ""}</strong> {q.body}</span>
                <span style={{ fontSize: "11px", color: C.textTert }}>{q.raised_by_name} · {fmt(q.raised_at)}</span>
                <span style={{ fontSize: "10px", padding: "2px 8px", borderRadius: "10px", background: q.status === "open" ? C.warnBg : C.okBg, color: q.status === "open" ? C.warn : C.ok, fontWeight: 600 }}>{q.status === "open" ? "Open" : "Closed"}</span>
                {q.status === "open" && live && (canManage || isAssignee) && form?.id !== q.id && <button onClick={() => { setForm({ id: q.id, kind: "close" }); setText(""); }} style={btn}>Close query</button>}
              </div>
              {q.close_note && <div style={{ fontSize: "11px", color: C.textSec }}>Resolved: {q.close_note} ({q.closed_by_name})</div>}
              {form?.id === q.id && (
                <div style={{ display: "flex", flexDirection: "column", gap: "6px", marginTop: "6px", background: C.bgSec, borderRadius: "8px", padding: "8px" }}>
                  <label style={label}>How was it resolved? *<input aria-label="How the query was resolved" value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} style={input} /></label>
                  <div style={{ fontSize: "11px", color: C.textTert }}>What happens next: the query is closed with your note; this is audited.</div>
                  <div style={{ display: "flex", gap: "6px" }}>
                    <button disabled={busy || text.trim().length < 3} onClick={() => close(q.id, text.trim())} style={{ ...primary, opacity: busy || text.trim().length < 3 ? 0.6 : 1 }}>Close query</button>
                    <button onClick={() => setForm(null)} style={btn}>Back</button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// One line describing an activity's selection (shown in the list).
export function criteriaSummary(c: Criteria | null | undefined, percent: number, days: number): string {
  if (!c) return "";
  const st = (c.statuses ?? []).map((s) => (s === "Approved" ? "Final" : s)).join("/");
  const parts = [
    c.zones?.length ? `zones ${c.zones.join(", ")}` : "all zones",
    c.artifacts?.length ? `${c.artifacts.length} artifact${c.artifacts.length === 1 ? "" : "s"}` : null,
    c.levels?.length ? c.levels.join("/") + " level" : null,
    c.countries?.length ? `${c.countries.length} countr${c.countries.length === 1 ? "y" : "ies"}` : null,
    c.sites?.length ? `${c.sites.length} site${c.sites.length === 1 ? "" : "s"}` : null,
    st || null,
  ].filter(Boolean);
  return `Selection: ${parts.join(" · ")} · sample ${percent}% · ${days} day review`;
}
