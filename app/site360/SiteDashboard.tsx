'use client';
// Site360 study dashboard, in the same layout and style as the TMF360 study dashboard (app/platform/Dashboard.tsx):
// header, navy score band, four work tiles, readiness by area and recent activity. Every figure comes from the same
// rows as the page it opens (the Site360 workspace loads them per study). Read only.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { apiFetch } from '../../lib/api/client';
import { isVisitAhead, isVisitDone } from '../../lib/site360/monitoring';

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const C = {
  orange: '#C9470A', orangeLight: '#FDF3EC', orangeBorder: '#F6D3BC', brand: '#F1590F', glow: '#FF9142',
  navy: '#1C2748', navyLight: '#25335E', white: '#FFFFFF',
  bg: '#F7F7FA', track: '#ECEEF4', border: '#E3E6EE', borderHover: '#CBD0DB',
  text: '#1F2B4D', textSec: '#4A5370', textMuted: '#5F6784', textFaint: '#8A91A8',
  green: '#22A562', red: '#D6323B', blue: '#2F5BD3', amber: '#E0920F',
};
const SANS = "'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif";
const MONO = "'IBM Plex Mono',ui-monospace,SFMono-Regular,Menlo,monospace";
const SHADOW = '0 18px 36px -26px rgba(31,43,77,.42), 0 4px 10px -6px rgba(31,43,77,.10)';
const BTN = 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)';
const EASE = 'cubic-bezier(.2,.7,.2,1)';

const CSS = `
@keyframes s360rise{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
@keyframes s360drift{0%,100%{transform:translate(0,0) scale(1)}50%{transform:translate(-40px,24px) scale(1.08)}}
@keyframes s360live{0%,100%{opacity:1}50%{opacity:.3}}
[data-s360-lift]{transition:transform .28s ${EASE},box-shadow .28s ${EASE},border-color .28s}
[data-s360-lift]:hover{transform:translateY(-3px);box-shadow:0 26px 44px -24px rgba(31,43,77,.5),0 8px 18px -10px rgba(201,71,10,.18);border-color:${C.borderHover}}
[data-s360-lift]:hover [data-s360-go]{transform:translateX(3px)}
[data-s360-go]{transition:transform .2s ${EASE}}
[data-s360-row]{transition:background .15s}
[data-s360-row]:hover{background:${C.bg}}
[data-s360-row] [data-s360-reveal]{opacity:0;transform:translateX(-4px);transition:opacity .2s,transform .2s}
[data-s360-row]:hover [data-s360-reveal],[data-s360-row]:focus-visible [data-s360-reveal]{opacity:1;transform:none}
[data-s360-cta]{transition:filter .2s,transform .2s ${EASE}}
[data-s360-cta]:hover{filter:brightness(.94);transform:translateY(-1px)}
[data-s360-ghost]{transition:background .2s}
[data-s360-ghost]:hover{background:rgba(255,255,255,.14)}
[data-s360-dash] button:focus-visible{outline:2px solid ${C.navy};outline-offset:2px}
@media (prefers-reduced-motion:reduce){[data-s360-dash] *{animation:none!important;transition:none!important}}
`;

