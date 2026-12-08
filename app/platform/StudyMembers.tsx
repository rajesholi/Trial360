"use client";
// Study members (Part 35, docs/part35-plan.md D158–D165): the people who work on this study. Invite someone new to this
// study only, or add an existing study user; remove with a reason (audited, never deleted). Leadership sees every study
// and is listed read-only — it is added in User management at platform level. CRO staff are on the CRO tab.
import { useEffect, useState } from "react";
import { ApiClientError, apiFetch } from "../../lib/api/client";

type Status = "active" | "expired" | "revoked";
type Member = {
  id: string; email: string; full_name: string | null; role: string; status: Status; expires_at: string | null;
  added_at: string | null; added_by: string | null; deactivated_at: string | null; deactivation_reason: string | null;
};
type Invitation = { id: string; email: string; full_name: string | null; role: string; expires_at: string };
type Leader = { user_id: string; email: string; full_name: string | null; role: string };
type Data = { members: Member[]; invitations: Invitation[]; leadership: Leader[]; roles: string[] };

const C = {
  orange: "#F97316", text: "#111827", textSec: "#374151", textMuted: "#6B7280",
  border: "#E5EDF6", bg: "#F8FAFC", bgCard: "#FFFFFF", greenDark: "#065F46", greenLight: "#ECFDF5",
  amberDark: "#92400E", amberLight: "#FFFBEB", redDark: "#991B1B", redLight: "#FEF2F2", gray: "#4B5563", grayLight: "#F3F4F6",
  blue: "#1D4ED8", blueLight: "#EFF6FF",
};
const card: React.CSSProperties = { background: C.bgCard, border: `0.5px solid ${C.border}`, borderRadius: "12px", padding: "14px 16px" };
const btn = (bg: string, color: string): React.CSSProperties => ({ fontSize: "12px", fontWeight: 600, padding: "6px 12px", background: bg, color, border: `0.5px solid ${C.border}`, borderRadius: "8px", cursor: "pointer" });
const input: React.CSSProperties = { width: "100%", fontSize: "13px", padding: "8px 10px", border: `0.5px solid ${C.border}`, borderRadius: "8px", fontFamily: "inherit", boxSizing: "border-box", background: C.bgCard };
const th: React.CSSProperties = { textAlign: "left", padding: "8px 10px", fontSize: "11px", fontWeight: 600, color: C.textSec, whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "8px 10px", fontSize: "12px", color: C.text, borderTop: `0.5px solid ${C.border}`, verticalAlign: "top" };
const pill = (fg: string, bg: string): React.CSSProperties => ({ fontSize: "10px", fontWeight: 600, padding: "3px 9px", borderRadius: "20px", color: fg, background: bg });
const STATUS: Record<Status, { label: string; fg: string; bg: string }> = {
  active: { label: "Active", fg: C.greenDark, bg: C.greenLight }, expired: { label: "Expired", fg: C.amberDark, bg: C.amberLight }, revoked: { label: "Removed", fg: C.gray, bg: C.grayLight },
};
const day = (iso: string | null) => (iso ? iso.slice(0, 10) : "-");
const errText = (e: unknown) => (e instanceof ApiClientError ? e.message : "Something went wrong. Try again.");

function Modal({ title, onClose, onSave, saving, canSave, saveLabel, next, children }: {
  title: string; onClose: () => void; onSave: () => void; saving: boolean; canSave: boolean; saveLabel: string; next: string; children: React.ReactNode;
}) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: "20px" }}>
      <div role="dialog" aria-label={title} style={{ background: C.bgCard, borderRadius: "14px", padding: "24px", width: "100%", maxWidth: "500px", maxHeight: "85vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "16px" }}>
          <div style={{ fontSize: "15px", fontWeight: 600, color: C.text }}>{title}</div>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", fontSize: "20px", cursor: "pointer", color: C.textMuted }}>×</button>
        </div>
        {children}
        <div style={{ fontSize: "11px", color: C.textMuted, background: C.bg, borderRadius: "8px", padding: "8px 10px", marginTop: "6px" }}>What happens next: {next}</div>
        <div style={{ display: "flex", gap: "8px", marginTop: "16px" }}>
          <button onClick={onClose} style={{ flex: 1, padding: "10px", border: `0.5px solid ${C.border}`, borderRadius: "8px", background: C.bgCard, cursor: "pointer", fontSize: "13px" }}>Cancel</button>
          <button onClick={onSave} disabled={saving || !canSave} style={{ flex: 2, padding: "10px", background: C.orange, color: "#fff", border: "none", borderRadius: "8px", cursor: saving || !canSave ? "default" : "pointer", fontSize: "13px", fontWeight: 600, opacity: saving || !canSave ? 0.5 : 1 }}>{saving ? "Saving…" : saveLabel}</button>
        </div>
      </div>
    </div>
  );
}
const Field = ({ label, error, hint, children }: { label: string; error?: string | null; hint?: string; children: React.ReactNode }) => (
  <div style={{ marginBottom: "12px" }}>
    <label style={{ fontSize: "11px", fontWeight: 600, color: C.textSec, display: "block", marginBottom: "5px" }}>{label}</label>
    {children}
    {hint && !error && <div style={{ fontSize: "11px", color: C.textMuted, marginTop: "4px" }}>{hint}</div>}
    {error && <div style={{ fontSize: "11px", color: C.redDark, marginTop: "4px" }}>{error}</div>}
  </div>
);

