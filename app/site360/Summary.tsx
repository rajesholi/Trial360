'use client';
// Part 69e (docs/part69-plan.md, D228, D229): the CRC's week at a glance for the open study. Built by
// /api/v1/site360/summary from the same visit schedule as the participant list, plus tasks, deviations and AEs.
// Participant codes only. The same body shows as a page (Summary, under Dashboard) and, for a user who turns it on,
// as a dialog the first time Site360 opens each day.
import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../../lib/api/client';
import { basisPill, fmtDay, localToday } from './Visits';

const FONT = "'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif";
const MONO = "'IBM Plex Mono',ui-monospace,monospace";
const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', muted: '#8A91A8', line: '#E3E6EE', lineSoft: '#EEF0F5', head: '#F7F7FA',
  orange: '#C9470A', peach: '#FDF3EC', green: '#1F7A4A', greenBg: '#E3F4EA', red: '#B4232C', redBg: '#FDECEC',
  amber: '#93590A', amberBg: '#FFF4E0', blue: '#2349A8', blueBg: '#EAF0FD', white: '#FFFFFF',
};
const card: React.CSSProperties = { background: C.white, border: `1px solid ${C.line}`, borderRadius: '18px', boxShadow: '0 18px 36px -26px rgba(31,43,77,.42), 0 4px 10px -6px rgba(31,43,77,.10)' };
const secondaryBtn: React.CSSProperties = { fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '8px 14px', background: C.white, color: C.ink, border: '1px solid #DDE0E8', borderRadius: '999px', cursor: 'pointer', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: '6px' };
const primaryBtn: React.CSSProperties = { fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '9px 18px', background: 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)', color: C.white, border: 'none', borderRadius: '999px', cursor: 'pointer', boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)', whiteSpace: 'nowrap' };
const linkBtn: React.CSSProperties = { background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: MONO, fontSize: '13px', color: C.orange, fontWeight: 700 };

type Item = { participant_id: string; participant_code: string | null; key: string; label: string; kind: string; date: string; basis: 'actual' | 'booked' | 'estimated' | 'projected' | null;
  state: string; window_start: string | null; window_end: string | null; prep_note: string | null };
type SaeDue = { id: string; ae_number: string | null; participant_id: string | null; participant_code: string | null; due: string; late: boolean };
type MonItem = { id: string; description: string; due_date: string; priority: string | null; assigned_to_name: string | null };
type Task = { id: string; title: string; due_date: string | null; priority: string | null; status: string; assigned_to: string | null; assigned_to_name: string | null };
export type SummaryData = {
  today: string; week: 'this' | 'next'; start: string; end: string; first_name: string | null; generated_at: string; plan: { ready: boolean } | null;
  counts: { visits: number; booked: number; estimated: number; follow_ups: number; done: number; overdue: number; waiting: number; tasks: number; my_tasks: number; tasks_overdue: number; open_deviations: number; open_aes: number; open_saes: number };
  attention: { overdue: Item[]; closing: Item[]; tasks_overdue: Task[]; saes?: SaeDue[]; monitoring_overdue?: MonItem[] };
  visits: Item[]; my_tasks: Task[]; tasks: Task[]; pref: { summary_on_login: boolean };
};
export type SummaryLinks = { onOpenParticipant: (id: string) => void; onOpenPanel: (panel: 'tasks' | 'deviations' | 'safety' | 'visits' | 'monitoring' | 'summary') => void };

const addDaysIso = (iso: string, n: number) => { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const longDay = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };

export function useSummary(studyId: string, week: 'this' | 'next') {
  const [data, setData] = useState<SummaryData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const reload = useCallback(async () => {
    setLoading(true);
    try { setData(await apiFetch<SummaryData>(`/site360/summary?study=${studyId}&week=${week}&today=${localToday()}`, { cache: 'no-store' })); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'The summary could not be loaded'); }
    finally { setLoading(false); }
  }, [studyId, week]);
  useEffect(() => { void Promise.resolve().then(reload); }, [reload]);
  return { data, error, loading, reload };
}

function VisitRow({ v, links, showDate }: { v: Item; links: SummaryLinks; showDate?: boolean }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '7px 0', borderTop: `1px solid ${C.lineSoft}`, fontSize: '13.5px', color: C.inkSoft, flexWrap: 'wrap' }}>
      {showDate && <span style={{ minWidth: '92px', fontWeight: 650, color: C.ink }}>{fmtDay(v.date)}</span>}
      <button onClick={() => links.onOpenParticipant(v.participant_id)} style={{ ...linkBtn, minWidth: '90px', textAlign: 'left' }}>{v.participant_code ?? 'Participant'}</button>
      <span style={{ flex: '1 1 160px', color: C.ink, fontWeight: 600 }}>{v.label}</span>
      {basisPill(v)}
      {v.prep_note && <span style={{ flexBasis: '100%', fontSize: '12.5px', color: C.inkFaint, paddingLeft: showDate ? '102px' : '100px' }}><i className="ti ti-clipboard-list" aria-hidden="true" /> Prep: {v.prep_note}</span>}
    </div>
  );
}

