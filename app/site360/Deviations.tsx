'use client';
// Part 69a: Protocol deviations, a page of its own (separate from Safety Reporting, which keeps AEs and SAEs).
// Log, edit, review, close, reopen and void. Every change goes through /api/v1/site360/deviations; the database numbers
// the deviation, stamps who and when and writes the audit trail. Nothing is deleted: a mistake is voided with a reason.
import { useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../../lib/api/client';
import { DEVIATION_CATEGORIES, DEVIATION_SEVERITIES, countsAsDeviation, isOpenDeviation } from '../../lib/site360/deviations';

const FONT = "'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif";
const MONO = "'IBM Plex Mono',ui-monospace,monospace";
const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', line: '#E3E6EE', lineSoft: '#EEF0F5', head: '#F7F7FA',
  orange: '#C9470A', peach: '#FDF3EC', brand: '#F1590F', green: '#1F7A4A', greenBg: '#E3F4EA', red: '#B4232C', redBg: '#FDECEC',
  amber: '#93590A', amberBg: '#FFF4E0', blue: '#2349A8', blueBg: '#EAF0FD', grey: '#EEF0F5', white: '#FFFFFF',
};
const card: React.CSSProperties = { background: C.white, border: `1px solid ${C.line}`, borderRadius: '18px', boxShadow: '0 18px 36px -26px rgba(31,43,77,.42), 0 4px 10px -6px rgba(31,43,77,.10)' };
const primaryBtn = (off = false): React.CSSProperties => ({ fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '9px 18px', background: 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)', color: C.white, border: 'none', borderRadius: '999px', cursor: off ? 'not-allowed' : 'pointer', opacity: off ? 0.6 : 1, boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)', whiteSpace: 'nowrap' });
const secondaryBtn: React.CSSProperties = { fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '8px 14px', background: C.white, color: C.ink, border: '1px solid #DDE0E8', borderRadius: '999px', cursor: 'pointer', whiteSpace: 'nowrap' };
const inputStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', fontSize: '14px', fontFamily: FONT, padding: '9px 12px', border: '1px solid #CBD0DB', borderRadius: '12px', background: C.white, color: C.ink };
const labelStyle: React.CSSProperties = { display: 'block', fontSize: '13px', fontWeight: 700, color: C.ink, margin: '12px 0 5px' };
const th: React.CSSProperties = { textAlign: 'left', padding: '11px 14px', fontSize: '11px', fontWeight: 700, color: C.inkFaint, textTransform: 'uppercase', letterSpacing: '.05em', whiteSpace: 'nowrap', background: C.head };
const td: React.CSSProperties = { padding: '12px 14px', fontSize: '13.5px', color: C.inkSoft, borderTop: `1px solid ${C.lineSoft}`, verticalAlign: 'middle' };

export type DeviationRow = {
  id: string; participant_id: string | null; deviation_number: string | null; description: string; deviation_date: string | null;
  category: string | null; severity: string | null; status: string | null; root_cause?: string | null; capa_required?: boolean | null;
  capa_description?: string | null; ae_report_id?: string | null; row_version?: number; created_at?: string; created_by_email?: string | null;
  close_note?: string | null; closed_at?: string | null; closed_by_email?: string | null; void_reason?: string | null; voided_at?: string | null; voided_by_email?: string | null;
};
type Participant = { id: string; participant_code: string | null };
type Ae = { id: string; participant_id: string | null; ae_number: string | null; description: string; is_serious: boolean | null };

const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const day = (d: string | null | undefined) => (d ? new Date(d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '-');
const pill = (text: string, color: string, bg: string) => <span style={{ fontSize: '12px', fontWeight: 700, padding: '3px 10px', borderRadius: '999px', color, background: bg, whiteSpace: 'nowrap' }}>{text}</span>;
const statusPill = (s: string | null) => s === 'Open' ? pill('Open', C.red, C.redBg) : s === 'Under review' ? pill('Under review', C.amber, C.amberBg)
  : s === 'Closed' ? pill('Closed', C.green, C.greenBg) : s === 'Suggested' ? pill('Suggested', C.blue, C.blueBg) : pill(s || '-', C.inkFaint, C.grey);

function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: React.ReactNode; footer: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(31,43,77,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div role="dialog" aria-modal="true" aria-label={title} style={{ background: C.white, borderRadius: '20px', padding: '24px', width: '100%', maxWidth: '560px', maxHeight: '88vh', overflowY: 'auto', boxShadow: '0 24px 48px -20px rgba(31,43,77,.38)', fontFamily: FONT }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
          <h2 style={{ fontSize: '19px', fontWeight: 720, letterSpacing: '-0.02em', color: C.ink, margin: 0 }}>{title}</h2>
          <button onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', fontSize: '22px', cursor: 'pointer', color: C.inkFaint }}>×</button>
        </div>
        {children}
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '18px' }}>{footer}</div>
      </div>
    </div>
  );
}

