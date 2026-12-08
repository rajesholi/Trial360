"use client";
// Readiness checklists per inspection type (HLT-07, Part 39): the study's checks, starting one from a template,
// answering Yes / No / N/A and completing it; quality leads also manage the organisation's templates here.
import { useEffect, useState } from "react";
import { apiFetch } from "../../lib/api/client";

type Item = { id?: string; text: string; guidance?: string | null; zone?: string | null };
type Checklist = { id: string; name: string; inspection_type: string; description: string | null; active: boolean; row_version: number; items: (Item & { id: string })[] };
type Answer = { id: string; position: number; text: string; guidance: string | null; zone: string | null; answer: "yes" | "no" | "na" | null; note: string | null; answered_at: string | null; row_version: number };
type CheckSummary = { id: string; title: string; inspection_type: string; status: "open" | "completed"; created_at: string; completed_at: string | null; result: { yes: number; no: number; na: number; total: number } | null; total: number; answered: number };
type Check = Omit<CheckSummary, "total" | "answered"> & { answers: Answer[] };

const C = { text: "#111827", textSec: "#374151", textMuted: "#6B7280", border: "#E5EDF6", bg: "#F8FAFC", bgCard: "#FFFFFF", orange: "#F97316",
  greenDark: "#065F46", greenLight: "#ECFDF5", redDark: "#991B1B", redLight: "#FEF2F2", blue: "#1E40AF", blueLight: "#EFF6FF", amberDark: "#92400E", amberLight: "#FFFBEB" };
const TYPE_LABEL: Record<string, string> = { sponsor_audit: "Sponsor audit", regulatory_inspection: "Regulatory inspection", site_inspection: "Site inspection", internal_audit: "Internal audit", other: "Other" };
const card: React.CSSProperties = { background: C.bgCard, border: `0.5px solid ${C.border}`, borderRadius: "12px", padding: "14px 16px" };
const input: React.CSSProperties = { fontSize: "12px", padding: "6px 8px", border: `0.5px solid ${C.border}`, borderRadius: "6px", fontFamily: "inherit", boxSizing: "border-box" };
const btn = (bg: string, color: string, disabled = false): React.CSSProperties => ({ fontSize: "11px", fontWeight: 600, padding: "6px 11px", background: bg, color, border: `0.5px solid ${C.border}`, borderRadius: "8px", cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.5 : 1 });
const pill = (text: string, bg: string, color: string) => <span style={{ fontSize: "10px", fontWeight: 600, padding: "2px 8px", borderRadius: "20px", background: bg, color, whiteSpace: "nowrap" }}>{text}</span>;
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "");

