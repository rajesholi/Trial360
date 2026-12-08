"use client";
// Inspection simulation (Part 42c). Each run is stored permanently with its inputs, model and verdicts; the score is
// counted from the verdicts — (Pass + ½ Partial) ÷ questions judged — never the model's own number. A Pass or Partial
// that cites no Final record is changed to Fail by rule. Preparation only: not an inspection outcome.
import { useCallback, useEffect, useState } from "react";
import { apiFetch, authHeaders } from "../../lib/api/client";
import { C, DISPLAY, MONO, Badge, Dialog, Empty, ErrorLine, Spinner, btn, card, fmtDate, inputStyle, label } from "./ui";
import type { Study } from "./TrinityChat";

type Counts = { pass: number; partial: number; fail: number; unable: number; total: number; critical_fail: number };
type RunRow = { id: string; created_at: string; score: number | null; counts: Counts; prompt_version: string };
type Result = { question_id: string; question_text: string; category: string; severity: string; verdict: string; finding: string; evidence: string[]; regulatory_ref: string; recommendation: string; adjusted: string | null };
type Run = RunRow & { summary: string | null; results: Result[] };
type Question = { id: string; question_text: string; category: string; severity: string; is_default: boolean };

const VERDICT: Record<string, { color: string; bg: string; icon: string }> = {
  Pass: { color: C.greenDark, bg: C.greenLight, icon: "ti-circle-check" },
  Partial: { color: C.amberDark, bg: C.amberLight, icon: "ti-circle-half-2" },
  Fail: { color: C.redDark, bg: C.redLight, icon: "ti-circle-x" },
  "Unable to Verify": { color: C.textSec, bg: C.track, icon: "ti-help-circle" },
};
const SEV: Record<string, { color: string; bg: string }> = {
  Critical: { color: C.redDark, bg: C.redLight }, Major: { color: C.amberDark, bg: C.amberLight }, Minor: { color: C.textSec, bg: C.track },
};
const scoreColor = (s: number | null) => (s == null ? C.textMuted : s >= 80 ? C.green : s >= 60 ? C.amber : C.red);

