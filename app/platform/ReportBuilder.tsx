"use client";
// Report builder (RPT-05, Part 40): pick a source, columns, filters, an optional count-by and a sort; preview on
// screen, export to Excel (audited), and save the definition privately or shared with the organisation.
import { useEffect, useState } from "react";
import { apiFetch, authHeaders } from "../../lib/api/client";
import { OPS, SOURCES, type Op, type SourceKey } from "../../lib/reportFields";

type Filter = { field: string; op: Op; value: string };
type Definition = { source: SourceKey; columns: string[]; filters: Filter[]; group_by: string | null; sort: { field: string; dir: "asc" | "desc" } | null };
type Saved = { id: string; name: string; description: string | null; shared: boolean; mine: boolean; definition: Definition; row_version: number };
type Preview = { columns: string[]; rows: (string | number | boolean | null)[][]; total: number; shown: number; grouped: boolean };

const C = { text: "#111827", textSec: "#374151", textMuted: "#6B7280", border: "#E5EDF6", bg: "#F8FAFC", bgCard: "#FFFFFF", orange: "#F97316",
  greenDark: "#065F46", greenLight: "#ECFDF5", redDark: "#991B1B", redLight: "#FEF2F2", blue: "#1E40AF", blueLight: "#EFF6FF" };
const card: React.CSSProperties = { background: C.bgCard, border: `0.5px solid ${C.border}`, borderRadius: "12px", padding: "14px 16px" };
const input: React.CSSProperties = { fontSize: "12px", padding: "6px 8px", border: `0.5px solid ${C.border}`, borderRadius: "6px", fontFamily: "inherit", boxSizing: "border-box", background: C.bgCard };
const btn = (bg: string, color: string, disabled = false): React.CSSProperties => ({ fontSize: "11px", fontWeight: 600, padding: "6px 11px", background: bg, color, border: `0.5px solid ${C.border}`, borderRadius: "8px", cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.5 : 1, display: "inline-flex", alignItems: "center", gap: "5px" });
const OP_LABEL: Record<Op, string> = { is: "is", is_not: "is not", contains: "contains", before: "before / less than", after: "after / more than", empty: "is empty", not_empty: "is not empty" };
const blank = (source: SourceKey = "documents"): Definition => ({ source, columns: Object.keys(SOURCES[source].fields).slice(0, 4), filters: [], group_by: null, sort: null });
const label = (src: SourceKey, f: string) => (SOURCES[src].fields as Record<string, { label: string }>)[f]?.label ?? f;

