'use client';
// Part 62c: Safety Reporting (AEs and SAEs). Report, edit, follow up, record that the sponsor was notified of an SAE
// (24-hour clock), close, reopen and void. Every change goes through /api/v1/site360/safety; the database numbers the
// event, sets the deadline from the awareness time, stamps who and when and writes the audit trail. Nothing is deleted.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../../lib/api/client';
import { AE_OUTCOMES, AE_RELATEDNESS, AE_SEVERITIES, NOTIFY_METHODS, SAE_CATEGORIES, countsAsAe, isOpenAe, saeClock, spanText } from '../../lib/site360/safety';

const FONT = "'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif";
const MONO = "'IBM Plex Mono',ui-monospace,monospace";
const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', line: '#E3E6EE', lineSoft: '#EEF0F5', head: '#F7F7FA',
  orange: '#C9470A', peach: '#FDF3EC', green: '#1F7A4A', greenBg: '#E3F4EA', red: '#B4232C', redBg: '#FDECEC',
  amber: '#93590A', amberBg: '#FFF4E0', blue: '#2349A8', blueBg: '#EAF0FD', grey: '#EEF0F5', white: '#FFFFFF',
  btnLine: '#DDE0E8', inputLine: '#CBD0DB', redLine: '#F2C6C9', redTint: '#FFF8F8',
};
const card: React.CSSProperties = { background: C.white, border: `1px solid ${C.line}`, borderRadius: '18px', boxShadow: '0 18px 36px -26px rgba(31,43,77,.42), 0 4px 10px -6px rgba(31,43,77,.10)' };
const primaryBtn = (off = false): React.CSSProperties => ({ fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '9px 18px', background: 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)', color: C.white, border: 'none', borderRadius: '999px', cursor: off ? 'not-allowed' : 'pointer', opacity: off ? 0.6 : 1, boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)', whiteSpace: 'nowrap' });
const secondaryBtn: React.CSSProperties = { fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '8px 14px', background: C.white, color: C.ink, border: `1px solid ${C.btnLine}`, borderRadius: '999px', cursor: 'pointer', whiteSpace: 'nowrap' };
const inputStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', fontSize: '14px', fontFamily: FONT, padding: '9px 12px', border: `1px solid ${C.inputLine}`, borderRadius: '12px', background: C.white, color: C.ink };
const labelStyle: React.CSSProperties = { display: 'block', fontSize: '13px', fontWeight: 700, color: C.ink, margin: '12px 0 5px' };
const th: React.CSSProperties = { textAlign: 'left', padding: '11px 14px', fontSize: '11px', fontWeight: 700, color: C.inkFaint, textTransform: 'uppercase', letterSpacing: '.05em', whiteSpace: 'nowrap', background: C.head };
const td: React.CSSProperties = { padding: '12px 14px', fontSize: '13.5px', color: C.inkSoft, borderTop: `1px solid ${C.lineSoft}`, verticalAlign: 'middle' };

export type AeRow = {
  id: string; participant_id: string | null; ae_number: string | null; description: string; onset_date: string | null;
  severity: string | null; relatedness: string | null; outcome: string | null; is_serious: boolean | null; sae_category: string | null;
  status: string | null; report_date: string | null; narrative: string | null; awareness_at?: string | null; sponsor_due_at?: string | null;
  sponsor_notified_at?: string | null; sponsor_notified_method?: string | null; sponsor_reference?: string | null; sponsor_notified_by_email?: string | null;
  row_version?: number; created_at?: string; created_by_email?: string | null; closed_at?: string | null; closed_by_email?: string | null;
  close_note?: string | null; voided_at?: string | null; voided_by_email?: string | null; void_reason?: string | null;
};
type Participant = { id: string; participant_code: string | null };
type Followup = { id: string; note: string; created_by_email: string | null; created_at: string };

const pad = (n: number) => String(n).padStart(2, '0');
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
/** An instant as the value of a datetime-local input (the browser's own time). */
const toLocalInput = (iso?: string | null) => { const d = iso ? new Date(iso) : new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);
const day = (d: string | null | undefined) => (d ? new Date(d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '-');
const when = (d: string | null | undefined) => (d ? new Date(d).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '-');
const pill = (text: string, color: string, bg: string) => <span style={{ fontSize: '12px', fontWeight: 700, padding: '3px 10px', borderRadius: '999px', color, background: bg, whiteSpace: 'nowrap' }}>{text}</span>;
const statusPill = (s: string | null) => s === 'Voided' ? pill('Voided', C.inkFaint, C.grey) : isOpenAe(s) ? pill('Open', C.amber, C.amberBg) : pill(s === 'Resolved' ? 'Resolved' : 'Closed', C.green, C.greenBg);
const severityPill = (s: string | null) => !s ? '-' : ['Severe', 'Life-threatening', 'Fatal'].includes(s) ? pill(s, C.red, C.redBg) : s === 'Moderate' ? pill(s, C.amber, C.amberBg) : pill(s, C.green, C.greenBg);

/** Re-render every 30 seconds so the SAE countdown stays current. */
function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  return now;
}

