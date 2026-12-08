'use client';
// Part 69c (docs/part69-plan.md): participants' next visits, shown where the CRC already looks. The dates come from
// /api/v1/site360/visits, which works them out from the study's approved visit plan (Source documents) and what staff
// recorded. Three kinds of date are never mixed up: Estimated or Projected (worked out), Booked (appointment), Done.
// Exports: useStudyVisits (data), NextVisitCell (participant list), ParticipantVisitsCard (participant page),
// VisitsPanel (Visits & follow-ups page).
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../../lib/api/client';

const FONT = "'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif";
const MONO = "'IBM Plex Mono',ui-monospace,monospace";
const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', muted: '#8A91A8', line: '#E3E6EE', lineSoft: '#EEF0F5', head: '#F7F7FA',
  orange: '#C9470A', peach: '#FDF3EC', brand: '#F1590F', green: '#1F7A4A', greenBg: '#E3F4EA', red: '#B4232C', redBg: '#FDECEC',
  amber: '#93590A', amberBg: '#FFF4E0', blue: '#2349A8', blueBg: '#EAF0FD', grey: '#EEF0F5', white: '#FFFFFF',
};
const card: React.CSSProperties = { background: C.white, border: `1px solid ${C.line}`, borderRadius: '18px', boxShadow: '0 18px 36px -26px rgba(31,43,77,.42), 0 4px 10px -6px rgba(31,43,77,.10)' };
const primaryBtn = (off = false): React.CSSProperties => ({ fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '9px 18px', background: 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)', color: C.white, border: 'none', borderRadius: '999px', cursor: off ? 'not-allowed' : 'pointer', opacity: off ? 0.6 : 1, boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)', whiteSpace: 'nowrap' });
const secondaryBtn: React.CSSProperties = { fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '8px 14px', background: C.white, color: C.ink, border: '1px solid #DDE0E8', borderRadius: '999px', cursor: 'pointer', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: '6px' };
const smallBtn: React.CSSProperties = { ...secondaryBtn, padding: '5px 10px', fontSize: '12px' };
const inputStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', fontSize: '14px', fontFamily: FONT, padding: '9px 12px', border: '1px solid #CBD0DB', borderRadius: '12px', background: C.white, color: C.ink };
const labelStyle: React.CSSProperties = { display: 'block', fontSize: '13px', fontWeight: 700, color: C.ink, margin: '12px 0 5px' };
const th: React.CSSProperties = { textAlign: 'left', padding: '11px 14px', fontSize: '11px', fontWeight: 700, color: C.inkFaint, textTransform: 'uppercase', letterSpacing: '.05em', whiteSpace: 'nowrap', background: C.head };
const td: React.CSSProperties = { padding: '11px 14px', fontSize: '13.5px', color: C.inkSoft, borderTop: `1px solid ${C.lineSoft}`, verticalAlign: 'middle' };

export type Basis = 'actual' | 'booked' | 'estimated' | 'projected';
export type Occ = {
  key: string; label: string; code: string; kind: string; date: string | null; basis: Basis | null; state: string; target: string | null;
  window_start: string | null; window_end: string | null; appointment: string | null; done_on: string | null;
  appointment_outside_window: boolean; prep_note: string | null; row_version?: number | null; reason?: string | null; cycle?: number | null;
};
export type PVisits = { id: string; participant_code: string | null; status: string | null; next: Occ | null; then: Occ | null; overdue: Occ[]; waiting: string | null; ended: boolean; occurrences?: Occ[] };
export type VisitsData = { today: string; plan: { version_id: string; version_no: number; approved_at: string | null; schedule_only: boolean; ready: boolean } | null; can: { write: boolean }; participants: PVisits[] };
export type DeviationPrefill = { participant_id: string; deviation_date: string; category: string; description: string };