/** The summary content, shared by the page and the dialog. */
export function SummaryBody({ data, links, compact }: { data: SummaryData; links: SummaryLinks; compact?: boolean }) {
  const c = data.counts;
  const tiles: [string, number, string, string][] = [
    ['Visits', c.visits, `${c.booked} booked · ${c.estimated} estimated${c.done ? ` · ${c.done} done` : ''}`, C.blue],
    ['Follow-ups', c.follow_ups, 'contacts due', C.green],
    ['My tasks', c.my_tasks, `${c.tasks} open in the study`, C.amber],
    ['Overdue', c.overdue + c.tasks_overdue, `${c.overdue} visits · ${c.tasks_overdue} tasks`, C.red],
  ];
  const days = Array.from({ length: 7 }, (_, i) => addDaysIso(data.start, i));
  const att = data.attention;
  const saes = att.saes ?? [];
  const mon = att.monitoring_overdue ?? [];
  const nothing = !att.overdue.length && !att.closing.length && !att.tasks_overdue.length && !saes.length && !mon.length;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', fontFamily: FONT }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: '10px' }}>
        {tiles.map(([l, v, sub, col]) => (
          <div key={l} style={{ ...card, padding: '12px 14px' }}>
            <div style={{ fontSize: '12px', fontWeight: 700, color: C.inkFaint, textTransform: 'uppercase', letterSpacing: '.05em' }}>{l}</div>
            <div style={{ fontSize: '24px', fontWeight: 700, color: col, marginTop: '2px' }}>{v}</div>
            <div style={{ fontSize: '12px', color: C.inkFaint }}>{sub}</div>
          </div>
        ))}
      </div>
      {!data.plan && <div style={{ ...card, padding: '12px 16px', fontSize: '13.5px', color: C.inkSoft }}>Visit dates appear here once the study&rsquo;s visit schedule is set up in Source documents and approved by the PI.</div>}

      <section aria-label="Needs attention" style={{ ...card, padding: '14px 18px', borderColor: nothing ? C.line : '#F2C6C9' }}>
        <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 720, color: nothing ? C.ink : C.red }}>Needs attention</h2>
        {nothing ? <div style={{ fontSize: '13.5px', color: C.inkFaint, marginTop: '6px' }}>Nothing is overdue and no visit window closes in the next 3 days.</div> : <>
          {saes.map((a) => (
            <div key={`s-${a.id}`} style={{ display: 'flex', alignItems: 'center', gap: '10px', padding: '7px 0', borderTop: `1px solid ${C.lineSoft}`, fontSize: '13.5px', color: C.inkSoft, flexWrap: 'wrap' }}>
              <span style={{ minWidth: '92px', fontWeight: 700, color: C.red }}>{a.late ? 'Late' : 'Due'}</span>
              {a.participant_id ? <button onClick={() => links.onOpenParticipant(a.participant_id!)} style={{ ...linkBtn, minWidth: '90px', textAlign: 'left' }}>{a.participant_code ?? 'Participant'}</button> : <span style={{ minWidth: '90px' }}>-</span>}
              <button onClick={() => links.onOpenPanel('safety')} style={{ ...linkBtn, fontFamily: FONT, flex: '1 1 160px', textAlign: 'left' }}>SAE {a.ae_number ?? ''}: report to the sponsor by {new Date(a.due).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</button>
            </div>
          ))}
          {att.overdue.map((v) => <VisitRow key={`o-${v.participant_id}-${v.key}`} v={v} links={links} showDate />)}
          {att.closing.map((v) => (
            <div key={`c-${v.participant_id}-${v.key}`}>
              <VisitRow v={v} links={links} showDate />
              <div style={{ fontSize: '12px', color: C.amber, margin: '-4px 0 4px 102px' }}>Window closes {fmtDay(v.window_end)}</div>
            </div>
          ))}
          {att.tasks_overdue.map((t) => (
            <div key={t.id} style={{ display: 'flex', gap: '10px', padding: '7px 0', borderTop: `1px solid ${C.lineSoft}`, fontSize: '13.5px', color: C.inkSoft }}>
              <span style={{ minWidth: '92px', fontWeight: 650, color: C.red }}>{fmtDay(t.due_date)}</span>
              <span style={{ flex: 1, color: C.ink }}>Task: {t.title}</span>
              <span style={{ fontSize: '12.5px' }}>{t.assigned_to_name ?? 'Not assigned'}</span>
            </div>
          ))}
          {mon.map((m) => (
            <div key={`m-${m.id}`} style={{ display: 'flex', gap: '10px', padding: '7px 0', borderTop: `1px solid ${C.lineSoft}`, fontSize: '13.5px', color: C.inkSoft, flexWrap: 'wrap' }}>
              <span style={{ minWidth: '92px', fontWeight: 650, color: C.red }}>{fmtDay(m.due_date)}</span>
              <button onClick={() => links.onOpenPanel('monitoring')} style={{ ...linkBtn, fontFamily: FONT, flex: '1 1 160px', textAlign: 'left' }}>Monitoring action item: {m.description}</button>
              <span style={{ fontSize: '12.5px' }}>{m.assigned_to_name ?? 'No owner'}</span>
            </div>
          ))}
        </>}
      </section>

      <section aria-label="Day by day" style={{ ...card, padding: '14px 18px' }}>
        <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 720, color: C.ink }}>Day by day</h2>
        {days.map((d) => {
          const list = data.visits.filter((v) => v.date === d);
          if (compact && !list.length) return null;
          return (
            <div key={d} style={{ marginTop: '10px' }}>
              <div style={{ fontSize: '13px', fontWeight: 700, color: d === data.today ? C.orange : C.inkFaint }}>{longDay(d)}{d === data.today ? ' · today' : ''}</div>
              {list.length ? list.map((v) => <VisitRow key={`${v.participant_id}-${v.key}`} v={v} links={links} />) : <div style={{ fontSize: '12.5px', color: C.muted, padding: '4px 0' }}>No visits</div>}
            </div>
          );
        })}
        {compact && !data.visits.length && <div style={{ fontSize: '13.5px', color: C.inkFaint, marginTop: '6px' }}>No visits this week.</div>}
      </section>

      <section aria-label="My tasks" style={{ ...card, padding: '14px 18px' }}>
        <div style={{ display: 'flex', alignItems: 'center' }}>
          <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 720, color: C.ink, flex: 1 }}>My tasks</h2>
          <button onClick={() => links.onOpenPanel('tasks')} style={{ ...secondaryBtn, padding: '5px 10px', fontSize: '12px' }}>All tasks</button>
        </div>
        {data.my_tasks.length ? data.my_tasks.map((t) => (
          <div key={t.id} style={{ display: 'flex', gap: '10px', padding: '7px 0', borderTop: `1px solid ${C.lineSoft}`, fontSize: '13.5px', color: C.inkSoft }}>
            <span style={{ minWidth: '92px', fontWeight: 650, color: t.due_date && t.due_date < data.today ? C.red : C.ink }}>{t.due_date ? fmtDay(t.due_date) : 'No due date'}</span>
            <span style={{ flex: 1, color: C.ink }}>{t.title}</span>
            {t.priority && <span style={{ fontSize: '12px' }}>{t.priority}</span>}
          </div>
        )) : <div style={{ fontSize: '13.5px', color: C.inkFaint, marginTop: '6px' }}>No open tasks assigned to you{data.week === 'next' ? ' up to the end of next week' : ' this week'}.</div>}
      </section>

      <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
        <button onClick={() => links.onOpenPanel('deviations')} style={secondaryBtn}><i className="ti ti-alert-octagon" aria-hidden="true" /> Open deviations: {c.open_deviations}</button>
        <button onClick={() => links.onOpenPanel('safety')} style={secondaryBtn}><i className="ti ti-shield-exclamation" aria-hidden="true" /> Open AEs: {c.open_aes}{c.open_saes ? ` (${c.open_saes} SAE)` : ''}</button>
        {c.waiting > 0 && <button onClick={() => links.onOpenPanel('visits')} style={secondaryBtn}><i className="ti ti-calendar-question" aria-hidden="true" /> Waiting for a date: {c.waiting}</button>}
      </div>
    </div>
  );
}

