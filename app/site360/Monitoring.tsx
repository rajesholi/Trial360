'use client';
// Part 62b: Monitoring Visits. Schedule a visit, change it (a date change needs a reason), confirm it, record it as
// completed with the monitor's findings, record the follow-up letter (report finalised) or cancel it with a reason;
// add action items for a study team member, close them with a resolution and reopen them with a reason. Every change
// goes through /api/v1/site360/monitoring; the database stamps who and when and writes the audit trail.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../../lib/api/client';
import { MONITORING_VISIT_TYPES, isItemOverdue, isVisitAhead, isVisitDone } from '../../lib/site360/monitoring';

const FONT = "'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif";
const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', line: '#E3E6EE', lineSoft: '#EEF0F5', head: '#F7F7FA',
  orange: '#C9470A', peach: '#FDF3EC', green: '#1F7A4A', greenBg: '#E3F4EA', red: '#B4232C', redBg: '#FDECEC',
  amber: '#93590A', amberBg: '#FFF4E0', blue: '#2349A8', blueBg: '#EAF0FD', grey: '#EEF0F5', white: '#FFFFFF',
  btnLine: '#DDE0E8', inputLine: '#CBD0DB', redTint: '#FFF8F8',
};
const card: React.CSSProperties = { background: C.white, border: `1px solid ${C.line}`, borderRadius: '18px', boxShadow: '0 18px 36px -26px rgba(31,43,77,.42), 0 4px 10px -6px rgba(31,43,77,.10)' };
const primaryBtn = (off = false): React.CSSProperties => ({ fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '9px 18px', background: 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)', color: C.white, border: 'none', borderRadius: '999px', cursor: off ? 'not-allowed' : 'pointer', opacity: off ? 0.6 : 1, boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)', whiteSpace: 'nowrap' });
const secondaryBtn: React.CSSProperties = { fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '8px 14px', background: C.white, color: C.ink, border: `1px solid ${C.btnLine}`, borderRadius: '999px', cursor: 'pointer', whiteSpace: 'nowrap' };
const inputStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', fontSize: '14px', fontFamily: FONT, padding: '9px 12px', border: `1px solid ${C.inputLine}`, borderRadius: '12px', background: C.white, color: C.ink };
const labelStyle: React.CSSProperties = { display: 'block', fontSize: '13px', fontWeight: 700, color: C.ink, margin: '12px 0 5px' };
const th: React.CSSProperties = { textAlign: 'left', padding: '11px 14px', fontSize: '11px', fontWeight: 700, color: C.inkFaint, textTransform: 'uppercase', letterSpacing: '.05em', whiteSpace: 'nowrap', background: C.head };
const td: React.CSSProperties = { padding: '12px 14px', fontSize: '13.5px', color: C.inkSoft, borderTop: `1px solid ${C.lineSoft}`, verticalAlign: 'middle' };

type Visit = {
  id: string; visit_type: string; scheduled_date: string | null; actual_date: string | null; cra_name: string | null; cra_email: string | null;
  status: string; notes: string | null; findings: string | null; letter_received_on: string | null; row_version: number;
  created_by_email: string | null; created_at: string; completed_by_email: string | null; cancel_reason: string | null; cancelled_at: string | null;
};
type Item = {
  id: string; visit_id: string; description: string; priority: string | null; due_date: string | null; assigned_to: string | null;
  assigned_to_name: string | null; status: string; resolution: string | null; resolved_at: string | null; resolved_by_email: string | null;
  row_version: number; created_by_email: string | null; created_at: string;
};
type Member = { user_id: string; name: string; role: string | null };
type Data = { visits: Visit[]; items: Item[]; team: Member[]; can: { write: boolean } };