export default function ReadinessChecklists({ study, canManage }: { study: { id: string; study_id: string }; canManage: boolean }) {
  const [checks, setChecks] = useState<CheckSummary[] | null>(null);
  const [lists, setLists] = useState<Checklist[] | null>(null);
  const [reloads, setReloads] = useState(0);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [start, setStart] = useState<{ checklist_id: string; title: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const fail = (e: unknown) => setMsg({ ok: false, text: (e as Error).message });

  useEffect(() => {
    let live = true;
    Promise.all([
      apiFetch<{ data: CheckSummary[] }>(`/studies/${study.id}/readiness-checks`),
      apiFetch<{ data: Checklist[] }>("/readiness-checklists"),
    ]).then(([c, l]) => { if (live) { setChecks(c.data); setLists(l.data); } }).catch((e) => live && fail(e));
    return () => { live = false; };
  }, [study.id, reloads]);

  async function startCheck() {
    if (!start) return;
    setBusy(true); setMsg(null);
    try {
      const c = await apiFetch<Check>(`/studies/${study.id}/readiness-checks`, { method: "POST", body: JSON.stringify({ checklist_id: start.checklist_id, title: start.title.trim() || undefined }) });
      setStart(null); setOpenId(c.id); setReloads((n) => n + 1);
    } catch (e) { fail(e); }
    setBusy(false);
  }

  if (openId) return <CheckView id={openId} canManage={canManage} onBack={() => { setOpenId(null); setReloads((n) => n + 1); }} />;

  const active = (lists ?? []).filter((l) => l.active && l.items.length > 0);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", flexWrap: "wrap" }}>
        <div>
          <h1 style={{ fontSize: "16px", fontWeight: 700, color: C.text, margin: 0 }}>Readiness checklists · {study.study_id}</h1>
          <div style={{ fontSize: "12px", color: C.textMuted, marginTop: "3px" }}>Work through a checklist before an audit or inspection. Completed checks stay as evidence of the review.</div>
        </div>
        {canManage && active.length > 0 && !start && <button onClick={() => setStart({ checklist_id: active[0].id, title: "" })} style={btn(C.orange, "#fff")}><i className="ti ti-plus" /> Start a check</button>}
      </div>

      {msg && <div role="status" style={{ fontSize: "12px", padding: "8px 12px", borderRadius: "8px", background: msg.ok ? C.greenLight : C.redLight, color: msg.ok ? C.greenDark : C.redDark }}>{msg.text}</div>}

      {start && (
        <div style={{ ...card, display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "flex-end" }}>
          <label style={{ fontSize: "11px", color: C.textSec }}>Checklist<br />
            <select aria-label="Checklist" value={start.checklist_id} onChange={(e) => setStart({ ...start, checklist_id: e.target.value })} style={{ ...input, minWidth: "220px" }}>
              {active.map((l) => <option key={l.id} value={l.id}>{l.name} ({TYPE_LABEL[l.inspection_type]}, {l.items.length} items)</option>)}
            </select>
          </label>
          <label style={{ fontSize: "11px", color: C.textSec, flex: 1, minWidth: "200px" }}>Title (optional)<br />
            <input aria-label="Check title" value={start.title} placeholder="e.g. FDA inspection, March" onChange={(e) => setStart({ ...start, title: e.target.value })} style={{ ...input, width: "100%" }} />
          </label>
          <div style={{ width: "100%", fontSize: "11px", color: C.textMuted }}>What happens next: the checklist&apos;s current items are copied into this study. Later changes to the template do not change this check.</div>
          <button onClick={() => setStart(null)} style={btn(C.bgCard, C.textSec)}>Cancel</button>
          <button disabled={busy} onClick={startCheck} style={btn(C.orange, "#fff", busy)}>{busy ? "Starting…" : "Start check"}</button>
        </div>
      )}

      <div style={card}>
        <div style={{ fontSize: "13px", fontWeight: 600, color: C.text, marginBottom: "8px" }}>Checks in this study</div>
        {checks === null && !msg && <div style={{ fontSize: "12px", color: C.textMuted }}>Loading…</div>}
        {checks && checks.length === 0 && <div style={{ fontSize: "12px", color: C.textMuted }}>No readiness checks yet.{canManage ? (active.length ? " Start one above." : " Add a checklist template below first.") : ""}</div>}
        {checks && checks.length > 0 && (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
              <thead><tr style={{ background: C.bg }}>{["Check", "Type", "Status", "Progress", "Result", "Started", ""].map((h) => <th key={h} style={{ textAlign: "left", padding: "7px 9px", fontSize: "11px", fontWeight: 600, color: C.textSec }}>{h}</th>)}</tr></thead>
              <tbody>
                {checks.map((c) => (
                  <tr key={c.id} style={{ borderTop: `0.5px solid ${C.border}` }}>
                    <td style={{ padding: "7px 9px", fontWeight: 500 }}>{c.title}</td>
                    <td style={{ padding: "7px 9px" }}>{TYPE_LABEL[c.inspection_type] ?? c.inspection_type}</td>
                    <td style={{ padding: "7px 9px" }}>{c.status === "completed" ? pill("Completed", C.greenLight, C.greenDark) : pill("Open", C.blueLight, C.blue)}</td>
                    <td style={{ padding: "7px 9px" }}>{c.answered} / {c.total}</td>
                    <td style={{ padding: "7px 9px" }}>{c.result ? `${c.result.yes} yes · ${c.result.no} no · ${c.result.na} N/A` : "-"}</td>
                    <td style={{ padding: "7px 9px", color: C.textMuted }}>{fmt(c.created_at)}</td>
                    <td style={{ padding: "7px 9px", textAlign: "right" }}><button aria-label={`Open ${c.title}`} onClick={() => setOpenId(c.id)} style={btn(C.bgCard, C.textSec)}>Open</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {canManage && lists && <Templates lists={lists} onChanged={(text) => { setMsg({ ok: true, text }); setReloads((n) => n + 1); }} onError={fail} />}
    </div>
  );
}

function CheckView({ id, canManage, onBack }: { id: string; canManage: boolean; onBack: () => void }) {
  const [check, setCheck] = useState<Check | null>(null);
  const [edits, setEdits] = useState<Record<string, { answer: Answer["answer"]; note: string }>>({});
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiFetch<Check>(`/readiness-checks/${id}`).then(setCheck).catch((e) => setMsg({ ok: false, text: (e as Error).message }));
  }, [id]);

  if (!check) return <div style={{ fontSize: "12px", color: msg ? C.redDark : C.textMuted, padding: "1rem" }}>{msg?.text ?? "Loading…"}</div>;
  const editable = canManage && check.status === "open";
  const value = (a: Answer) => edits[a.id] ?? { answer: a.answer, note: a.note ?? "" };
  const changed = check.answers.filter((a) => edits[a.id] && (edits[a.id].answer !== a.answer || edits[a.id].note !== (a.note ?? "")));
  const missingNote = changed.some((a) => edits[a.id].answer === "no" && edits[a.id].note.trim().length < 3);
  const unanswered = check.answers.filter((a) => !a.answer).length;

  async function save() {
    setBusy(true); setMsg(null);
    try {
      const next = await apiFetch<Check>(`/readiness-checks/${id}`, { method: "PATCH", body: JSON.stringify({ answers: changed.map((a) => ({ id: a.id, row_version: a.row_version, answer: edits[a.id].answer, note: edits[a.id].note.trim() || null })) }) });
      setCheck(next); setEdits({}); setMsg({ ok: true, text: `Saved ${changed.length} answer${changed.length === 1 ? "" : "s"}.` });
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    setBusy(false);
  }
  async function complete() {
    setBusy(true); setMsg(null);
    try {
      const next = await apiFetch<Check>(`/readiness-checks/${id}/complete`, { method: "POST", body: JSON.stringify({ reason: reason.trim() }) });
      setCheck(next); setReason(""); setMsg({ ok: true, text: "Check completed. It is now read-only." });
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    setBusy(false);
  }

  const choice = (a: Answer, ans: "yes" | "no" | "na", label: string, bg: string, color: string) => {
    const on = value(a).answer === ans;
    return <button key={ans} aria-pressed={on} aria-label={`${label}: ${a.text}`} disabled={!editable} onClick={() => setEdits({ ...edits, [a.id]: { ...value(a), answer: ans } })}
      style={{ fontSize: "11px", fontWeight: 600, padding: "4px 10px", borderRadius: "6px", border: `0.5px solid ${on ? color : C.border}`, background: on ? bg : C.bgCard, color: on ? color : C.textSec, cursor: editable ? "pointer" : "default" }}>{label}</button>;
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
        <button onClick={() => { if (!changed.length || busy) onBack(); }} disabled={changed.length > 0} title={changed.length ? "Save or undo your answers first" : undefined} style={btn(C.bgCard, C.textSec, changed.length > 0)}><i className="ti ti-arrow-left" /> All checks</button>
        <h1 style={{ fontSize: "16px", fontWeight: 700, color: C.text, margin: 0 }}>{check.title}</h1>
        <span style={{ fontSize: "12px", color: C.textMuted }}>{TYPE_LABEL[check.inspection_type]}</span>
        {check.status === "completed" ? pill(`Completed ${fmt(check.completed_at)}`, C.greenLight, C.greenDark) : pill(`${check.answers.length - unanswered} of ${check.answers.length} answered`, C.blueLight, C.blue)}
      </div>
      {msg && <div role="status" style={{ fontSize: "12px", padding: "8px 12px", borderRadius: "8px", background: msg.ok ? C.greenLight : C.redLight, color: msg.ok ? C.greenDark : C.redDark }}>{msg.text}</div>}

      <div style={{ ...card, padding: 0 }}>
        {check.answers.map((a) => {
          const v = value(a);
          return (
            <div key={a.id} style={{ padding: "10px 14px", borderTop: a.position > 1 ? `0.5px solid ${C.border}` : "none", display: "flex", gap: "12px", flexWrap: "wrap", alignItems: "flex-start" }}>
              <div style={{ flex: "1 1 300px" }}>
                <div style={{ fontSize: "12px", color: C.text }}><span style={{ color: C.textMuted, marginRight: "6px" }}>{a.position}.</span>{a.text}{a.zone && <span style={{ marginLeft: "6px", fontSize: "10px", color: C.textMuted }}>Zone {a.zone}</span>}</div>
                {a.guidance && <div style={{ fontSize: "11px", color: C.textMuted, marginTop: "3px" }}>{a.guidance}</div>}
                {(editable || v.note) && (
                  <input aria-label={`Note: ${a.text}`} disabled={!editable} value={v.note} placeholder={v.answer === "no" ? "What is missing? (required)" : "Note (optional)"}
                    onChange={(e) => setEdits({ ...edits, [a.id]: { ...v, note: e.target.value } })}
                    style={{ ...input, width: "100%", marginTop: "6px", borderColor: v.answer === "no" && v.note.trim().length < 3 ? "#FCA5A5" : C.border, background: editable ? C.bgCard : C.bg }} />
                )}
              </div>
              <div style={{ display: "flex", gap: "6px" }}>
                {choice(a, "yes", "Yes", C.greenLight, C.greenDark)}
                {choice(a, "no", "No", C.redLight, C.redDark)}
                {choice(a, "na", "N/A", C.bg, C.textSec)}
              </div>
            </div>
          );
        })}
      </div>

      {editable && (
        <div style={{ ...card, display: "flex", flexDirection: "column", gap: "10px" }}>
          <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
            <button disabled={!changed.length || missingNote || busy} onClick={save} style={btn(C.orange, "#fff", !changed.length || missingNote || busy)}>Save answers{changed.length ? ` (${changed.length})` : ""}</button>
            {changed.length > 0 && <button onClick={() => setEdits({})} style={btn(C.bgCard, C.textSec)}>Undo changes</button>}
            {missingNote && <span style={{ fontSize: "11px", color: C.redDark }}>Say what is missing for every &ldquo;No&rdquo;.</span>}
          </div>
          <div style={{ borderTop: `0.5px solid ${C.border}`, paddingTop: "10px", display: "flex", gap: "8px", alignItems: "flex-end", flexWrap: "wrap" }}>
            <label style={{ fontSize: "11px", color: C.textSec, flex: 1, minWidth: "220px" }}>Reason for completing<br />
              <input aria-label="Reason for completing" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Pre-inspection review done with the study team" style={{ ...input, width: "100%" }} />
            </label>
            <button disabled={unanswered > 0 || changed.length > 0 || reason.trim().length < 3 || busy} onClick={complete}
              style={btn(C.greenDark, "#fff", unanswered > 0 || changed.length > 0 || reason.trim().length < 3 || busy)}>Complete check</button>
            <div style={{ width: "100%", fontSize: "11px", color: C.textMuted }}>
              What happens next: {unanswered > 0 ? `answer the remaining ${unanswered} item${unanswered === 1 ? "" : "s"} first. ` : ""}completing records the result and makes the check read-only. It is audited with your reason.
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Templates({ lists, onChanged, onError }: { lists: Checklist[]; onChanged: (text: string) => void; onError: (e: unknown) => void }) {
  const [open, setOpen] = useState(lists.length === 0);
  const [reason, setReason] = useState("");
  const [edit, setEdit] = useState<{ id: string | null; name: string; inspection_type: string; active: boolean; row_version: number; items: Item[]; reason: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function installStandard() {
    setBusy(true);
    try {
      const r = await apiFetch<{ added: number }>("/readiness-checklists/standard", { method: "POST", body: JSON.stringify({ reason: reason.trim() }) });
      setReason(""); onChanged(r.added ? `Added ${r.added} standard checklist${r.added === 1 ? "" : "s"}.` : "The standard checklists are already there.");
    } catch (e) { onError(e); }
    setBusy(false);
  }
  async function saveEdit() {
    if (!edit) return;
    setBusy(true);
    const items = edit.items.filter((i) => i.text.trim()).map((i) => ({ ...(i.id ? { id: i.id } : {}), text: i.text.trim(), guidance: i.guidance?.trim() || null, zone: i.zone || null }));
    try {
      if (edit.id) await apiFetch(`/readiness-checklists/${edit.id}`, { method: "PATCH", body: JSON.stringify({ row_version: edit.row_version, reason: edit.reason.trim(), name: edit.name.trim(), active: edit.active, items }) });
      else await apiFetch("/readiness-checklists", { method: "POST", body: JSON.stringify({ name: edit.name.trim(), inspection_type: edit.inspection_type, items, reason: edit.reason.trim() }) });
      onChanged(`Checklist "${edit.name.trim()}" saved.`); setEdit(null);
    } catch (e) { onError(e); }
    setBusy(false);
  }
  const move = (n: number, d: number) => {
    if (!edit) return;
    const items = [...edit.items]; const [x] = items.splice(n, 1); items.splice(n + d, 0, x);
    setEdit({ ...edit, items });
  };
  const valid = edit && edit.name.trim() && edit.items.some((i) => i.text.trim()) && edit.reason.trim().length >= 3;

  return (
    <div style={card}>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} style={{ display: "flex", gap: "8px", alignItems: "center", background: "none", border: "none", cursor: "pointer", padding: 0, fontFamily: "inherit", width: "100%", textAlign: "left" }}>
        <i className={`ti ti-chevron-${open ? "down" : "right"}`} /><span style={{ fontSize: "13px", fontWeight: 600, color: C.text }}>Checklist templates</span>
        <span style={{ fontSize: "11px", color: C.textMuted }}>for the whole organisation</span>
      </button>
      {open && (
        <div style={{ marginTop: "10px", display: "flex", flexDirection: "column", gap: "10px" }}>
          {lists.length === 0 && <div style={{ fontSize: "12px", color: C.textMuted }}>No templates yet. Add the standard set (sponsor audit, regulatory inspection, site inspection, internal audit) and adjust it, or create your own.</div>}
          {lists.length > 0 && !edit && (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
              <tbody>
                {lists.map((l) => (
                  <tr key={l.id} style={{ borderTop: `0.5px solid ${C.border}` }}>
                    <td style={{ padding: "6px 8px", fontWeight: 500 }}>{l.name}</td>
                    <td style={{ padding: "6px 8px" }}>{TYPE_LABEL[l.inspection_type]}</td>
                    <td style={{ padding: "6px 8px" }}>{l.items.length} items</td>
                    <td style={{ padding: "6px 8px" }}>{l.active ? pill("In use", C.greenLight, C.greenDark) : pill("Switched off", C.bg, C.textMuted)}</td>
                    <td style={{ padding: "6px 8px", textAlign: "right" }}><button aria-label={`Edit ${l.name}`} onClick={() => setEdit({ id: l.id, name: l.name, inspection_type: l.inspection_type, active: l.active, row_version: l.row_version, items: l.items.map((i) => ({ ...i })), reason: "" })} style={btn(C.bgCard, C.textSec)}>Edit</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {!edit && (
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "flex-end" }}>
              <label style={{ fontSize: "11px", color: C.textSec, flex: 1, minWidth: "200px" }}>Reason<br />
                <input aria-label="Reason for adding the standard checklists" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Set up readiness checks" style={{ ...input, width: "100%" }} />
              </label>
              <button disabled={reason.trim().length < 3 || busy} onClick={installStandard} style={btn(C.bgCard, C.textSec, reason.trim().length < 3 || busy)}>Add the standard checklists</button>
              <button onClick={() => setEdit({ id: null, name: "", inspection_type: "sponsor_audit", active: true, row_version: 1, items: [{ text: "" }], reason: "" })} style={btn(C.orange, "#fff")}><i className="ti ti-plus" /> New checklist</button>
            </div>
          )}
          {edit && (
            <div style={{ background: C.bg, borderRadius: "10px", padding: "12px", display: "flex", flexDirection: "column", gap: "8px" }}>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <label style={{ fontSize: "11px", color: C.textSec, flex: 1, minWidth: "200px" }}>Name<br /><input aria-label="Checklist name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} style={{ ...input, width: "100%" }} /></label>
                <label style={{ fontSize: "11px", color: C.textSec }}>Inspection type<br />
                  <select aria-label="Inspection type" disabled={!!edit.id} value={edit.inspection_type} onChange={(e) => setEdit({ ...edit, inspection_type: e.target.value })} style={input}>
                    {Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                {edit.id && <label style={{ fontSize: "11px", color: C.textSec, display: "flex", alignItems: "center", gap: "5px", paddingTop: "14px" }}><input type="checkbox" checked={edit.active} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> In use</label>}
              </div>
              <div style={{ fontSize: "11px", fontWeight: 600, color: C.textSec }}>Items</div>
              {edit.items.map((i, n) => (
                <div key={i.id ?? `new-${n}`} style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                  <span style={{ fontSize: "11px", color: C.textMuted, width: "18px" }}>{n + 1}.</span>
                  <input aria-label={`Item ${n + 1}`} value={i.text} onChange={(e) => { const items = [...edit.items]; items[n] = { ...i, text: e.target.value }; setEdit({ ...edit, items }); }} style={{ ...input, flex: 1 }} />
                  <select aria-label={`Zone for item ${n + 1}`} value={i.zone ?? ""} onChange={(e) => { const items = [...edit.items]; items[n] = { ...i, zone: e.target.value || null }; setEdit({ ...edit, items }); }} style={input}>
                    <option value="">Any zone</option>{Array.from({ length: 11 }, (_, k) => String(k + 1).padStart(2, "0")).map((z) => <option key={z} value={z}>Zone {z}</option>)}
                  </select>
                  <button aria-label={`Move item ${n + 1} up`} disabled={n === 0} onClick={() => move(n, -1)} style={btn(C.bgCard, C.textSec, n === 0)}><i className="ti ti-arrow-up" /></button>
                  <button aria-label={`Move item ${n + 1} down`} disabled={n === edit.items.length - 1} onClick={() => move(n, 1)} style={btn(C.bgCard, C.textSec, n === edit.items.length - 1)}><i className="ti ti-arrow-down" /></button>
                  <button aria-label={`Remove item ${n + 1}`} disabled={edit.items.length === 1} onClick={() => setEdit({ ...edit, items: edit.items.filter((_, k) => k !== n) })} style={btn(C.bgCard, C.redDark, edit.items.length === 1)}><i className="ti ti-x" /></button>
                </div>
              ))}
              <div><button onClick={() => setEdit({ ...edit, items: [...edit.items, { text: "" }] })} style={btn(C.bgCard, C.textSec)}><i className="ti ti-plus" /> Add item</button></div>
              <label style={{ fontSize: "11px", color: C.textSec }}>Reason<br /><input aria-label="Reason for the checklist change" value={edit.reason} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} style={{ ...input, width: "100%" }} /></label>
              <div style={{ fontSize: "11px", color: C.textMuted }}>What happens next: new checks use these items. Checks already started keep the items they copied. The change is audited with your reason.</div>
              <div style={{ display: "flex", gap: "8px" }}>
                <button onClick={() => setEdit(null)} style={btn(C.bgCard, C.textSec)}>Cancel</button>
                <button disabled={!valid || busy} onClick={saveEdit} style={btn(C.orange, "#fff", !valid || busy)}>{busy ? "Saving…" : "Save checklist"}</button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