type Form = { participant_id: string; deviation_date: string; category: string; severity: string; description: string; root_cause: string; capa_required: boolean; capa_description: string; ae_report_id: string; reason: string };
const emptyForm = (): Form => ({ participant_id: '', deviation_date: todayIso(), category: '', severity: '', description: '', root_cause: '', capa_required: false, capa_description: '', ae_report_id: '', reason: '' });
type Dialog = null | { kind: 'form'; dev: DeviationRow | null } | { kind: 'view'; dev: DeviationRow } | { kind: 'status'; dev: DeviationRow; to: 'Open' | 'Under review' | 'Closed' } | { kind: 'void'; dev: DeviationRow };
type Filter = 'open' | 'all' | 'closed' | 'voided';

export default function Deviations({ studyUuid, studyCode, participants, aes, deviations, canWrite, onChanged, onOpenParticipant, diariesHref, prefill, onPrefillUsed }: {
  studyUuid: string; studyCode: string; participants: Participant[]; aes: Ae[]; deviations: DeviationRow[]; canWrite: boolean;
  onChanged: () => Promise<void> | void; onOpenParticipant: (id: string) => void; diariesHref: string;
  /** Part 69b: "Log a deviation" from a missed or out-of-window visit opens the form filled in. */
  prefill?: Partial<Form> | null; onPrefillUsed?: () => void;
}) {
  const [filter, setFilter] = useState<Filter>('open');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [form, setForm] = useState<Form>(emptyForm);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!prefill || !canWrite) return;
    setForm({ ...emptyForm(), ...prefill }); setError(''); setDialog({ kind: 'form', dev: null }); onPrefillUsed?.();
  }, [prefill, canWrite, onPrefillUsed]);

  const codeOf = useMemo(() => Object.fromEntries(participants.map((p) => [p.id, p.participant_code || 'Participant'])), [participants]);
  const aeOf = useMemo(() => Object.fromEntries(aes.map((a) => [a.id, a])), [aes]);
  const counting = deviations.filter((d) => countsAsDeviation(d.status));
  const suggested = deviations.filter((d) => d.status === 'Suggested').length;
  const monthStart = new Date(); monthStart.setDate(1); monthStart.setHours(0, 0, 0, 0);
  const tiles: [string, number, string][] = [
    ['Open', counting.filter((d) => d.status === 'Open').length, C.red],
    ['Under review', counting.filter((d) => d.status === 'Under review').length, C.amber],
    ['Major, not closed', counting.filter((d) => isOpenDeviation(d.status) && d.severity === 'Major').length, C.orange],
    ['Closed this month', counting.filter((d) => d.status === 'Closed' && d.closed_at && new Date(d.closed_at) >= monthStart).length, C.green],
  ];
  const shown = deviations.filter((d) => filter === 'open' ? isOpenDeviation(d.status) : filter === 'closed' ? d.status === 'Closed'
    : filter === 'voided' ? d.status === 'Voided' : countsAsDeviation(d.status) || d.status === 'Voided');
  const participantAes = aes.filter((a) => !form.participant_id || !a.participant_id || a.participant_id === form.participant_id);

  function openForm(dev: DeviationRow | null) {
    setError('');
    setForm(dev ? {
      participant_id: dev.participant_id ?? '', deviation_date: dev.deviation_date ?? todayIso(), category: dev.category ?? '', severity: dev.severity ?? '',
      description: dev.description ?? '', root_cause: dev.root_cause ?? '', capa_required: !!dev.capa_required, capa_description: dev.capa_description ?? '',
      ae_report_id: dev.ae_report_id ?? '', reason: '',
    } : emptyForm());
    setDialog({ kind: 'form', dev });
  }

  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true); setError('');
    try { await fn(); await onChanged(); setDialog(null); setNote(''); setNotice(done); }
    catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong. Try again.'); }
    finally { setBusy(false); }
  }

  function saveForm(dev: DeviationRow | null) {
    const fields = {
      study: studyUuid, participant_id: form.participant_id || null, deviation_date: form.deviation_date, category: form.category, severity: form.severity,
      description: form.description.trim(), root_cause: form.root_cause.trim(), capa_required: form.capa_required, capa_description: form.capa_description.trim(),
      ae_report_id: form.ae_report_id || null,
    };
    void run(() => dev
      ? apiFetch('/site360/deviations', { method: 'PATCH', body: JSON.stringify({ action: 'edit', id: dev.id, row_version: dev.row_version ?? 1, reason: form.reason.trim(), ...fields }) })
      : apiFetch('/site360/deviations', { method: 'POST', body: JSON.stringify(fields) }),
    dev ? `${dev.deviation_number ?? 'Deviation'} updated.` : 'Deviation logged. It now counts in this study\'s deviations.');
  }

  const formValid = !!form.category && !!form.severity && form.description.trim().length >= 5 && !!form.deviation_date && form.deviation_date <= todayIso();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontFamily: FONT }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: '26px', fontWeight: 740, letterSpacing: '-0.03em', color: C.ink, margin: 0 }}>Protocol deviations</h1>
          <p style={{ fontSize: '14px', color: C.inkFaint, margin: '4px 0 0' }}>{studyCode} · Deviations are kept apart from safety events. Link a related AE when there is one.</p>
        </div>
        {canWrite && <button onClick={() => openForm(null)} style={primaryBtn()}><i className="ti ti-plus" style={{ fontSize: '14px', marginRight: '6px' }} />Log deviation</button>}
      </div>

      {notice && <div role="status" style={{ display: 'flex', gap: '10px', alignItems: 'center', fontSize: '13.5px', borderRadius: '12px', padding: '10px 14px', background: C.greenBg, color: C.green }}>
        <span style={{ flex: 1 }}>{notice}</span>
        <button onClick={() => setNotice('')} aria-label="Dismiss" style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '16px', color: 'inherit' }}>×</button>
      </div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: '10px' }}>
        {tiles.map(([l, v, c]) => (
          <div key={l} style={{ ...card, textAlign: 'center', padding: '14px' }}>
            <div style={{ fontSize: '24px', fontWeight: 700, color: c }}>{v}</div>
            <div style={{ fontSize: '12.5px', color: C.inkFaint }}>{l}</div>
          </div>
        ))}
      </div>

      {suggested > 0 && <div style={{ ...card, padding: '12px 16px', display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13.5px', color: C.inkSoft }}>
        <i className="ti ti-info-circle" style={{ color: C.blue, fontSize: '18px' }} aria-hidden="true" />
        <span style={{ flex: 1 }}>{suggested} suggested {suggested === 1 ? 'deviation' : 'deviations'} from missed diary entries {suggested === 1 ? 'is' : 'are'} waiting for review. They don&rsquo;t count until someone confirms them.</span>
        <a href={diariesHref} style={{ ...secondaryBtn, textDecoration: 'none' }}>Review on Diaries</a>
      </div>}

      <div role="tablist" aria-label="Show" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        {([['open', 'Open and under review'], ['closed', 'Closed'], ['voided', 'Voided'], ['all', 'All']] as [Filter, string][]).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} style={{ ...secondaryBtn, ...(filter === k ? { background: C.peach, color: C.orange, borderColor: 'rgba(241,89,15,.45)' } : {}) }}>{l}</button>
        ))}
      </div>

      <div style={{ ...card, padding: 0, overflow: 'hidden', overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>{['Number', 'Participant', 'Date', 'Category', 'Severity', 'Status', 'Related AE', ''].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
          <tbody>
            {shown.length === 0 ? <tr><td colSpan={8} style={{ ...td, textAlign: 'center', padding: '2.25rem', color: C.inkFaint }}>
              {filter === 'open' ? 'No open deviations.' : 'Nothing to show.'}{canWrite && filter === 'open' && counting.length === 0 ? ' Use Log deviation to record one.' : ''}
            </td></tr> : shown.map((d) => {
              const ae = d.ae_report_id ? aeOf[d.ae_report_id] : null;
              return (
                <tr key={d.id} style={{ opacity: d.status === 'Voided' ? 0.6 : 1 }}>
                  <td style={{ ...td, fontFamily: MONO, color: C.orange, fontWeight: 700, whiteSpace: 'nowrap' }}>{d.deviation_number || '-'}</td>
                  <td style={td}>{d.participant_id ? <button onClick={() => onOpenParticipant(d.participant_id!)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: MONO, fontSize: '13.5px', color: C.orange, fontWeight: 700 }}>{codeOf[d.participant_id] ?? 'Participant'}</button> : <span style={{ color: C.inkFaint }}>Site level</span>}</td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>{day(d.deviation_date)}</td>
                  <td style={td}>{d.category || '-'}</td>
                  <td style={td}>{d.severity === 'Major' ? pill('Major', C.red, C.redBg) : d.severity ? pill(d.severity, C.inkSoft, C.grey) : '-'}</td>
                  <td style={td}>{statusPill(d.status)}</td>
                  <td style={td}>{ae ? <span title={ae.description}>{ae.ae_number || 'AE'}{ae.is_serious ? ' · SAE' : ''}</span> : '-'}</td>
                  <td style={{ ...td, textAlign: 'right' }}><button onClick={() => { setError(''); setNote(''); setDialog({ kind: 'view', dev: d }); }} aria-label={`Open ${d.deviation_number ?? 'deviation'}`} style={secondaryBtn}>Open</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {dialog?.kind === 'view' && (() => {
        const d = dialog.dev;
        const ae = d.ae_report_id ? aeOf[d.ae_report_id] : null;
        const row = (k: string, v: React.ReactNode) => <div style={{ display: 'grid', gridTemplateColumns: '150px 1fr', gap: '10px', padding: '7px 0', borderTop: `1px solid ${C.lineSoft}`, fontSize: '13.5px' }}><span style={{ color: C.inkFaint }}>{k}</span><span style={{ color: C.ink, whiteSpace: 'pre-wrap' }}>{v}</span></div>;
        const live = isOpenDeviation(d.status);
        return (
          <Modal title={`${d.deviation_number ?? 'Deviation'} · ${d.category ?? ''}`} onClose={() => setDialog(null)} footer={<>
            {canWrite && live && <button style={secondaryBtn} onClick={() => setDialog({ kind: 'void', dev: d })}>Void</button>}
            {canWrite && d.status === 'Closed' && <button style={secondaryBtn} onClick={() => setDialog({ kind: 'status', dev: d, to: 'Open' })}>Reopen</button>}
            {canWrite && d.status === 'Closed' && <button style={secondaryBtn} onClick={() => setDialog({ kind: 'void', dev: d })}>Void</button>}
            {canWrite && d.status === 'Open' && <button style={secondaryBtn} onClick={() => setDialog({ kind: 'status', dev: d, to: 'Under review' })}>Mark under review</button>}
            {canWrite && d.status === 'Under review' && <button style={secondaryBtn} onClick={() => setDialog({ kind: 'status', dev: d, to: 'Open' })}>Back to open</button>}
            {canWrite && live && <button style={secondaryBtn} onClick={() => openForm(d)}>Edit</button>}
            {canWrite && live && <button style={primaryBtn()} onClick={() => setDialog({ kind: 'status', dev: d, to: 'Closed' })}>Close deviation</button>}
            {(!canWrite || !live) && d.status !== 'Closed' && <button style={secondaryBtn} onClick={() => setDialog(null)}>Done</button>}
          </>}>
            <div style={{ margin: '6px 0 4px' }}>{statusPill(d.status)} {d.severity === 'Major' ? pill('Major', C.red, C.redBg) : d.severity ? pill(d.severity, C.inkSoft, C.grey) : null}</div>
            {row('Participant', d.participant_id ? codeOf[d.participant_id] ?? 'Participant' : 'Site level')}
            {row('Date', day(d.deviation_date))}
            {row('What happened', d.description)}
            {row('Root cause', d.root_cause || '-')}
            {row('Corrective action', d.capa_required ? (d.capa_description || 'Needed, not described yet') : 'Not needed')}
            {row('Related AE', ae ? `${ae.ae_number || 'AE'}${ae.is_serious ? ' (SAE)' : ''}: ${ae.description}` : '-')}
            {row('Logged', `${day(d.created_at)}${d.created_by_email ? ` by ${d.created_by_email}` : ''}`)}
            {d.status === 'Closed' && row('Closed', `${day(d.closed_at)}${d.closed_by_email ? ` by ${d.closed_by_email}` : ''}: ${d.close_note ?? ''}`)}
            {d.status === 'Voided' && row('Voided', `${day(d.voided_at)}${d.voided_by_email ? ` by ${d.voided_by_email}` : ''}: ${d.void_reason ?? ''}`)}
          </Modal>
        );
      })()}

      {dialog?.kind === 'form' && (
        <Modal title={dialog.dev ? `Edit ${dialog.dev.deviation_number ?? 'deviation'}` : 'Log a protocol deviation'} onClose={() => setDialog(null)} footer={<>
          <button style={secondaryBtn} onClick={() => setDialog(null)}>Cancel</button>
          <button style={primaryBtn(busy || !formValid || (!!dialog.dev && form.reason.trim().length < 3))} disabled={busy || !formValid || (!!dialog.dev && form.reason.trim().length < 3)} onClick={() => saveForm(dialog.dev)}>{busy ? 'Saving...' : dialog.dev ? 'Save changes' : 'Log deviation'}</button>
        </>}>
          <label style={labelStyle} htmlFor="dv-p">Participant</label>
          <select id="dv-p" value={form.participant_id} onChange={(e) => setForm((f) => ({ ...f, participant_id: e.target.value, ae_report_id: '' }))} style={inputStyle}>
            <option value="">Site level (no participant)</option>
            {participants.map((p) => <option key={p.id} value={p.id}>{p.participant_code || 'Participant'}</option>)}
          </select>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <div><label style={labelStyle} htmlFor="dv-d">Date it happened</label>
              <input id="dv-d" type="date" max={todayIso()} value={form.deviation_date} onChange={(e) => setForm((f) => ({ ...f, deviation_date: e.target.value }))} style={inputStyle} /></div>
            <div><label style={labelStyle} htmlFor="dv-s">Severity</label>
              <select id="dv-s" value={form.severity} onChange={(e) => setForm((f) => ({ ...f, severity: e.target.value }))} style={inputStyle}>
                <option value="">Choose</option>{DEVIATION_SEVERITIES.map((s) => <option key={s}>{s}</option>)}
              </select></div>
          </div>
          <label style={labelStyle} htmlFor="dv-c">Category</label>
          <select id="dv-c" value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))} style={inputStyle}>
            <option value="">Choose</option>{DEVIATION_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
          </select>
          <label style={labelStyle} htmlFor="dv-desc">What happened</label>
          <textarea id="dv-desc" rows={3} value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} style={{ ...inputStyle, resize: 'vertical' }} />
          <label style={labelStyle} htmlFor="dv-rc">Root cause (optional)</label>
          <textarea id="dv-rc" rows={2} value={form.root_cause} onChange={(e) => setForm((f) => ({ ...f, root_cause: e.target.value }))} style={{ ...inputStyle, resize: 'vertical' }} />
          <label style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '13.5px', color: C.ink, marginTop: '12px' }}>
            <input type="checkbox" checked={form.capa_required} onChange={(e) => setForm((f) => ({ ...f, capa_required: e.target.checked }))} style={{ width: '16px', height: '16px', accentColor: C.orange }} />
            A corrective or preventive action is needed
          </label>
          {form.capa_required && <textarea aria-label="Corrective or preventive action" rows={2} value={form.capa_description} onChange={(e) => setForm((f) => ({ ...f, capa_description: e.target.value }))} placeholder="What will be done, and by whom" style={{ ...inputStyle, resize: 'vertical', marginTop: '8px' }} />}
          <label style={labelStyle} htmlFor="dv-ae">Related AE (optional)</label>
          <select id="dv-ae" value={form.ae_report_id} onChange={(e) => setForm((f) => ({ ...f, ae_report_id: e.target.value }))} style={inputStyle}>
            <option value="">None</option>
            {participantAes.map((a) => <option key={a.id} value={a.id}>{`${a.ae_number || 'AE'}${a.is_serious ? ' (SAE)' : ''}: ${a.description.slice(0, 60)}`}</option>)}
          </select>
          {dialog.dev && <><label style={labelStyle} htmlFor="dv-r">Reason for the change</label>
            <input id="dv-r" value={form.reason} onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))} placeholder="For example: severity reassessed by the PI" style={inputStyle} /></>}
          <p style={{ fontSize: '13px', color: C.inkFaint, margin: '14px 0 0' }}><strong style={{ color: C.ink }}>What happens next:</strong> {dialog.dev
            ? 'the deviation is updated. The old and new values, your reason, your name and the time go into the audit trail.'
            : 'the deviation gets the next number and counts as Open. Your name and the time are recorded. Major or minor is your decision; Site360 never decides it.'}</p>
          {error && <p role="alert" style={{ color: C.red, fontSize: '13.5px', margin: '10px 0 0' }}>{error}</p>}
        </Modal>
      )}

      {dialog?.kind === 'status' && (
        <Modal title={dialog.to === 'Closed' ? `Close ${dialog.dev.deviation_number}` : dialog.dev.status === 'Closed' ? `Reopen ${dialog.dev.deviation_number}` : `${dialog.dev.deviation_number}: ${dialog.to}`} onClose={() => setDialog(null)} footer={<>
          <button style={secondaryBtn} onClick={() => setDialog(null)}>Cancel</button>
          {(() => { const needs = dialog.to === 'Closed' || dialog.dev.status === 'Closed'; const off = busy || (needs && note.trim().length < 3); return (
            <button style={primaryBtn(off)} disabled={off} onClick={() => void run(() => apiFetch('/site360/deviations', { method: 'PATCH', body: JSON.stringify({ action: 'status', id: dialog.dev.id, row_version: dialog.dev.row_version ?? 1, status: dialog.to, note: note.trim() }) }), `${dialog.dev.deviation_number}: ${dialog.to === 'Closed' ? 'closed' : dialog.dev.status === 'Closed' ? 'reopened' : dialog.to.toLowerCase()}.`)}>{busy ? 'Saving...' : 'Confirm'}</button>
          ); })()}
        </>}>
          <label style={labelStyle} htmlFor="dv-note">{dialog.to === 'Closed' ? 'Closing note' : dialog.dev.status === 'Closed' ? 'Reason for reopening' : 'Note (optional)'}</label>
          <textarea id="dv-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder={dialog.to === 'Closed' ? 'For example: reported to the IRB on ..., retraining done' : ''} style={{ ...inputStyle, resize: 'vertical' }} />
          <p style={{ fontSize: '13px', color: C.inkFaint, margin: '14px 0 0' }}><strong style={{ color: C.ink }}>What happens next:</strong> {dialog.to === 'Closed' ? 'the deviation is closed and can no longer be edited (it can be reopened with a reason).' : `the status becomes ${dialog.to}.`} Your name, the time and the note are recorded.</p>
          {error && <p role="alert" style={{ color: C.red, fontSize: '13.5px', margin: '10px 0 0' }}>{error}</p>}
        </Modal>
      )}

      {dialog?.kind === 'void' && (
        <Modal title={`Void ${dialog.dev.deviation_number}`} onClose={() => setDialog(null)} footer={<>
          <button style={secondaryBtn} onClick={() => setDialog(null)}>Cancel</button>
          <button style={{ ...primaryBtn(busy || note.trim().length < 3), background: C.red }} disabled={busy || note.trim().length < 3} onClick={() => void run(() => apiFetch('/site360/deviations', { method: 'PATCH', body: JSON.stringify({ action: 'void', id: dialog.dev.id, row_version: dialog.dev.row_version ?? 1, reason: note.trim() }) }), `${dialog.dev.deviation_number} voided.`)}>{busy ? 'Saving...' : 'Void deviation'}</button>
        </>}>
          <label style={labelStyle} htmlFor="dv-void">Reason</label>
          <input id="dv-void" value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: entered in error, duplicate of DEV-004" style={inputStyle} />
          <p style={{ fontSize: '13px', color: C.inkFaint, margin: '14px 0 0' }}><strong style={{ color: C.ink }}>What happens next:</strong> the deviation stops counting and is shown as Voided. It is never deleted. This can&rsquo;t be undone.</p>
          {error && <p role="alert" style={{ color: C.red, fontSize: '13.5px', margin: '10px 0 0' }}>{error}</p>}
        </Modal>
      )}
    </div>
  );
}