export const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const addDaysIso = (iso: string, n: number) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
export const fmtDay = (iso: string | null, year = false) => iso ? new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}), weekday: year ? undefined : 'short' }) : '-';
const BASIS: Record<Basis, [string, string, string]> = {
  actual: ['Done', C.green, C.greenBg], booked: ['Booked', C.blue, C.blueBg], estimated: ['Estimated', C.amber, C.amberBg], projected: ['Projected', C.inkFaint, C.grey],
};
const pill = (text: string, color: string, bg: string) => <span style={{ fontSize: '11.5px', fontWeight: 700, padding: '2px 9px', borderRadius: '999px', color, background: bg, whiteSpace: 'nowrap' }}>{text}</span>;
export const basisPill = (o: Pick<Occ, 'basis' | 'state'>) => o.state === 'overdue' ? pill('Overdue', C.red, C.redBg) : o.state === 'missed' ? pill('Missed', C.red, C.redBg)
  : o.state === 'not_done' ? pill('Not done', C.inkFaint, C.grey) : o.state === 'not_applicable' ? pill('Not applicable', C.inkFaint, C.grey)
  : o.basis ? pill(...BASIS[o.basis]) : pill('No date yet', C.inkFaint, C.grey);
const windowText = (o: Occ) => o.window_start && o.window_end && (o.window_start !== o.target || o.window_end !== o.target) ? `Window ${fmtDay(o.window_start)} to ${fmtDay(o.window_end)}` : o.target ? 'No window set' : '';

export function useStudyVisits(studyId: string | null | undefined, participantId?: string | null) {
  const [data, setData] = useState<VisitsData | null>(null);
  const [error, setError] = useState('');
  const reload = useCallback(async () => {
    if (!studyId) return;
    try {
      const d = await apiFetch<VisitsData>(`/site360/visits?study=${studyId}&today=${localToday()}${participantId ? `&participant=${participantId}` : ''}`, { cache: 'no-store' });
      setData(d); setError('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Visit dates could not be loaded'); }
  }, [studyId, participantId]);
  useEffect(() => { void Promise.resolve().then(reload); }, [reload]);
  return { data, error, reload };
}

/** One cell of the participant list: the visit, its date and what kind of date it is. */
export function NextVisitCell({ occ, strong, empty }: { occ: Occ | null; strong?: boolean; empty?: string }) {
  if (!occ) return <span style={{ color: C.muted, fontSize: '12.5px' }}>{empty ?? '-'}</span>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', minWidth: '130px' }}>
      {strong && <span style={{ fontSize: '10.5px', fontWeight: 800, color: C.orange, letterSpacing: '.06em', textTransform: 'uppercase' }}>Next</span>}
      <span style={{ fontSize: strong ? '13.5px' : '12.5px', fontWeight: strong ? 700 : 500, color: strong ? C.ink : C.inkSoft }}>{occ.label}</span>
      <span style={{ display: 'flex', gap: '6px', alignItems: 'center', fontSize: '12.5px', color: strong ? C.ink : C.inkFaint, fontWeight: strong ? 650 : 400 }}>{fmtDay(occ.date)} {basisPill(occ)}</span>
    </div>
  );
}

// ── Record dialog ───────────────────────────────────────────────────────────────────────────────────────────────
type Action = 'book' | 'done' | 'missed' | 'not_done' | 'note' | 'void';
const ACTION_TITLE: Record<Action, string> = { book: 'Book appointment', done: 'Record visit done', missed: 'Mark missed', not_done: 'Mark not done', note: 'Prep note', void: 'Void this record' };