export default function ReportBuilder({ study, canShare }: { study: { id: string; study_id: string }; canShare: boolean }) {
  const [def, setDef] = useState<Definition>(blank());
  const [saved, setSaved] = useState<Saved[] | null>(null);
  const [current, setCurrent] = useState<Saved | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [save, setSave] = useState<{ name: string; shared: boolean; reason: string } | null>(null);
  const [removing, setRemoving] = useState<string>("");
  const [reloads, setReloads] = useState(0);
  const fields = Object.entries(SOURCES[def.source].fields) as [string, { label: string; type: string }][];
  const fail = (e: unknown) => setMsg({ ok: false, text: (e as Error).message });

  useEffect(() => {
    apiFetch<{ data: Saved[] }>("/custom-reports").then((r) => setSaved(r.data)).catch(fail);
  }, [reloads]);

  const change = (d: Partial<Definition>) => { setDef({ ...def, ...d }); setPreview(null); };
  const filtersReady = def.filters.every((f) => f.op === "empty" || f.op === "not_empty" || f.value.trim());
  const ready = def.columns.length > 0 && filtersReady;
  const name = current?.name ?? "Custom report";

  async function runPreview() {
    setBusy(true); setMsg(null);
    try { setPreview(await apiFetch<Preview>(`/studies/${study.id}/custom-report`, { method: "POST", body: JSON.stringify({ name, definition: def }) })); }
    catch (e) { fail(e); }
    setBusy(false);
  }
  async function exportXlsx() {
    setBusy(true); setMsg(null);
    try {
      const res = await fetch(`/api/v1/studies/${study.id}/custom-report`, { method: "POST", headers: { "Content-Type": "application/json", ...(await authHeaders()) },
        body: JSON.stringify({ name, definition: def, format: "xlsx" }) });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error?.message ?? "Export failed");
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url; a.download = res.headers.get("content-disposition")?.match(/filename="?([^";]+)/)?.[1] ?? `${study.study_id}-report.xlsx`; a.click();
      URL.revokeObjectURL(url);
      setMsg({ ok: true, text: "Excel file downloaded. The export is recorded in the audit trail." });
    } catch (e) { fail(e); }
    setBusy(false);
  }
  async function saveReport() {
    if (!save) return;
    setBusy(true); setMsg(null);
    try {
      const body = { name: save.name.trim(), shared: save.shared, definition: def, reason: save.reason.trim() };
      const r = current?.mine || (current?.shared && canShare)
        ? await apiFetch<Saved>(`/custom-reports/${current.id}`, { method: "PATCH", body: JSON.stringify({ ...body, row_version: current.row_version }) })
        : await apiFetch<Saved>("/custom-reports", { method: "POST", body: JSON.stringify(body) });
      setCurrent(r); setSave(null); setReloads((n) => n + 1); setMsg({ ok: true, text: `Report "${r.name}" saved.` });
    } catch (e) { fail(e); }
    setBusy(false);
  }
  async function removeReport() {
    if (!current) return;
    setBusy(true); setMsg(null);
    try {
      await apiFetch(`/custom-reports/${current.id}/remove`, { method: "POST", body: JSON.stringify({ reason: removing.trim() }) });
      setMsg({ ok: true, text: `Report "${current.name}" removed.` }); setCurrent(null); setRemoving(""); setDef(blank()); setPreview(null); setReloads((n) => n + 1);
    } catch (e) { fail(e); }
    setBusy(false);
  }
  const open = (r: Saved) => { setCurrent(r); setDef({ ...blank(r.definition.source), ...r.definition }); setPreview(null); setSave(null); setRemoving(""); setMsg(null); };
  const canEditCurrent = !!current && (current.mine || (current.shared && canShare));

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
      <div>
        <h1 style={{ fontSize: "16px", fontWeight: 700, color: C.text, margin: 0 }}>Report builder · {study.study_id}</h1>
        <div style={{ fontSize: "12px", color: C.textMuted, marginTop: "3px" }}>Build your own list or count. It runs with your access, so it shows only what you can see.</div>
      </div>
      {msg && <div role="status" style={{ fontSize: "12px", padding: "8px 12px", borderRadius: "8px", background: msg.ok ? C.greenLight : C.redLight, color: msg.ok ? C.greenDark : C.redDark }}>{msg.text}</div>}

      <div style={{ display: "grid", gridTemplateColumns: "minmax(200px, 240px) 1fr", gap: "12px", alignItems: "start" }}>
        <div style={card}>
          <div style={{ fontSize: "13px", fontWeight: 600, color: C.text, marginBottom: "8px" }}>Saved reports</div>
          <button onClick={() => { setCurrent(null); setDef(blank()); setPreview(null); setSave(null); }} style={{ ...btn(current ? C.bgCard : C.blueLight, current ? C.textSec : C.blue), width: "100%", marginBottom: "6px" }}><i className="ti ti-plus" /> New report</button>
          {saved === null && <div style={{ fontSize: "12px", color: C.textMuted }}>Loading…</div>}
          {saved && saved.length === 0 && <div style={{ fontSize: "12px", color: C.textMuted }}>None saved yet.</div>}
          {saved?.map((r) => (
            <button key={r.id} onClick={() => open(r)} aria-label={`Open report ${r.name}`} style={{ display: "block", width: "100%", textAlign: "left", padding: "7px 8px", marginTop: "3px", borderRadius: "7px", border: "none", cursor: "pointer", fontFamily: "inherit",
              background: current?.id === r.id ? C.blueLight : "transparent", color: current?.id === r.id ? C.blue : C.text, fontSize: "12px" }}>
              {r.name}<div style={{ fontSize: "10px", color: C.textMuted }}>{SOURCES[r.definition.source].label} · {r.shared ? "Shared" : "Private"}</div>
            </button>
          ))}
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: "12px", minWidth: 0 }}>
          <div style={{ ...card, display: "flex", flexDirection: "column", gap: "12px" }}>
            <label style={{ fontSize: "11px", color: C.textSec, fontWeight: 600 }}>Source<br />
              <select aria-label="Report source" value={def.source} onChange={(e) => change(blank(e.target.value as SourceKey))} style={{ ...input, minWidth: "220px", marginTop: "4px" }}>
                {(Object.keys(SOURCES) as SourceKey[]).map((s) => <option key={s} value={s}>{SOURCES[s].label}</option>)}
              </select>
            </label>

            <div>
              <div style={{ fontSize: "11px", color: C.textSec, fontWeight: 600, marginBottom: "5px" }}>Columns <span style={{ fontWeight: 400, color: C.textMuted }}>(in the order you tick them)</span></div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
                {fields.map(([k, f]) => {
                  const on = def.columns.includes(k);
                  return <label key={k} style={{ fontSize: "11px", display: "inline-flex", alignItems: "center", gap: "4px", padding: "3px 8px", borderRadius: "14px", border: `0.5px solid ${on ? C.blue : C.border}`, background: on ? C.blueLight : C.bgCard, color: on ? C.blue : C.textSec, cursor: "pointer" }}>
                    <input type="checkbox" aria-label={`Column ${f.label}`} checked={on} onChange={() => change({ columns: on ? def.columns.filter((c) => c !== k) : [...def.columns, k] })} style={{ margin: 0 }} />{f.label}
                  </label>;
                })}
              </div>
            </div>

            <div>
              <div style={{ fontSize: "11px", color: C.textSec, fontWeight: 600, marginBottom: "5px" }}>Filters <span style={{ fontWeight: 400, color: C.textMuted }}>(all must match)</span></div>
              {def.filters.map((f, n) => {
                const type = (SOURCES[def.source].fields as Record<string, { type: string }>)[f.field]?.type;
                const set = (p: Partial<Filter>) => change({ filters: def.filters.map((x, i) => (i === n ? { ...x, ...p } : x)) });
                return (
                  <div key={n} style={{ display: "flex", gap: "6px", marginBottom: "6px", flexWrap: "wrap" }}>
                    <select aria-label={`Filter ${n + 1} field`} value={f.field} onChange={(e) => set({ field: e.target.value, value: "" })} style={input}>{fields.map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}</select>
                    <select aria-label={`Filter ${n + 1} condition`} value={f.op} onChange={(e) => set({ op: e.target.value as Op })} style={input}>{OPS.map((o) => <option key={o} value={o}>{OP_LABEL[o]}</option>)}</select>
                    {f.op !== "empty" && f.op !== "not_empty" && (
                      <input aria-label={`Filter ${n + 1} value`} type={type === "date" ? "date" : "text"} value={f.value} placeholder={type === "boolean" ? "yes or no" : "value"} onChange={(e) => set({ value: e.target.value })} style={{ ...input, width: "180px" }} />
                    )}
                    <button aria-label={`Remove filter ${n + 1}`} onClick={() => change({ filters: def.filters.filter((_, i) => i !== n) })} style={btn(C.bgCard, C.redDark)}><i className="ti ti-x" /></button>
                  </div>
                );
              })}
              {def.filters.length < 10 && <button onClick={() => change({ filters: [...def.filters, { field: fields[0][0], op: "is", value: "" }] })} style={btn(C.bgCard, C.textSec)}><i className="ti ti-filter-plus" /> Add filter</button>}
            </div>

            <div style={{ display: "flex", gap: "12px", flexWrap: "wrap" }}>
              <label style={{ fontSize: "11px", color: C.textSec, fontWeight: 600 }}>Count by<br />
                <select aria-label="Count by" value={def.group_by ?? ""} onChange={(e) => change({ group_by: e.target.value || null })} style={{ ...input, marginTop: "4px" }}>
                  <option value="">No, list the rows</option>{fields.map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}
                </select>
              </label>
              {!def.group_by && (
                <label style={{ fontSize: "11px", color: C.textSec, fontWeight: 600 }}>Sort by<br />
                  <select aria-label="Sort by" value={def.sort?.field ?? ""} onChange={(e) => change({ sort: e.target.value ? { field: e.target.value, dir: def.sort?.dir ?? "asc" } : null })} style={{ ...input, marginTop: "4px" }}>
                    <option value="">As loaded</option>{fields.map(([k, f]) => <option key={k} value={k}>{f.label}</option>)}
                  </select>
                  {def.sort && <select aria-label="Sort direction" value={def.sort.dir} onChange={(e) => change({ sort: { ...def.sort!, dir: e.target.value as "asc" | "desc" } })} style={{ ...input, marginLeft: "6px" }}><option value="asc">A → Z / oldest first</option><option value="desc">Z → A / newest first</option></select>}
                </label>
              )}
            </div>

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", borderTop: `0.5px solid ${C.border}`, paddingTop: "10px" }}>
              <button disabled={!ready || busy} onClick={runPreview} style={btn(C.orange, "#fff", !ready || busy)}><i className="ti ti-player-play" /> Preview</button>
              <button disabled={!ready || busy} onClick={exportXlsx} style={btn(C.greenDark, "#fff", !ready || busy)}><i className="ti ti-download" /> Export Excel</button>
              <button disabled={!ready || busy} onClick={() => setSave({ name: current?.name ?? "", shared: current?.shared ?? false, reason: "" })} style={btn(C.bgCard, C.textSec, !ready || busy)}><i className="ti ti-device-floppy" /> {canEditCurrent ? "Save changes" : current ? "Save as my report" : "Save report"}</button>
              {canEditCurrent && <button onClick={() => setRemoving(removing ? "" : " ")} style={btn(C.bgCard, C.redDark)}><i className="ti ti-trash" /> Remove</button>}
              {!filtersReady && <span style={{ fontSize: "11px", color: C.redDark, alignSelf: "center" }}>Give every filter a value.</span>}
            </div>

            {save && (
              <div style={{ background: C.bg, borderRadius: "8px", padding: "10px", display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "flex-end" }}>
                <label style={{ fontSize: "11px", color: C.textSec }}>Name<br /><input aria-label="Report name" value={save.name} onChange={(e) => setSave({ ...save, name: e.target.value })} style={{ ...input, width: "220px" }} /></label>
                {canShare && <label style={{ fontSize: "11px", color: C.textSec, display: "flex", alignItems: "center", gap: "5px", paddingBottom: "6px" }}><input type="checkbox" checked={save.shared} onChange={(e) => setSave({ ...save, shared: e.target.checked })} /> Share with the organisation</label>}
                <label style={{ fontSize: "11px", color: C.textSec, flex: 1, minWidth: "180px" }}>Reason<br /><input aria-label="Reason for saving the report" value={save.reason} onChange={(e) => setSave({ ...save, reason: e.target.value })} style={{ ...input, width: "100%" }} /></label>
                <div style={{ width: "100%", fontSize: "11px", color: C.textMuted }}>What happens next: the definition is saved {save.shared ? "for everyone in your organisation" : "for you only"}; it runs on any study you open. The change is audited.</div>
                <button onClick={() => setSave(null)} style={btn(C.bgCard, C.textSec)}>Cancel</button>
                <button disabled={!save.name.trim() || save.reason.trim().length < 3 || busy} onClick={saveReport} style={btn(C.orange, "#fff", !save.name.trim() || save.reason.trim().length < 3 || busy)}>Save</button>
              </div>
            )}
            {removing && current && (
              <div style={{ background: C.redLight, borderRadius: "8px", padding: "10px", display: "flex", gap: "8px", flexWrap: "wrap", alignItems: "flex-end" }}>
                <label style={{ fontSize: "11px", color: C.redDark, flex: 1, minWidth: "180px" }}>Reason for removing &ldquo;{current.name}&rdquo;<br /><input aria-label="Reason for removing the report" value={removing.trim()} onChange={(e) => setRemoving(e.target.value || " ")} style={{ ...input, width: "100%" }} /></label>
                <div style={{ width: "100%", fontSize: "11px", color: C.redDark }}>What happens next: the report disappears from the list{current.shared ? " for everyone" : ""}. It is kept in the records and the removal is audited.</div>
                <button onClick={() => setRemoving("")} style={btn(C.bgCard, C.textSec)}>Cancel</button>
                <button disabled={removing.trim().length < 3 || busy} onClick={removeReport} style={btn(C.redDark, "#fff", removing.trim().length < 3 || busy)}>Remove report</button>
              </div>
            )}
          </div>

          {preview && (
            <div style={card}>
              <div style={{ fontSize: "12px", color: C.textSec, marginBottom: "8px" }}>
                {preview.grouped ? `${preview.total} ${SOURCES[def.source].label.toLowerCase()} counted by ${label(def.source, def.group_by!)}` : `${preview.total} row${preview.total === 1 ? "" : "s"}${preview.shown < preview.total ? `. Showing the first ${preview.shown}; export to Excel for all` : ""}`}
              </div>
              {preview.rows.length === 0 ? <div style={{ fontSize: "12px", color: C.textMuted }}>Nothing matches these filters.</div> : (
                <div style={{ overflowX: "auto", maxHeight: "520px", overflowY: "auto" }}>
                  <table aria-label="Report preview" style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
                    <thead><tr style={{ background: C.bg, position: "sticky", top: 0 }}>{preview.columns.map((h) => <th key={h} style={{ textAlign: "left", padding: "7px 9px", fontSize: "11px", fontWeight: 600, color: C.textSec, whiteSpace: "nowrap" }}>{h}</th>)}</tr></thead>
                    <tbody>{preview.rows.map((r, i) => <tr key={i} style={{ borderTop: `0.5px solid ${C.border}` }}>{r.map((v, j) => <td key={j} style={{ padding: "6px 9px", color: C.text }}>{v === null || v === "" ? "-" : String(v)}</td>)}</tr>)}</tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