export default function TrinityInspection({ study, canRun, onRun }: { study: Study; canRun: boolean; onRun: () => void }) {
  const [tab, setTab] = useState<"report" | "history" | "questions">("report");
  const [runs, setRuns] = useState<RunRow[] | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [questions, setQuestions] = useState<Question[] | null>(null);
  const [confirmRun, setConfirmRun] = useState(false);
  const [running, setRunning] = useState(false);
  const [verdictFilter, setVerdictFilter] = useState("all");
  const [sevFilter, setSevFilter] = useState("all");
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState({ question_text: "", category: "General", severity: "Major" });
  const [editing, setEditing] = useState<Question | null>(null);
  const [retiring, setRetiring] = useState<Question | null>(null);
  const base = `/studies/${study.id}/trinity/inspection-runs`;

  const openRun = useCallback(async (id: string) => {
    try { setRun(await apiFetch<Run>(`${base}/${id}`)); setTab("report"); } catch (e) { setError((e as Error).message); }
  }, [base]);
  const load = useCallback(async () => {
    setError("");
    try {
      const [r, q] = await Promise.all([apiFetch<{ data: RunRow[] }>(base), apiFetch<{ data: Question[] }>("/trinity/inspection-questions")]);
      setRuns(r.data); setQuestions(q.data);
      if (r.data[0]) await openRun(r.data[0].id); else setRun(null);
    } catch (e) { setError((e as Error).message); setRuns([]); setQuestions([]); }
  }, [base, openRun]);
  useEffect(() => { setRuns(null); setRun(null); load(); }, [load]);

  async function download(r: RunRow) {
    setError("");
    try {
      const res = await fetch(`/api/v1${base}/${r.id}/export`, { headers: await authHeaders() });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error?.message ?? "Download failed");
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url; a.download = `${study.study_id}-trinity-inspection-${r.created_at.slice(0, 10)}.xlsx`; a.click();
      URL.revokeObjectURL(url);
    } catch (e) { setError((e as Error).message); }
  }

  const results = (run?.results ?? []).filter((r) => (verdictFilter === "all" || r.verdict === verdictFilter) && (sevFilter === "all" || r.severity === sevFilter));
  const tabBtn = (id: typeof tab, text: string, count?: number) => (
    <button onClick={() => setTab(id)} style={{ ...btn(), border: "none", borderBottom: `2px solid ${tab === id ? C.orange : "transparent"}`, borderRadius: 0, color: tab === id ? C.orangeDark : C.textSec, background: "transparent" }}>
      {text}{count != null && <span style={{ color: C.textFaint, fontWeight: 400 }}>{count}</span>}
    </button>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
      <div style={card({ display: "flex", alignItems: "center", gap: "14px", flexWrap: "wrap" })}>
        <div style={{ flex: 1, minWidth: "260px" }}>
          <div style={{ fontFamily: DISPLAY, fontSize: "15px", fontWeight: 600, color: C.text }}>Inspection simulation</div>
          <div style={{ fontSize: "12px", color: C.textMuted, marginTop: "2px" }}>Trinity checks each question against this study&apos;s Final records, as a strict GCP inspector would. For preparation only, not an inspection outcome.</div>
        </div>
        {canRun
          ? <button onClick={() => setConfirmRun(true)} disabled={running || !questions?.length} style={btn("primary", { opacity: running || !questions?.length ? 0.6 : 1 })}>{running ? <Spinner size={12} /> : <i className="ti ti-player-play" />}{running ? "Running… (1–2 minutes)" : "Run simulation"}</button>
          : <span style={{ fontSize: "11px", color: C.textMuted, maxWidth: "260px" }}><i className="ti ti-lock" /> Running a simulation needs a quality role (System Administrator, Sponsor Admin, TMF Lead, Quality Assurance or Trial Administrator). You can read every report.</span>}
      </div>
      <ErrorLine text={error} />

      <div style={{ display: "flex", gap: "4px", borderBottom: `1px solid ${C.border}` }}>
        {tabBtn("report", "Latest report")}{tabBtn("history", "Run history ", runs?.length)}{tabBtn("questions", "Questions ", questions?.length)}
      </div>

      {tab === "report" && (runs === null ? <div style={{ fontSize: "12px", color: C.textMuted }}><Spinner /> Loading…</div> : !run ? (
        <div style={card()}><Empty icon="ti-clipboard-check" title="No simulation has been run yet" hint={canRun ? "Run one to see how the TMF would hold up to inspection questions." : "Ask a TMF Lead or Quality Assurance to run one."} /></div>
      ) : (
        <>
          <div style={{ background: C.navy, borderRadius: "14px", padding: "18px 22px", color: C.white, display: "flex", gap: "26px", alignItems: "center", flexWrap: "wrap" }}>
            <div>
              <div style={{ fontSize: "10px", letterSpacing: "0.08em", color: C.onNavyMuted, fontWeight: 700 }}>READINESS SCORE</div>
              <div style={{ fontFamily: DISPLAY, fontSize: "40px", fontWeight: 700, color: run.score == null ? C.onNavyMuted : scoreColor(run.score), lineHeight: 1.1 }}>{run.score == null ? "-" : run.score}<span style={{ fontSize: "16px", color: C.onNavyMuted }}>/100</span></div>
              <div style={{ fontSize: "10px", color: C.onNavyMuted }}>(Pass + ½ Partial) ÷ questions judged</div>
            </div>
            {(["pass", "partial", "fail", "unable"] as const).map((k) => (
              <div key={k}><div style={{ fontFamily: DISPLAY, fontSize: "22px", fontWeight: 600 }}>{run.counts[k]}</div><div style={{ fontSize: "11px", color: C.onNavyMuted }}>{{ pass: "Pass", partial: "Partial", fail: "Fail", unable: "Unable to verify" }[k]}</div></div>
            ))}
            <div><div style={{ fontFamily: DISPLAY, fontSize: "22px", fontWeight: 600, color: run.counts.critical_fail ? C.red : C.white }}>{run.counts.critical_fail}</div><div style={{ fontSize: "11px", color: C.onNavyMuted }}>Critical fails</div></div>
            <div style={{ marginLeft: "auto", textAlign: "right", fontSize: "11px", color: C.onNavyMuted }}>
              <div>{fmtDate(run.created_at)}</div><div style={{ fontFamily: MONO }}>{run.prompt_version}</div>
              <button onClick={() => download(run)} style={btn("ghost", { marginTop: "8px" })}><i className="ti ti-file-spreadsheet" />Download Excel</button>
            </div>
          </div>
          {run.summary && <div style={card({ fontSize: "13px", color: C.textSec, lineHeight: 1.6 })}><b style={{ color: C.text }}>Summary. </b>{run.summary}</div>}
          <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: "11px", color: C.textMuted }}>Show</span>
            <select value={verdictFilter} onChange={(e) => setVerdictFilter(e.target.value)} style={{ ...inputStyle, width: "auto" }}><option value="all">All verdicts</option>{Object.keys(VERDICT).map((v) => <option key={v}>{v}</option>)}</select>
            <select value={sevFilter} onChange={(e) => setSevFilter(e.target.value)} style={{ ...inputStyle, width: "auto" }}><option value="all">All severities</option>{Object.keys(SEV).map((v) => <option key={v}>{v}</option>)}</select>
            <span style={{ fontSize: "11px", color: C.textMuted }}>{results.length} of {run.results.length}</span>
          </div>
          {results.length === 0 ? <div style={card()}><Empty icon="ti-filter-off" title="Nothing matches these filters" hint="Choose All verdicts or All severities." /></div> : results.map((r) => {
            const v = VERDICT[r.verdict] ?? VERDICT["Unable to Verify"];
            return (
              <div key={r.question_id} style={card({ borderLeft: `3px solid ${v.color}` })}>
                <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", marginBottom: "6px" }}>
                  <Badge text={r.verdict} color={v.color} bg={v.bg} /><Badge text={r.severity} color={(SEV[r.severity] ?? SEV.Minor).color} bg={(SEV[r.severity] ?? SEV.Minor).bg} />
                  <span style={{ fontSize: "11px", color: C.textMuted }}>{r.category}</span>
                  {r.regulatory_ref && <span style={{ fontSize: "11px", color: C.textMuted, marginLeft: "auto" }}>{r.regulatory_ref}</span>}
                </div>
                <div style={{ fontSize: "13px", fontWeight: 600, color: C.text, marginBottom: "6px" }}>{r.question_text}</div>
                <div style={{ fontSize: "12px", color: C.textSec, lineHeight: 1.55 }}>{r.finding}</div>
                {r.evidence.length > 0 && <div style={{ fontSize: "11px", color: C.textMuted, marginTop: "5px" }}>Evidence: <span style={{ fontFamily: MONO }}>{r.evidence.join(", ")}</span></div>}
                {r.verdict !== "Pass" && r.recommendation && <div style={{ fontSize: "12px", color: C.textSec, marginTop: "6px" }}><b>Action:</b> {r.recommendation}</div>}
                {r.adjusted && <div style={{ fontSize: "11px", color: C.amberDark, marginTop: "6px" }}><i className="ti ti-gavel" /> {r.adjusted}</div>}
              </div>
            );
          })}
        </>
      ))}

      {tab === "history" && (
        <div style={card({ padding: 0 })}>
          {!runs?.length ? <Empty icon="ti-history" title="No runs yet" hint="Every run is kept here permanently." /> : runs.map((r) => (
            <div key={r.id} data-t3-hover="" style={{ display: "flex", alignItems: "center", gap: "14px", padding: "11px 18px", borderBottom: `1px solid ${C.track}`, border: "1px solid transparent" }}>
              <div style={{ fontFamily: DISPLAY, fontSize: "20px", fontWeight: 700, color: scoreColor(r.score), minWidth: "54px" }}>{r.score ?? "-"}</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: "12px", color: C.text }}>{fmtDate(r.created_at)}</div>
                <div style={{ fontSize: "11px", color: C.textMuted }}>{r.counts.pass} pass · {r.counts.partial} partial · {r.counts.fail} fail · {r.counts.unable} unable · {r.counts.critical_fail} critical fails · {r.prompt_version}</div>
              </div>
              <button onClick={() => openRun(r.id)} style={btn()}>Open</button>
              <button onClick={() => download(r)} style={btn()} aria-label="Download Excel"><i className="ti ti-file-spreadsheet" /></button>
            </div>
          ))}
        </div>
      )}

      {tab === "questions" && (
        <div style={card({ padding: 0 })}>
          <div style={{ padding: "12px 18px", borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", gap: "8px" }}>
            <span style={{ fontSize: "12px", color: C.textMuted, flex: 1 }}>Your organisation&apos;s question bank, used by every study. Changes apply to the next run; past runs keep the questions they used.</span>
            {canRun && <button onClick={() => setAdding(true)} style={btn("primary")}><i className="ti ti-plus" />Add question</button>}
          </div>
          {questions === null ? <div style={{ padding: "18px", fontSize: "12px", color: C.textMuted }}><Spinner /> Loading…</div>
            : questions.length === 0 ? <Empty icon="ti-list-check" title="No questions" hint="Add a question to run a simulation." />
            : questions.map((q, i) => (
              <div key={q.id} style={{ display: "flex", gap: "12px", alignItems: "flex-start", padding: "10px 18px", borderBottom: `1px solid ${C.track}` }}>
                <span style={{ fontSize: "11px", color: C.textFaint, minWidth: "22px", fontFamily: MONO }}>{i + 1}</span>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: "12px", color: C.text }}>{q.question_text}</div>
                  <div style={{ display: "flex", gap: "6px", marginTop: "4px" }}><Badge text={q.severity} color={(SEV[q.severity] ?? SEV.Minor).color} bg={(SEV[q.severity] ?? SEV.Minor).bg} /><span style={{ fontSize: "11px", color: C.textMuted }}>{q.category}{q.is_default ? " · default" : ""}</span></div>
                </div>
                {canRun && <>
                  <button onClick={() => setEditing({ ...q })} style={btn("ghost", { padding: "4px 8px" })} aria-label="Edit"><i className="ti ti-pencil" /></button>
                  <button onClick={() => setRetiring(q)} style={btn("ghost", { padding: "4px 8px" })} aria-label="Retire"><i className="ti ti-archive" /></button>
                </>}
              </div>
            ))}
        </div>
      )}

      {confirmRun && (
        <Dialog title="Run an inspection simulation?" confirm="Run simulation" onCancel={() => setConfirmRun(false)}
          body={`Trinity will check all ${questions?.length ?? 0} active questions against ${study.study_id}'s Final records.`}
          next="This makes one large AI call (it counts towards your organisation's monthly Trinity limit) and takes 1–2 minutes. The report is stored permanently, with the records it used, and recorded in the audit trail."
          onConfirm={async () => {
            setConfirmRun(false); setRunning(true); setError("");
            try { const r = await apiFetch<Run>(base, { method: "POST" }); setRun(r); setTab("report"); await load(); onRun(); }
            catch (e) { setError((e as Error).message); }
            setRunning(false);
          }} />
      )}
      {(adding || editing) && (
        <Dialog title={adding ? "Add an inspection question" : "Edit question"} confirm={adding ? "Add question" : "Save"} reasonLabel={editing ? "Reason for the change" : undefined}
          onCancel={() => { setAdding(false); setEditing(null); }}
          next={adding ? "The question is used from the next run, in every study of your organisation. Recorded in the audit trail." : "The new wording is used from the next run; past runs keep the old wording. Recorded in the audit trail."}
          body={(() => {
            const v = editing ?? draft;
            const set = (p: Partial<Question>) => (editing ? setEditing({ ...editing, ...p }) : setDraft({ ...draft, ...p }));
            return (
              <div>
                <label style={label}>Question</label>
                <textarea value={v.question_text} onChange={(e) => set({ question_text: e.target.value })} rows={3} maxLength={1000} style={{ ...inputStyle, resize: "vertical" }} />
                {v.question_text.trim().length > 0 && v.question_text.trim().length < 10 && <div style={{ fontSize: "11px", color: C.redDark }}>Write the question in at least 10 characters.</div>}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginTop: "10px" }}>
                  <div><label style={label}>Category</label><input value={v.category} onChange={(e) => set({ category: e.target.value })} maxLength={100} style={inputStyle} /></div>
                  <div><label style={label}>Severity</label><select value={v.severity} onChange={(e) => set({ severity: e.target.value })} style={inputStyle}>{Object.keys(SEV).map((s) => <option key={s}>{s}</option>)}</select></div>
                </div>
              </div>
            );
          })()}
          onConfirm={async (reason) => {
            const v = editing ?? draft;
            if (v.question_text.trim().length < 10) throw new Error("Write the question in at least 10 characters.");
            if (!v.category.trim()) throw new Error("Give a category.");
            if (editing) await apiFetch(`/trinity/inspection-questions/${editing.id}`, { method: "PATCH", body: JSON.stringify({ question_text: v.question_text.trim(), category: v.category.trim(), severity: v.severity, reason }) });
            else await apiFetch("/trinity/inspection-questions", { method: "POST", body: JSON.stringify({ question_text: v.question_text.trim(), category: v.category.trim(), severity: v.severity }) });
            setAdding(false); setEditing(null); setDraft({ question_text: "", category: "General", severity: "Major" });
            const q = await apiFetch<{ data: Question[] }>("/trinity/inspection-questions"); setQuestions(q.data);
          }} />
      )}
      {retiring && (
        <Dialog title="Retire this question?" confirm="Retire" danger reasonLabel="Reason (kept in the audit trail)" onCancel={() => setRetiring(null)}
          body={<span style={{ fontStyle: "italic" }}>{retiring.question_text}</span>}
          next="It is no longer asked in new runs. It is kept, and past runs still show it."
          onConfirm={async (reason) => {
            await apiFetch(`/trinity/inspection-questions/${retiring.id}`, { method: "PATCH", body: JSON.stringify({ retired: true, reason }) });
            setRetiring(null);
            const q = await apiFetch<{ data: Question[] }>("/trinity/inspection-questions"); setQuestions(q.data);
          }} />
      )}
    </div>
  );
}