const pad = (n: number) => String(n).padStart(2, '0');
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const day = (d: string | null | undefined) => (d ? new Date(d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '-');
const pill = (text: string, color: string, bg: string) => <span style={{ fontSize: '12px', fontWeight: 700, padding: '3px 10px', borderRadius: '999px', color, background: bg, whiteSpace: 'nowrap' }}>{text}</span>;
const statusPill = (s: string) => s === 'Scheduled' ? pill('Scheduled', C.blue, C.blueBg) : s === 'Confirmed' ? pill('Confirmed', C.amber, C.amberBg)
  : s === 'Completed' ? pill('Completed, report due', C.orange, C.peach) : s === 'Report Finalized' ? pill('Report received', C.green, C.greenBg) : pill(s, C.inkFaint, C.grey);
const priorityPill = (p: string | null) => p === 'High' ? pill('High', C.red, C.redBg) : p === 'Low' ? pill('Low', C.inkSoft, C.grey) : pill(p || 'Medium', C.amber, C.amberBg);

function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: React.ReactNode; footer: React.ReactNode; wide?: boolean }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(31,43,77,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div role="dialog" aria-modal="true" aria-label={title} style={{ background: C.white, borderRadius: '20px', padding: '24px', width: '100%', maxWidth: wide ? '700px' : '540px', maxHeight: '88vh', overflowY: 'auto', boxShadow: '0 24px 48px -20px rgba(31,43,77,.38)', fontFamily: FONT }}>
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

type VisitForm = { visit_type: string; scheduled_date: string; cra_name: string; cra_email: string; notes: string; reason: string };
type ItemForm = { description: string; priority: string; due_date: string; assigned_to: string; reason: string };
type Dialog = null
  | { kind: 'visit'; id: string }
  | { kind: 'visitForm'; visit: Visit | null }
  | { kind: 'visitStatus'; visit: Visit; to: 'Confirmed' | 'Completed' | 'Report Finalized' | 'Cancelled' }
  | { kind: 'itemForm'; visit: Visit; item: Item | null }
  | { kind: 'itemStatus'; item: Item; to: 'Open' | 'Closed' };

export default function Monitoring({ studyId, studyCode, onChanged }: { studyId: string; studyCode: string; onChanged?: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [vf, setVf] = useState<VisitForm>({ visit_type: '', scheduled_date: '', cra_name: '', cra_email: '', notes: '', reason: '' });
  const [itf, setItf] = useState<ItemForm>({ description: '', priority: 'Medium', due_date: '', assigned_to: '', reason: '' });
  const [date, setDate] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const today = todayIso();

  const load = useCallback(async () => {
    try { setData(await apiFetch<Data>(`/site360/monitoring?study=${studyId}`, { cache: 'no-store' })); setLoadErr(''); }
    catch (e) { setLoadErr(e instanceof Error ? e.message : 'Monitoring visits could not be loaded.'); }
  }, [studyId]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const visits = useMemo(() => data?.visits ?? [], [data]);
  const items = useMemo(() => data?.items ?? [], [data]);
  const canWrite = !!data?.can.write;
  const visitOf = useMemo(() => Object.fromEntries(visits.map((v) => [v.id, v])), [visits]);
  const ahead = visits.filter((v) => isVisitAhead(v.status)).sort((a, b) => (a.scheduled_date ?? '').localeCompare(b.scheduled_date ?? ''));
  const past = visits.filter((v) => !isVisitAhead(v.status));
  const openItems = items.filter((i) => i.status === 'Open').sort((a, b) => (a.due_date ?? '9999').localeCompare(b.due_date ?? '9999'));
  const overdue = openItems.filter((i) => isItemOverdue(i, today));
  const reportsDue = visits.filter((v) => v.status === 'Completed').length;
  const viewing = dialog?.kind === 'visit' ? visitOf[dialog.id] ?? null : null;

  async function run(fn: () => Promise<unknown>, done: string, back?: string) {
    setBusy(true); setError('');
    try { await fn(); setDialog(back ? { kind: 'visit', id: back } : null); setText(''); setDate(''); await load(); onChanged?.(); setNotice(done); }
    catch (e) { setError(e instanceof Error ? e.message : 'Something went wrong. Try again.'); }
    finally { setBusy(false); }
  }
  function openVisitForm(v: Visit | null) {
    setError('');
    setVf(v ? { visit_type: v.visit_type, scheduled_date: v.scheduled_date ?? '', cra_name: v.cra_name ?? '', cra_email: v.cra_email ?? '', notes: v.notes ?? '', reason: '' }
      : { visit_type: '', scheduled_date: '', cra_name: '', cra_email: '', notes: '', reason: '' });
    setDialog({ kind: 'visitForm', visit: v });
  }
  function openItemForm(visit: Visit, it: Item | null) {
    setError('');
    setItf(it ? { description: it.description, priority: it.priority ?? 'Medium', due_date: it.due_date ?? '', assigned_to: it.assigned_to ?? '', reason: '' }
      : { description: '', priority: 'Medium', due_date: '', assigned_to: '', reason: '' });
    setDialog({ kind: 'itemForm', visit, item: it });
  }
  const openStatus = (visit: Visit, to: 'Confirmed' | 'Completed' | 'Report Finalized' | 'Cancelled') => { setError(''); setText(''); setDate(to === 'Completed' ? (visit.scheduled_date && visit.scheduled_date <= today ? visit.scheduled_date : today) : to === 'Report Finalized' ? today : ''); setDialog({ kind: 'visitStatus', visit, to }); };

  const visitRow = (v: Visit) => (
    <tr key={v.id} style={{ opacity: v.status === 'Cancelled' ? 0.6 : 1 }}>
      <td style={{ ...td, fontWeight: 650, color: C.ink }}>{v.visit_type}</td>
      <td style={{ ...td, whiteSpace: 'nowrap' }}>{day(v.actual_date ?? v.scheduled_date)}{v.actual_date && v.scheduled_date && v.actual_date !== v.scheduled_date ? <span style={{ color: C.inkFaint, fontSize: '12px' }}> (planned {day(v.scheduled_date)})</span> : null}</td>
      <td style={td}>{v.cra_name || '-'}</td>
      <td style={td}>{statusPill(v.status)}</td>
      <td style={td}>{(() => { const n = items.filter((i) => i.visit_id === v.id && i.status === 'Open').length; return n ? pill(`${n} open`, C.amber, C.amberBg) : <span style={{ color: C.inkFaint }}>-</span>; })()}</td>
      <td style={{ ...td, textAlign: 'right' }}><button onClick={() => { setError(''); setDialog({ kind: 'visit', id: v.id }); }} aria-label={`Open ${v.visit_type} ${day(v.scheduled_date)}`} style={secondaryBtn}>Open</button></td>
    </tr>
  );
  const visitTable = (rows: Visit[], empty: string, label: string) => (
    <section aria-label={label} style={{ ...card, padding: 0, overflow: 'hidden', overflowX: 'auto' }}>
      <div style={{ padding: '14px 18px 8px', fontSize: '15px', fontWeight: 720, color: C.ink }}>{label}</div>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr>{['Visit', 'Date', 'CRA', 'Status', 'Action items', ''].map((h) => <th key={h} style={th}>{h}</th>)}</tr></thead>
        <tbody>{rows.length === 0 ? <tr><td colSpan={6} style={{ ...td, textAlign: 'center', padding: '1.75rem', color: C.inkFaint }}>{empty}</td></tr> : rows.map(visitRow)}</tbody>
      </table>
    </section>
  );

  if (loadErr && !data) return <div role="alert" style={{ ...card, padding: '16px', color: C.red, fontFamily: FONT }}>{loadErr} <button style={secondaryBtn} onClick={() => void load()}>Try again</button></div>;
  if (!data) return <div style={{ ...card, padding: '16px', color: C.inkFaint, fontFamily: FONT }}>Loading monitoring visits...</div>;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontFamily: FONT }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: '26px', fontWeight: 740, letterSpacing: '-0.03em', color: C.ink, margin: 0 }}>Monitoring Visits</h1>
          <p style={{ fontSize: '14px', color: C.inkFaint, margin: '4px 0 0' }}>{studyCode} · Visits from the sponsor&rsquo;s or CRO&rsquo;s monitor, their findings and the actions the site owes.</p>
        </div>
        {canWrite && <button onClick={() => openVisitForm(null)} style={primaryBtn()}><i className="ti ti-plus" style={{ fontSize: '14px', marginRight: '6px' }} />Schedule visit</button>}
      </div>

      {notice && <div role="status" style={{ display: 'flex', gap: '10px', alignItems: 'center', fontSize: '13.5px', borderRadius: '12px', padding: '10px 14px', background: C.greenBg, color: C.green }}>
        <span style={{ flex: 1 }}>{notice}</span>
        <button onClick={() => setNotice('')} aria-label="Dismiss" style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '16px', color: 'inherit' }}>×</button>
      </div>}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: '10px' }}>
        {([
          ['Next visit', ahead[0] ? day(ahead[0].scheduled_date) : 'None booked', ahead[0]?.visit_type ?? 'Schedule the next one', C.blue],
          ['Open action items', String(openItems.length), `${overdue.length} overdue`, overdue.length ? C.red : C.amber],
          ['Reports awaited', String(reportsDue), 'visits done, letter not received', C.orange],
          ['Visits done', String(visits.filter((v) => isVisitDone(v.status)).length), `${visits.filter((v) => v.status === 'Cancelled').length} cancelled`, C.green],
        ] as [string, string, string, string][]).map(([l, v, sub, c]) => (
          <div key={l} style={{ ...card, padding: '12px 14px' }}>
            <div style={{ fontSize: '12px', fontWeight: 700, color: C.inkFaint, textTransform: 'uppercase', letterSpacing: '.05em' }}>{l}</div>
            <div style={{ fontSize: '22px', fontWeight: 700, color: c, marginTop: '2px' }}>{v}</div>
            <div style={{ fontSize: '12px', color: C.inkFaint }}>{sub}</div>
          </div>
        ))}
      </div>

      <section aria-label="Open action items" style={{ ...card, padding: '14px 18px', ...(overdue.length ? { border: '1px solid #F2C6C9' } : {}) }}>
        <div style={{ fontSize: '15px', fontWeight: 720, color: C.ink }}>Open action items</div>
        {openItems.length === 0 ? <div style={{ fontSize: '13.5px', color: C.inkFaint, marginTop: '6px' }}>No open action items.</div> : openItems.map((i) => {
          const late = isItemOverdue(i, today);
          const v = visitOf[i.visit_id];
          return (
            <div key={i.id} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '9px 0', borderTop: `1px solid ${C.lineSoft}`, fontSize: '13.5px', color: C.inkSoft, flexWrap: 'wrap', background: late ? C.redTint : undefined }}>
              <span style={{ minWidth: '108px', fontWeight: 700, color: late ? C.red : C.ink }}>{i.due_date ? `${late ? 'Overdue · ' : ''}${day(i.due_date)}` : 'No due date'}</span>
              {priorityPill(i.priority)}
              <span style={{ flex: '1 1 220px', color: C.ink }}>{i.description}</span>
              <span style={{ fontSize: '12.5px' }}>{i.assigned_to_name ?? 'No owner'}</span>
              {v && <button onClick={() => setDialog({ kind: 'visit', id: v.id })} style={{ ...secondaryBtn, padding: '5px 10px', fontSize: '12px' }}>{v.visit_type} {day(v.actual_date ?? v.scheduled_date)}</button>}
              {canWrite && <button onClick={() => { setError(''); setText(''); setDialog({ kind: 'itemStatus', item: i, to: 'Closed' }); }} aria-label={`Close action item: ${i.description}`} style={{ ...secondaryBtn, padding: '5px 10px', fontSize: '12px' }}>Close</button>}
            </div>
          );
        })}
      </section>

      {visitTable(ahead, canWrite ? 'No visits booked. Use Schedule visit when the CRA proposes a date.' : 'No visits booked.', 'Upcoming visits')}
      {visitTable(past, 'No past visits yet.', 'Past visits')}

      {viewing && (() => {
        const v = viewing;
        const vItems = items.filter((i) => i.visit_id === v.id);
        const row = (k: string, val: React.ReactNode) => <div style={{ display: 'grid', gridTemplateColumns: '160px 1fr', gap: '10px', padding: '7px 0', borderTop: `1px solid ${C.lineSoft}`, fontSize: '13.5px' }}><span style={{ color: C.inkFaint }}>{k}</span><span style={{ color: C.ink, whiteSpace: 'pre-wrap' }}>{val}</span></div>;
        return (
          <Modal wide title={`${v.visit_type} · ${day(v.actual_date ?? v.scheduled_date)}`} onClose={() => setDialog(null)} footer={<>
            {canWrite && isVisitAhead(v.status) && <button style={secondaryBtn} onClick={() => openStatus(v, 'Cancelled')}>Cancel visit</button>}
            {canWrite && isVisitAhead(v.status) && <button style={secondaryBtn} onClick={() => openVisitForm(v)}>Edit</button>}
            {canWrite && v.status === 'Scheduled' && <button style={secondaryBtn} onClick={() => openStatus(v, 'Confirmed')}>Mark confirmed</button>}
            {canWrite && isVisitAhead(v.status) && <button style={primaryBtn()} onClick={() => openStatus(v, 'Completed')}>Record visit done</button>}
            {canWrite && v.status === 'Completed' && <button style={primaryBtn()} onClick={() => openStatus(v, 'Report Finalized')}>Follow-up letter received</button>}
            {(!canWrite || !['Scheduled', 'Confirmed', 'Completed'].includes(v.status)) && <button style={secondaryBtn} onClick={() => setDialog(null)}>Done</button>}
          </>}>
            <div style={{ margin: '6px 0 4px' }}>{statusPill(v.status)}</div>
            {row('Planned date', day(v.scheduled_date))}
            {v.actual_date && row('Took place', day(v.actual_date))}
            {row('CRA', [v.cra_name, v.cra_email].filter(Boolean).join(' · ') || '-')}
            {v.notes && row('Notes', v.notes)}
            {v.findings && row('Findings', v.findings)}
            {v.letter_received_on && row('Follow-up letter', `Received ${day(v.letter_received_on)}`)}
            {v.status === 'Cancelled' && row('Cancelled', `${day(v.cancelled_at)}: ${v.cancel_reason ?? ''}`)}
            {row('Scheduled by', `${v.created_by_email ?? '-'} on ${day(v.created_at)}`)}
            <section aria-label="Action items for this visit" style={{ marginTop: '14px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <div style={{ fontSize: '14px', fontWeight: 720, color: C.ink, flex: 1 }}>Action items</div>
                {canWrite && v.status !== 'Cancelled' && <button style={secondaryBtn} onClick={() => openItemForm(v, null)}><i className="ti ti-plus" style={{ fontSize: '13px', marginRight: '4px' }} />Add action item</button>}
              </div>
              {vItems.length === 0 ? <div style={{ fontSize: '13px', color: C.inkFaint, marginTop: '6px' }}>None.</div> : vItems.map((i) => (
                <div key={i.id} style={{ borderTop: `1px solid ${C.lineSoft}`, padding: '8px 0', fontSize: '13.5px' }}>
                  <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                    {priorityPill(i.priority)}
                    <span style={{ flex: '1 1 200px', color: C.ink, textDecoration: i.status === 'Closed' ? 'line-through' : undefined }}>{i.description}</span>
                    <span style={{ fontSize: '12.5px', color: isItemOverdue(i, today) ? C.red : C.inkFaint }}>{i.assigned_to_name ?? 'No owner'} · {i.due_date ? `due ${day(i.due_date)}` : 'no due date'}</span>
                    {canWrite && i.status === 'Open' && <button aria-label={`Edit action item: ${i.description}`} style={{ ...secondaryBtn, padding: '5px 10px', fontSize: '12px' }} onClick={() => openItemForm(v, i)}>Edit</button>}
                    {canWrite && <button aria-label={`${i.status === 'Open' ? 'Close' : 'Reopen'} action item: ${i.description}`} style={{ ...secondaryBtn, padding: '5px 10px', fontSize: '12px' }} onClick={() => { setError(''); setText(''); setDialog({ kind: 'itemStatus', item: i, to: i.status === 'Open' ? 'Closed' : 'Open' }); }}>{i.status === 'Open' ? 'Close' : 'Reopen'}</button>}
                  </div>
                  {i.status === 'Closed' && <div style={{ fontSize: '12.5px', color: C.green, marginTop: '4px' }}>Closed {day(i.resolved_at)}{i.resolved_by_email ? ` by ${i.resolved_by_email}` : ''}: {i.resolution}</div>}
                </div>
              ))}
            </section>
          </Modal>
        );
      })()}

      {dialog?.kind === 'visitForm' && (() => {
        const v = dialog.visit;
        const dateChanged = !!v && vf.scheduled_date !== (v.scheduled_date ?? '');
        const emailOk = !vf.cra_email.trim() || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(vf.cra_email.trim());
        const off = busy || !vf.visit_type || !vf.scheduled_date || !emailOk || (dateChanged && vf.reason.trim().length < 3);
        const back = v ? { kind: 'visit' as const, id: v.id } : null;
        return (
          <Modal title={v ? `Edit ${v.visit_type}` : 'Schedule a monitoring visit'} onClose={() => setDialog(back)} footer={<>
            <button style={secondaryBtn} onClick={() => setDialog(back)}>Cancel</button>
            <button style={primaryBtn(off)} disabled={off} onClick={() => {
              const fields = { study: studyId, visit_type: vf.visit_type, scheduled_date: vf.scheduled_date, cra_name: vf.cra_name.trim(), cra_email: vf.cra_email.trim(), notes: vf.notes.trim() };
              void run(() => v ? apiFetch('/site360/monitoring', { method: 'PATCH', body: JSON.stringify({ action: 'edit_visit', id: v.id, row_version: v.row_version, reason: vf.reason.trim(), ...fields }) })
                : apiFetch('/site360/monitoring', { method: 'POST', body: JSON.stringify({ kind: 'visit', ...fields }) }), v ? 'Visit updated.' : `${vf.visit_type} visit scheduled for ${day(vf.scheduled_date)}.`, v?.id);
            }}>{busy ? 'Saving...' : v ? 'Save changes' : 'Schedule visit'}</button>
          </>}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div><label style={labelStyle} htmlFor="mv-t">Visit type</label>
                <select id="mv-t" value={vf.visit_type} onChange={(e) => setVf((f) => ({ ...f, visit_type: e.target.value }))} style={inputStyle}><option value="">Choose</option>{MONITORING_VISIT_TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
              <div><label style={labelStyle} htmlFor="mv-d">Planned date</label>
                <input id="mv-d" type="date" value={vf.scheduled_date} onChange={(e) => setVf((f) => ({ ...f, scheduled_date: e.target.value }))} style={inputStyle} /></div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <div><label style={labelStyle} htmlFor="mv-cn">CRA name</label>
                <input id="mv-cn" value={vf.cra_name} onChange={(e) => setVf((f) => ({ ...f, cra_name: e.target.value }))} style={inputStyle} /></div>
              <div><label style={labelStyle} htmlFor="mv-ce">CRA email</label>
                <input id="mv-ce" type="email" value={vf.cra_email} onChange={(e) => setVf((f) => ({ ...f, cra_email: e.target.value }))} style={{ ...inputStyle, ...(emailOk ? {} : { border: `1px solid ${C.red}` }) }} /></div>
            </div>
            {!emailOk && <div style={{ fontSize: '12.5px', color: C.red, marginTop: '4px' }}>Check the email address.</div>}
            <label style={labelStyle} htmlFor="mv-n">Notes (optional)</label>
            <textarea id="mv-n" rows={2} value={vf.notes} onChange={(e) => setVf((f) => ({ ...f, notes: e.target.value }))} placeholder="Agenda, rooms, records the CRA asked for" style={{ ...inputStyle, resize: 'vertical' }} />
            {dateChanged && <><label style={labelStyle} htmlFor="mv-r">Reason for the new date</label>
              <input id="mv-r" value={vf.reason} onChange={(e) => setVf((f) => ({ ...f, reason: e.target.value }))} placeholder="For example: CRA asked to move it" style={inputStyle} /></>}
            <WhatNext>{v ? 'the visit is updated. The old and new values, your name and the time go into the audit trail.' : 'the visit is added as Scheduled. Your name and the time are recorded. Mark it confirmed when the CRA confirms.'}</WhatNext>
            <ErrorLine text={error} />
          </Modal>
        );
      })()}

      {dialog?.kind === 'visitStatus' && (() => {
        const { visit: v, to } = dialog;
        const needsText = to === 'Completed' || to === 'Cancelled';
        const needsDate = to === 'Completed' || to === 'Report Finalized';
        const dateOk = !needsDate || (!!date && date <= today && (to !== 'Report Finalized' || !v.actual_date || date >= v.actual_date));
        const off = busy || !dateOk || (needsText && text.trim().length < 3);
        const title = to === 'Confirmed' ? 'Mark visit confirmed' : to === 'Completed' ? 'Record visit done' : to === 'Report Finalized' ? 'Follow-up letter received' : 'Cancel visit';
        return (
          <Modal title={title} onClose={() => setDialog({ kind: 'visit', id: v.id })} footer={<>
            <button style={secondaryBtn} onClick={() => setDialog({ kind: 'visit', id: v.id })}>Back</button>
            <button style={{ ...primaryBtn(off), ...(to === 'Cancelled' ? { background: C.red } : {}) }} disabled={off}
              onClick={() => void run(() => apiFetch('/site360/monitoring', { method: 'PATCH', body: JSON.stringify({ action: 'visit_status', id: v.id, row_version: v.row_version, status: to, date: needsDate ? date : null, text: text.trim() }) }),
                to === 'Confirmed' ? 'Visit confirmed.' : to === 'Completed' ? 'Visit recorded as done. Add the action items the CRA raised.' : to === 'Report Finalized' ? 'Follow-up letter recorded.' : 'Visit cancelled.', v.id)}>{busy ? 'Saving...' : title}</button>
          </>}>
            <p style={{ fontSize: '13.5px', color: C.inkSoft, margin: '4px 0 0' }}>{v.visit_type}, planned {day(v.scheduled_date)}{v.cra_name ? ` with ${v.cra_name}` : ''}.</p>
            {needsDate && <><label style={labelStyle} htmlFor="vs-d">{to === 'Completed' ? 'Date the visit took place' : 'Date the letter arrived'}</label>
              <input id="vs-d" type="date" max={today} min={to === 'Report Finalized' ? v.actual_date ?? undefined : undefined} value={date} onChange={(e) => setDate(e.target.value)} style={inputStyle} /></>}
            {to !== 'Confirmed' && <><label style={labelStyle} htmlFor="vs-t">{to === 'Completed' ? 'What the monitor found' : to === 'Cancelled' ? 'Reason' : 'Note (optional)'}</label>
              <textarea id="vs-t" rows={to === 'Completed' ? 4 : 2} value={text} onChange={(e) => setText(e.target.value)} placeholder={to === 'Completed' ? 'For example: 2 consent queries, 1 missing CV in the ISF, drug log up to date' : to === 'Cancelled' ? 'For example: sponsor postponed monitoring' : 'For example: letter reference'} style={{ ...inputStyle, resize: 'vertical' }} /></>}
            <WhatNext>{to === 'Confirmed' ? 'the visit shows as Confirmed.' : to === 'Completed' ? 'the visit counts as done and its findings are kept. Then add an action item for each thing the site must fix.'
              : to === 'Report Finalized' ? 'the visit is complete: the monitor\'s follow-up letter is recorded.' : 'the visit stays on the list as Cancelled with your reason. It is never deleted.'} Your name and the time are recorded.</WhatNext>
            <ErrorLine text={error} />
          </Modal>
        );
      })()}

      {dialog?.kind === 'itemForm' && (() => {
        const { visit: v, item: it } = dialog;
        const off = busy || itf.description.trim().length < 3 || (!!it && itf.reason.trim().length < 3);
        return (
          <Modal title={it ? 'Edit action item' : 'Add action item'} onClose={() => setDialog({ kind: 'visit', id: v.id })} footer={<>
            <button style={secondaryBtn} onClick={() => setDialog({ kind: 'visit', id: v.id })}>Back</button>
            <button style={primaryBtn(off)} disabled={off} onClick={() => {
              const fields = { description: itf.description.trim(), priority: itf.priority, due_date: itf.due_date || null, assigned_to: itf.assigned_to || null };
              void run(() => it ? apiFetch('/site360/monitoring', { method: 'PATCH', body: JSON.stringify({ action: 'edit_item', id: it.id, row_version: it.row_version, reason: itf.reason.trim(), ...fields }) })
                : apiFetch('/site360/monitoring', { method: 'POST', body: JSON.stringify({ kind: 'item', visit_id: v.id, ...fields }) }), it ? 'Action item updated.' : 'Action item added.', v.id);
            }}>{busy ? 'Saving...' : it ? 'Save changes' : 'Add action item'}</button>
          </>}>
            <label style={labelStyle} htmlFor="ai-d">What needs to be done</label>
            <textarea id="ai-d" rows={2} value={itf.description} onChange={(e) => setItf((f) => ({ ...f, description: e.target.value }))} placeholder="For example: file the signed CV of the sub-investigator in the ISF" style={{ ...inputStyle, resize: 'vertical' }} />
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '10px' }}>
              <div><label style={labelStyle} htmlFor="ai-p">Priority</label>
                <select id="ai-p" value={itf.priority} onChange={(e) => setItf((f) => ({ ...f, priority: e.target.value }))} style={inputStyle}>{['High', 'Medium', 'Low'].map((p) => <option key={p}>{p}</option>)}</select></div>
              <div><label style={labelStyle} htmlFor="ai-due">Due date</label>
                <input id="ai-due" type="date" value={itf.due_date} onChange={(e) => setItf((f) => ({ ...f, due_date: e.target.value }))} style={inputStyle} /></div>
              <div><label style={labelStyle} htmlFor="ai-o">Owner</label>
                <select id="ai-o" value={itf.assigned_to} onChange={(e) => setItf((f) => ({ ...f, assigned_to: e.target.value }))} style={inputStyle}>
                  <option value="">No owner yet</option>{data.team.map((m) => <option key={m.user_id} value={m.user_id}>{m.name}{m.role ? ` (${m.role})` : ''}</option>)}
                </select></div>
            </div>
            {data.team.length === 0 && <div style={{ fontSize: '12.5px', color: C.inkFaint, marginTop: '4px' }}>Add people to the study team (Study team page) to give items an owner.</div>}
            {it && <><label style={labelStyle} htmlFor="ai-r">Reason for the change</label>
              <input id="ai-r" value={itf.reason} onChange={(e) => setItf((f) => ({ ...f, reason: e.target.value }))} placeholder="For example: new due date agreed with the CRA" style={inputStyle} /></>}
            <WhatNext>{it ? 'the item is updated; the old and new values go into the audit trail.' : `the item is added to the ${v.visit_type} visit as Open${itf.assigned_to ? `, owned by ${data.team.find((m) => m.user_id === itf.assigned_to)?.name ?? 'the person chosen'}` : ''}. Your name and the time are recorded.`}</WhatNext>
            <ErrorLine text={error} />
          </Modal>
        );
      })()}

      {dialog?.kind === 'itemStatus' && (() => {
        const { item: it, to } = dialog;
        const off = busy || text.trim().length < 3;
        return (
          <Modal title={to === 'Closed' ? 'Close action item' : 'Reopen action item'} onClose={() => setDialog({ kind: 'visit', id: it.visit_id })} footer={<>
            <button style={secondaryBtn} onClick={() => setDialog({ kind: 'visit', id: it.visit_id })}>Back</button>
            <button style={primaryBtn(off)} disabled={off} onClick={() => void run(() => apiFetch('/site360/monitoring', { method: 'PATCH', body: JSON.stringify({ action: 'item_status', id: it.id, row_version: it.row_version, status: to, text: text.trim() }) }), to === 'Closed' ? 'Action item closed.' : 'Action item reopened.', it.visit_id)}>{busy ? 'Saving...' : to === 'Closed' ? 'Close item' : 'Reopen'}</button>
          </>}>
            <p style={{ fontSize: '13.5px', color: C.ink, margin: '4px 0 0' }}>{it.description}</p>
            <label style={labelStyle} htmlFor="is-t">{to === 'Closed' ? 'How it was resolved' : 'Reason'}</label>
            <textarea id="is-t" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder={to === 'Closed' ? 'For example: CV signed and filed in the ISF on ...' : 'For example: CRA says it is not resolved'} style={{ ...inputStyle, resize: 'vertical' }} />
            <WhatNext>{to === 'Closed' ? 'the item is closed with your resolution, name and the time. It can be reopened with a reason.' : 'the item is open again.'}</WhatNext>
            <ErrorLine text={error} />
          </Modal>
        );
      })()}
    </div>
  );
}
