"use client";
// Ingestion API keys (Part 26, MIG-10). Administrators create named keys for other systems (CTMS, eQMS, safety) to send
// documents into Document Intake, and revoke them with a reason. A key is shown once; only its hash is stored.
import { useEffect, useState } from "react";
import { apiFetch } from "../../lib/api/client";

type Key = { id: string; name: string; key_prefix: string; last_used_at: string | null; revoked_at: string | null; revoke_reason: string | null; created_at: string };

const C = { text: "#111827", textSec: "#374151", textMuted: "#6B7280", border: "#E5EDF6", bg: "#F8FAFC", bgCard: "#FFFFFF", orange: "#F97316",
  greenDark: "#065F46", greenLight: "#ECFDF5", redDark: "#991B1B", redLight: "#FEF2F2", amberDark: "#92400E", amberLight: "#FFFBEB" };
const card: React.CSSProperties = { background: C.bgCard, border: `0.5px solid ${C.border}`, borderRadius: "12px", padding: "14px 16px" };
const input: React.CSSProperties = { width: "100%", fontSize: "12px", padding: "6px 8px", border: `0.5px solid ${C.border}`, borderRadius: "6px", boxSizing: "border-box", fontFamily: "inherit" };
const btn = (bg: string, color: string): React.CSSProperties => ({ fontSize: "12px", fontWeight: 600, padding: "6px 12px", background: bg, color, border: `0.5px solid ${C.border}`, borderRadius: "8px", cursor: "pointer" });
const when = (s: string | null) => (s ? new Date(s).toLocaleString() : "-");

