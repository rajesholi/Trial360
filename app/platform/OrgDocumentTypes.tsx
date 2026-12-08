"use client";
// Organisation document types (Part 26, RM-07): the organisation's own document type names, each mapped to one record
// type of the taxonomy. Document Intake offers them; choosing one sets the record type and the suggested title carries
// the organisation's name. Administrators and TMF leads add and retire them with a reason (audited; never deleted).
import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "../../lib/api/client";

type OrgType = { id: string; name: string; artifact_num: string; description: string | null; status: "active" | "retired"; row_version: number };
type Artifact = { a: string; an: string; z: string };

const C = { text: "#111827", textSec: "#374151", textMuted: "#6B7280", border: "#E5EDF6", bg: "#F8FAFC", bgCard: "#FFFFFF", orange: "#F97316",
  greenDark: "#065F46", greenLight: "#ECFDF5", redDark: "#991B1B", redLight: "#FEF2F2" };
const card: React.CSSProperties = { background: C.bgCard, border: `0.5px solid ${C.border}`, borderRadius: "12px", padding: "14px 16px" };
const input: React.CSSProperties = { width: "100%", fontSize: "12px", padding: "6px 8px", border: `0.5px solid ${C.border}`, borderRadius: "6px", boxSizing: "border-box", fontFamily: "inherit" };
const btn = (bg: string, color: string): React.CSSProperties => ({ fontSize: "12px", fontWeight: 600, padding: "6px 12px", background: bg, color, border: `0.5px solid ${C.border}`, borderRadius: "8px", cursor: "pointer" });