function RecordDialog({ participantId, participantCode, occ, action, canDeviate, onClose, onDone }: {
  participantId: string; participantCode: string; occ: Occ; action: Action; canDeviate: boolean;
  onClose: () => void; onDone: (text: string, prefill: DeviationPrefill | null) => void;
}) {
  const today = localToday();
  const [date, setDate] = useState(action === 'book' ? (occ.appointment ?? (occ.target && occ.target >= today ? occ.target : today)) : action === 'done' ? (occ.appointment && occ.appointment <= today ? occ.appointment : today) : '');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState(occ.prep_note ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const outside = (action === 'book' || action === 'done') && !!date && ((!!occ.window_start && date < occ.window_start) || (!!occ.window_end && date > occ.window_end));
  const changing = (action === 'book' && !!occ.appointment && occ.appointment !== date) || (action === 'done' && !!occ.done_on && occ.done_on !== date) || (action === 'done' && (occ.state === 'missed' || occ.state === 'not_done'));
  const needsReason = action === 'missed' || action === 'not_done' || action === 'void' || outside || changing;
  const dateOk = action === 'book' ? !!date && date >= addDaysIso(today, -1) : action === 'done' ? !!date && date <= today : true;
  const ok = dateOk && (!needsReason || reason.trim().length >= 3) && (action !== 'note' || note.trim().length <= 1000);
  async function save() {
    setBusy(true); setErr('');
    try {
      const r = await apiFetch<{ out_of_window: boolean; offer_deviation: boolean; label: string }>('/site360/visits', { method: 'POST', body: JSON.stringify({
        participant: participantId, occurrence: occ.key, action, date: date || null, reason: reason.trim(), note: note.trim(), row_version: occ.row_version ?? null, today,
      }) });
      const text = action === 'book' ? `${participantCode} ${occ.label} booked for ${fmtDay(date, true)}${r.out_of_window ? ', outside the window' : ''}.`
        : action === 'done' ? `${participantCode} ${occ.label} recorded as done on ${fmtDay(date, true)}${r.out_of_window ? ', outside the window' : ''}. The next visit is now shown.`
        : action === 'missed' ? `${participantCode} ${occ.label} marked missed.` : action === 'not_done' ? `${participantCode} ${occ.label} marked not done.`
        : action === 'note' ? 'Prep note saved.' : 'Record voided. The visit shows its worked-out date again.';
      const prefill: DeviationPrefill | null = r.offer_deviation && canDeviate ? {
        participant_id: participantId,
        deviation_date: action === 'missed' ? (occ.window_end && occ.window_end < today ? occ.window_end : today) : date,
        category: action === 'missed' ? 'Missed visit' : 'Out-of-window visit',
        description: action === 'missed' ? `${occ.label} was missed (window ${occ.window_start ?? '-'} to ${occ.window_end ?? '-'}). ${reason.trim()}`.trim()
          : `${occ.label} was done on ${date}, outside the window ${occ.window_start ?? '-'} to ${occ.window_end ?? '-'}. ${reason.trim()}`.trim(),
      } : null;
      onDone(text, prefill);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not save. Try again.'); setBusy(false); }
  }
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(31,43,77,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div role="dialog" aria-modal="true" aria-label={`${ACTION_TITLE[action]}: ${occ.label}`} style={{ background: C.white, borderRadius: '20px', padding: '24px', width: '100%', maxWidth: '500px', maxHeight: '88vh', overflowY: 'auto', boxShadow: '0 24px 48px -20px rgba(31,43,77,.38)', fontFamily: FONT }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ fontSize: '19px', fontWeight: 720, letterSpacing: '-0.02em', color: C.ink, margin: 0 }}>{ACTION_TITLE[action]}</h2>
          <button onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', fontSize: '22px', cursor: 'pointer', color: C.inkFaint }}>×</button>
        </div>
        <div style={{ fontSize: '13.5px', color: C.inkSoft, marginTop: '6px' }}>
          <span style={{ fontFamily: MONO, fontWeight: 700, color: C.orange }}>{participantCode}</span> · {occ.label}
          {occ.target && <div style={{ fontSize: '12.5px', color: C.inkFaint, marginTop: '3px' }}>Protocol target {fmtDay(occ.target, true)}{occ.window_start ? ` · ${windowText(occ)}` : ''}</div>}
        </div>
        {(action === 'book' || action === 'done') && <>
          <label htmlFor="vr-date" style={labelStyle}>{action === 'book' ? 'Appointment date' : 'Date the visit happened'}</label>
          <input id="vr-date" type="date" value={date} min={action === 'book' ? addDaysIso(today, -1) : undefined} max={action === 'done' ? today : undefined} onChange={(e) => setDate(e.target.value)} style={inputStyle} />
          {outside && <div role="status" style={{ fontSize: '12.5px', color: C.amber, background: C.amberBg, borderRadius: '10px', padding: '7px 10px', marginTop: '8px' }}>This date is outside the protocol window. Give a reason.{action === 'done' ? ' You can then log a deviation.' : ''}</div>}
        </>}
        {action === 'note' ? <>
          <label htmlFor="vr-note" style={labelStyle}>What to prepare</label>
          <textarea id="vr-note" rows={3} value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} placeholder="For example: lab kit, call pharmacy, fasting reminder" style={{ ...inputStyle, resize: 'vertical' }} />
        </> : <>
          <label htmlFor="vr-reason" style={labelStyle}>Reason{needsReason ? '' : ' (optional)'}</label>
          <input id="vr-reason" value={reason} maxLength={1000} onChange={(e) => setReason(e.target.value)} placeholder={action === 'missed' ? 'For example: participant did not come, no answer to calls' : action === 'void' ? 'For example: entered for the wrong participant' : changing ? 'For example: participant asked to move it' : ''} style={inputStyle} />
        </>}
        <p style={{ fontSize: '13px', color: C.inkSoft, background: C.peach, borderRadius: '12px', padding: '10px 12px', margin: '14px 0 0' }}><strong>What happens next:</strong> {
          action === 'book' ? 'the appointment is shown as Booked. The protocol window does not change.'
          : action === 'done' ? 'the visit is recorded as done and the next visits are worked out from it, as the study\'s rules say.'
          : action === 'missed' ? 'the visit is kept as missed (never deleted) and you can log a protocol deviation. Site360 never decides that for you.'
          : action === 'not_done' ? 'the visit is kept as not done, with your reason.'
          : action === 'note' ? 'the note shows with this visit on the participant page, Visits & follow-ups and the Summary.'
          : 'the record stays in the audit trail as voided, and the visit shows its worked-out date again.'} Your name and the time are recorded.</p>
        {err && <p role="alert" style={{ color: C.red, fontSize: '13.5px', margin: '10px 0 0' }}>{err}</p>}
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '16px' }}>
          <button onClick={onClose} style={secondaryBtn}>Cancel</button>
          <button onClick={() => void save()} disabled={busy || !ok} style={{ ...primaryBtn(busy || !ok), ...(action === 'void' ? { background: C.red, boxShadow: 'none' } : {}) }}>{busy ? 'Saving...' : ACTION_TITLE[action]}</button>
        </div>
      </div>
    </div>
  );
}