function PopupToggle({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  return (
    <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '13.5px', color: C.ink, cursor: busy ? 'wait' : 'pointer' }}>
      <input type="checkbox" checked={on} disabled={busy} onChange={async (e) => {
        const v = e.target.checked; setBusy(true); setErr(''); onChange(v);
        try { const r = await apiFetch<{ summary_on_login: boolean }>('/site360/summary', { method: 'POST', body: JSON.stringify({ action: 'pref', summary_on_login: v }) }); onChange(r.summary_on_login); }
        catch (x) { onChange(!v); setErr(x instanceof Error ? `Not saved: ${x.message}` : 'Not saved. Try again'); }
        finally { setBusy(false); }
      }} />
      Show this summary when I open Site360
      <span style={{ fontSize: '12px', color: C.inkFaint }}>(once a day, just for you)</span>
      {err && <span role="alert" style={{ fontSize: '12px', color: C.red }}>{err}</span>}
    </label>
  );
}

export default function SummaryPanel({ studyId, studyCode, links }: { studyId: string; studyCode: string; links: SummaryLinks }) {
  const [week, setWeek] = useState<'this' | 'next'>('this');
  const { data, error, loading, reload } = useSummary(studyId, week);
  const [pref, setPref] = useState<boolean | null>(null);
  const on = pref ?? data?.pref.summary_on_login ?? false;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontFamily: FONT }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: '260px' }}>
          <h1 style={{ fontSize: '26px', fontWeight: 740, letterSpacing: '-0.03em', color: C.ink, margin: 0 }}>Summary</h1>
          <p style={{ fontSize: '14px', color: C.inkFaint, margin: '4px 0 0' }}>
            {greeting()}{data?.first_name ? `, ${data.first_name}` : ''}. {studyCode}{data ? ` · ${longDay(data.start)} to ${longDay(data.end)}` : ''}
            {data && <span> · Updated {new Date(data.generated_at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>}
          </p>
        </div>
        <div role="tablist" aria-label="Week" style={{ display: 'flex', gap: '6px' }}>
          {([['this', 'This week'], ['next', 'Next week']] as const).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={week === k} onClick={() => setWeek(k)} style={{ ...secondaryBtn, ...(week === k ? { background: C.peach, color: C.orange, borderColor: 'rgba(241,89,15,.45)' } : {}) }}>{l}</button>
          ))}
        </div>
        <button onClick={() => void reload()} disabled={loading} style={secondaryBtn}><i className="ti ti-refresh" aria-hidden="true" />{loading ? 'Refreshing...' : 'Refresh'}</button>
      </div>
      {data && <PopupToggle on={on} onChange={setPref} />}
      {error && <div role="alert" style={{ ...card, padding: '12px 16px', color: C.red, fontSize: '13.5px' }}>The summary could not be loaded: {error}</div>}
      {!data && !error && <div style={{ ...card, padding: '2rem', textAlign: 'center', color: C.inkFaint, fontSize: '14px' }}>Loading the summary...</div>}
      {data && <SummaryBody data={data} links={links} />}
    </div>
  );
}

