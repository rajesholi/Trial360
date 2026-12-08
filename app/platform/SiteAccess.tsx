"use client";
// Site access for the study team (Part 25, USR-06). A member can be limited to some sites of the study: they then see
// those sites' records plus study-level records and those of their sites' countries, and can file only at their sites.
// Administrators, TMF leads and Super Users always see the whole study. Every change needs a reason and is audited.
import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "../../lib/api/client";

type Member = { id: string; email: string; full_name: string | null; role: string; site_ids: string[]; all_studies_role: boolean; party: { name: string } | null };
type Node = { id: string; label: string; value: string | null; children: Node[] };
type Site = { id: string; label: string; country: string };

const C = { text: "#111827", textSec: "#374151", textMuted: "#6B7280", border: "#E5EDF6", bg: "#F8FAFC", bgCard: "#FFFFFF", orange: "#F97316",
  green: "#065F46", greenLight: "#ECFDF5", blue: "#1E40AF", blueLight: "#EFF6FF", red: "#991B1B", redLight: "#FEF2F2" };
const card: React.CSSProperties = { background: C.bgCard, border: `0.5px solid ${C.border}`, borderRadius: "12px", padding: "14px 16px" };
const btn = (bg: string, color: string): React.CSSProperties => ({ fontSize: "12px", fontWeight: 600, padding: "5px 12px", background: bg, color, border: `0.5px solid ${C.border}`, borderRadius: "8px", cursor: "pointer" });
const input: React.CSSProperties = { width: "100%", fontSize: "12px", padding: "6px 8px", border: `0.5px solid ${C.border}`, borderRadius: "6px", boxSizing: "border-box", fontFamily: "inherit" };