function actionsFor(o: Occ): Action[] {
  if (o.state === 'done') return ['done', 'void'];
  if (o.state === 'missed' || o.state === 'not_done') return ['done', 'void'];
  if (o.state === 'not_applicable') return o.row_version ? ['void'] : [];
  if (o.kind === 'eot') return ['done', 'book', 'note'];
  return ['book', 'done', 'missed', 'note'];
}
const ACTION_SHORT: Record<Action, string> = { book: 'Book', done: 'Done', missed: 'Missed', not_done: 'Not done', note: 'Prep note', void: 'Void' };

// ── Participant page card ───────────────────────────────────────────────────────────────────────────────────────
export function ParticipantVisitsCard({ studyId, participantId, participantCode, onLogDeviation, onOpenSourceDocs, onChanged }: {
  studyId: string; participantId: string; participantCode: string;
  onLogDeviation?: (p: DeviationPrefill) => void; onOpenSourceDocs?: () => void; onChanged?: () => void;
}) {
  const { data, error, reload } = useStudyVisits(studyId, participantId);
  const [dialog, setDialog] = useState<{ occ: Occ; action: Action } | null>(null);
  const [notice, setNotice] = useState<{ text: string; prefill: DeviationPrefill | null } | null>(null);
  const [full, setFull] = useState(false);
  const pv = data?.participants[0];
  const canWrite = !!data?.can.write;
  const occs = pv?.occurrences ?? [];
  const btns = (o: Occ, small = false) => canWrite && actionsFor(o).filter((a) => small || a !== 'void').map((a) => (
    <button key={a} onClick={() => setDialog({ occ: { ...o, row_version: occs.find((x) => x.key === o.key)?.row_version ?? null }, action: a })} aria-label={`${ACTION_SHORT[a]}: ${o.label}`} style={smallBtn}>{ACTION_SHORT[a]}</button>
  ));
  const big = (o: Occ, tag: string, strong: boolean) => (
    <div style={{ flex: '1 1 260px', border: `1px solid ${strong ? 'rgba(241,89,15,.45)' : C.line}`, background: strong ? '#FFFBF7' : C.white, borderRadius: '14px', padding: '14px 16px' }}>
      <div style={{ fontSize: '11px', fontWeight: 800, color: strong ? C.orange : C.inkFaint, letterSpacing: '.06em', textTransform: 'uppercase' }}>{tag}</div>
      <div style={{ fontSize: strong ? '17px' : '15px', fontWeight: 720, color: C.ink, marginTop: '4px' }}>{o.label}</div>
      <div style={{ display: 'flex', gap: '8px', alignItems: 'center', marginTop: '4px', fontSize: strong ? '15px' : '13.5px', fontWeight: 650, color: C.ink }}>{fmtDay(o.date, true)} {basisPill(o)}</div>
      <div style={{ fontSize: '12.5px', color: C.inkFaint, marginTop: '4px' }}>{windowText(o)}{o.appointment_outside_window ? ' · appointment is outside the window' : ''}</div>
      {o.prep_note && <div style={{ fontSize: '12.5px', color: C.inkSoft, marginTop: '6px' }}><i className="ti ti-clipboard-list" aria-hidden="true" /> {o.prep_note}</div>}
      {canWrite && <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '10px' }}>{btns(o)}</div>}
    </div>
  );
  return (
    <section style={{ ...card, padding: '16px 20px' }} aria-label="Next visits">
      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '10px' }}>
        <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 720, color: C.ink, flex: 1 }}>Next visits</h2>
        {pv && occs.length > 0 && <button onClick={() => setFull((f) => !f)} aria-expanded={full} style={smallBtn}>{full ? 'Hide full schedule' : 'Full schedule'}</button>}
      </div>
      {error && <div role="alert" style={{ fontSize: '13px', color: C.red }}>Visit dates could not be loaded: {error}</div>}
      {!data && !error && <div style={{ fontSize: '13.5px', color: C.inkFaint }}>Loading visit dates...</div>}
      {notice && <div role="status" style={{ display: 'flex', gap: '10px', alignItems: 'center', fontSize: '13.5px', borderRadius: '12px', padding: '10px 14px', background: C.greenBg, color: C.green, marginBottom: '10px', flexWrap: 'wrap' }}>
        <span style={{ flex: 1 }}>{notice.text}</span>
        {notice.prefill && onLogDeviation && <button onClick={() => onLogDeviation(notice.prefill!)} style={smallBtn}>Log a deviation</button>}
        <button onClick={() => setNotice(null)} aria-label="Dismiss" style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '16px', color: 'inherit' }}>×</button>
      </div>}
      {data && !data.plan && <div style={{ fontSize: '13.5px', color: C.inkSoft }}>
        No visit schedule for this study yet. Set the cycle length and visits once in Source documents and ask the PI to approve them; dates then appear here for every participant.
        {onOpenSourceDocs && <button onClick={onOpenSourceDocs} style={{ ...smallBtn, marginLeft: '8px' }}>Open Source documents</button>}
      </div>}
      {data?.plan && !data.plan.ready && <div style={{ fontSize: '13.5px', color: C.inkSoft }}>The approved visit plan has no date rules yet (cycle length, what the next cycle counts from). Add them in a new draft in Source documents.</div>}
      {pv && data?.plan?.ready && <>
        {pv.overdue.length > 0 && <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '10px' }}>
          {pv.overdue.map((o) => (
            <div key={o.key} style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap', background: C.redBg, borderRadius: '12px', padding: '9px 12px', fontSize: '13.5px', color: C.red }}>
              <i className="ti ti-alert-triangle" aria-hidden="true" /><strong>Overdue:</strong> {o.label}, {o.appointment ? 'booked' : 'due'} {fmtDay(o.date, true)} (window ended {fmtDay(o.window_end ?? o.date, true)})
              <span style={{ marginLeft: 'auto', display: 'flex', gap: '6px' }}>{btns(o)}</span>
            </div>
          ))}
        </div>}
        {pv.next || pv.then ? <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
          {pv.next && big(pv.next, 'Next', true)}
          {pv.then && big(pv.then, 'Then', false)}
        </div> : <div style={{ fontSize: '13.5px', color: C.inkSoft }}>
          {pv.ended ? 'Participation has ended; no visits ahead.' : pv.waiting ? `${pv.waiting} to see the next visits.` : 'No visits ahead in the schedule.'}
          {!pv.ended && pv.waiting && canWrite && occs.filter((o) => o.state === 'waiting').map((w) => (
            <div key={w.key} style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginTop: '8px' }}>
              <span style={{ fontWeight: 650, color: C.ink, minWidth: '150px' }}>{w.label}</span>{btns(w)}
            </div>
          ))}
        </div>}
        {full && (
          <div style={{ marginTop: '14px', border: `1px solid ${C.line}`, borderRadius: '14px', overflow: 'hidden', overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>{['Visit', 'Date', 'Status', 'Window', 'Note', ''].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
              <tbody>{occs.map((o) => (
                <tr key={o.key} style={{ opacity: o.state === 'not_applicable' || o.state === 'unscheduled' ? 0.6 : 1 }}>
                  <td style={{ ...td, fontWeight: 600, color: C.ink }}>{o.label}</td>
                  <td style={{ ...td, whiteSpace: 'nowrap' }}>{fmtDay(o.date, true)}</td>
                  <td style={td}>{o.state === 'unscheduled' ? pill('Unscheduled', C.inkFaint, C.grey) : o.state === 'waiting' ? pill('Waiting', C.inkFaint, C.grey) : basisPill(o)}</td>
                  <td style={{ ...td, fontSize: '12.5px' }}>{windowText(o)}</td>
                  <td style={{ ...td, fontSize: '12.5px' }}>{o.prep_note || (o.reason ? `Reason: ${o.reason}` : '')}</td>
                  <td style={{ ...td, textAlign: 'right' }}><span style={{ display: 'inline-flex', gap: '6px' }}>{btns(o, true)}</span></td>
                </tr>
              ))}</tbody>
            </table>
            <div style={{ padding: '8px 14px', fontSize: '12px', color: C.inkFaint, borderTop: `1px solid ${C.lineSoft}` }}>Estimated: worked out from an actual date. Projected: worked out from another estimate or an appointment, and may move.</div>
          </div>
        )}
      </>}
      {dialog && <RecordDialog participantId={participantId} participantCode={participantCode} occ={dialog.occ} action={dialog.action} canDeviate={!!onLogDeviation}
        onClose={() => setDialog(null)} onDone={(text, prefill) => { setDialog(null); setNotice({ text, prefill }); void reload(); onChanged?.(); }} />}
    </section>
  );
}

