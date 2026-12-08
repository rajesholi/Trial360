"use client";
// Document Template Center (Part 23, STG-06). The organisation's templates per TMF artifact. Administrators and TMF
// leads add and retire them with a reason (audited); everyone can download them and start a document from one in
// Document Intake. Templates are never deleted and a template's file never changes (a new file is a new template).
import { useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "../../lib/supabase";
import { ApiClientError, apiFetch } from "../../lib/api/client";

type Template = { id: string; artifact_num: string; name: string; description: string | null; version_label: string | null; file_name: string;
  file_size_bytes: number; status: "active" | "retired"; created_at: string; row_version: number };
type Artifact = { a: string; an: string; z: string };

const C = {
  orange: "#F97316", text: "#111827", textSec: "#374151", textMuted: "#6B7280", border: "#E5EDF6", bg: "#F8FAFC", bgCard: "#FFFFFF",
  greenDark: "#065F46", greenLight: "#ECFDF5", redDark: "#991B1B", redLight: "#FEF2F2", amberLight: "#FFFBEB", amberDark: "#92400E",
};
const card: React.CSSProperties = { background: C.bgCard, border: `0.5px solid ${C.border}`, borderRadius: "12px", padding: "14px 16px" };
const input: React.CSSProperties = { width: "100%", fontSize: "12px", padding: "6px 8px", border: `0.5px solid ${C.border}`, borderRadius: "6px", boxSizing: "border-box", fontFamily: "inherit" };
const btn = (bg: string, color: string): React.CSSProperties => ({ fontSize: "12px", fontWeight: 600, padding: "6px 12px", background: bg, color, border: `0.5px solid ${C.border}`, borderRadius: "8px", cursor: "pointer" });
const ACCEPT = ".pdf,.docx,.xlsx,.pptx";
const kb = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

async function sha256Hex(file: File) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export default function TemplateCenter({ orgId, artifacts, canEdit }: { orgId: string; artifacts: Artifact[]; canEdit: boolean }) {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<Template[] | null>(null);
  const [reloads, setReloads] = useState(0);
  const [showRetired, setShowRetired] = useState(false);
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ artifact_num: "", name: "", version_label: "", description: "", reason: "" });
  const [file, setFile] = useState<File | null>(null);
  const [retiring, setRetiring] = useState<{ t: Template; reason: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    apiFetch<{ data: Template[] }>(`/templates?status=all`).then((r) => { if (!cancelled) setList(r.data); }).catch((e) => setMsg({ ok: false, text: (e as Error).message }));
    return () => { cancelled = true; };
  }, [open, reloads]);

  const sorted = useMemo(() => artifacts.slice().sort((a, b) => a.a.localeCompare(b.a, undefined, { numeric: true })), [artifacts]);
  const artName = (a: string) => artifacts.find((x) => x.a === a)?.an ?? "";
  const shown = (list ?? []).filter((t) => showRetired || t.status === "active");
  const active = (list ?? []).filter((t) => t.status === "active").length;
  const fileOk = !!file && /\.(pdf|docx|xlsx|pptx)$/i.test(file.name) && file.size <= 30 * 1024 * 1024;
  const valid = !!form.artifact_num && form.name.trim().length > 0 && fileOk && form.reason.trim().length >= 3;

  async function add() {
    if (!file) return;
    setBusy(true); setMsg(null);
    try {
      const hash = await sha256Hex(file);
      const ext = file.name.split(".").pop()!.toLowerCase();
      const path = `${orgId}/templates/${hash}.${ext}`;
      const { error } = await supabase.storage.from("Documents").upload(path, file);
      if (error && !/already exists|duplicate/i.test(error.message) && String((error as { statusCode?: unknown }).statusCode) !== "409") throw new Error(error.message);
      await apiFetch("/templates", { method: "POST", body: JSON.stringify({
        artifact_num: form.artifact_num, name: form.name.trim(), version_label: form.version_label.trim() || null, description: form.description.trim() || null,
        file_path: path, file_name: file.name, file_type: file.type || null, file_size_bytes: file.size, file_hash: hash, change_reason: form.reason.trim(),
      }) });
      setMsg({ ok: true, text: `Template "${form.name.trim()}" added.` });
      setAdding(false); setFile(null); setForm({ artifact_num: "", name: "", version_label: "", description: "", reason: "" });
      setReloads((n) => n + 1);
    } catch (e) { setMsg({ ok: false, text: e instanceof ApiClientError ? e.message : (e as Error).message }); }
    setBusy(false);
  }

  async function setStatus(t: Template, status: "active" | "retired", reason: string) {
    setBusy(true); setMsg(null);
    try {
      await apiFetch(`/templates/${t.id}`, { method: "PATCH", body: JSON.stringify({ status, row_version: t.row_version, change_reason: reason.trim() }) });
      setMsg({ ok: true, text: `"${t.name}" ${status === "retired" ? "retired" : "reactivated"}.` });
      setRetiring(null); setReloads((n) => n + 1);
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    setBusy(false);
  }

  async function download(t: Template) {
    try {
      const r = await apiFetch<{ url: string }>(`/templates/${t.id}/download`, { method: "POST" });
      window.open(r.url, "_blank", "noopener");
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
  }

  return (
    <div style={{ ...card, marginTop: "14px" }}>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} style={{ display: "flex", alignItems: "center", gap: "8px", width: "100%", background: "none", border: "none", cursor: "pointer", padding: 0, fontFamily: "inherit", textAlign: "left" }}>
        <i className={`ti ti-chevron-${open ? "down" : "right"}`} />
        <span style={{ fontSize: "13px", fontWeight: 600, color: C.text, flex: 1 }}>Document templates</span>
        {list && <span style={{ fontSize: "11px", color: C.textMuted }}>{active} active</span>}
      </button>
      {open && (
        <div style={{ marginTop: "10px" }}>
          <div style={{ fontSize: "12px", color: C.textMuted, marginBottom: "10px" }}>
            Standard forms per document type (PDF, Word, Excel or PowerPoint). Anyone can start a document from a template with &quot;Add from template&quot; in Document Intake. Applies to all studies of the organisation.
          </div>
          {!list && <div style={{ fontSize: "12px", color: C.textMuted }}>Loading…</div>}
          {list && shown.length === 0 && <div style={{ fontSize: "12px", color: C.textMuted, padding: "10px", background: C.bg, borderRadius: "8px" }}>No templates yet.{canEdit ? " Add the first one below." : ""}</div>}
          {shown.length > 0 && (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
                <thead><tr style={{ background: C.bg, borderBottom: `0.5px solid ${C.border}` }}>
                  {["Template", "Document type", "Version", "File", "Status", ""].map((h) => <th key={h} style={{ textAlign: "left", padding: "7px 10px", fontSize: "11px", fontWeight: 600, color: C.textSec }}>{h}</th>)}
                </tr></thead>
                <tbody>
                  {shown.map((t) => (
                    <tr key={t.id} style={{ borderBottom: `0.5px solid ${C.border}` }}>
                      <td style={{ padding: "7px 10px", color: C.text }}>{t.name}{t.description && <div style={{ fontSize: "11px", color: C.textMuted }}>{t.description}</div>}</td>
                      <td style={{ padding: "7px 10px", color: C.textSec }}>{t.artifact_num} {artName(t.artifact_num)}</td>
                      <td style={{ padding: "7px 10px", color: C.textSec }}>{t.version_label ?? "-"}</td>
                      <td style={{ padding: "7px 10px", color: C.textSec }}>{t.file_name} · {kb(t.file_size_bytes)}</td>
                      <td style={{ padding: "7px 10px" }}>
                        <span style={{ fontSize: "10px", fontWeight: 600, padding: "2px 8px", borderRadius: "20px", background: t.status === "active" ? C.greenLight : C.bg, color: t.status === "active" ? C.greenDark : C.textMuted }}>{t.status === "active" ? "Active" : "Retired"}</span>
                      </td>
                      <td style={{ padding: "7px 10px", whiteSpace: "nowrap", textAlign: "right" }}>
                        <button aria-label={`Download ${t.name}`} onClick={() => download(t)} style={btn(C.bgCard, C.textSec)}><i className="ti ti-download" /></button>{" "}
                        {canEdit && <button onClick={() => setRetiring({ t, reason: "" })} style={btn(C.bgCard, C.textSec)}>{t.status === "active" ? "Retire" : "Reactivate"}</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {(list ?? []).some((t) => t.status === "retired") && (
            <label style={{ fontSize: "11px", color: C.textMuted, display: "flex", gap: "4px", alignItems: "center", marginTop: "6px" }}>
              <input type="checkbox" checked={showRetired} onChange={(e) => setShowRetired(e.target.checked)} /> Show retired templates
            </label>
          )}

          {retiring && (
            <div style={{ marginTop: "10px", background: C.bg, borderRadius: "8px", padding: "10px" }}>
              <label style={{ fontSize: "11px", fontWeight: 600, color: C.textSec, display: "block", marginBottom: "4px" }}>Reason to {retiring.t.status === "active" ? "retire" : "reactivate"} &quot;{retiring.t.name}&quot;</label>
              <input aria-label="Reason for the template change" value={retiring.reason} onChange={(e) => setRetiring({ ...retiring, reason: e.target.value })} maxLength={2000} style={input} />
              <div style={{ fontSize: "11px", color: C.textMuted, margin: "6px 0" }}>
                What happens next: {retiring.t.status === "active" ? "the template can no longer be used to start documents; documents already made from it are not changed. It stays listed as retired." : "the template can be used again."} The change is recorded in the audit trail.
              </div>
              <div style={{ display: "flex", gap: "8px" }}>
                <button onClick={() => setRetiring(null)} style={btn(C.bgCard, C.textSec)}>Cancel</button>
                <button disabled={busy || retiring.reason.trim().length < 3} onClick={() => setStatus(retiring.t, retiring.t.status === "active" ? "retired" : "active", retiring.reason)}
                  style={{ ...btn(C.orange, "#fff"), opacity: busy || retiring.reason.trim().length < 3 ? 0.5 : 1 }}>{retiring.t.status === "active" ? "Retire template" : "Reactivate template"}</button>
              </div>
            </div>
          )}

          {canEdit && !adding && <button onClick={() => setAdding(true)} style={{ ...btn(C.bgCard, C.textSec), marginTop: "10px" }}><i className="ti ti-plus" /> Add template</button>}
          {canEdit && adding && (
            <div style={{ marginTop: "10px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: "8px", background: C.bg, borderRadius: "8px", padding: "10px" }}>
              <label style={{ fontSize: "11px", color: C.textSec }}>Document type
                <select aria-label="Template document type" value={form.artifact_num} onChange={(e) => setForm({ ...form, artifact_num: e.target.value })} style={input}>
                  <option value="">Choose…</option>
                  {sorted.map((a) => <option key={a.a} value={a.a}>{a.a} - {a.an}</option>)}
                </select>
              </label>
              <label style={{ fontSize: "11px", color: C.textSec }}>Name<input aria-label="Template name" value={form.name} maxLength={200} onChange={(e) => setForm({ ...form, name: e.target.value })} style={input} /></label>
              <label style={{ fontSize: "11px", color: C.textSec }}>Version<input aria-label="Template version" value={form.version_label} maxLength={50} onChange={(e) => setForm({ ...form, version_label: e.target.value })} style={input} placeholder="e.g. 2.0" /></label>
              <label style={{ gridColumn: "1 / -1", fontSize: "11px", color: C.textSec }}>Description (optional)<input value={form.description} maxLength={1000} onChange={(e) => setForm({ ...form, description: e.target.value })} style={input} /></label>
              <div style={{ gridColumn: "1 / -1", fontSize: "11px", color: C.textSec }}>
                <button type="button" onClick={() => fileRef.current?.click()} style={btn(C.bgCard, C.textSec)}><i className="ti ti-upload" /> Choose file</button>{" "}
                {file ? `${file.name} · ${kb(file.size)}` : "PDF, .docx, .xlsx or .pptx, up to 30 MB"}
                <input ref={fileRef} aria-label="Template file" type="file" accept={ACCEPT} style={{ display: "none" }} onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ""; }} />
                {file && !fileOk && <div style={{ color: C.redDark, marginTop: "4px" }}>Choose a PDF, Word (.docx), Excel (.xlsx) or PowerPoint (.pptx) file up to 30 MB.</div>}
              </div>
              <label style={{ gridColumn: "1 / -1", fontSize: "11px", color: C.textSec }}>Reason for adding<input aria-label="Reason for adding the template" value={form.reason} maxLength={2000} onChange={(e) => setForm({ ...form, reason: e.target.value })} style={input} placeholder="e.g. Approved site form v2" /></label>
              <div style={{ gridColumn: "1 / -1", fontSize: "11px", color: C.textMuted }}>
                What happens next: the file is checked on the server and becomes available to every study under {form.artifact_num || "the chosen type"}. Its file can&apos;t be changed later; to update it, add a new template and retire this one.
              </div>
              <div style={{ gridColumn: "1 / -1", display: "flex", gap: "8px" }}>
                <button onClick={() => { setAdding(false); setFile(null); }} style={btn(C.bgCard, C.textSec)}>Cancel</button>
                <button disabled={!valid || busy} onClick={add} style={{ ...btn(C.orange, "#fff"), opacity: valid && !busy ? 1 : 0.5 }}>{busy ? "Adding…" : "Add template"}</button>
              </div>
            </div>
          )}
          {msg && <div role="status" style={{ marginTop: "8px", fontSize: "12px", padding: "6px 10px", borderRadius: "8px", background: msg.ok ? C.greenLight : C.redLight, color: msg.ok ? C.greenDark : C.redDark }}>{msg.text}</div>}
        </div>
      )}
    </div>
  );
}