export default function SiteAccess({ study }: { study: { id: string; study_id: string } }) {
  const [members, setMembers] = useState<Member[] | null>(null);
  const [sites, setSites] = useState<Site[]>([]);
  const [editing, setEditing] = useState<{ m: Member; chosen: Set<string>; reason: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(() => {
    apiFetch<{ data: Member[] }>(`/studies/${study.id}/members`).then((r) => setMembers(r.data)).catch((e) => setMsg({ ok: false, text: (e as Error).message }));
  }, [study.id]);
  useEffect(() => {
    load();
    apiFetch<{ my_trial: Node }>(`/studies/${study.id}/navigator/tree`)
      .then((t) => setSites(t.my_trial.children.flatMap((c) => c.children.map((s) => ({ id: s.value!, label: s.label, country: c.label })))))
      .catch(() => setSites([]));
  }, [study.id, load]);

  const label = (id: string) => sites.find((s) => s.id === id)?.label.split(" · ")[0] ?? "?";
  async function save() {
    if (!editing) return;
    setBusy(true); setMsg(null);
    try {
      await apiFetch(`/study-members/${editing.m.id}`, { method: "PATCH", body: JSON.stringify({ action: "set_sites", site_ids: [...editing.chosen], reason: editing.reason.trim() }) });
      setMsg({ ok: true, text: `${editing.m.email}: ${editing.chosen.size ? `${editing.chosen.size} site(s)` : "whole study"}.` });
      setEditing(null); load();
    } catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
    setBusy(false);
  }

  return (
    <div style={{ ...card, marginTop: "14px" }}>
      <div style={{ fontSize: "14px", fontWeight: 600, color: C.text }}><i className="ti ti-map-pin" /> Site access · {study.study_id}</div>
      <div style={{ fontSize: "12px", color: C.textMuted, margin: "4px 0 10px" }}>
        Limit a team member to some sites. They then see those sites&apos; documents plus study-level documents and those of their sites&apos; countries, and can file only at their sites.
        Administrators, TMF leads and Super Users always see the whole study.
      </div>
      {!members && <div style={{ fontSize: "12px", color: C.textMuted }}>Loading…</div>}
      {members && members.length === 0 && <div style={{ fontSize: "12px", color: C.textMuted }}>No study team members yet.</div>}
      {members && members.length > 0 && sites.length === 0 && <div style={{ fontSize: "12px", color: C.textMuted, marginBottom: "8px" }}>This study has no sites yet; add them in Countries &amp; sites to limit access.</div>}
      {members && members.length > 0 && (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
            <thead><tr style={{ background: C.bg }}>{["Member", "Role", "Site access", ""].map((h) => <th key={h} style={{ textAlign: "left", padding: "7px 10px", fontSize: "11px", fontWeight: 600, color: C.textSec }}>{h}</th>)}</tr></thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id} style={{ borderTop: `0.5px solid ${C.border}` }}>
                  <td style={{ padding: "7px 10px" }}>{m.full_name || m.email}<div style={{ fontSize: "11px", color: C.textMuted }}>{m.email}{m.party ? ` · ${m.party.name}` : ""}</div></td>
                  <td style={{ padding: "7px 10px", color: C.textSec }}>{m.role}</td>
                  <td style={{ padding: "7px 10px" }}>
                    {m.all_studies_role ? <span style={{ color: C.textMuted }}>Whole study (role)</span>
                      : m.site_ids.length ? <span style={{ fontSize: "11px", fontWeight: 600, padding: "2px 8px", borderRadius: "20px", background: C.blueLight, color: C.blue }}>Sites {m.site_ids.map(label).join(", ")}</span>
                      : <span style={{ fontSize: "11px", fontWeight: 600, padding: "2px 8px", borderRadius: "20px", background: C.greenLight, color: C.green }}>Whole study</span>}
                  </td>
                  <td style={{ padding: "7px 10px", textAlign: "right" }}>
                    {!m.all_studies_role && sites.length > 0 && <button aria-label={`Change site access for ${m.email}`} onClick={() => setEditing({ m, chosen: new Set(m.site_ids), reason: "" })} style={btn(C.bgCard, C.textSec)}>Change</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && (
        <div role="group" aria-label={`Site access for ${editing.m.email}`} style={{ marginTop: "10px", background: C.bg, borderRadius: "8px", padding: "10px" }}>
          <div style={{ fontSize: "12px", fontWeight: 600, color: C.text, marginBottom: "6px" }}>Sites for {editing.m.email} (none ticked = whole study)</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "10px", marginBottom: "8px" }}>
            {sites.map((s) => (
              <label key={s.id} style={{ fontSize: "12px", display: "flex", gap: "4px", alignItems: "center" }}>
                <input type="checkbox" checked={editing.chosen.has(s.id)} onChange={(e) => {
                  const next = new Set(editing.chosen); if (e.target.checked) next.add(s.id); else next.delete(s.id);
                  setEditing({ ...editing, chosen: next });
                }} /> {s.label} ({s.country})
              </label>
            ))}
          </div>
          <input aria-label="Reason for the site access change" value={editing.reason} onChange={(e) => setEditing({ ...editing, reason: e.target.value })} maxLength={2000} placeholder="Reason (audited)" style={input} />
          <div style={{ fontSize: "11px", color: C.textMuted, margin: "6px 0" }}>
            What happens next: {editing.chosen.size ? `${editing.m.email} sees only documents of the ticked site(s), plus study-level documents and those of their countries, and can file only at those sites.` : `${editing.m.email} sees the whole study again.`} The change takes effect immediately and is recorded in the audit trail.
          </div>
          <div style={{ display: "flex", gap: "8px" }}>
            <button onClick={() => setEditing(null)} style={btn(C.bgCard, C.textSec)}>Cancel</button>
            <button disabled={busy || editing.reason.trim().length < 3} onClick={save} style={{ ...btn(C.orange, "#fff"), opacity: busy || editing.reason.trim().length < 3 ? 0.5 : 1 }}>Save site access</button>
          </div>
        </div>
      )}
      {msg && <div role="status" style={{ marginTop: "8px", fontSize: "12px", padding: "6px 10px", borderRadius: "8px", background: msg.ok ? C.greenLight : C.redLight, color: msg.ok ? C.green : C.red }}>{msg.text}</div>}
    </div>
  );
}