/** The SAE clock: due (with time left), late, or notified (within 24 h or late). */
export function SaeClockBadge({ ae, now, long = false }: { ae: AeRow; now: number; long?: boolean }) {
  const c = saeClock(ae, now);
  if (c.state === 'none') return <span style={{ color: C.inkFaint }}>-</span>;
  if (c.state === 'notified') return <span title={`Sponsor notified ${when(c.at)}`}>{pill(c.late ? 'Notified late' : 'Sponsor notified', c.late ? C.amber : C.green, c.late ? C.amberBg : C.greenBg)}{long && <span style={{ marginLeft: '8px', fontSize: '13px' }}>{when(c.at)}</span>}</span>;
  if (c.state === 'late') return <span title={`Was due ${when(c.due)}`}>{pill(`Late by ${spanText(c.msLate)}`, C.white, C.red)}{long && <span style={{ marginLeft: '8px', fontSize: '13px', color: C.red }}>Was due {when(c.due)}</span>}</span>;
  return <span title={`Report to sponsor by ${when(c.due)}`}>{pill(`${spanText(c.msLeft)} left`, c.soon ? C.red : C.amber, c.soon ? C.redBg : C.amberBg)}{long && <span style={{ marginLeft: '8px', fontSize: '13px' }}>Report by {when(c.due)}</span>}</span>;
}

function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: React.ReactNode; footer: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(31,43,77,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div role="dialog" aria-modal="true" aria-label={title} style={{ background: C.white, borderRadius: '20px', padding: '24px', width: '100%', maxWidth: wide ? '680px' : '560px', maxHeight: '88vh', overflowY: 'auto', boxShadow: '0 24px 48px -20px rgba(31,43,77,.38)', fontFamily: FONT }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
          <h2 style={{ fontSize: '19px', fontWeight: 720, letterSpacing: '-0.02em', color: C.ink, margin: 0 }}>{title}</h2>
          <button onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', fontSize: '22px', cursor: 'pointer', color: C.inkFaint }}>×</button>
        </div>
        {children}
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', flexWrap: 'wrap', marginTop: '18px' }}>{footer}</div>
      </div>
    </div>
  );
}
const WhatNext = ({ children }: { children: React.ReactNode }) => <p style={{ fontSize: '13px', color: C.inkFaint, margin: '14px 0 0' }}><strong style={{ color: C.ink }}>What happens next:</strong> {children}</p>;
const ErrorLine = ({ text }: { text: string }) => text ? <p role="alert" style={{ color: C.red, fontSize: '13.5px', margin: '10px 0 0' }}>{text}</p> : null;

type Form = { participant_id: string; ae_number: string; onset_date: string; description: string; severity: string; relatedness: string; outcome: string;
  is_serious: boolean; sae_category: string; awareness: string; narrative: string; reason: string };
const formFrom = (ae: AeRow | null, participantId = ''): Form => ae ? {
  participant_id: ae.participant_id ?? '', ae_number: ae.ae_number ?? '', onset_date: ae.onset_date ?? '', description: ae.description ?? '',
  severity: ae.severity ?? 'Mild', relatedness: ae.relatedness ?? 'Unrelated', outcome: ae.outcome ?? '', is_serious: !!ae.is_serious,
  sae_category: ae.sae_category ?? '', awareness: ae.awareness_at ? toLocalInput(ae.awareness_at) : toLocalInput(), narrative: ae.narrative ?? '', reason: '',
} : { participant_id: participantId, ae_number: '', onset_date: '', description: '', severity: 'Mild', relatedness: 'Unrelated', outcome: '',
  is_serious: false, sae_category: '', awareness: toLocalInput(), narrative: '', reason: '' };