export default function OrgDocumentTypes({ artifacts, canEdit }: { artifacts: Artifact[]; canEdit: boolean }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<OrgType[] | null>(null);
  const [reloads, setReloads] = useState(0);
  const [form, setForm] = useState<{ name: string; artifact_num: string; description: string; reason: string } | null>(null);
  const [changing, setChanging] = useState<{ t: OrgType; reason: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [packReason, setPackReason] = useState<string | null>(null);   // Part 33b: medical device pack

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    apiFetch<{ data: OrgType[] }>("/org-document-types?status=all").then((r) => { if (!cancelled) setList(r.data); }).catch((e) => setMsg({ ok: false, text: (e as Error).message }));
    return () => { cancelled = true; };
  }, [open, reloads]);

  const sorted = useMemo(() => artifacts.slice().sort((a, b) => a.a.localeCompare(b.a, undefined, { numeric: true })), [artifacts]);
  const artName = (a: string) => artifacts.find((x) => x.a === a)?.an ?? "";
  const valid = !!form && form.name.trim().length >= 2 && !!form.artifact_num && form.reason.trim().length >= 3;

  async function add() {
    if (!form) return;
    setBusy(true); setMsg(null);
    try {
      await apiFetch("/org-document-types", { method: "POST", body: JSON.stringify({ name: form.name.trim(), artifact_num: form.artifact_num, description: form.description.trim() || null, change_reason: form.reason.trim() }) });
      setMsg({ ok: true, text: `Document type "${form.name.trim()}" added.` });
      setForm(null); setReloads((n) => n + 1);
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    setBusy(false);
  }
  async function installDevicePack() {
    if (packReason === null) return;
    setBusy(true); setMsg(null);
    try {
      const r = await apiFetch<{ document_types: number; plan_items: number }>("/org-document-types/device-pack", { method: "POST", body: JSON.stringify({ reason: packReason.trim() }) });
      setMsg({ ok: true, text: `Medical device pack installed: ${r.document_types} document type(s) and ${r.plan_items} plan item(s) added; existing ones were kept.` });
      setPackReason(null); setReloads((n) => n + 1);
      if (r.plan_items > 0) window.dispatchEvent(new Event("tmf:plan-changed"));
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    setBusy(false);
  }
  async function toggle() {
    if (!changing) return;
    setBusy(true); setMsg(null);
    const status = changing.t.status === "active" ? "retired" : "active";
    try {
      await apiFetch(`/org-document-types/${changing.t.id}`, { method: "PATCH", body: JSON.stringify({ status, row_version: changing.t.row_version, change_reason: changing.reason.trim() }) });
      setMsg({ ok: true, text: `"${changing.t.name}" ${status === "retired" ? "retired" : "reactivated"}.` });
      setChanging(null); setReloads((n) => n + 1);
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    setBusy(false);
  }

  return (
    <div style={{ ...card, marginTop: "14px" }}>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} style={{ display: "flex", alignItems: "center", gap: "8px", width: "100%", background: "none", border: "none", cursor: "pointer", padding: 0, fontFamily: "inherit", textAlign: "left" }}>
        <i className={`ti ti-chevron-${open ? "down" : "right"}`} />
        <span style={{ fontSize: "13px", fontWeight: 600, color: C.text, flex: 1 }}>Organisation document types</span>
        {list && <span style={{ fontSize: "11px", color: C.textMuted }}>{list.filter((t) => t.status === "active").length} active</span>}
      </button>
      {open && (
        <div style={{ marginTop: "10px" }}>
          <div style={{ fontSize: "12px", color: C.textMuted, marginBottom: "10px" }}>
            Your own names for documents (for example &quot;Monitoring Visit Report – Interim&quot;), each mapped to one TMF record type. In Document Intake, choosing one files under its record type and puts its name in the suggested title.
          </div>
          {!list && <div style={{ fontSize: "12px", color: C.textMuted }}>Loading…</div>}
          {list && list.length === 0 && <div style={{ fontSize: "12px", color: C.textMuted, padding: "10px", background: C.bg, borderRadius: "8px" }}>No organisation document types yet.</div>}
          {list && list.length > 0 && (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
                <thead><tr style={{ background: C.bg }}>{["Name", "Record type", "Status", ""].map((h) => <th key={h} style={{ textAlign: "left", padding: "7px 10px", fontSize: "11px", fontWeight: 600, color: C.textSec }}>{h}</th>)}</tr></thead>
                <tbody>
                  {list.map((t) => (
                    <tr key={t.id} style={{ borderTop: `0.5px solid ${C.border}` }}>
                      <td style={{ padding: "7px 10px" }}>{t.name}{t.description && <div style={{ fontSize: "11px", color: C.textMuted }}>{t.description}</div>}</td>
                      <td style={{ padding: "7px 10px", color: C.textSec }}>{t.artifact_num} {artName(t.artifact_num)}</td>
                      <td style={{ padding: "7px 10px" }}><span style={{ fontSize: "10px", fontWeight: 600, padding: "2px 8px", borderRadius: "20px", background: t.status === "active" ? C.greenLight : C.bg, color: t.status === "active" ? C.greenDark : C.textMuted }}>{t.status === "active" ? "Active" : "Retired"}</span></td>
                      <td style={{ padding: "7px 10px", textAlign: "right" }}>{canEdit && <button onClick={() => setChanging({ t, reason: "" })} style={btn(C.bgCard, C.textSec)}>{t.status === "active" ? "Retire" : "Reactivate"}</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {changing && (
            <div style={{ marginTop: "10px", background: C.bg, borderRadius: "8px", padding: "10px" }}>
              <input aria-label="Reason for the document type change" value={changing.reason} onChange={(e) => setChanging({ ...changing, reason: e.target.value })} maxLength={2000} placeholder="Reason (audited)" style={input} />
              <div style={{ fontSize: "11px", color: C.textMuted, margin: "6px 0" }}>
                What happens next: {changing.t.status === "active" ? `"${changing.t.name}" is no longer offered in Document Intake; documents already filed with it keep it.` : `"${changing.t.name}" is offered again.`} The change is audited.
              </div>
              <div style={{ display: "flex", gap: "8px" }}>
                <button onClick={() => setChanging(null)} style={btn(C.bgCard, C.textSec)}>Cancel</button>
                <button disabled={busy || changing.reason.trim().length < 3} onClick={toggle} style={{ ...btn(C.orange, "#fff"), opacity: busy || changing.reason.trim().length < 3 ? 0.5 : 1 }}>{changing.t.status === "active" ? "Retire type" : "Reactivate type"}</button>
              </div>
            </div>
          )}
          {canEdit && !form && packReason === null && (
            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "10px" }}>
              <button onClick={() => setForm({ name: "", artifact_num: "", description: "", reason: "" })} style={btn(C.bgCard, C.textSec)}><i className="ti ti-plus" /> Add document type</button>
              <button onClick={() => setPackReason("")} style={btn(C.bgCard, C.textSec)}><i className="ti ti-heart-rate-monitor" /> Install medical device pack</button>
            </div>
          )}
          {canEdit && packReason !== null && (
            <div style={{ marginTop: "10px", background: C.bg, borderRadius: "8px", padding: "10px", display: "flex", flexDirection: "column", gap: "8px" }}>
              <div style={{ fontSize: "12px", color: C.textSec }}>
                Adds 12 document types for device studies, each mapped to a Reference Model artifact (IDE application, approval and number;
                EU competent authority notification and decision; CE certificate; instructions for use; device accountability and reconciliation;
                serial number allocation; maintenance and calibration; explanted device returns), and plan items for the two device-only artifacts
                (02.01.10 Report of Prior Investigations, 05.02.19 Investigators Agreement (Device)) that apply to device and combination studies only.
              </div>
              <input aria-label="Reason for installing the device pack" value={packReason} onChange={(e) => setPackReason(e.target.value)} maxLength={2000} placeholder="Reason (audited)" style={input} />
              <div style={{ fontSize: "11px", color: C.textMuted }}><b>What happens next:</b> types and plan items you already have are kept, the rest are added; you can retire any of them afterwards. Review the explanted-device mapping with your QA. The installation is recorded in the audit trail.</div>
              <div style={{ display: "flex", gap: "8px" }}>
                <button onClick={() => setPackReason(null)} style={btn(C.bgCard, C.textSec)}>Cancel</button>
                <button disabled={busy || packReason.trim().length < 3} onClick={installDevicePack} style={{ ...btn(C.orange, "#fff"), opacity: busy || packReason.trim().length < 3 ? 0.5 : 1 }}>Install device pack</button>
              </div>
            </div>
          )}
          {canEdit && form && (
            <div style={{ marginTop: "10px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "8px", background: C.bg, borderRadius: "8px", padding: "10px" }}>
              <label style={{ fontSize: "11px", color: C.textSec }}>Name<input aria-label="Document type name" value={form.name} maxLength={200} onChange={(e) => setForm({ ...form, name: e.target.value })} style={input} placeholder="e.g. Monitoring Visit Report – Interim" /></label>
              <label style={{ fontSize: "11px", color: C.textSec }}>Record type
                <select aria-label="Mapped record type" value={form.artifact_num} onChange={(e) => setForm({ ...form, artifact_num: e.target.value })} style={input}>
                  <option value="">Choose…</option>
                  {sorted.map((a) => <option key={a.a} value={a.a}>{a.a} - {a.an}</option>)}
                </select>
              </label>
              <label style={{ gridColumn: "1 / -1", fontSize: "11px", color: C.textSec }}>Description (optional)<input value={form.description} maxLength={1000} onChange={(e) => setForm({ ...form, description: e.target.value })} style={input} /></label>
              <label style={{ gridColumn: "1 / -1", fontSize: "11px", color: C.textSec }}>Reason<input aria-label="Reason for adding the document type" value={form.reason} maxLength={2000} onChange={(e) => setForm({ ...form, reason: e.target.value })} style={input} /></label>
              <div style={{ gridColumn: "1 / -1", fontSize: "11px", color: C.textMuted }}>What happens next: the type is offered in Document Intake for every study. Its record type can&apos;t be changed later (retire it and add a new one).</div>
              <div style={{ gridColumn: "1 / -1", display: "flex", gap: "8px" }}>
                <button onClick={() => setForm(null)} style={btn(C.bgCard, C.textSec)}>Cancel</button>
                <button disabled={!valid || busy} onClick={add} style={{ ...btn(C.orange, "#fff"), opacity: valid && !busy ? 1 : 0.5 }}>Add document type</button>
              </div>
            </div>
          )}
          {msg && <div role="status" style={{ marginTop: "8px", fontSize: "12px", padding: "6px 10px", borderRadius: "8px", background: msg.ok ? C.greenLight : C.redLight, color: msg.ok ? C.greenDark : C.redDark }}>{msg.text}</div>}
        </div>
      )}
    </div>
  );
}