/** The once-a-day dialog. Never blocks work: Escape, the close button or a click outside closes it. */
export function SummaryDialog({ studyId, studyCode, links, onClose }: { studyId: string; studyCode: string; links: SummaryLinks; onClose: () => void }) {
  const { data, error } = useSummary(studyId, 'this');
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  useEffect(() => { if (!error) return; const t = setTimeout(onClose, 4000); return () => clearTimeout(t); }, [error, onClose]);
  const go = (fn: () => void) => { onClose(); fn(); };
  const wrapped: SummaryLinks = { onOpenParticipant: (id) => go(() => links.onOpenParticipant(id)), onOpenPanel: (p) => go(() => links.onOpenPanel(p)) };
  return (
    <div onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} style={{ position: 'fixed', inset: 0, background: 'rgba(31,43,77,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div role="dialog" aria-modal="true" aria-label="Your week" style={{ background: '#FBF8F5', borderRadius: '20px', padding: '22px', width: '100%', maxWidth: '760px', maxHeight: '88vh', overflowY: 'auto', boxShadow: '0 24px 48px -20px rgba(31,43,77,.38)', fontFamily: FONT }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
          <div style={{ flex: 1 }}>
            <h2 style={{ fontSize: '20px', fontWeight: 720, letterSpacing: '-0.02em', color: C.ink, margin: 0 }}>{greeting()}{data?.first_name ? `, ${data.first_name}` : ''}</h2>
            <div style={{ fontSize: '13px', color: C.inkFaint, marginTop: '2px' }}>{studyCode} · your week{data ? `, ${longDay(data.start)} to ${longDay(data.end)}` : ''}</div>
          </div>
          <button onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', fontSize: '22px', cursor: 'pointer', color: C.inkFaint }}>×</button>
        </div>
        {error && <div role="alert" style={{ fontSize: '13.5px', color: C.inkSoft }}>The summary could not be loaded just now. You can open it any time from Summary in the menu.</div>}
        {!data && !error && <div style={{ fontSize: '13.5px', color: C.inkFaint, padding: '1.5rem', textAlign: 'center' }}>Loading your week...</div>}
        {data && <SummaryBody data={data} links={wrapped} compact />}
        <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '14px', alignItems: 'center' }}>
          <span style={{ fontSize: '12px', color: C.inkFaint, marginRight: 'auto' }}>Turn this off on the Summary page.</span>
          <button onClick={() => go(() => links.onOpenPanel('summary'))} style={secondaryBtn}>Open Summary</button>
          <button onClick={onClose} style={primaryBtn}>Start work</button>
        </div>
      </div>
    </div>
  );
}
