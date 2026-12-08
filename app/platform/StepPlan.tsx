"use client";
// Step plan of one document (WFL-03, Part 28): the File Plan steps it will follow when submitted, which the
// indexer may adjust (role and days) for this document only. null = follow the File Plan.
import { useEffect, useState } from "react";
import { apiFetch } from "../../lib/api/client";

const C = { primary: "#F97316", text: "#111827", textSec: "#374151", textTert: "#6B7280", border: "#E5E7EB", bg: "#FFFFFF", bgSec: "#F9FAFB" };
const input: React.CSSProperties = { fontSize: "12px", padding: "5px 7px", border: `0.5px solid ${C.border}`, borderRadius: "6px", boxSizing: "border-box" };
const btn: React.CSSProperties = { fontSize: "11px", padding: "4px 10px", borderRadius: "6px", border: `0.5px solid ${C.border}`, background: C.bg, color: C.textSec, cursor: "pointer" };

export type PlannedStep = { step_type: "collaboration" | "inbound_qc" | "post_approval_qc"; assignee_role: string | null; duration_days: number };
type Config = { file_plan: (PlannedStep & { artifact_num: string | null; position: number })[]; approver_roles: string[]; contributor_roles: string[] };
const LABEL: Record<string, string> = { collaboration: "Collaboration", inbound_qc: "Inbound QC", post_approval_qc: "Post-Approval QC" };

let configPromise: Promise<Config> | null = null;
const loadConfig = () => (configPromise ??= apiFetch<Config>("/qc-config").catch((e) => { configPromise = null; throw e; }));

/** The File Plan steps for an artifact: its own plan, else the default plan, else one Inbound QC step of 5 days. */
export function filePlanFor(config: Config, artifact: string | null): PlannedStep[] {
  const pick = (a: string | null) => config.file_plan.filter((s) => s.artifact_num === a).sort((x, y) => x.position - y.position);
  const own = artifact ? pick(artifact) : [];
  const steps = own.length ? own : pick(null);
  return steps.length
    ? steps.map((s) => ({ step_type: s.step_type, assignee_role: s.assignee_role, duration_days: s.duration_days }))
    : [{ step_type: "inbound_qc", assignee_role: null, duration_days: 5 }];
}

export default function StepPlan({ artifact, value, onChange, disabled }: {
  artifact: string | null; value: PlannedStep[] | null; onChange: (v: PlannedStep[] | null) => void; disabled: boolean;
}) {
  const [config, setConfig] = useState<Config | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { loadConfig().then(setConfig).catch((e) => setError((e as Error).message)); }, []);
  if (error) return <div style={{ fontSize: "11px", color: C.textTert }}>Step plan unavailable: {error}</div>;
  if (!config) return <div style={{ fontSize: "11px", color: C.textTert }}>Loading the step plan…</div>;
  if (!artifact) return <div style={{ fontSize: "11px", color: C.textTert }}>Choose the artifact to see the steps this document will follow.</div>;

  const plan = value ?? filePlanFor(config, artifact);
  const own = value !== null;
  const set = (i: number, patch: Partial<PlannedStep>) => onChange(plan.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  return (
    <div aria-label="Step plan" style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
      <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
        <span style={{ fontSize: "11px", color: C.textSec, flex: 1 }}>Steps after submission{own ? " (adjusted for this document)" : " (from the File Plan)"}</span>
        {!disabled && (own
          ? <button type="button" onClick={() => onChange(null)} style={btn}>Use the File Plan</button>
          : <button type="button" onClick={() => onChange(plan)} style={btn}>Adjust for this document</button>)}
      </div>
      {plan.map((s, i) => {
        const roles = s.step_type === "collaboration" ? config.contributor_roles : config.approver_roles;
        return (
          <div key={i} style={{ display: "flex", gap: "8px", alignItems: "center", fontSize: "12px", color: C.text, background: C.bgSec, borderRadius: "6px", padding: "4px 8px" }}>
            <span style={{ width: "18px", color: C.textTert }}>{i + 1}.</span>
            <span style={{ width: "130px", fontWeight: 600 }}>{LABEL[s.step_type] ?? s.step_type}</span>
            {own && !disabled ? (
              <>
                <select aria-label={`Role for step ${i + 1}`} value={s.assignee_role ?? ""} onChange={(e) => set(i, { assignee_role: e.target.value || null })} style={input}>
                  <option value="">Anyone who can do this step</option>
                  {roles.map((r) => <option key={r} value={r}>{r}</option>)}
                </select>
                <input aria-label={`Days for step ${i + 1}`} type="number" min={1} max={365} value={s.duration_days}
                  onChange={(e) => set(i, { duration_days: Math.max(1, Math.min(365, Math.round(Number(e.target.value) || 1))) })} style={{ ...input, width: "70px" }} />
                <span style={{ color: C.textTert }}>days</span>
              </>
            ) : (
              <span style={{ color: C.textSec }}>{s.assignee_role ?? "Anyone who can do this step"} · {s.duration_days} day{s.duration_days === 1 ? "" : "s"}</span>
            )}
          </div>
        );
      })}
      {own && <div style={{ fontSize: "10px", color: C.textTert }}>Saved with the intake item and used when the document is submitted. Later File Plan changes do not apply to it until someone chooses Sync with File Plan.</div>}
    </div>
  );
}
