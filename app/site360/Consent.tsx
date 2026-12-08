'use client';
// Part 65b (docs/part65-plan.md): consent tracking in Site360. The consent form is always an Approved ISF record under
// Blank Forms (ISF_03.03.01), so the version on file matches the approved form. Every write goes through
// /api/v1/site360/... (database functions check the form, dates and access, and audit each step).
import { useEffect, useMemo, useState } from 'react';
import { apiFetch, ApiClientError } from '../../lib/api/client';
import { site360PageHref } from '../../lib/site360Study';

const FONT = "'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif";
const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', muted: '#8A91A8',
  brand: '#F1590F', orange: '#C9470A', peach: '#FDF3EC',
  bgCard: '#FFFFFF', bgSoft: '#F7F7FA', border: '#E3E6EE', borderStrong: '#CBD0DB', divider: '#EEF0F5',
  green: '#1F7A4A', greenLight: '#E3F4EA', red: '#B4232C', redLight: '#FDECEC',
  amber: '#93590A', amberLight: '#FFF4E0', amberBorder: '#F3D9A8', blue: '#2349A8', blueLight: '#EAF0FD',
};
const SHADOW = '0 18px 36px -26px rgba(31,43,77,.42), 0 4px 10px -6px rgba(31,43,77,.10)';
const BTN = 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)';
const card = (extra: React.CSSProperties = {}): React.CSSProperties => ({ background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: '20px', boxShadow: SHADOW, ...extra });
const primaryBtn: React.CSSProperties = { fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '9px 18px', background: BTN, color: '#fff', border: 'none', borderRadius: '999px', cursor: 'pointer', boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: '6px' };
const secondaryBtn: React.CSSProperties = { fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '8px 14px', background: C.bgCard, color: C.ink, border: '1px solid #DDE0E8', borderRadius: '999px', cursor: 'pointer', whiteSpace: 'nowrap', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '6px' };
const smallBtn: React.CSSProperties = { fontSize: '11.5px', fontWeight: 650, padding: '4px 11px', borderRadius: '999px', border: `1px solid ${C.borderStrong}`, background: C.bgCard, color: C.ink, cursor: 'pointer', fontFamily: FONT, whiteSpace: 'nowrap' };
const inputStyle: React.CSSProperties = { display: 'block', width: '100%', marginTop: '6px', fontSize: '14px', padding: '10px 12px', border: `1px solid ${C.borderStrong}`, borderRadius: '12px', fontFamily: FONT, color: C.ink, background: C.bgCard, boxSizing: 'border-box' };
const labelStyle: React.CSSProperties = { fontSize: '13px', fontWeight: 600, display: 'block', marginBottom: '12px', color: C.ink };
const th: React.CSSProperties = { textAlign: 'left', padding: '11px 14px', fontSize: '11px', fontWeight: 700, color: C.inkFaint, textTransform: 'uppercase', letterSpacing: '.05em', whiteSpace: 'nowrap', background: C.bgSoft };
const td: React.CSSProperties = { padding: '12px 14px', fontSize: '13.5px', color: C.inkSoft, borderTop: `1px solid ${C.divider}`, verticalAlign: 'top' };

export type ConsentForm = { id: string; title: string | null; record_label: string | null; version: string | null; version_no: number | null;
  effective_date: string | null; subartifact_code: string | null; artifact_name: string | null };
export type Consent = { id: string; participant_id: string; isf_document_id: string; form_version_no: number; form_title: string; form_version: string;
  form_effective_date: string | null; signed_on: string; consent_by: string; language: string; kind: 'initial' | 'reconsent'; reason: string | null;
  notes: string | null; created_at: string; created_by_email: string | null; deleted_at: string | null; deleted_by: string | null; deletion_reason: string | null };
export type ReconsentFlag = { id: string; participant_id: string; isf_document_id: string; form_version_no: number; form_title: string; form_version: string;
  reason: string; flagged_at: string; flagged_by_email: string | null; resolved_consent_id: string | null; resolved_at: string | null;
  cancelled_at: string | null; cancelled_by_email: string | null; cancel_reason: string | null };
export type ConsentData = { forms: ConsentForm[]; consents: Consent[]; flags: ReconsentFlag[] };
type Check = { kind: string; on_date: string | null; detail: string };
type Person = { id: string; participant_code: string | null; full_name: string | null; status?: string | null };