export default function ApiKeys() {
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<Key[] | null>(null);
  const [reloads, setReloads] = useState(0);
  const [form, setForm] = useState<{ name: string; reason: string } | null>(null);
  const [revoking, setRevoking] = useState<{ k: Key; reason: string } | null>(null);
  const [created, setCreated] = useState<{ name: string; key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    apiFetch<{ data: Key[] }>("/api-keys").then((r) => { if (!cancelled) setList(r.data); }).catch((e) => setMsg({ ok: false, text: (e as Error).message }));
    return () => { cancelled = true; };
  }, [open, reloads]);

  async function create() {
    if (!form) return;
    setBusy(true); setMsg(null);
    try {
      const r = await apiFetch<{ key: string; name: string }>("/api-keys", { method: "POST", body: JSON.stringify({ name: form.name.trim(), reason: form.reason.trim() }) });
      setCreated({ name: r.name, key: r.key }); setForm(null); setReloads((n) => n + 1);
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    setBusy(false);
  }
  async function revoke() {
    if (!revoking) return;
    setBusy(true); setMsg(null);
    try {
      await apiFetch(`/api-keys/${revoking.k.id}/revoke`, { method: "POST", body: JSON.stringify({ reason: revoking.reason.trim() }) });
      setMsg({ ok: true, text: `Key "${revoking.k.name}" revoked.` }); setRevoking(null); setReloads((n) => n + 1);
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    setBusy(false);
  }

  return (
    <div style={{ ...card, marginTop: "14px" }}>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} style={{ display: "flex", alignItems: "center", gap: "8px", width: "100%", background: "none", border: "none", cursor: "pointer", padding: 0, fontFamily: "inherit", textAlign: "left" }}>
        <i className={`ti ti-chevron-${open ? "down" : "right"}`} />
        <span style={{ fontSize: "13px", fontWeight: 600, color: C.text, flex: 1 }}>Ingestion API keys</span>
        {list && <span style={{ fontSize: "11px", color: C.textMuted }}>{list.filter((k) => !k.revoked_at).length} active</span>}
      </button>
      {open && (
        <div style={{ marginTop: "10px" }}>
          <div style={{ fontSize: "12px", color: C.textMuted, marginBottom: "10px" }}>
            Other systems (CTMS, eQMS, safety) can send documents into Document Intake with a key: <code>POST /api/v1/ingest/uploads</code>, upload the file,
            then <code>POST /api/v1/ingest/documents</code>, with the key in the <code>X-API-Key</code> header. The files are checked like uploads and wait in intake
            for your team to index and file. See the ingestion API guide (docs/api/ingestion.md).
          </div>
          {created && (
            <div role="status" style={{ background: C.amberLight, color: C.amberDark, borderRadius: "8px", padding: "10px", marginBottom: "10px", fontSize: "12px" }}>
              <b>Copy the key for &quot;{created.name}&quot; now.</b> It is shown only once and cannot be recovered.
              <div style={{ display: "flex", gap: "6px", marginTop: "6px" }}>
                <input aria-label="New API key" readOnly value={created.key} style={{ ...input, fontFamily: "monospace" }} onFocus={(e) => e.target.select()} />
                <button onClick={() => { void navigator.clipboard?.writeText(created.key); }} style={btn(C.bgCard, C.textSec)}>Copy</button>
                <button onClick={() => setCreated(null)} style={btn(C.bgCard, C.textSec)}>Done</button>
              </div>
            </div>
          )}
          {!list && <div style={{ fontSize: "12px", color: C.textMuted }}>Loading…</div>}
          {list && list.length === 0 && <div style={{ fontSize: "12px", color: C.textMuted, padding: "10px", background: C.bg, borderRadius: "8px" }}>No API keys yet.</div>}
          {list && list.length > 0 && (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
                <thead><tr style={{ background: C.bg }}>{["Name", "Key", "Created", "Last used", "Status", ""].map((h) => <th key={h} style={{ textAlign: "left", padding: "7px 10px", fontSize: "11px", fontWeight: 600, color: C.textSec }}>{h}</th>)}</tr></thead>
                <tbody>
                  {list.map((k) => (
                    <tr key={k.id} style={{ borderTop: `0.5px solid ${C.border}` }}>
                      <td style={{ padding: "7px 10px" }}>{k.name}</td>
                      <td style={{ padding: "7px 10px", fontFamily: "monospace", color: C.textSec }}>{k.key_prefix}…</td>
                      <td style={{ padding: "7px 10px", color: C.textSec }}>{when(k.created_at)}</td>
                      <td style={{ padding: "7px 10px", color: C.textSec }}>{when(k.last_used_at)}</td>
                      <td style={{ padding: "7px 10px" }}>{k.revoked_at
                        ? <span title={k.revoke_reason ?? ""} style={{ fontSize: "10px", fontWeight: 600, padding: "2px 8px", borderRadius: "20px", background: C.redLight, color: C.redDark }}>Revoked</span>
                        : <span style={{ fontSize: "10px", fontWeight: 600, padding: "2px 8px", borderRadius: "20px", background: C.greenLight, color: C.greenDark }}>Active</span>}</td>
                      <td style={{ padding: "7px 10px", textAlign: "right" }}>{!k.revoked_at && <button onClick={() => setRevoking({ k, reason: "" })} style={btn(C.bgCard, C.redDark)}>Revoke</button>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {revoking && (
            <div style={{ marginTop: "10px", background: C.bg, borderRadius: "8px", padding: "10px" }}>
              <input aria-label="Reason for revoking the key" value={revoking.reason} onChange={(e) => setRevoking({ ...revoking, reason: e.target.value })} maxLength={2000} placeholder="Reason (audited)" style={input} />
              <div style={{ fontSize: "11px", color: C.textMuted, margin: "6px 0" }}>What happens next: &quot;{revoking.k.name}&quot; stops working at once and for good. Items it already sent stay in intake.</div>
              <div style={{ display: "flex", gap: "8px" }}>
                <button onClick={() => setRevoking(null)} style={btn(C.bgCard, C.textSec)}>Cancel</button>
                <button disabled={busy || revoking.reason.trim().length < 3} onClick={revoke} style={{ ...btn(C.redDark, "#fff"), opacity: busy || revoking.reason.trim().length < 3 ? 0.5 : 1 }}>Revoke key</button>
              </div>
            </div>
          )}
          {!form && <button onClick={() => setForm({ name: "", reason: "" })} style={{ ...btn(C.bgCard, C.textSec), marginTop: "10px" }}><i className="ti ti-key" /> Create API key</button>}
          {form && (
            <div style={{ marginTop: "10px", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "8px", background: C.bg, borderRadius: "8px", padding: "10px" }}>
              <label style={{ fontSize: "11px", color: C.textSec }}>Name (the sending system)<input aria-label="API key name" value={form.name} maxLength={100} onChange={(e) => setForm({ ...form, name: e.target.value })} style={input} placeholder="e.g. CTMS production" /></label>
              <label style={{ fontSize: "11px", color: C.textSec }}>Reason<input aria-label="Reason for creating the key" value={form.reason} maxLength={2000} onChange={(e) => setForm({ ...form, reason: e.target.value })} style={input} /></label>
              <div style={{ gridColumn: "1 / -1", fontSize: "11px", color: C.textMuted }}>What happens next: a key is created for your organisation that can only send documents into Document Intake. It is shown once.</div>
              <div style={{ gridColumn: "1 / -1", display: "flex", gap: "8px" }}>
                <button onClick={() => setForm(null)} style={btn(C.bgCard, C.textSec)}>Cancel</button>
                <button disabled={busy || form.name.trim().length < 2 || form.reason.trim().length < 3} onClick={create}
                  style={{ ...btn(C.orange, "#fff"), opacity: busy || form.name.trim().length < 2 || form.reason.trim().length < 3 ? 0.5 : 1 }}>Create key</button>
              </div>
            </div>
          )}
          {msg && <div role="status" style={{ marginTop: "8px", fontSize: "12px", padding: "6px 10px", borderRadius: "8px", background: msg.ok ? C.greenLight : C.redLight, color: msg.ok ? C.greenDark : C.redDark }}>{msg.text}</div>}
        </div>
      )}
    </div>
  );
}