/** Report a new event, or edit an open one. Used on Safety Reporting and from a participant's page. */
export function AeFormDialog({ studyUuid, participants, ae, participantId, onClose, onSaved }: {
  studyUuid: string; participants: Participant[]; ae: AeRow | null; participantId?: string; onClose: () => void; onSaved: (message: string) => void;
}) {
  const [form, setForm] = useState<Form>(() => formFrom(ae, participantId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const nowLocal = toLocalInput();
  const awarenessOk = !form.is_serious || (!!form.awareness && form.awareness <= nowLocal);
  const valid = !!form.participant_id && form.description.trim().length >= 3 && (!form.onset_date || form.onset_date <= todayIso())
    && (!form.is_serious || !!form.sae_category) && awarenessOk && (!ae || form.reason.trim().length >= 3);

  async function save() {
    if (!form.participant_id) { setError('Choose the participant who had the event.'); return; }
    if (!valid) return;
    setBusy(true); setError('');
    const fields = {
      study: studyUuid, participant_id: form.participant_id, ae_number: form.ae_number.trim(), description: form.description.trim(),
      onset_date: form.onset_date || null, severity: form.severity, relatedness: form.relatedness, outcome: form.outcome || null,
      is_serious: form.is_serious, sae_category: form.is_serious ? form.sae_category : null,
      awareness_at: form.is_serious ? fromLocalInput(form.awareness) : null, narrative: form.narrative.trim(),
    };
    try {
      const saved = await apiFetch<AeRow>('/site360/safety', ae
        ? { method: 'PATCH', body: JSON.stringify({ action: 'edit', id: ae.id, row_version: ae.row_version ?? 1, reason: form.reason.trim(), ...fields }) }
        : { method: 'POST', body: JSON.stringify(fields) });
      onSaved(ae ? `${saved.ae_number ?? 'The event'} updated.` : saved.is_serious
        ? `${saved.ae_number} reported as an SAE. Report it to the sponsor by ${when(saved.sponsor_due_at)}.` : `${saved.ae_number} reported.`);
    } catch (e) { setError(e instanceof Error ? e.message : 'The event was not saved. Try again.'); }
    finally { setBusy(false); }
  }

  return (
    <Modal title={ae ? `Edit ${ae.ae_number ?? 'event'}` : 'Report Adverse Event'} onClose={onClose} footer={<>
      <button style={secondaryBtn} onClick={onClose}>Cancel</button>
      <button style={primaryBtn(busy || (!valid && !!form.participant_id))} disabled={busy || (!valid && !!form.participant_id)} onClick={() => void save()}>{busy ? 'Saving...' : ae ? 'Save changes' : 'Save'}</button>
    </>}>
      <label style={labelStyle} htmlFor="ae-p">Participant</label>
      <select id="ae-p" aria-label="Participant" value={form.participant_id} onChange={(e) => set('participant_id', e.target.value)} style={{ ...inputStyle, borderColor: form.participant_id ? C.inputLine : C.red }}>
        <option value="">Choose a participant</option>
        {participants.map((p) => <option key={p.id} value={p.id}>{p.participant_code || 'Participant'}</option>)}
      </select>
      {!form.participant_id && <div style={{ fontSize: '12.5px', color: C.red, marginTop: '4px' }}>Choose the participant who had the event.</div>}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
        <div><label style={labelStyle} htmlFor="ae-n">AE number (optional)</label>
          <input id="ae-n" value={form.ae_number} onChange={(e) => set('ae_number', e.target.value)} placeholder="Blank: next AE number" style={inputStyle} /></div>
        <div><label style={labelStyle} htmlFor="ae-o">Onset date</label>
          <input id="ae-o" type="date" max={todayIso()} value={form.onset_date} onChange={(e) => set('onset_date', e.target.value)} style={inputStyle} /></div>
      </div>
      <label style={labelStyle} htmlFor="ae-d">Description</label>
      <textarea id="ae-d" rows={3} value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="Describe the adverse event..." style={{ ...inputStyle, resize: 'vertical' }} />
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
        <div><label style={labelStyle} htmlFor="ae-s">Severity</label>
          <select id="ae-s" value={form.severity} onChange={(e) => set('severity', e.target.value)} style={inputStyle}>{AE_SEVERITIES.map((s) => <option key={s}>{s}</option>)}</select></div>
        <div><label style={labelStyle} htmlFor="ae-r">Relatedness</label>
          <select id="ae-r" value={form.relatedness} onChange={(e) => set('relatedness', e.target.value)} style={inputStyle}>{AE_RELATEDNESS.map((s) => <option key={s}>{s}</option>)}</select></div>
        <div><label style={labelStyle} htmlFor="ae-out">Outcome</label>
          <select id="ae-out" value={form.outcome} onChange={(e) => set('outcome', e.target.value)} style={inputStyle}><option value="">Not known yet</option>{AE_OUTCOMES.map((s) => <option key={s}>{s}</option>)}</select></div>
      </div>
      <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '13.5px', fontWeight: 700, color: form.is_serious ? C.red : C.ink, marginTop: '14px' }}>
        <input type="checkbox" checked={form.is_serious} onChange={(e) => set('is_serious', e.target.checked)} style={{ width: '16px', height: '16px', accentColor: C.red }} />
        Serious adverse event (SAE)
      </label>
      {form.is_serious && <div style={{ border: `1px solid ${C.redLine}`, background: C.redTint, borderRadius: '14px', padding: '4px 14px 14px', marginTop: '10px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
          <div><label style={labelStyle} htmlFor="ae-cat">Why it is serious</label>
            <select id="ae-cat" value={form.sae_category} onChange={(e) => set('sae_category', e.target.value)} style={inputStyle}><option value="">Choose</option>{SAE_CATEGORIES.map((s) => <option key={s}>{s}</option>)}</select></div>
          <div><label style={labelStyle} htmlFor="ae-aw">When the site became aware</label>
            <input id="ae-aw" type="datetime-local" max={nowLocal} value={form.awareness} onChange={(e) => set('awareness', e.target.value)} style={inputStyle} /></div>
        </div>
        {!awarenessOk && <div style={{ fontSize: '12.5px', color: C.red, marginTop: '4px' }}>The awareness time can&rsquo;t be in the future.</div>}
        <label style={labelStyle} htmlFor="ae-nar">Narrative (optional)</label>
        <textarea id="ae-nar" rows={3} value={form.narrative} onChange={(e) => set('narrative', e.target.value)} placeholder="What happened, treatment given, hospital details" style={{ ...inputStyle, resize: 'vertical' }} />
        <p style={{ fontSize: '12.5px', color: C.red, margin: '10px 0 0' }}>Most protocols require the sponsor to be told within 24 hours of the site becoming aware (ICH E6; 21 CFR 312.64(b) says immediately).</p>
      </div>}
      {ae && <><label style={labelStyle} htmlFor="ae-why">Reason for the change</label>
        <input id="ae-why" value={form.reason} onChange={(e) => set('reason', e.target.value)} placeholder="For example: outcome reported at the follow-up visit" style={inputStyle} /></>}
      <WhatNext>{ae ? 'the event is updated. The old and new values, your reason, your name and the time go into the audit trail.'
        : form.is_serious ? 'the SAE gets its number and the 24-hour clock starts from the awareness time. Your name and the time are recorded.'
          : 'the event gets its number and shows as Open. Your name and today\'s date are recorded.'}</WhatNext>
      <ErrorLine text={error} />
    </Modal>
  );
}

type Dialog = null | { kind: 'view'; id: string } | { kind: 'form'; ae: AeRow | null } | { kind: 'notify'; ae: AeRow }
  | { kind: 'status'; ae: AeRow; to: 'Open' | 'Closed' | 'Voided' };
type Filter = 'open' | 'closed' | 'voided' | 'all';

export default function Safety({ studyUuid, studyCode, participants, aes, canWrite, onChanged, onOpenParticipant }: {
  studyUuid: string; studyCode: string; participants: Participant[]; aes: AeRow[]; canWrite: boolean;
  onChanged: () => Promise<void> | void; onOpenParticipant: (id: string) => void;
}) {
  const now = useNow();
  const [filter, setFilter] = useState<Filter>('open');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [fuText, setFuText] = useState('');
  const [notify, setNotify] = useState({ at: '', method: '', reference: '', reason: '' });
  const [followups, setFollowups] = useState<Followup[] | null>(null);
  const [followupErr, setFollowupErr] = useState('');

  const codeOf = useMemo(() => Object.fromEntries(participants.map((p) => [p.id, p.participant_code || 'Participant'])), [participants]);
  const counting = aes.filter((a) => countsAsAe(a.status));
  const reportDue = counting.filter((a) => { const c = saeClock(a, now); return c.state === 'due' || c.state === 'late'; });
  const tiles: [string, number, string][] = [
    ['Open events', counting.filter((a) => isOpenAe(a.status)).length, C.amber],
    ['Open SAEs', counting.filter((a) => isOpenAe(a.status) && a.is_serious).length, C.red],
    ['Sponsor report due or late', reportDue.length, reportDue.some((a) => saeClock(a, now).state === 'late') ? C.red : C.orange],
    ['Closed', counting.filter((a) => !isOpenAe(a.status)).length, C.green],
  ];
  // Late and due SAE reports first, then newest.
  const rank = (a: AeRow) => { const s = saeClock(a, now).state; return s === 'late' ? 0 : s === 'due' ? 1 : 2; };
  const shown = aes.filter((a) => filter === 'open' ? isOpenAe(a.status) && countsAsAe(a.status) : filter === 'closed' ? countsAsAe(a.status) && !isOpenAe(a.status)
    : filter === 'voided' ? a.status === 'Voided' : true).sort((a, b) => rank(a) - rank(b));
  const viewing = dialog?.kind === 'view' ? aes.find((a) => a.id === dialog.id) ?? null : null;

  const loadFollowups = useCallback(async (id: string) => {
    setFollowupErr('');
    try { setFollowups((await apiFetch<{ followups: Followup[] }>(`/site360/safety?ae=${id}`)).followups); }
    catch (e) { setFollowups([]); setFollowupErr(e instanceof Error ? e.message : 'Follow-ups could not be loaded.'); }
  }, []);
  useEffect(() => { if (dialog?.kind === 'view') { setFollowups(null); void loadFollowups(dialog.id); } }, [dialog, loadFollowups]);

  // back: reopen that event's view afterwards; 'stay': leave the dialog as it is (the person may have moved on).
  async function run(fn: () => Promise<unknown>, done: string, back?: string | 'stay') {
    setBusy(true); setError('');
    try {
      await fn();
      if (back !== 'stay') { setNote(''); setDialog(back ? { kind: 'view', id: back } : null); }
      await onChanged(); setNotice(done);
    }
    catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong. Try again.'); }
    finally { setBusy(false); }
  }

  function openNotify(ae: AeRow) {
    setError('');
    setNotify({ at: ae.sponsor_notified_at ? toLocalInput(ae.sponsor_notified_at) : toLocalInput(), method: ae.sponsor_notified_method ?? '', reference: ae.sponsor_reference ?? '', reason: '' });
    setDialog({ kind: 'notify', ae });
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontFamily: FONT }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: '26px', fontWeight: 740, letterSpacing: '-0.03em', color: C.ink, margin: 0 }}>Safety Reporting</h1>
          <p style={{ fontSize: '14px', color: C.inkFaint, margin: '4px 0 0' }}>{studyCode} · Adverse events and SAEs. Most protocols require an SAE to reach the sponsor within 24 hours of the site becoming aware.</p>
        </div>
        {canWrite && <button onClick={() => { setError(''); setDialog({ kind: 'form', ae: null }); }} style={primaryBtn()}><i className="ti ti-plus" style={{ fontSize: '14px', marginRight: '6px' }} />Report AE</button>}
      </div>

      {notice && <div role="status" style={{ display: 'flex', gap: '10px', alignItems: 'center', fontSize: '13.5px', borderRadius: '12px', padding: '10px 14px', background: C.greenBg, color: C.green }}>
        <span style={{ flex: 1 }}>{notice}</span>
        <button onClick={() => setNotice('')} aria-label="Dismiss" style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '16px', color: 'inherit' }}>×</button>
      </div>}

      {reportDue.length > 0 && <section aria-label="SAE reports due" style={{ ...card, padding: '12px 16px', borderColor: C.redLine, background: C.redTint }}>
        <div style={{ fontSize: '13px', fontWeight: 800, color: C.red, textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: '8px' }}>SAE not yet reported to the sponsor</div>
        {reportDue.map((a) => (
          <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: '6px 0', flexWrap: 'wrap' }}>
            <span style={{ fontFamily: MONO, fontWeight: 700, color: C.orange }}>{a.ae_number}</span>
            <span style={{ fontFamily: MONO }}>{a.participant_id ? codeOf[a.participant_id] ?? 'Participant' : '-'}</span>
            <SaeClockBadge ae={a} now={now} long />
            <span style={{ flex: 1 }} />
            {canWrite && <button style={secondaryBtn} onClick={() => openNotify(a)}>Record sponsor notified</button>}
          </div>
        ))}
      </section>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: '10px' }}>
        {tiles.map(([l, v, c]) => (
          <div key={l} style={{ ...card, textAlign: 'center', padding: '14px' }}>
            <div style={{ fontSize: '24px', fontWeight: 700, color: c }}>{v}</div>
            <div style={{ fontSize: '12.5px', color: C.inkFaint }}>{l}</div>
          </div>
        ))}
      </div>

      <div role="tablist" aria-label="Show" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        {([['open', 'Open'], ['closed', 'Closed'], ['voided', 'Voided'], ['all', 'All']] as [Filter, string][]).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} style={{ ...secondaryBtn, ...(filter === k ? { background: C.peach, color: C.orange, borderColor: 'rgba(241,89,15,.45)' } : {}) }}>{l}</button>
        ))}
      </div>

      <div style={{ ...card, padding: 0, overflow: 'hidden', overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['AE #', 'Participant', 'Description', 'Severity', 'Serious', 'Sponsor report', 'Status', 'Reported', ''].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {shown.length === 0 ? <tr><td colSpan={9} style={{ ...td, textAlign: 'center', padding: '2.25rem', color: C.inkFaint }}>
              {filter === 'open' ? 'No open events.' : 'Nothing to show.'}{canWrite && filter === 'open' && counting.length === 0 ? ' Use Report AE to record one.' : ''}
            </td></tr> : shown.map((a) => (
              <tr key={a.id} style={{ opacity: a.status === 'Voided' ? 0.6 : 1 }}>
                <td style={{ ...td, fontFamily: MONO, color: C.orange, fontWeight: 700, whiteSpace: 'nowrap' }}>{a.ae_number || '-'}</td>
                <td style={td}>{a.participant_id ? <button onClick={() => onOpenParticipant(a.participant_id!)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: MONO, fontSize: '13.5px', color: C.orange, fontWeight: 700 }}>{codeOf[a.participant_id] ?? 'Participant'}</button> : '-'}</td>
                <td style={{ ...td, maxWidth: '240px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={a.description}>{a.description}</td>
                <td style={td}>{severityPill(a.severity)}</td>
                <td style={td}>{a.is_serious ? pill('SAE', C.red, C.redBg) : pill('AE', C.blue, C.blueBg)}</td>
                <td style={td}><SaeClockBadge ae={a} now={now} /></td>
                <td style={td}>{statusPill(a.status)}</td>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{day(a.created_at ?? a.report_date)}</td>
                <td style={{ ...td, textAlign: 'right' }}><button onClick={() => { setError(''); setNote(''); setDialog({ kind: 'view', id: a.id }); }} aria-label={`Open ${a.ae_number ?? 'event'}`} style={secondaryBtn}>Open</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {viewing && (() => {
        const a = viewing;
        const open = isOpenAe(a.status) && a.status !== 'Voided';
        const row = (k: string, v: React.ReactNode) => <div style={{ display: 'grid', gridTemplateColumns: '170px 1fr', gap: '10px', padding: '7px 0', borderTop: `1px solid ${C.lineSoft}`, fontSize: '13.5px' }}><span style={{ color: C.inkFaint }}>{k}</span><span style={{ color: C.ink, whiteSpace: 'pre-wrap' }}>{v}</span></div>;
        return (
          <Modal wide title={`${a.ae_number ?? 'Event'}${a.is_serious ? ' · SAE' : ''}`} onClose={() => setDialog(null)} footer={<>
            {canWrite && a.status !== 'Voided' && <button style={secondaryBtn} onClick={() => { setError(''); setNote(''); setDialog({ kind: 'status', ae: a, to: 'Voided' }); }}>Void</button>}
            {canWrite && !open && a.status !== 'Voided' && <button style={secondaryBtn} onClick={() => { setError(''); setNote(''); setDialog({ kind: 'status', ae: a, to: 'Open' }); }}>Reopen</button>}
            {canWrite && open && <button style={secondaryBtn} onClick={() => { setError(''); setDialog({ kind: 'form', ae: a }); }}>Edit</button>}
            {canWrite && open && a.is_serious && <button style={secondaryBtn} onClick={() => openNotify(a)}>{a.sponsor_notified_at ? 'Correct sponsor notification' : 'Record sponsor notified'}</button>}
            {canWrite && open && <button style={primaryBtn()} onClick={() => { setError(''); setNote(''); setDialog({ kind: 'status', ae: a, to: 'Closed' }); }}>Close event</button>}
            {(!canWrite || !open) && <button style={secondaryBtn} onClick={() => setDialog(null)}>Done</button>}
          </>}>
            <div style={{ margin: '6px 0 4px', display: 'flex', gap: '6px', flexWrap: 'wrap' }}>{statusPill(a.status)} {severityPill(a.severity)} {a.is_serious && pill(`SAE · ${a.sae_category ?? ''}`, C.red, C.redBg)}</div>
            {a.is_serious && <div style={{ border: `1px solid ${C.line}`, borderRadius: '14px', padding: '10px 14px', margin: '10px 0', background: C.head }}>
              <div style={{ fontSize: '12px', fontWeight: 800, color: C.inkFaint, textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: '6px' }}>24-hour sponsor report</div>
              <div style={{ fontSize: '13.5px', color: C.ink, marginBottom: '6px' }}>Site aware {when(a.awareness_at)} · Report by {when(a.sponsor_due_at)}</div>
              <SaeClockBadge ae={a} now={now} long />
              {a.sponsor_notified_at && <div style={{ fontSize: '13px', color: C.inkSoft, marginTop: '6px' }}>By {a.sponsor_notified_method}{a.sponsor_reference ? `, reference ${a.sponsor_reference}` : ''}. Recorded by {a.sponsor_notified_by_email ?? '-'}.</div>}
            </div>}
            {row('Participant', a.participant_id ? codeOf[a.participant_id] ?? 'Participant' : '-')}
            {row('What happened', a.description)}
            {row('Onset', day(a.onset_date))}
            {row('Relatedness', a.relatedness ?? '-')}
            {row('Outcome', a.outcome ?? 'Not known yet')}
            {a.narrative && row('Narrative', a.narrative)}
            {row('Reported', `${when(a.created_at ?? a.report_date)}${a.created_by_email ? ` by ${a.created_by_email}` : ''}`)}
            {a.closed_at && row('Closed', `${when(a.closed_at)}${a.closed_by_email ? ` by ${a.closed_by_email}` : ''}: ${a.close_note ?? ''}`)}
            {a.status === 'Voided' && row('Voided', `${when(a.voided_at)}${a.voided_by_email ? ` by ${a.voided_by_email}` : ''}: ${a.void_reason ?? ''}`)}

            <section aria-label="Follow-ups" style={{ marginTop: '14px' }}>
              <div style={{ fontSize: '14px', fontWeight: 720, color: C.ink, marginBottom: '6px' }}>Follow-ups</div>
              {followups === null ? <div style={{ fontSize: '13px', color: C.inkFaint }}>Loading...</div>
                : followups.length === 0 ? <div style={{ fontSize: '13px', color: C.inkFaint }}>{followupErr || 'No follow-ups yet.'}</div>
                  : followups.map((f) => (
                    <div key={f.id} style={{ borderLeft: `3px solid ${C.peach}`, padding: '6px 10px', margin: '6px 0' }}>
                      <div style={{ fontSize: '13.5px', color: C.ink, whiteSpace: 'pre-wrap' }}>{f.note}</div>
                      <div style={{ fontSize: '12px', color: C.inkFaint, marginTop: '2px' }}>{when(f.created_at)}{f.created_by_email ? ` · ${f.created_by_email}` : ''}</div>
                    </div>))}
              {canWrite && open && <div style={{ marginTop: '8px' }}>
                <textarea aria-label="New follow-up" rows={2} value={fuText} onChange={(e) => setFuText(e.target.value)} placeholder="New information: test results, hospital discharge, sponsor questions" style={{ ...inputStyle, resize: 'vertical' }} />
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '8px' }}>
                  <span style={{ fontSize: '12.5px', color: C.inkFaint, flex: 1 }}>What happens next: the note is added with your name and the time. It can&rsquo;t be changed later.</span>
                  <button style={primaryBtn(busy || fuText.trim().length < 3)} disabled={busy || fuText.trim().length < 3}
                    onClick={() => void run(async () => { await apiFetch('/site360/safety', { method: 'PATCH', body: JSON.stringify({ action: 'followup', id: a.id, note: fuText.trim() }) }); setFuText(''); await loadFollowups(a.id); }, `Follow-up added to ${a.ae_number}.`, 'stay')}>Add follow-up</button>
                </div>
              </div>}
              <ErrorLine text={error} />
            </section>
          </Modal>
        );
      })()}

      {dialog?.kind === 'form' && <AeFormDialog studyUuid={studyUuid} participants={participants} ae={dialog.ae} onClose={() => setDialog(dialog.ae ? { kind: 'view', id: dialog.ae.id } : null)}
        onSaved={(m) => { const back = dialog.ae?.id; void Promise.resolve(onChanged()).then(() => { setNotice(m); setDialog(back ? { kind: 'view', id: back } : null); }); }} />}

      {dialog?.kind === 'notify' && (() => {
        const a = dialog.ae;
        const correcting = !!a.sponsor_notified_at;
        const nowLocal = toLocalInput();
        const atOk = !!notify.at && notify.at <= nowLocal && (!a.awareness_at || new Date(notify.at).getTime() >= new Date(a.awareness_at).getTime() - 60_000);
        const off = busy || !atOk || !notify.method || (correcting && notify.reason.trim().length < 3);
        return (
          <Modal title={`${correcting ? 'Correct' : 'Record'} sponsor notification · ${a.ae_number}`} onClose={() => setDialog({ kind: 'view', id: a.id })} footer={<>
            <button style={secondaryBtn} onClick={() => setDialog({ kind: 'view', id: a.id })}>Cancel</button>
            <button style={primaryBtn(off)} disabled={off} onClick={() => void run(() => apiFetch('/site360/safety', { method: 'PATCH', body: JSON.stringify({ action: 'notify', id: a.id, row_version: a.row_version ?? 1, notified_at: fromLocalInput(notify.at), method: notify.method, reference: notify.reference.trim(), reason: notify.reason.trim() }) }), `Sponsor notification recorded for ${a.ae_number}.`, a.id)}>{busy ? 'Saving...' : 'Record'}</button>
          </>}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div><label style={labelStyle} htmlFor="nt-at">When the sponsor was told</label>
                <input id="nt-at" type="datetime-local" max={nowLocal} value={notify.at} onChange={(e) => setNotify((n) => ({ ...n, at: e.target.value }))} style={inputStyle} /></div>
              <div><label style={labelStyle} htmlFor="nt-m">How</label>
                <select id="nt-m" value={notify.method} onChange={(e) => setNotify((n) => ({ ...n, method: e.target.value }))} style={inputStyle}><option value="">Choose</option>{NOTIFY_METHODS.map((m) => <option key={m}>{m}</option>)}</select></div>
            </div>
            {!atOk && notify.at && <div style={{ fontSize: '12.5px', color: C.red, marginTop: '4px' }}>Use a time after the site became aware ({when(a.awareness_at)}) and not in the future.</div>}
            <label style={labelStyle} htmlFor="nt-ref">Sponsor reference (optional)</label>
            <input id="nt-ref" value={notify.reference} onChange={(e) => setNotify((n) => ({ ...n, reference: e.target.value }))} placeholder="For example: the sponsor's SAE case number" style={inputStyle} />
            {correcting && <><label style={labelStyle} htmlFor="nt-why">Reason for the correction</label>
              <input id="nt-why" value={notify.reason} onChange={(e) => setNotify((n) => ({ ...n, reason: e.target.value }))} placeholder="For example: wrong time entered" style={inputStyle} /></>}
            <WhatNext>the clock stops at the time you enter. If it is after {when(a.sponsor_due_at)}, the SAE stays marked as reported late. Your name and the time you record this are kept in the audit trail.</WhatNext>
            <ErrorLine text={error} />
          </Modal>
        );
      })()}

      {dialog?.kind === 'status' && (() => {
        const { ae: a, to } = dialog;
        const title = to === 'Closed' ? `Close ${a.ae_number}` : to === 'Voided' ? `Void ${a.ae_number}` : `Reopen ${a.ae_number}`;
        const off = busy || note.trim().length < 3;
        return (
          <Modal title={title} onClose={() => setDialog({ kind: 'view', id: a.id })} footer={<>
            <button style={secondaryBtn} onClick={() => setDialog({ kind: 'view', id: a.id })}>Cancel</button>
            <button style={{ ...primaryBtn(off), ...(to === 'Voided' ? { background: C.red } : {}) }} disabled={off}
              onClick={() => void run(() => apiFetch('/site360/safety', { method: 'PATCH', body: JSON.stringify({ action: 'status', id: a.id, row_version: a.row_version ?? 1, status: to, note: note.trim() }) }),
                `${a.ae_number}: ${to === 'Closed' ? 'closed' : to === 'Voided' ? 'voided' : 'reopened'}.`, a.id)}>{busy ? 'Saving...' : to === 'Closed' ? 'Close event' : to === 'Voided' ? 'Void event' : 'Reopen'}</button>
          </>}>
            {to === 'Closed' && !a.outcome && <p style={{ fontSize: '13.5px', color: C.red, margin: '8px 0 0' }}>Record the outcome first (Edit).</p>}
            {to === 'Closed' && a.is_serious && !a.sponsor_notified_at && <p style={{ fontSize: '13.5px', color: C.red, margin: '8px 0 0' }}>Record that the sponsor was notified first.</p>}
            <label style={labelStyle} htmlFor="st-note">{to === 'Closed' ? 'Closing note' : 'Reason'}</label>
            <textarea id="st-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={to === 'Closed' ? 'For example: recovered, final follow-up sent to the sponsor' : to === 'Voided' ? 'For example: entered for the wrong participant' : 'For example: sponsor asked for more information'} style={{ ...inputStyle, resize: 'vertical' }} />
            <WhatNext>{to === 'Closed' ? 'the event is closed and can no longer be edited or followed up (it can be reopened with a reason).'
              : to === 'Voided' ? 'the event stops counting and shows as Voided. It is never deleted. This can\'t be undone.'
                : 'the event is open again and can be edited and followed up.'} Your name, the time and the note are recorded.</WhatNext>
            <ErrorLine text={error} />
          </Modal>
        );
      })()}
    </div>
  );
}