export const loadConsentData = (siteId: string, studyId: string) =>
  apiFetch<ConsentData>(`/site360/consents?site_id=${encodeURIComponent(siteId)}&study_id=${encodeURIComponent(studyId)}`);

const errText = (e: unknown) => (e instanceof ApiClientError ? e.message : e instanceof Error ? e.message : 'Something went wrong. Please try again.');
const day = (d: string | null | undefined) => (d ? new Date(d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '-');
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const pill = (text: string, color: string, bg: string) => <span style={{ fontSize: '11.5px', fontWeight: 700, padding: '3px 10px', borderRadius: '999px', color, background: bg, whiteSpace: 'nowrap' }}>{text}</span>;
const LANGS: [string, string][] = [['en', 'English'], ['es', 'Spanish'], ['other', 'Other']];
const langLabel = (l: string) => LANGS.find(([k]) => k === l)?.[1] ?? l;
const ENDED = ['withdrawn', 'completed', 'screen failed', 'screen_failed', 'lost to follow-up', 'lost_to_follow_up'];
const isEnded = (s?: string | null) => ENDED.includes((s ?? '').trim().toLowerCase());

export const formName = (f: ConsentForm) => f.title || f.record_label || f.artifact_name || 'Consent form';
export const formVersion = (f: ConsentForm) => (f.version && f.version.trim()) || `v${f.version_no ?? 1}`;
const openFlag = (f: ReconsentFlag) => !f.resolved_at && !f.cancelled_at;

/** One participant's consent state for lists and the key-fact strip. */
export function consentState(pid: string, data: ConsentData | null): { label: string; sub: string; color: string; bg: string } {
  if (!data) return { label: '-', sub: '', color: C.inkFaint, bg: C.bgSoft };
  const flags = data.flags.filter((f) => f.participant_id === pid && openFlag(f));
  const live = data.consents.filter((c) => c.participant_id === pid && !c.deleted_at);
  if (flags.length) return { label: 'Re-consent needed', sub: `${flags[0].form_title} ${flags[0].form_version}`, color: C.amber, bg: C.amberLight };
  if (!live.length) return { label: 'None recorded', sub: 'Record the signed consent', color: C.red, bg: C.redLight };
  const latest = [...live].sort((a, b) => b.signed_on.localeCompare(a.signed_on) || b.created_at.localeCompare(a.created_at))[0];
  return { label: latest.form_version, sub: `${latest.form_title} · signed ${day(latest.signed_on)}`, color: C.green, bg: C.greenLight };
}

function Dialog({ title, onClose, children, footer }: { title: string; onClose: () => void; children: React.ReactNode; footer: React.ReactNode }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={title} style={{ position: 'fixed', inset: 0, background: 'rgba(31,43,77,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div style={{ background: C.bgCard, borderRadius: '20px', padding: '26px', width: '100%', maxWidth: '560px', maxHeight: '88vh', overflowY: 'auto', boxShadow: '0 30px 60px -30px rgba(31,43,77,.5)', fontFamily: FONT, color: C.ink }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '16px' }}>
          <div style={{ fontSize: '18px', fontWeight: 700, letterSpacing: '-0.02em' }}>{title}</div>
          <button onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', fontSize: '22px', cursor: 'pointer', color: C.muted }}>×</button>
        </div>
        {children}
        <div style={{ display: 'flex', gap: '10px', marginTop: '18px' }}>{footer}</div>
      </div>
    </div>
  );
}
const cancelBtn = (onClose: () => void) => <button onClick={onClose} style={{ flex: 1, padding: '11px', border: `1px solid ${C.borderStrong}`, borderRadius: '999px', background: C.bgCard, cursor: 'pointer', fontSize: '14px', fontWeight: 600, color: C.ink, fontFamily: FONT }}>Cancel</button>;
const saveBtn = (label: string, ok: boolean, busy: boolean, onClick: () => void) => (
  <button onClick={onClick} disabled={!ok || busy} style={{ flex: 2, padding: '11px', background: BTN, color: '#fff', border: 'none', borderRadius: '999px', cursor: !ok || busy ? 'not-allowed' : 'pointer', fontSize: '14px', fontWeight: 600, fontFamily: FONT, opacity: !ok || busy ? 0.55 : 1, boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)' }}>{busy ? 'Saving...' : label}</button>
);
const errorBox = (msg: string) => msg ? <div role="alert" style={{ marginTop: '12px', padding: '10px 12px', borderRadius: '12px', background: C.redLight, color: C.red, fontSize: '13px' }}>{msg}</div> : null;
const hint = (text: string) => <div style={{ fontSize: '12px', color: C.red, marginTop: '-6px', marginBottom: '10px' }}>{text}</div>;
const next = (text: string) => <p style={{ fontSize: '12.5px', color: C.inkFaint, lineHeight: 1.55, margin: '4px 0 0' }}>What happens next: {text}</p>;

function NoForms({ studyId }: { studyId: string }) {
  return (
    <div style={{ padding: '12px 14px', borderRadius: '12px', background: C.amberLight, color: C.amber, fontSize: '13px', lineHeight: 1.55, marginBottom: '12px' }}>
      There is no Approved consent form in this study&apos;s ISF yet. File the blank ICF under <strong>Blank Forms</strong> in the ISF and approve it, then come back. <a href={site360PageHref('/site360/isf', studyId)} style={{ color: C.orange, fontWeight: 700 }}>Open the ISF</a>
    </div>
  );
}

type ConsentInput = { form_id: string; signed_on: string; consent_by: string; language: string; notes: string };
const emptyConsent = (forms: ConsentForm[]): ConsentInput => ({ form_id: forms.length === 1 ? forms[0].id : '', signed_on: '', consent_by: '', language: 'en', notes: '' });
const consentValid = (c: ConsentInput) => !!c.form_id && /^\d{4}-\d{2}-\d{2}$/.test(c.signed_on) && c.signed_on <= localToday() && c.consent_by.trim().length >= 2;

function ConsentFields({ forms, value, onChange }: { forms: ConsentForm[]; value: ConsentInput; onChange: (v: ConsentInput) => void }) {
  const set = (k: keyof ConsentInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => onChange({ ...value, [k]: e.target.value });
  const form = forms.find((f) => f.id === value.form_id);
  const future = value.signed_on > localToday();
  const early = !!form?.effective_date && !!value.signed_on && value.signed_on < form.effective_date;
  return (
    <>
      <label style={labelStyle}>Consent form (from the ISF)
        <select value={value.form_id} onChange={set('form_id')} style={inputStyle}>
          <option value="">Choose the form that was signed</option>
          {forms.map((f) => <option key={f.id} value={f.id}>{formName(f)} · {formVersion(f)}{f.effective_date ? ` · effective ${day(f.effective_date)}` : ''}</option>)}
        </select>
      </label>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
        <label style={labelStyle}>Date signed
          <input type="date" value={value.signed_on} max={localToday()} onChange={set('signed_on')} style={inputStyle} />
        </label>
        <label style={labelStyle}>Language of the form
          <select value={value.language} onChange={set('language')} style={inputStyle}>{LANGS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        </label>
      </div>
      {future && hint('The date signed can\'t be in the future.')}
      {early && hint(`This form version took effect on ${day(form!.effective_date)}. Check the form and the date.`)}
      <label style={labelStyle}>Consent taken by
        <input value={value.consent_by} onChange={set('consent_by')} maxLength={200} placeholder="Name of the person who took consent" style={inputStyle} />
      </label>
      <label style={labelStyle}>Notes (optional)
        <textarea value={value.notes} onChange={set('notes')} rows={2} maxLength={2000} placeholder="For example: questions answered, copy given to the participant" style={{ ...inputStyle, resize: 'vertical' }} />
      </label>
    </>
  );
}

/** "+ Enroll Participant": the participant and the consent they signed, saved together (consent comes first). */
export function EnrollDialog({ siteId, studyId, forms, onClose, onDone }: { siteId: string; studyId: string; forms: ConsentForm[]; onClose: () => void; onDone: (code: string) => void }) {
  const [p, setP] = useState({ full_name: '', participant_code: '', email: '', phone: '', language_preference: 'en' });
  const [c, setC] = useState<ConsentInput>(() => emptyConsent(forms));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email.trim());
  const ok = p.full_name.trim().length > 0 && p.participant_code.trim().length > 0 && emailOk && consentValid(c) && !(forms.find((f) => f.id === c.form_id)?.effective_date && c.signed_on < forms.find((f) => f.id === c.form_id)!.effective_date!);
  const set = (k: keyof typeof p) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setP({ ...p, [k]: e.target.value });

  async function save() {
    setBusy(true); setError('');
    try {
      await apiFetch('/site360/participants', { method: 'POST', body: JSON.stringify({ site_id: siteId, study_id: studyId, ...p, consent: c }) });
      onDone(p.participant_code.trim());
    } catch (e) { setError(errText(e)); }
    setBusy(false);
  }

  return (
    <Dialog title="Enroll new participant" onClose={onClose} footer={<>{cancelBtn(onClose)}{saveBtn('Add participant', ok, busy, () => void save())}</>}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
        <label style={labelStyle}>Full name<input value={p.full_name} onChange={set('full_name')} maxLength={200} placeholder="Jane Smith" style={inputStyle} /></label>
        <label style={labelStyle}>Participant code<input value={p.participant_code} onChange={set('participant_code')} maxLength={40} placeholder="P-001" style={inputStyle} /></label>
      </div>
      <label style={labelStyle}>Email<input type="email" value={p.email} onChange={set('email')} maxLength={320} placeholder="participant@email.com" style={inputStyle} /></label>
      {p.email.length > 0 && !emailOk && hint('Enter a valid email address.')}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
        <label style={labelStyle}>Phone (optional)<input type="tel" value={p.phone} onChange={set('phone')} maxLength={40} placeholder="+1 (555) 000-0000" style={inputStyle} /></label>
        <label style={labelStyle}>Language<select value={p.language_preference} onChange={set('language_preference')} style={inputStyle}><option value="en">English</option><option value="es">Spanish</option></select></label>
      </div>
      <div style={{ fontSize: '14px', fontWeight: 700, margin: '6px 0 10px', paddingTop: '12px', borderTop: `1px solid ${C.divider}` }}>Signed consent</div>
      <div style={{ fontSize: '12.5px', color: C.inkFaint, lineHeight: 1.55, marginBottom: '12px' }}>Consent comes before any screening procedure, so a participant is added with the consent they signed.</div>
      {forms.length === 0 ? <NoForms studyId={studyId} /> : <ConsentFields forms={forms} value={c} onChange={setC} />}
      {next('the participant is added in Screening with this consent on record. Both are written to the audit trail. You can invite them to Participant360 once they are Enrolled.')}
      {errorBox(error)}
    </Dialog>
  );
}

/** Record a consent for an existing participant. The first one is the initial consent; later ones are re-consent. */
export function RecordConsentDialog({ participant, forms, isReconsent, defaultFormId, studyId, onClose, onDone }: {
  participant: Person; forms: ConsentForm[]; isReconsent: boolean; defaultFormId?: string; studyId: string; onClose: () => void; onDone: () => void;
}) {
  const [c, setC] = useState<ConsentInput>(() => ({ ...emptyConsent(forms), ...(defaultFormId ? { form_id: defaultFormId } : {}) }));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const form = forms.find((f) => f.id === c.form_id);
  const ok = consentValid(c) && !(form?.effective_date && c.signed_on < form.effective_date) && (!isReconsent || reason.trim().length >= 3);

  async function save() {
    setBusy(true); setError('');
    try {
      await apiFetch('/site360/consents', { method: 'POST', body: JSON.stringify({ participant_id: participant.id, ...c, reason }) });
      onDone();
    } catch (e) { setError(errText(e)); }
    setBusy(false);
  }

  return (
    <Dialog title={isReconsent ? 'Record re-consent' : 'Record consent'} onClose={onClose} footer={<>{cancelBtn(onClose)}{saveBtn(isReconsent ? 'Record re-consent' : 'Record consent', ok, busy, () => void save())}</>}>
      <div style={{ fontSize: '13.5px', color: C.inkSoft, marginBottom: '14px' }}>Participant <strong style={{ color: C.ink }}>{participant.participant_code || '-'}</strong>{participant.full_name ? ` · ${participant.full_name}` : ''}</div>
      {forms.length === 0 ? <NoForms studyId={studyId} /> : <ConsentFields forms={forms} value={c} onChange={setC} />}
      {isReconsent && <>
        <label style={labelStyle}>Why re-consent
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={1000} placeholder="For example: protocol amendment 3 approved by the IRB, new risk information" style={{ ...inputStyle, resize: 'vertical' }} />
        </label>
        {reason.length > 0 && reason.trim().length < 3 && hint('Give a reason of at least 3 characters.')}
      </>}
      {next(isReconsent
        ? 'the re-consent is added to this participant\'s consent history, any open re-consent request for this form version is closed, and the step is written to the audit trail.'
        : 'the consent is recorded as this participant\'s initial consent and written to the audit trail.')}
      {errorBox(error)}
    </Dialog>
  );
}

/** A reason, then one action (mark as entered in error, cancel a re-consent request). */
function ReasonDialog({ title, intro, nextText, action, run, onClose, onDone }: { title: string; intro: React.ReactNode; nextText: string; action: string; run: (reason: string) => Promise<unknown>; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ok = reason.trim().length >= 3;
  async function save() {
    setBusy(true); setError('');
    try { await run(reason.trim()); onDone(); } catch (e) { setError(errText(e)); }
    setBusy(false);
  }
  return (
    <Dialog title={title} onClose={onClose} footer={<>{cancelBtn(onClose)}{saveBtn(action, ok, busy, () => void save())}</>}>
      <div style={{ fontSize: '13.5px', color: C.inkSoft, lineHeight: 1.55, marginBottom: '14px' }}>{intro}</div>
      <label style={labelStyle}>Reason
        <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={1000} style={{ ...inputStyle, resize: 'vertical' }} />
      </label>
      {reason.length > 0 && !ok && hint('Give a reason of at least 3 characters.')}
      {next(nextText)}
      {errorBox(error)}
    </Dialog>
  );
}

/** Participants page: tick who must re-consent to a new form version (the IRB decides who; nobody is flagged automatically). */
export function ReconsentDialog({ siteId, studyId, forms, participants, data, onClose, onDone }: {
  siteId: string; studyId: string; forms: ConsentForm[]; participants: Person[]; data: ConsentData; onClose: () => void; onDone: (n: number) => void;
}) {
  const [formId, setFormId] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const form = forms.find((f) => f.id === formId);
  const eligible = participants.filter((p) => !isEnded(p.status));
  const signed = (pid: string) => !!form && data.consents.some((c) => c.participant_id === pid && !c.deleted_at && c.isf_document_id === form.id && c.form_version_no >= (form.version_no ?? 1));
  const asked = (pid: string) => !!form && data.flags.some((f) => f.participant_id === pid && openFlag(f) && f.isf_document_id === form.id && f.form_version_no === (form.version_no ?? 1));
  const choosable = eligible.filter((p) => !signed(p.id) && !asked(p.id));
  const ok = !!form && picked.size > 0 && reason.trim().length >= 3;
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function save() {
    setBusy(true); setError('');
    try {
      const r = await apiFetch<{ flagged: number }>('/site360/consents/reconsent', { method: 'POST', body: JSON.stringify({ site_id: siteId, study_id: studyId, form_id: formId, participant_ids: [...picked], reason: reason.trim() }) });
      onDone(r.flagged);
    } catch (e) { setError(errText(e)); }
    setBusy(false);
  }

  return (
    <Dialog title="Ask participants to re-consent" onClose={onClose} footer={<>{cancelBtn(onClose)}{saveBtn(picked.size ? `Ask ${picked.size} to re-consent` : 'Ask to re-consent', ok, busy, () => void save())}</>}>
      {forms.length === 0 ? <NoForms studyId={studyId} /> : <>
        <label style={labelStyle}>New consent form version (from the ISF)
          <select value={formId} onChange={(e) => { setFormId(e.target.value); setPicked(new Set()); }} style={inputStyle}>
            <option value="">Choose the form version</option>
            {forms.map((f) => <option key={f.id} value={f.id}>{formName(f)} · {formVersion(f)}</option>)}
          </select>
        </label>
        {form && <>
          <div style={{ fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>Who must re-consent</div>
          <div style={{ fontSize: '12.5px', color: C.inkFaint, lineHeight: 1.5, marginBottom: '8px' }}>Tick only the participants the IRB or protocol says must re-consent. Participants whose participation has ended are not listed.</div>
          {choosable.length === 0
            ? <div style={{ fontSize: '13px', color: C.inkFaint, padding: '10px 12px', background: C.bgSoft, borderRadius: '12px', marginBottom: '12px' }}>Every active participant has already signed this version or has been asked.</div>
            : <div style={{ border: `1px solid ${C.border}`, borderRadius: '12px', maxHeight: '220px', overflowY: 'auto', marginBottom: '12px' }}>
              <label style={{ display: 'flex', gap: '10px', alignItems: 'center', padding: '9px 12px', fontSize: '13px', fontWeight: 650, borderBottom: `1px solid ${C.divider}`, cursor: 'pointer' }}>
                <input type="checkbox" checked={picked.size === choosable.length} onChange={(e) => setPicked(e.target.checked ? new Set(choosable.map((p) => p.id)) : new Set())} />Select all ({choosable.length})
              </label>
              {choosable.map((p) => (
                <label key={p.id} style={{ display: 'flex', gap: '10px', alignItems: 'center', padding: '8px 12px', fontSize: '13.5px', cursor: 'pointer', borderTop: `1px solid ${C.divider}` }}>
                  <input type="checkbox" checked={picked.has(p.id)} onChange={() => toggle(p.id)} />
                  <span style={{ fontFamily: "'IBM Plex Mono',ui-monospace,monospace", color: C.orange, fontWeight: 700 }}>{p.participant_code || '-'}</span>
                  <span style={{ color: C.inkSoft }}>{p.full_name || ''}</span>
                </label>
              ))}
            </div>}
        </>}
        <label style={labelStyle}>Reason
          <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={2000} placeholder="For example: IRB approved ICF v4 on 2 Dec; all active participants re-consent at the next visit" style={{ ...inputStyle, resize: 'vertical' }} />
        </label>
        {reason.length > 0 && reason.trim().length < 3 && hint('Give a reason of at least 3 characters.')}
      </>}
      {next('each ticked participant shows "Re-consent needed" until their signed re-consent to this version is recorded. Each request is written to the audit trail.')}
      {errorBox(error)}
    </Dialog>
  );
}

/** Participants page: who still needs re-consent, and who has no consent on record. */
export function ConsentOverview({ participants, data, canAsk, onOpen, onAsk }: { participants: Person[]; data: ConsentData | null; canAsk: boolean; onOpen: (pid: string) => void; onAsk: () => void }) {
  if (!data) return null;
  const byId = Object.fromEntries(participants.map((p) => [p.id, p]));
  const needs = data.flags.filter(openFlag).filter((f) => byId[f.participant_id]);
  const none = participants.filter((p) => !data.consents.some((c) => c.participant_id === p.id && !c.deleted_at));
  const chip = (p: Person, sub?: string) => (
    <button key={`${p.id}-${sub ?? ''}`} onClick={() => onOpen(p.id)} title={sub} style={{ ...smallBtn, fontFamily: "'IBM Plex Mono',ui-monospace,monospace", color: C.orange, fontWeight: 700 }}>{p.participant_code || 'Open'}</button>
  );
  return (
    <div style={card({ padding: '16px 20px', display: 'flex', flexDirection: 'column', gap: '10px' })}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '15px', fontWeight: 700, color: C.ink }}><i className="ti ti-file-certificate" style={{ fontSize: '18px', color: C.brand }} />Consent</div>
        {canAsk && <button onClick={onAsk} style={secondaryBtn}><i className="ti ti-refresh" style={{ fontSize: '14px' }} />Ask to re-consent</button>}
      </div>
      {needs.length === 0 && none.length === 0
        ? <div style={{ fontSize: '13px', color: C.green }}>Every participant has consent on record and nobody is waiting to re-consent.</div>
        : <>
          {needs.length > 0 && <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '13px', color: C.inkSoft }}>
            {pill(`Re-consent needed · ${needs.length}`, C.amber, C.amberLight)}{needs.map((f) => chip(byId[f.participant_id], `${f.form_title} ${f.form_version}`))}
          </div>}
          {none.length > 0 && <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', fontSize: '13px', color: C.inkSoft }}>
            {pill(`No consent recorded · ${none.length}`, C.red, C.redLight)}{none.map((p) => chip(p))}
          </div>}
        </>}
    </div>
  );
}

/** Participant page: the Consent tab. */
export function ConsentTab({ participant, studyId, data, canRecord, onChanged }: { participant: Person; studyId: string; data: ConsentData | null; canRecord: boolean; onChanged: () => void }) {
  const [checks, setChecks] = useState<Check[] | null>(null);
  const [checksErr, setChecksErr] = useState('');
  const [recording, setRecording] = useState<{ formId?: string } | null>(null);
  const [voiding, setVoiding] = useState<Consent | null>(null);
  const [cancelling, setCancelling] = useState<ReconsentFlag | null>(null);
  const [notice, setNotice] = useState('');
  const pid = participant.id;
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let live = true;
    apiFetch<{ checks: Check[] }>(`/site360/participants/${pid}/consent-checks`)
      .then((r) => { if (live) { setChecks(r.checks); setChecksErr(''); } })
      .catch((e) => { if (live) setChecksErr(errText(e)); });
    return () => { live = false; };
  }, [pid, tick, data]);

  const mine = useMemo(() => (data?.consents ?? []).filter((c) => c.participant_id === pid), [data, pid]);
  const live = mine.filter((c) => !c.deleted_at);
  const flags = (data?.flags ?? []).filter((f) => f.participant_id === pid);
  const open = flags.filter(openFlag);
  const forms = data?.forms ?? [];
  const done = (msg: string) => { setRecording(null); setVoiding(null); setCancelling(null); setNotice(msg); setTick((t) => t + 1); onChanged(); };
  const section = (title: string, right?: React.ReactNode) => (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginTop: '6px' }}>
      <div style={{ fontSize: '16px', fontWeight: 700, color: C.ink, letterSpacing: '-0.01em' }}>{title}</div>{right}
    </div>
  );

  if (!data) return <div style={card({ padding: '24px', textAlign: 'center', color: C.inkFaint, fontSize: '14px' })}>Loading consent...</div>;

  return (
    <div role="tabpanel" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {notice && <div role="status" style={{ display: 'flex', gap: '10px', alignItems: 'center', fontSize: '13.5px', borderRadius: '12px', padding: '10px 14px', background: C.greenLight, color: C.green }}>
        <span style={{ flex: 1 }}>{notice}</span>
        <button onClick={() => setNotice('')} aria-label="Dismiss" style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '16px', color: 'inherit' }}>×</button>
      </div>}

      {open.map((f) => (
        <div key={f.id} style={{ ...card({ padding: '14px 18px', borderColor: C.amberBorder, background: C.amberLight }), display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
          <i className="ti ti-alert-triangle" style={{ fontSize: '20px', color: C.amber }} />
          <div style={{ flex: 1, minWidth: '220px', fontSize: '13.5px', color: C.ink, lineHeight: 1.5 }}>
            <strong>Re-consent needed:</strong> {f.form_title} {f.form_version}
            <div style={{ fontSize: '12.5px', color: C.inkSoft }}>{f.reason} · asked {day(f.flagged_at)}{f.flagged_by_email ? ` by ${f.flagged_by_email.split('@')[0]}` : ''}</div>
          </div>
          {canRecord && <button onClick={() => setRecording({ formId: f.isf_document_id })} style={primaryBtn}>Record re-consent</button>}
          {canRecord && <button onClick={() => setCancelling(f)} style={secondaryBtn}>Cancel request</button>}
        </div>
      ))}

      {section('Consent history', canRecord ? <button onClick={() => setRecording({})} style={primaryBtn}><i className="ti ti-plus" style={{ fontSize: '14px' }} />{live.length ? 'Record re-consent' : 'Record consent'}</button> : undefined)}
      <div style={{ fontSize: '13px', color: C.inkFaint }}>Every consent this participant signed, newest first. The form and version come from the approved record in the ISF.</div>
      <div style={card({ padding: 0, overflow: 'hidden', overflowX: 'auto' })}>
        <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '680px' }}>
          <thead><tr>{['Signed', 'Form and version', 'Type', 'Taken by', 'Language', 'Recorded', ''].map((c) => <th key={c} style={th}>{c}</th>)}</tr></thead>
          <tbody>
            {mine.length === 0 ? <tr><td colSpan={7} style={{ ...td, textAlign: 'center', color: C.inkFaint, padding: '28px 14px' }}>No consent recorded yet. Record the consent this participant signed.</td></tr>
              : mine.map((c) => {
                const voided = !!c.deleted_at;
                return (
                  <tr key={c.id} style={{ opacity: voided ? 0.6 : 1 }}>
                    <td style={{ ...td, color: C.ink, fontWeight: 600, whiteSpace: 'nowrap', textDecoration: voided ? 'line-through' : 'none' }}>{day(c.signed_on)}</td>
                    <td style={td}><span style={{ color: C.ink, fontWeight: 600 }}>{c.form_title}</span> · {c.form_version}
                      {c.reason && <div style={{ fontSize: '12px', color: C.muted }}>Reason: {c.reason}</div>}
                      {c.notes && <div style={{ fontSize: '12px', color: C.muted }}>Notes: {c.notes}</div>}
                      {voided && <div style={{ fontSize: '12px', color: C.red }}>Entered in error: {c.deletion_reason} ({c.deleted_by?.split('@')[0] ?? '-'}, {day(c.deleted_at)})</div>}
                    </td>
                    <td style={td}>{voided ? pill('Entered in error', C.red, C.redLight) : c.kind === 'initial' ? pill('Initial', C.green, C.greenLight) : pill('Re-consent', C.blue, C.blueLight)}</td>
                    <td style={td}>{c.consent_by}</td>
                    <td style={td}>{langLabel(c.language)}</td>
                    <td style={td}>{(c.created_by_email ?? '').split('@')[0] || '-'}<div style={{ fontSize: '12px', color: C.muted }}>{day(c.created_at)}</div></td>
                    <td style={{ ...td, textAlign: 'right' }}>{canRecord && !voided && <button onClick={() => setVoiding(c)} style={smallBtn}>Entered in error</button>}</td>
                  </tr>
                );
              })}
          </tbody>
        </table>
      </div>

      {section('Checks')}
      {checksErr ? <div role="alert" style={{ ...card({ padding: '12px 16px' }), color: C.red, fontSize: '13.5px' }}>Could not run the checks: {checksErr}</div>
        : !checks ? <div style={{ fontSize: '13px', color: C.inkFaint }}>Checking...</div>
        : checks.length === 0 ? <div style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '13.5px', color: C.green }}><i className="ti ti-circle-check" style={{ fontSize: '18px' }} />Consent is on record and nothing is dated before it.</div>
        : <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {checks.map((k, i) => (
            <div key={i} style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', fontSize: '13.5px', padding: '10px 14px', borderRadius: '12px', background: C.redLight, color: C.red }}>
              <i className="ti ti-alert-circle" style={{ fontSize: '18px', marginTop: '1px' }} />
              <span>{k.on_date ? `${day(k.on_date)}: ` : ''}{k.detail}{k.kind !== 'no_consent' ? ' Review it as a possible protocol deviation.' : ''}</span>
            </div>
          ))}
        </div>}

      {flags.some((f) => !openFlag(f)) && <>
        {section('Earlier re-consent requests')}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
          {flags.filter((f) => !openFlag(f)).map((f) => (
            <div key={f.id} style={{ fontSize: '13px', color: C.inkSoft }}>
              {f.form_title} {f.form_version} · asked {day(f.flagged_at)} · {f.resolved_at ? `re-consented, recorded ${day(f.resolved_at)}` : `cancelled ${day(f.cancelled_at)}: ${f.cancel_reason}`}
            </div>
          ))}
        </div>
      </>}

      {recording && <RecordConsentDialog participant={participant} forms={forms} isReconsent={live.length > 0} defaultFormId={recording.formId} studyId={studyId}
        onClose={() => setRecording(null)} onDone={() => done(live.length > 0 ? 'Re-consent recorded.' : 'Consent recorded.')} />}
      {voiding && <ReasonDialog title="Mark consent as entered in error" action="Mark as entered in error"
        intro={<>The consent signed on <strong>{day(voiding.signed_on)}</strong> ({voiding.form_title} {voiding.form_version}) will be marked as entered in error. It stays visible, crossed out.</>}
        nextText="the record is kept with your reason and no longer counts as this participant's consent. The change is written to the audit trail."
        run={(reason) => apiFetch(`/site360/consents/${voiding.id}/void`, { method: 'POST', body: JSON.stringify({ reason }) })}
        onClose={() => setVoiding(null)} onDone={() => done('Consent marked as entered in error.')} />}
      {cancelling && <ReasonDialog title="Cancel re-consent request" action="Cancel request"
        intro={<>The request to re-consent to <strong>{cancelling.form_title} {cancelling.form_version}</strong> will be cancelled.</>}
        nextText="the participant no longer shows Re-consent needed for this version. The request stays on record with your reason and is written to the audit trail."
        run={(reason) => apiFetch(`/site360/consents/reconsent/${cancelling.id}/cancel`, { method: 'POST', body: JSON.stringify({ reason }) })}
        onClose={() => setCancelling(null)} onDone={() => done('Re-consent request cancelled.')} />}
    </div>
  );
}