// ── Visits & follow-ups page ───────────────────────────────────────────────────────────────────────────────────
type Row = { p: PVisits; o: Occ; which: 'overdue' | 'next' | 'then' };
const ACTIVE = ['enrolled', 'randomized', 'active', 'screening'];
const keyOf = (s: string | null) => (s ?? '').trim().toLowerCase().replace(/[\s_-]+/g, '_');

export default function VisitsPanel({ studyId, studyCode, onOpenParticipant, onOpenSourceDocs, reloadKey }: {
  studyId: string; studyCode: string; onOpenParticipant: (id: string) => void; onOpenSourceDocs: () => void; reloadKey?: number;
}) {
  const { data, error, reload } = useStudyVisits(studyId);
  const [filter, setFilter] = useState<'all' | 'active' | 'follow_up'>('all');
  const [range, setRange] = useState<7 | 14 | 30>(14);
  useEffect(() => { if (reloadKey) void reload(); }, [reloadKey, reload]);
  const today = data?.today ?? localToday();
  const people = useMemo(() => (data?.participants ?? []).filter((p) => filter === 'all' || (filter === 'follow_up' ? keyOf(p.status) === 'follow_up' : ACTIVE.includes(keyOf(p.status)))), [data, filter]);
  const rows: Row[] = useMemo(() => {
    const out: Row[] = [];
    const end = addDaysIso(today, range);
    for (const p of people) {
      for (const o of p.overdue) out.push({ p, o, which: 'overdue' });
      if (p.next && p.next.date && p.next.date <= end) out.push({ p, o: p.next, which: 'next' });
      if (p.then && p.then.date && p.then.date <= end) out.push({ p, o: p.then, which: 'then' });
    }
    return out.sort((a, b) => (a.which === 'overdue') !== (b.which === 'overdue') ? (a.which === 'overdue' ? -1 : 1) : (a.o.date ?? '') < (b.o.date ?? '') ? -1 : (a.o.date ?? '') > (b.o.date ?? '') ? 1 : 0);
  }, [people, today, range]);
  const all = data?.participants ?? [];
  const upcomingAll = all.flatMap((p) => [p.next, p.then].filter((o): o is Occ => !!o && !!o.date));
  const tiles: [string, number, string][] = [
    ['Due today', upcomingAll.filter((o) => o.date === today).length, C.orange],
    ['Next 7 days', upcomingAll.filter((o) => o.date! > today && o.date! <= addDaysIso(today, 7)).length, C.blue],
    ['Overdue', all.reduce((n, p) => n + p.overdue.length, 0), C.red],
    ['Waiting for a date', all.filter((p) => !p.ended && !p.next && p.waiting).length, C.amber],
  ];
  const waiting = people.filter((p) => !p.ended && !p.next && p.waiting);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontFamily: FONT }}>
      <div>
        <h1 style={{ fontSize: '26px', fontWeight: 740, letterSpacing: '-0.03em', color: C.ink, margin: 0 }}>Visits &amp; follow-ups</h1>
        <p style={{ fontSize: '14px', color: C.inkFaint, margin: '4px 0 0' }}>{studyCode} · Every participant&rsquo;s next visits and follow-up contacts, worked out from the study&rsquo;s visit schedule.</p>
      </div>
      {error && <div role="alert" style={{ ...card, padding: '12px 16px', color: C.red, fontSize: '13.5px' }}>Visit dates could not be loaded: {error}</div>}
      {!data && !error && <div style={{ ...card, padding: '2rem', textAlign: 'center', color: C.inkFaint, fontSize: '14px' }}>Loading visit dates...</div>}
      {data && !data.plan && (
        <div style={{ ...card, padding: '22px 24px', maxWidth: '720px' }}>
          <div style={{ fontSize: '17px', fontWeight: 700, color: C.ink }}>Set the visit schedule once</div>
          <div style={{ fontSize: '14px', color: C.inkSoft, marginTop: '6px', lineHeight: 1.5 }}>Enter the study&rsquo;s cycle length (for example 28 days), the window and the follow-up rules in Source documents, and ask the PI to approve them. From then on, Site360 works out every participant&rsquo;s next visits; you only enter appointments and the dates visits happen.</div>
          <button onClick={onOpenSourceDocs} style={{ ...primaryBtn(), marginTop: '14px' }}>Set up in Source documents</button>
        </div>
      )}
      {data?.plan && <>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: '10px' }}>
          {tiles.map(([l, v, c]) => (
            <div key={l} style={{ ...card, textAlign: 'center', padding: '14px' }}>
              <div style={{ fontSize: '24px', fontWeight: 700, color: c }}>{v}</div>
              <div style={{ fontSize: '12.5px', color: C.inkFaint }}>{l}</div>
            </div>
          ))}
        </div>
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
          <div role="tablist" aria-label="Participants" style={{ display: 'flex', gap: '6px' }}>
            {([['all', 'All'], ['active', 'On treatment'], ['follow_up', 'In follow-up']] as const).map(([k, l]) => (
              <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} style={{ ...secondaryBtn, ...(filter === k ? { background: C.peach, color: C.orange, borderColor: 'rgba(241,89,15,.45)' } : {}) }}>{l}</button>
            ))}
          </div>
          <label style={{ marginLeft: 'auto', fontSize: '13px', color: C.inkSoft, display: 'flex', alignItems: 'center', gap: '6px' }}>Show the next
            <select value={range} onChange={(e) => setRange(Number(e.target.value) as 7 | 14 | 30)} style={{ ...inputStyle, width: 'auto', padding: '6px 10px' }}>
              <option value={7}>7 days</option><option value={14}>14 days</option><option value={30}>30 days</option>
            </select>
          </label>
        </div>
        {!data.plan.ready && <div style={{ ...card, padding: '12px 16px', fontSize: '13.5px', color: C.amber }}>The approved visit plan has no date rules yet. Add the cycle length and what the next cycle counts from in a new draft in Source documents.</div>}
        <div style={{ ...card, padding: 0, overflow: 'hidden', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>{['Date', 'Participant', 'Visit', 'Date is', 'Window', 'Prep', ''].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {rows.length === 0 ? <tr><td colSpan={7} style={{ ...td, textAlign: 'center', padding: '2.25rem', color: C.inkFaint }}>No visits in the next {range} days.</td></tr> : rows.map(({ p, o, which }) => (
                <tr key={`${p.id}-${o.key}`} style={{ background: which === 'overdue' ? '#FFF8F8' : which === 'next' && o.date === today ? '#FFFBF7' : undefined }}>
                  <td style={{ ...td, whiteSpace: 'nowrap', fontWeight: 700, color: which === 'overdue' ? C.red : C.ink }}>{fmtDay(o.date)}</td>
                  <td style={td}><button onClick={() => onOpenParticipant(p.id)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: MONO, fontSize: '13.5px', color: C.orange, fontWeight: 700 }}>{p.participant_code || 'Participant'}</button></td>
                  <td style={{ ...td, color: C.ink, fontWeight: which === 'then' ? 500 : 650 }}>{o.label}{which === 'then' && <span style={{ fontSize: '11.5px', color: C.inkFaint }}> (after next)</span>}</td>
                  <td style={td}>{basisPill(o)}</td>
                  <td style={{ ...td, fontSize: '12.5px' }}>{windowText(o)}{o.appointment_outside_window ? <span style={{ color: C.amber }}> · outside</span> : ''}</td>
                  <td style={{ ...td, fontSize: '12.5px' }}>{o.prep_note || '-'}</td>
                  <td style={{ ...td, textAlign: 'right' }}><button onClick={() => onOpenParticipant(p.id)} aria-label={`Open ${p.participant_code ?? 'participant'}`} style={smallBtn}>Open</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {waiting.length > 0 && <div style={{ ...card, padding: '14px 18px' }}>
          <div style={{ fontSize: '14px', fontWeight: 700, color: C.ink, marginBottom: '6px' }}>Waiting for a date ({waiting.length})</div>
          {waiting.map((p) => (
            <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '6px 0', borderTop: `1px solid ${C.lineSoft}`, fontSize: '13.5px', color: C.inkSoft }}>
              <span style={{ fontFamily: MONO, fontWeight: 700, color: C.orange, minWidth: '90px' }}>{p.participant_code}</span>
              <span style={{ flex: 1 }}>{p.waiting}</span>
              <button onClick={() => onOpenParticipant(p.id)} style={smallBtn}>Open</button>
            </div>
          ))}
        </div>}
        <div style={{ fontSize: '12.5px', color: C.inkFaint }}>Booked: an appointment is set. Estimated: worked out from an actual date. Projected: worked out from another estimate, and may move. Visits are recorded on each participant&rsquo;s page.</div>
      </>}
    </div>
  );
}