const REDUCED = '(prefers-reduced-motion: reduce)';
function useReducedMotion() {
  return useSyncExternalStore(
    (on) => { const m = window.matchMedia(REDUCED); m.addEventListener('change', on); return () => m.removeEventListener('change', on); },
    () => window.matchMedia(REDUCED).matches,
    () => false,
  );
}
function useEntered() {
  const [on, setOn] = useState(false);
  useEffect(() => { const id = requestAnimationFrame(() => setOn(true)); return () => cancelAnimationFrame(id); }, []);
  return on;
}
function Count({ value, reduced, ms = 1100 }: { value: number; reduced: boolean; ms?: number }) {
  const [shown, setShown] = useState(0);
  const current = useRef(0);
  useEffect(() => {
    if (reduced) { current.current = value; return; }
    const from = current.current, start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / ms), eased = 1 - Math.pow(1 - k, 3);
      current.current = Math.round(from + (value - from) * eased);
      setShown(current.current);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, reduced, ms]);
  return <>{reduced ? value : shown}</>;
}
// 270° gauge; nothing is drawn for 0% or a missing score.
function Gauge({ pct, size, stroke, color, entered, children }: { pct: number | null; size: number; stroke: number; color: string; entered: boolean; children: React.ReactNode }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, arc = c * 0.75;
  const len = pct == null ? 0 : (arc * Math.min(100, Math.max(0, pct))) / 100;
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: 'rotate(135deg)' }} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,.1)" strokeWidth={stroke} strokeDasharray={`${arc} ${c}`} strokeLinecap="round" />
        {len > 0 && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${entered ? len : 0} ${c}`}
          style={{ opacity: entered ? 1 : 0, transition: `stroke-dasharray 1.3s ${EASE}, opacity .2s`, filter: `drop-shadow(0 0 6px ${color}66)` }} />}
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>{children}</div>
    </div>
  );
}

const rise = (i: number): React.CSSProperties => ({ animation: `s360rise .6s ${EASE} ${i * 70}ms backwards` });
const tone = (p: number) => (p >= 80 ? C.green : p >= 50 ? C.amber : C.red);
const areaTone = (p: number, total: number) => (total === 0 ? C.textFaint : p >= 75 ? C.green : p >= 50 ? C.blue : p >= 25 ? C.amber : p > 0 ? C.red : C.textFaint);
const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 100) : 0);
const pill = (text: string, color: string) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600, color, background: `${color}24`, border: `1px solid ${color}55`, borderRadius: '999px', padding: '3px 10px', whiteSpace: 'nowrap' }}>
    <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: color }} />{text}
  </span>
);
// How ISF audit entries are shown; first match wins.
const KINDS: { test: RegExp; label: string; icon: string; color: string }[] = [
  { test: /reject|return/i, label: 'Returned', icon: 'ti-circle-x', color: C.red },
  { test: /approv/i, label: 'Approved', icon: 'ti-circle-check', color: C.green },
  { test: /submit|review/i, label: 'Sent for review', icon: 'ti-send', color: C.blue },
  { test: /query/i, label: 'Query', icon: 'ti-message-question', color: C.amber },
  { test: /archiv/i, label: 'Archived', icon: 'ti-archive', color: C.textMuted },
  { test: /upload|file|record|create/i, label: 'Filed', icon: 'ti-upload', color: C.navyLight },
];
const norm = (s?: string | null) => (s || '').trim().toLowerCase().replace(/[\s-]+/g, '_');

// A work tile. value null = not loaded yet or could not be read (missing says which).
type Tile = { value: number | null; missing?: string; label: string; sub: string; subColor?: string; icon: string; color: string; link: string; go: () => void };
// Participant360 follow-up figures, from the same API as the Diary follow-up page (/api/v1/p360/followups).
type FollowUp = { queue: unknown[]; participants: { risk_level: 'none' | 'watch' | 'at_risk' }[] };

export default function SiteDashboard({ study, siteName, userFirstName, activationItems, isfDocs, aeReports, participants, visits, tasks, inventory, queries, auditTrail, readiness, p360Alerts, openPage, setPanel, openIsf }: {
  study: { id: string; study_id: string; phase?: string | null; status?: string | null; site_study_status?: string | null; protocol?: string | null };
  siteName: string; userFirstName: string;
  activationItems: Row[]; isfDocs: Row[]; aeReports: Row[]; participants: Row[]; visits: Row[]; tasks: Row[]; inventory: Row[]; queries: Row[]; auditTrail: Row[];
  readiness: number;
  // Open Participant360 safety alerts (undefined while loading, null when they cannot be read).
  p360Alerts: { level: string; escalated_at: string | null }[] | null | undefined;
  openPage: (path: string) => void;
  setPanel: (p: string) => void;
  openIsf: (isfPanel?: string) => void;
}) {
  const reduced = useReducedMotion();
  const entered = useEntered();
  const [followUp, setFollowUp] = useState<FollowUp | null>(null);
  const [followUpError, setFollowUpError] = useState(false);
  useEffect(() => {
    let live = true;
    apiFetch<FollowUp>(`/p360/followups?study=${encodeURIComponent(study.id)}`)
      .then((d) => { if (live) setFollowUp(d); })
      .catch(() => { if (live) setFollowUpError(true); });
    return () => { live = false; };
  }, [study.id]);
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => {
    const first = setTimeout(() => setNow(new Date()), 0);
    const id = setInterval(() => setNow(new Date()), 60000);
    return () => { clearTimeout(first); clearInterval(id); };
  }, []);
  const nowMs = now?.getTime() ?? 0;

  const applicable = activationItems.filter((i) => i.status !== 'N/A');
  const closedItems = applicable.filter((i) => i.status === 'Closed').length;
  const isfApproved = isfDocs.filter((d) => d.status === 'Approved').length;
  const isfPct = isfDocs.length ? pct(isfApproved, isfDocs.length) : null;
  // Part 62c: voided events (entered in error) don't count.
  const aeCounted = aeReports.filter((a) => a.status !== 'Voided');
  const aeClosed = aeCounted.filter((a) => a.status !== 'Open').length;
  const safetyPct = aeCounted.length ? pct(aeClosed, aeCounted.length) : null;
  const openAEs = aeCounted.length - aeClosed;
  const saes = aeReports.filter((a) => a.is_serious && a.status === 'Open').length;
  const openTasks = tasks.filter((t) => t.status === 'Open').length;
  const overdueTasks = now ? tasks.filter((t) => t.status === 'Open' && t.due_date && new Date(t.due_date).getTime() < nowMs).length : 0;
  const expiry = (i: Row) => (i.expiry_date ? new Date(i.expiry_date).getTime() : NaN);
  const expiring = now ? inventory.filter((i) => expiry(i) >= nowMs && expiry(i) < nowMs + 30 * 86400000).length : 0;
  const expired = now ? inventory.filter((i) => expiry(i) < nowMs).length : 0;
  const openQueries = queries.filter((q) => q.status === 'Open').length;
  const enrolled = participants.filter((p) => ['enrolled', 'active', 'randomized', 'follow_up'].includes(norm(p.status))).length;
  const retained = participants.filter((p) => norm(p.status) !== 'withdrawn').length;
  const visitsDone = visits.filter((v) => isVisitDone(v.status)).length;
  const visitsPlanned = visits.filter((v) => v.status !== 'Cancelled').length;
  const nextVisit = now ? visits.filter((v) => v.scheduled_date && new Date(v.scheduled_date).getTime() >= nowMs - 86400000 && isVisitAhead(v.status))
    .sort((a, b) => Date.parse(a.scheduled_date) - Date.parse(b.scheduled_date))[0] : undefined;
  const readinessLabel = readiness >= 80 ? 'Inspection ready' : readiness >= 50 ? 'Needs attention' : 'Not ready';

  const tiles: Tile[] = [
    { value: openAEs, label: 'Open safety events', sub: saes ? `${saes} serious (SAE)` : 'None serious', subColor: saes ? C.red : undefined, icon: 'ti-shield-exclamation', color: C.red, link: 'Review', go: () => setPanel('safety') },
    { value: openTasks, label: 'Open tasks', sub: overdueTasks ? `${overdueTasks} overdue` : 'None overdue', subColor: overdueTasks ? C.red : undefined, icon: 'ti-checkbox', color: C.amber, link: 'View tasks', go: () => setPanel('tasks') },
    { value: expiring, label: 'Supplies expiring in 30 days', sub: expired ? `${expired} already expired` : 'None expired', subColor: expired ? C.red : undefined, icon: 'ti-pill', color: C.orange, link: 'View supplies', go: () => setPanel('supplies') },
    { value: openQueries, label: 'Open queries', sub: 'Awaiting a response', icon: 'ti-message-question', color: C.blue, link: 'View queries', go: () => setPanel('queries') },
  ];

  // Participant360: open safety alerts, missed diary entries waiting for follow-up, participants at risk (Part 55 rules).
  const urgentAlerts = p360Alerts?.filter((a) => a.level === 'urgent').length ?? 0;
  const escalatedAlerts = p360Alerts?.filter((a) => a.escalated_at).length ?? 0;
  const atRisk = followUp?.participants.filter((p) => p.risk_level === 'at_risk').length ?? 0;
  const onWatch = followUp?.participants.filter((p) => p.risk_level === 'watch').length ?? 0;
  const fuMissing = followUpError ? 'Could not load' : 'Loading';
  const p360Tiles: Tile[] = [
    { value: p360Alerts ? p360Alerts.length : null, missing: p360Alerts === undefined ? 'Loading' : 'Could not load', label: 'Open safety alerts',
      sub: urgentAlerts || escalatedAlerts ? [urgentAlerts && `${urgentAlerts} urgent`, escalatedAlerts && `${escalatedAlerts} escalated`].filter(Boolean).join(' · ') : 'None urgent',
      subColor: urgentAlerts || escalatedAlerts ? C.red : undefined, icon: 'ti-alert-triangle', color: C.red, link: 'View alerts', go: () => openPage('/site360/participant360/alerts') },
    { value: followUp ? followUp.queue.length : null, missing: fuMissing, label: 'Missed diary entries', sub: 'Waiting for follow-up',
      icon: 'ti-phone-call', color: C.amber, link: 'Follow up', go: () => openPage('/site360/participant360/follow-up') },
    { value: followUp ? atRisk : null, missing: fuMissing, label: 'Participants at risk', sub: onWatch ? `${onWatch} on watch` : 'None on watch',
      icon: 'ti-user-exclamation', color: C.orange, link: 'View participants', go: () => openPage('/site360/participant360/follow-up') },
  ];

  const areas = [
    { label: 'Site activation', icon: 'ti-list-check', done: closedItems, total: applicable.length, go: () => setPanel('activation') },
    { label: 'ISF records approved', icon: 'ti-files', done: isfApproved, total: isfDocs.length, go: () => openIsf() },
    { label: 'Safety events closed', icon: 'ti-shield-check', done: aeClosed, total: aeCounted.length, go: () => setPanel('safety') },
    { label: 'Participants retained', icon: 'ti-users', done: retained, total: participants.length, go: () => setPanel('participants') },
    { label: 'Monitoring visits done', icon: 'ti-calendar-check', done: visitsDone, total: visitsPlanned, go: () => setPanel('monitoring') },
    { label: 'Tasks completed', icon: 'ti-checkbox', done: tasks.filter((t) => t.status === 'Completed').length, total: tasks.length, go: () => setPanel('tasks') },
  ];

  const shown = auditTrail.slice(0, 6).map((r) => ({ r, kind: KINDS.find((k) => k.test.test(String(r.action || ''))) ?? { label: String(r.action || 'Change'), icon: 'ti-file', color: C.textMuted } }));
  const ago = (iso: string) => {
    const m = Math.round((nowMs - Date.parse(iso)) / 60000);
    if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`;
    const h = Math.round(m / 60); if (h < 24) return `${h} h ago`;
    const d = Math.round(h / 24); return d < 30 ? `${d} d ago` : new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  };

  const card: React.CSSProperties = { background: 'linear-gradient(150deg, rgba(255,255,255,.96) 0%, rgba(255,255,255,.86) 55%, rgba(255,255,255,.94) 100%)', border: `1px solid ${C.border}`, borderRadius: '20px', boxShadow: SHADOW };
  const h2: React.CSSProperties = { fontSize: '18px', fontWeight: 700, color: C.text, letterSpacing: '-0.02em', margin: 0 };
  const eyebrow: React.CSSProperties = { fontFamily: MONO, fontSize: '11px', letterSpacing: '0.12em', textTransform: 'uppercase' };
  const linkBtn: React.CSSProperties = { fontSize: '14px', fontWeight: 600, color: C.orange, background: 'none', border: 'none', cursor: 'pointer', fontFamily: SANS, display: 'inline-flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap' };

  const renderTile = (t: Tile, order: number) => (
    <button key={t.label} data-s360-lift="" onClick={t.go} aria-label={`${t.label}: ${t.value ?? t.missing ?? 'loading'}. ${t.link}`}
      style={{ ...card, ...rise(order), position: 'relative', overflow: 'hidden', textAlign: 'left', padding: '18px 18px 16px', cursor: 'pointer', fontFamily: SANS, display: 'flex', flexDirection: 'column', gap: '12px' }}>
      <span aria-hidden="true" style={{ position: 'absolute', left: 0, top: '16px', bottom: '16px', width: '4px', borderRadius: '0 4px 4px 0', background: t.color }} />
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
        <span style={{ fontSize: '14px', fontWeight: 600, color: C.textSec }}>{t.label}</span>
        <span style={{ width: '36px', height: '36px', borderRadius: '12px', background: `${t.color}14`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <i className={`ti ${t.icon}`} style={{ fontSize: '16px', color: t.color }} />
        </span>
      </div>
      <div style={{ fontSize: '36px', fontWeight: 760, letterSpacing: '-0.035em', lineHeight: 1, color: t.value ? C.text : C.textFaint, fontVariantNumeric: 'tabular-nums' }}>
        {t.value == null ? '-' : <Count value={t.value} reduced={reduced} />}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: '8px' }}>
        <span style={{ fontSize: '13px', color: t.value == null ? C.textFaint : t.subColor ?? C.textMuted, fontWeight: t.value != null && t.subColor ? 600 : 400 }}>{t.value == null ? (t.missing ?? 'Loading') : t.sub}</span>
        <span style={{ fontSize: '13px', fontWeight: 700, color: t.color === C.amber ? '#93590A' : t.color === C.red ? '#B4232C' : t.color === C.blue ? '#2349A8' : t.color, display: 'inline-flex', alignItems: 'center', gap: '3px', whiteSpace: 'nowrap' }}>
          {t.link} <i data-s360-go="" className="ti ti-arrow-right" style={{ fontSize: '13px' }} />
        </span>
      </div>
    </button>
  );

  return (
    <div data-s360-dash="" style={{ display: 'flex', flexDirection: 'column', gap: '18px', fontFamily: SANS, color: C.text }}>
      <style>{CSS}</style>

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap', ...rise(0) }}>
        <div>
          <div style={{ ...eyebrow, color: C.textMuted, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ color: C.orange, fontWeight: 600 }}>{study.study_id}</span>
            {study.phase && <><span>·</span><span>{study.phase}</span></>}
            <span>·</span><span>{study.site_study_status || study.status || 'Active'}</span>
          </div>
          <h1 style={{ fontSize: '32px', fontWeight: 760, letterSpacing: '-0.035em', margin: '8px 0 0', lineHeight: 1.08 }}>Study dashboard</h1>
          <div style={{ fontSize: '15px', color: C.textMuted, marginTop: '6px' }}>{[study.protocol, siteName].filter(Boolean).join(' · ')}{userFirstName ? ` · Welcome back, ${userFirstName}` : ''}</div>
        </div>
        {now && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: C.textMuted }}>
            <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: C.green, animation: 's360live 2.4s ease-in-out infinite' }} />
            Live · {now.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}, {now.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}
          </div>
        )}
      </div>

      {/* Score band */}
      <section aria-label="Study scores" style={{ position: 'relative', overflow: 'hidden', borderRadius: '22px', background: `radial-gradient(60% 140% at 100% 100%, rgba(241,89,15,.30), transparent 60%), linear-gradient(120deg, ${C.navy} 0%, ${C.navyLight} 100%)`, color: C.white, padding: '28px 30px', boxShadow: '0 26px 54px -26px rgba(24,35,63,.6), 0 8px 18px -10px rgba(24,35,63,.3), inset 0 1px 1px rgba(255,255,255,.35)', ...rise(1) }}>
        <div aria-hidden="true" style={{ position: 'absolute', width: '420px', height: '420px', right: '-120px', top: '-180px', borderRadius: '50%', background: 'radial-gradient(circle, rgba(241,89,15,.26), transparent 65%)', animation: 's360drift 14s ease-in-out infinite' }} />
        <div style={{ position: 'relative', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '28px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '22px', flex: '1 1 340px', minWidth: 0 }}>
            <Gauge pct={readiness} size={150} stroke={13} color={C.brand} entered={entered}>
              <div style={{ fontSize: '38px', fontWeight: 600, letterSpacing: '-0.03em', lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>
                <Count value={readiness} reduced={reduced} /><span style={{ fontSize: '18px', color: 'rgba(255,255,255,.6)' }}>%</span>
              </div>
            </Gauge>
            <div style={{ minWidth: 0 }}>
              <div title="Activation 20%, ISF 25%, safety 20%, retention 20%, monitoring 15%." style={{ ...eyebrow, color: 'rgba(255,255,255,.6)', display: 'flex', alignItems: 'center', gap: '5px', cursor: 'help' }}>Site readiness <i className="ti ti-info-circle" style={{ fontSize: '12px' }} /></div>
              <div style={{ fontSize: '21px', fontWeight: 600, lineHeight: 1.3, marginTop: '8px', letterSpacing: '-0.015em' }}>
                <span style={{ color: C.glow }}><Count value={closedItems} reduced={reduced} /></span> of {applicable.length} activation items done
              </div>
              <div style={{ fontSize: '14px', color: 'rgba(255,255,255,.7)', marginTop: '6px' }}>
                {participants.length} participant{participants.length === 1 ? '' : 's'} · {enrolled} enrolled{nextVisit ? ` · next monitoring visit ${new Date(nextVisit.scheduled_date).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : ''}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '14px', flexWrap: 'wrap' }}>
                {pill(readinessLabel, tone(readiness))}
              </div>
            </div>
          </div>

          <div aria-hidden="true" style={{ width: '1px', alignSelf: 'stretch', background: 'rgba(255,255,255,.12)' }} />

          <div style={{ display: 'flex', gap: '26px', flexWrap: 'wrap' }}>
            {[
              { label: 'ISF complete', value: isfPct, empty: 'No records yet', title: 'Approved ISF records out of all ISF records for this study.', go: () => openIsf() },
              { label: 'Safety closed', value: safetyPct, empty: 'No events', title: 'Safety events no longer open, out of all events reported for this study.', go: () => setPanel('safety') },
            ].map((g) => (
              <div key={g.label} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', width: '150px' }}>
                <Gauge pct={g.value} size={112} stroke={10} color={g.value == null ? C.white : tone(g.value)} entered={entered}>
                  <div style={{ fontSize: '26px', fontWeight: 600, letterSpacing: '-0.02em', color: g.value == null ? 'rgba(255,255,255,.35)' : C.white, fontVariantNumeric: 'tabular-nums' }}>
                    {g.value == null ? '-' : <><Count value={g.value} reduced={reduced} />%</>}
                  </div>
                </Gauge>
                <div title={g.title} style={{ ...eyebrow, color: 'rgba(255,255,255,.6)', display: 'flex', alignItems: 'center', gap: '5px', cursor: 'help' }}>{g.label} <i className="ti ti-info-circle" style={{ fontSize: '12px' }} /></div>
                {g.value == null
                  ? <button data-s360-ghost="" onClick={g.go} style={{ fontSize: '12px', fontWeight: 600, color: 'rgba(255,255,255,.8)', background: 'rgba(255,255,255,.06)', border: '1px dashed rgba(255,255,255,.3)', borderRadius: '999px', padding: '3px 10px', cursor: 'pointer', fontFamily: SANS }}>{g.empty}</button>
                  : pill(g.value >= 80 ? 'On track' : g.value >= 50 ? 'Needs attention' : 'Behind', tone(g.value))}
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Work tiles */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '14px' }}>
        {tiles.map((t, i) => renderTile(t, 2 + i))}
      </div>

      {/* Participant360: diaries and safety alerts from participants' own entries */}
      <section aria-label="Participant360" style={{ display: 'flex', flexDirection: 'column', gap: '10px', ...rise(6) }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', flexWrap: 'wrap' }}>
          <h2 style={h2}>Participant360</h2>
          <span style={{ fontSize: '13.5px', color: C.textMuted }}>Diaries and safety alerts from participants&apos; own entries.</span>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '14px' }}>
          {p360Tiles.map((t, i) => renderTile(t, 7 + i))}
        </div>
      </section>

      {/* Readiness by area + recent activity */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))', gap: '14px', alignItems: 'stretch' }}>
        <section aria-label="Readiness by area" style={{ ...card, padding: '20px 8px 14px', ...rise(6) }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 12px 10px' }}>
            <div>
              <h2 style={h2}>Readiness by area</h2>
              <div style={{ fontSize: '13.5px', color: C.textMuted, marginTop: '4px' }}>Select an area to open it.</div>
            </div>
          </div>
          {areas.map((a, i) => {
            const p = pct(a.done, a.total);
            const color = areaTone(p, a.total);
            return (
              <button key={a.label} data-s360-row="" onClick={a.go} aria-label={`${a.label}: ${a.total ? `${p}%, ${a.done} of ${a.total}` : 'nothing yet'}`}
                style={{ display: 'grid', gridTemplateColumns: '18px minmax(0,1fr) minmax(80px,140px) 52px 44px 14px', alignItems: 'center', gap: '10px', width: '100%', padding: '9px 12px', border: 'none', background: 'transparent', borderRadius: '10px', cursor: 'pointer', textAlign: 'left', fontFamily: SANS }}>
                <i className={`ti ${a.icon}`} style={{ fontSize: '15px', color: C.textMuted }} />
                <span style={{ fontSize: '14px', fontWeight: 500, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.label}</span>
                <span style={{ height: '6px', background: C.track, borderRadius: '6px', overflow: 'hidden' }}>
                  <span style={{ display: 'block', height: '100%', width: `${entered ? p : 0}%`, minWidth: entered && p > 0 ? '4px' : 0, background: color, borderRadius: '6px', transition: `width 1s ${EASE} ${200 + i * 50}ms` }} />
                </span>
                <span style={{ fontFamily: MONO, fontSize: '12px', color: C.textFaint, textAlign: 'right' }}>{a.total ? `${a.done}/${a.total}` : '-'}</span>
                <span style={{ fontSize: '14px', fontWeight: 700, textAlign: 'right', color: a.total ? color : C.textFaint, fontVariantNumeric: 'tabular-nums' }}>{a.total ? `${p}%` : 'n/a'}</span>
                <i data-s360-reveal="" className="ti ti-chevron-right" style={{ fontSize: '14px', color: C.textMuted }} />
              </button>
            );
          })}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', margin: '10px 12px 0', paddingTop: '12px', borderTop: `1px solid ${C.border}` }}>
            {[{ c: C.green, l: '≥ 75%' }, { c: C.blue, l: '50 to 74%' }, { c: C.amber, l: '25 to 49%' }, { c: C.red, l: '< 25%' }, { c: C.textFaint, l: '0% or nothing yet' }].map((leg) => (
              <span key={leg.l} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: C.textMuted }}>
                <span style={{ width: '8px', height: '8px', borderRadius: '2px', background: leg.c }} />{leg.l}
              </span>
            ))}
          </div>
        </section>

        <section aria-label="Recent activity" style={{ ...card, padding: '20px', display: 'flex', flexDirection: 'column', gap: '14px', ...rise(7) }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
            <div>
              <h2 style={h2}>Recent activity</h2>
              <div style={{ fontSize: '13.5px', color: C.textMuted, marginTop: '4px' }}>ISF filing, reviews and approvals, newest first.</div>
            </div>
            <button onClick={() => openIsf('audit')} style={linkBtn}>Audit trail <i className="ti ti-arrow-right" style={{ fontSize: '13px' }} /></button>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px', flex: 1 }}>
            {(!now || shown.length === 0) && (
              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '8px', padding: '28px 0', color: C.textMuted, fontSize: '13.5px' }}>
                <span style={{ width: '40px', height: '40px', borderRadius: '50%', background: C.bg, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><i className="ti ti-history" style={{ fontSize: '20px', color: C.textFaint }} /></span>
                No ISF activity yet.
              </div>
            )}
            {now && shown.map(({ r, kind }, i) => (
              <button key={r.id ?? i} data-s360-row="" onClick={() => openIsf('audit')} aria-label={`${kind.label}: ${r.new_value || 'ISF record'}, ${ago(r.created_at)}`}
                style={{ display: 'flex', alignItems: 'center', gap: '12px', width: '100%', padding: '9px 10px', border: 'none', background: 'transparent', borderRadius: '10px', cursor: 'pointer', textAlign: 'left', fontFamily: SANS, ...rise(8 + i) }}>
                <span style={{ width: '32px', height: '32px', borderRadius: '10px', background: `${kind.color}14`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <i className={`ti ${kind.icon}`} style={{ fontSize: '16px', color: kind.color }} />
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{ display: 'block', fontSize: '14px', fontWeight: 600, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.new_value || 'ISF record'}</span>
                  <span style={{ display: 'block', fontSize: '12.5px', color: C.textMuted, marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>by {r.actor_email ? String(r.actor_email).split('@')[0] : 'System'}</span>
                </span>
                <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '4px', flexShrink: 0 }}>
                  <span style={{ fontSize: '12px', fontWeight: 600, color: kind.color, background: `${kind.color}14`, borderRadius: '999px', padding: '2px 10px', whiteSpace: 'nowrap' }}>{kind.label}</span>
                  <span style={{ fontSize: '12px', color: C.textFaint, whiteSpace: 'nowrap' }} title={new Date(r.created_at).toLocaleString()}>{ago(r.created_at)}</span>
                </span>
              </button>
            ))}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px', borderRadius: '16px', padding: '16px 18px', background: `linear-gradient(120deg, ${C.orangeLight}, ${C.white})`, border: `1px solid ${C.orangeBorder}`, flexWrap: 'wrap' }}>
            <span style={{ width: '36px', height: '36px', borderRadius: '10px', background: C.white, border: `1px solid ${C.orangeBorder}`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <i className="ti ti-route" style={{ fontSize: '18px', color: C.brand }} />
            </span>
            <div style={{ flex: 1, minWidth: '180px' }}>
              <div style={{ fontSize: '15px', fontWeight: 700, color: C.text }}>Close the gaps</div>
              <div style={{ fontSize: '13.5px', color: C.textMuted, marginTop: '2px' }}>{applicable.length - closedItems} activation item{applicable.length - closedItems === 1 ? '' : 's'} still open. Close them to raise site readiness.</div>
            </div>
            <button data-s360-cta="" onClick={() => setPanel('activation')} style={{ fontSize: '14px', fontWeight: 600, color: C.white, background: BTN, border: 'none', borderRadius: '999px', padding: '10px 20px', cursor: 'pointer', whiteSpace: 'nowrap', fontFamily: SANS, boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)' }}>
              Action plan
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