export default function StudyMembers({ study, canManage }: { study: { id: string; study_id: string }; canManage: boolean }) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);
  const [modal, setModal] = useState<null | { kind: "invite" } | { kind: "remove"; member: Member }>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!canManage) return;
    let cancelled = false;
    apiFetch<Data>(`/studies/${study.id}/team`)
      .then((d) => { if (!cancelled) { setData(d); setError(null); } })
      .catch((e) => { if (!cancelled) setError(errText(e)); });
    return () => { cancelled = true; };
  }, [study.id, reloads, canManage]);
  const done = (msg: string) => { setModal(null); setNotice(msg); setReloads((n) => n + 1); };

  if (!canManage) {
    return <div style={{ padding: "1.25rem", fontSize: "12px", color: C.textMuted }}>Only a System Administrator, Sponsor Admin or TMF Lead can manage the members of a study.</div>;
  }
  return (
    <div style={{ padding: "1.25rem", display: "flex", flexDirection: "column", gap: "14px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: "16px", fontWeight: 600, color: C.text }}>Study members · {study.study_id}</div>
          <div style={{ fontSize: "12px", color: C.textMuted }}>People added here see study {study.study_id} only. Leadership sees every study and is added in User management.</div>
        </div>
        <button style={btn(C.orange, "#fff")} onClick={() => setModal({ kind: "invite" })} disabled={!data}><i className="ti ti-user-plus" /> Invite to this study</button>
      </div>
      {notice && <div role="status" style={{ ...card, background: C.greenLight, color: C.greenDark, fontSize: "12px" }}>{notice}</div>}
      {error && <div role="alert" style={{ ...card, background: C.redLight, color: C.redDark, fontSize: "12px" }}>{error}</div>}
      {!data && !error && <div style={{ fontSize: "12px", color: C.textMuted }}>Loading study members…</div>}

      {data && (<>
        <div style={{ ...card, padding: 0, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr style={{ background: C.bg }}>{["Person", "Role", "Status", "Added", ""].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {data.members.map((m) => (
                <tr key={m.id}>
                  <td style={td}><b>{m.full_name || m.email}</b><div style={{ fontSize: "11px", color: C.textMuted }}>{m.email}</div></td>
                  <td style={td}>{m.role}</td>
                  <td style={td}>
                    <span style={pill(STATUS[m.status].fg, STATUS[m.status].bg)}>{STATUS[m.status].label}</span>
                    {m.status === "revoked" && m.deactivation_reason && <div style={{ fontSize: "11px", color: C.textMuted, marginTop: "4px" }}>{m.deactivation_reason}</div>}
                  </td>
                  <td style={td}>{day(m.added_at)}<div style={{ fontSize: "11px", color: C.textMuted }}>{m.added_by ?? ""}</div></td>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>
                    {m.status === "active" && <button style={btn(C.bgCard, C.redDark)} onClick={() => setModal({ kind: "remove", member: m })}>Remove from study</button>}
                  </td>
                </tr>
              ))}
              {data.invitations.map((i) => (
                <tr key={i.id}>
                  <td style={td}><b>{i.full_name || i.email}</b><div style={{ fontSize: "11px", color: C.textMuted }}>{i.email}</div></td>
                  <td style={td}>{i.role}</td>
                  <td style={td}><span style={pill(C.amberDark, C.amberLight)}>Invited</span>
                    <div style={{ fontSize: "11px", color: C.textMuted, marginTop: "4px" }}>link valid until {day(i.expires_at)}</div></td>
                  <td style={td}>-</td><td style={td} />
                </tr>
              ))}
              {data.members.length === 0 && data.invitations.length === 0 && (
                <tr><td style={{ ...td, textAlign: "center", color: C.textMuted, padding: "2rem" }} colSpan={5}>No study members yet. Invite the people who work on {study.study_id}.</td></tr>
              )}
            </tbody>
          </table>
        </div>

        <div style={card}>
          <div style={{ fontSize: "13px", fontWeight: 600, color: C.text, marginBottom: "4px" }}>Leadership: access to all studies</div>
          <div style={{ fontSize: "11px", color: C.textMuted, marginBottom: "8px" }}>Managed in User management at platform level.</div>
          {data.leadership.length === 0 ? <div style={{ fontSize: "12px", color: C.textMuted }}>No leadership users.</div> : (
            <div style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>
              {data.leadership.map((l) => (
                <span key={l.user_id} title={l.email} style={pill(C.blue, C.blueLight)}>{l.full_name || l.email} · {l.role}</span>
              ))}
            </div>
          )}
        </div>
      </>)}

      {modal?.kind === "invite" && data && <Invite study={study} roles={data.roles} onClose={() => setModal(null)} onDone={done} />}
      {modal?.kind === "remove" && <Remove study={study} member={modal.member} onClose={() => setModal(null)} onDone={done} />}
    </div>
  );
}

function Invite({ study, roles, onClose, onDone }: { study: { id: string; study_id: string }; roles: string[]; onClose: () => void; onDone: (msg: string) => void }) {
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [role, setRole] = useState(roles.includes("CRA") ? "CRA" : roles[0] ?? "");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const emailOk = /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim());

  async function save() {
    setSaving(true); setErr(null);
    try {
      const r = await apiFetch<{ kind: string; emailed?: boolean; inviteUrl?: string; note?: string | null }>(`/studies/${study.id}/team`, {
        method: "POST", body: JSON.stringify({ email: email.trim(), full_name: name.trim(), role }),
      });
      if (r.kind === "invitation" && !r.emailed && r.inviteUrl) { setLink(r.inviteUrl); return; }
      onDone(r.kind === "member" ? `${email.trim()} added to ${study.study_id}.${r.note ? ` ${r.note}` : ""}` : `Invitation sent to ${email.trim()}.`);
    } catch (e) { setErr(errText(e)); } finally { setSaving(false); }
  }

  if (link) {
    return (
      <Modal title="Invitation created" onClose={() => onDone(`Invitation created for ${email.trim()}.`)} onSave={() => onDone(`Invitation created for ${email.trim()}.`)} saving={false} canSave saveLabel="Done"
        next={`the person sets their own password with this single-use link and then sees only ${study.study_id}.`}>
        <div style={{ fontSize: "12px", color: C.textSec, marginBottom: "8px" }}>Email delivery is not set up, so pass this link on securely:</div>
        <input readOnly value={link} style={input} onFocus={(e) => e.currentTarget.select()} aria-label="Invitation link" />
      </Modal>
    );
  }
  return (
    <Modal title={`Invite to ${study.study_id}`} onClose={onClose} onSave={save} saving={saving} canSave={emailOk && !!role} saveLabel="Invite"
      next={`someone new receives a link to set their password and then sees only ${study.study_id}; someone who already has an account is added to ${study.study_id} straight away and keeps their role. The change is recorded in the audit trail.`}>
      <Field label="Email" error={email && !emailOk ? "Enter a valid email address" : null}><input value={email} onChange={(e) => setEmail(e.target.value)} style={input} placeholder="name@company.com" aria-label="Email" /></Field>
      <Field label="Full name (for new people)"><input value={name} onChange={(e) => setName(e.target.value)} maxLength={200} style={input} aria-label="Full name" /></Field>
      <Field label="Role" hint="Leadership roles (all studies) are invited in User management.">
        <select value={role} onChange={(e) => setRole(e.target.value)} style={input} aria-label="Role">
          {roles.map((r) => <option key={r} value={r}>{r}</option>)}
        </select>
      </Field>
      {err && <div role="alert" style={{ fontSize: "12px", color: C.redDark }}>{err}</div>}
    </Modal>
  );
}

function Remove({ study, member, onClose, onDone }: { study: { id: string; study_id: string }; member: Member; onClose: () => void; onDone: (msg: string) => void }) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    setSaving(true); setErr(null);
    try {
      await apiFetch(`/study-members/${member.id}`, { method: "PATCH", body: JSON.stringify({ action: "revoke", reason: reason.trim() }) });
      onDone(`${member.email} removed from ${study.study_id}.`);
    } catch (e) { setErr(errText(e)); } finally { setSaving(false); }
  }
  return (
    <Modal title={`Remove from ${study.study_id} · ${member.email}`} onClose={onClose} onSave={save} saving={saving} canSave={reason.trim().length >= 3} saveLabel="Remove from study"
      next={`${member.email} loses access to ${study.study_id} at once. Their account and other studies are not affected; the membership and your reason stay in the audit trail.`}>
      <Field label="Reason" error={reason && reason.trim().length < 3 ? "Give a reason of at least 3 characters" : null}>
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} maxLength={2000} rows={3} style={{ ...input, resize: "vertical" }} aria-label="Reason" />
      </Field>
      {err && <div role="alert" style={{ fontSize: "12px", color: C.redDark }}>{err}</div>}
    </Modal>
  );
}
