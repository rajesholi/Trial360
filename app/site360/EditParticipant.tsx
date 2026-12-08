'use client';
// Part 65d (docs/part65-plan.md): correct a participant's name, email, phone or language with a reason. Writes only
// through POST /api/v1/site360/participants/<id>/details; the database records what changed and why in the audit trail
// and refuses an email change once the Participant360 login exists.
import { useState } from 'react';
import { apiFetch, ApiClientError } from '../../lib/api/client';

const FONT = "'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif";
const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', muted: '#8A91A8',
  bgCard: '#FFFFFF', bgSoft: '#F7F7FA', borderStrong: '#CBD0DB', red: '#B4232C', redLight: '#FDECEC',
};
const BTN = 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)';
const inputStyle: React.CSSProperties = { display: 'block', width: '100%', marginTop: '6px', fontSize: '14px', padding: '10px 12px', border: `1px solid ${C.borderStrong}`, borderRadius: '12px', fontFamily: FONT, color: C.ink, background: C.bgCard, boxSizing: 'border-box' };
const labelStyle: React.CSSProperties = { fontSize: '13px', fontWeight: 600, display: 'block', marginBottom: '12px', color: C.ink };

type Person = { id: string; participant_code: string | null; full_name: string | null; email: string | null; phone?: string | null; language_preference?: string | null };

export default function EditParticipantDialog({ participant, emailLocked, onClose, onDone }: { participant: Person; emailLocked: boolean; onClose: () => void; onDone: () => void }) {
  const start = { full_name: participant.full_name ?? '', email: participant.email ?? '', phone: participant.phone ?? '', language_preference: participant.language_preference === 'es' ? 'es' : 'en' };
  const [v, setV] = useState(start);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const changed = (Object.keys(start) as (keyof typeof start)[]).filter((k) => v[k].trim() !== start[k].trim());
  const emailOk = v.email.trim() === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim());
  const ok = v.full_name.trim().length > 0 && emailOk && changed.length > 0 && reason.trim().length >= 3;
  const set = (k: keyof typeof start) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });
  const LABEL: Record<keyof typeof start, string> = { full_name: 'name', email: 'email', phone: 'phone', language_preference: 'language' };

  async function save() {
    setBusy(true); setError('');
    try {
      await apiFetch(`/site360/participants/${participant.id}/details`, { method: 'POST', body: JSON.stringify({ ...v, reason: reason.trim() }) });
      onDone();
    } catch (e) { setError(e instanceof ApiClientError ? e.message : 'The details could not be saved. Please try again.'); }
    setBusy(false);
  }

  return (
    <div role="dialog" aria-modal="true" aria-label="Edit participant details" style={{ position: 'fixed', inset: 0, background: 'rgba(31,43,77,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div style={{ background: C.bgCard, borderRadius: '20px', padding: '26px', width: '100%', maxWidth: '520px', maxHeight: '88vh', overflowY: 'auto', boxShadow: '0 30px 60px -30px rgba(31,43,77,.5)', fontFamily: FONT, color: C.ink }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '14px' }}>
          <div style={{ fontSize: '18px', fontWeight: 700, letterSpacing: '-0.02em' }}>Edit details · {participant.participant_code || '-'}</div>
          <button onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', fontSize: '22px', cursor: 'pointer', color: C.muted }}>×</button>
        </div>
        <label style={labelStyle}>Full name<input value={v.full_name} onChange={set('full_name')} maxLength={200} style={inputStyle} /></label>
        {v.full_name.trim() === '' && <div style={{ fontSize: '12px', color: C.red, marginTop: '-6px', marginBottom: '10px' }}>Enter the participant&apos;s name.</div>}
        <label style={labelStyle}>Email
          <input type="email" value={v.email} onChange={set('email')} maxLength={320} disabled={emailLocked} style={{ ...inputStyle, background: emailLocked ? C.bgSoft : C.bgCard, color: emailLocked ? C.inkFaint : C.ink }} />
        </label>
        {emailLocked && <div style={{ fontSize: '12px', color: C.inkFaint, marginTop: '-6px', marginBottom: '10px' }}>Locked: this participant already has a Participant360 login with this email.</div>}
        {!emailOk && <div style={{ fontSize: '12px', color: C.red, marginTop: '-6px', marginBottom: '10px' }}>Enter a valid email address.</div>}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
          <label style={labelStyle}>Phone<input type="tel" value={v.phone} onChange={set('phone')} maxLength={40} style={inputStyle} /></label>
          <label style={labelStyle}>Language<select value={v.language_preference} onChange={set('language_preference')} style={inputStyle}><option value="en">English</option><option value="es">Spanish</option></select></label>
        </div>
        <label style={labelStyle}>Reason for the change
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={1000} placeholder="For example: name misspelled at enrolment, new phone number given at visit 3" style={{ ...inputStyle, resize: 'vertical' }} />
        </label>
        {reason.length > 0 && reason.trim().length < 3 && <div style={{ fontSize: '12px', color: C.red, marginTop: '-6px', marginBottom: '10px' }}>Give a reason of at least 3 characters.</div>}
        <p style={{ fontSize: '12.5px', color: C.inkFaint, lineHeight: 1.55, margin: '4px 0 0' }}>
          What happens next: {changed.length ? `the ${changed.map((k) => LABEL[k]).join(', ')} ${changed.length === 1 ? 'is' : 'are'} updated` : 'nothing has changed yet'}. The old and new values and your reason are recorded in the audit trail.
        </p>
        {error && <div role="alert" style={{ marginTop: '12px', padding: '10px 12px', borderRadius: '12px', background: C.redLight, color: C.red, fontSize: '13px' }}>{error}</div>}
        <div style={{ display: 'flex', gap: '10px', marginTop: '18px' }}>
          <button onClick={onClose} style={{ flex: 1, padding: '11px', border: `1px solid ${C.borderStrong}`, borderRadius: '999px', background: C.bgCard, cursor: 'pointer', fontSize: '14px', fontWeight: 600, color: C.ink, fontFamily: FONT }}>Cancel</button>
          <button onClick={() => void save()} disabled={!ok || busy} style={{ flex: 2, padding: '11px', background: BTN, color: '#fff', border: 'none', borderRadius: '999px', cursor: !ok || busy ? 'not-allowed' : 'pointer', fontSize: '14px', fontWeight: 600, fontFamily: FONT, opacity: !ok || busy ? 0.55 : 1, boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)' }}>{busy ? 'Saving...' : 'Save changes'}</button>
        </div>
      </div>
    </div>
  );
}
