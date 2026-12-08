'use client';
// ISF Dashboard (docs/isf/plan.md Phase 3) in the Trial360 OS dashboard layout, the same as the TMF360 and Site360 study
// dashboards: header, navy score band with gauges, work tiles, what needs attention, health by zone, then the protocol
// amendment checklist, expiring records and timeliness. Every figure is worked out by ./health from the ISF Index and
// the records already loaded; nothing here changes data except starting a reassessment (through the API).
import { Fragment, useEffect, useMemo, useState } from 'react';
import {
  Badge, Button, C, Dialog, FONT, Field, Notice, SHADOW, expiryBadge, fmtDate, isManager, localToday, muted, td, textarea, th,
  type IndexData, type IsfRecord, type Item, type Me, type Site, type Study,
} from './ui';
import {
  EXPIRY_SOON_DAYS, EXPIRY_WARN_DAYS, ISSUE_TEXT, PENALTY, REVIEW_OVERDUE_DAYS, TIMELY_BUSINESS_DAYS, amendmentChecklist, expiryLevel, isfHealth, timeliness,
  toLocalDay, type Issue,
} from './health';
import { daysUntil } from './AccessPanel';

const MONO = "'IBM Plex Mono',ui-monospace,SFMono-Regular,Menlo,monospace";
const EASE = 'cubic-bezier(.2,.7,.2,1)';
const GLOW = '#FF9142';
const TRACK = '#ECEEF4';
const CSS = `
@keyframes isfrise{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
@keyframes isfdrift{0%,100%{transform:translate(0,0) scale(1)}50%{transform:translate(-40px,24px) scale(1.08)}}
[data-isf-lift]{transition:transform .28s ${EASE},box-shadow .28s ${EASE},border-color .28s}
[data-isf-lift]:hover{transform:translateY(-3px);box-shadow:0 26px 44px -24px rgba(31,43,77,.5),0 8px 18px -10px rgba(201,71,10,.18);border-color:#CBD0DB}
[data-isf-row]{transition:background .15s}
[data-isf-row]:hover{background:#F7F7FA}
[data-isf-ghost]{transition:background .2s}
[data-isf-ghost]:hover{background:rgba(255,255,255,.14)}
[data-isf-dash] button:focus-visible{outline:2px solid #1C2748;outline-offset:2px}
@media (prefers-reduced-motion:reduce){[data-isf-dash] *{animation:none!important;transition:none!important}}
`;

const sevLook = { high: [C.redDark, C.redLight], medium: [C.amberDark, C.amberLight], low: [C.textSec, C.greyLight] } as const;
const tone = (s: number) => (s >= 90 ? C.green : s >= 70 ? C.amber : C.red);
const status = (s: number) => (s >= 90 ? 'On track' : s >= 70 ? 'Needs attention' : 'At risk');
const rise = (i: number): React.CSSProperties => ({ animation: `isfrise .6s ${EASE} ${i * 70}ms backwards` });
const cardStyle: React.CSSProperties = { background: 'linear-gradient(150deg, rgba(255,255,255,.96) 0%, rgba(255,255,255,.86) 55%, rgba(255,255,255,.94) 100%)', border: `1px solid ${C.border}`, borderRadius: '20px', boxShadow: SHADOW };
const h2: React.CSSProperties = { fontSize: '18px', fontWeight: 700, color: C.text, letterSpacing: '-0.02em', margin: 0 };
const eyebrow: React.CSSProperties = { fontFamily: MONO, fontSize: '11px', letterSpacing: '0.12em', textTransform: 'uppercase' };
const linkBtn: React.CSSProperties = { fontSize: '14px', fontWeight: 600, color: C.orange, background: 'none', border: 'none', cursor: 'pointer', fontFamily: FONT, display: 'inline-flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap' };
const pill = (text: string, color: string) => (
  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', fontWeight: 600, color, background: `${color}24`, border: `1px solid ${color}55`, borderRadius: '999px', padding: '3px 10px', whiteSpace: 'nowrap' }}>
    <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: color }} />{text}
  </span>
);

// 270° gauge (as the Site360 and TMF360 dashboards); nothing is drawn for 0 or a missing value.
function Gauge({ pct, size, stroke, color, entered, children }: { pct: number | null; size: number; stroke: number; color: string; entered: boolean; children: React.ReactNode }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, arc = c * 0.75;
  const len = pct == null ? 0 : (arc * Math.min(100, Math.max(0, pct))) / 100;
  return (
    <div style={{ position: 'relative', width: size, height: size, flexShrink: 0 }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ transform: 'rotate(135deg)' }} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,.1)" strokeWidth={stroke} strokeDasharray={`${arc} ${c}`} strokeLinecap="round" />
        {len > 0 && <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${entered ? len : 0} ${c}`}
          style={{ transition: `stroke-dasharray 1.3s ${EASE}`, filter: `drop-shadow(0 0 6px ${color}66)` }} />}
      </svg>
      <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>{children}</div>
    </div>
  );
}

export default function DashboardPanel({ data, records, audit, site, study, me, go, openRecord, openItem, startReassessment, nextReviewDue }: {
  data: IndexData; records: IsfRecord[]; audit: { action: string; created_at: string }[]; site: Site; study: Study; me: Me;
  go: (p: 'index' | 'records' | 'reviews' | 'settings') => void; openRecord: (r: IsfRecord) => void; openItem: (i: Item) => void;
  startReassessment: (reason: string) => Promise<void>; nextReviewDue: string | null;
}) {
  const today = localToday();
  const health = useMemo(() => isfHealth(data, records, today), [data, records, today]);
  const time = useMemo(() => timeliness(records), [records]);
  const reassessDays = useMemo(() => audit.filter((a) => a.action === 'ISF index reassessment started').map((a) => toLocalDay(a.created_at)), [audit]);
  const amendments = useMemo(() => amendmentChecklist(records, reassessDays), [records, reassessDays]);
  const [openZone, setOpenZone] = useState<string | null>(null);
  const [showHow, setShowHow] = useState(false);
  const [reassessFor, setReassessFor] = useState<IsfRecord | null>(null);
  const [entered, setEntered] = useState(false);
  useEffect(() => { const id = requestAnimationFrame(() => setEntered(true)); return () => cancelAnimationFrame(id); }, []);
  const live = records.filter((r) => r.status !== 'Archived');
  const waiting = live.filter((r) => r.status === 'Under Review').length;
  const expiring = live.filter((r) => expiryLevel(r, today)).sort((a, b) => (a.expiry_date! < b.expiry_date! ? -1 : 1));
  const expiredSoon = expiring.filter((r) => expiryLevel(r, today) !== 'warn').length;
  const missing = health.coreApplicable - health.coreDone;
  // One line per kind of problem across zones (high and medium), naming the zones it affects.
  const top: (Issue & { zone: string })[] = useMemo(() => {
    const byKind = new Map<string, Issue & { zones: string[] }>();
    for (const z of health.zones) for (const i of z.issues.filter((x) => x.severity !== 'low')) {
      const g = byKind.get(i.kind) ?? { ...i, items: [], records: [], zones: [] };
      g.items.push(...i.items); g.records.push(...i.records); g.zones.push(z.code.replace('ISF_', ''));
      byKind.set(i.kind, g);
    }
    const grouped = [...byKind.values()].map((g) => ({ ...g, label: ISSUE_TEXT[g.kind].label(g.items.length + g.records.length),
      zone: g.zones.length === 1 ? `Zone ${g.zones[0]}` : `${g.zones.length} zones (${g.zones.join(', ')})` }));
    return [...health.extra.map((i) => ({ ...i, zone: 'All zones' })), ...grouped]
      .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'high' ? -1 : 1));
  }, [health]);
  const openIssue = (i: Issue) => { if (i.records[0]) openRecord(i.records[0]); else if (i.items[0]) openItem(i.items[0]); };

  const tiles = [
    { label: `Filed within ${TIMELY_BUSINESS_DAYS} business days`, value: time.pct === null ? '-' : `${time.pct}%`, sub: `${time.measured} measured${time.notMeasured ? `, ${time.notMeasured} without a received date` : ''}`, icon: 'ti-clock-check', color: time.pct === null ? C.grey : tone(time.pct), link: 'Timeliness', go: () => document.getElementById('isf-timeliness')?.scrollIntoView({ behavior: 'smooth' }) },
    { label: 'Waiting for review', value: String(waiting), sub: waiting ? 'Records under review' : 'Nothing waiting', icon: 'ti-checkup-list', color: C.amber, link: 'Reviews', go: () => go('reviews') },
    { label: `Expired or expiring in ${EXPIRY_SOON_DAYS} days`, value: String(expiredSoon), sub: `${expiring.length} within ${EXPIRY_WARN_DAYS} days`, icon: 'ti-calendar-exclamation', color: expiring.some((r) => expiryLevel(r, today) === 'expired') ? C.red : C.orange, link: 'Records', go: () => go('records') },
    { label: 'Core placeholders missing', value: String(missing), sub: 'Applicable Core with nothing filed', icon: 'ti-folder-question', color: missing ? C.red : C.green, link: 'ISF Index', go: () => go('index') },
  ];

  return (
    <div data-isf-dash="" style={{ display: 'flex', flexDirection: 'column', gap: '18px', fontFamily: FONT, color: C.text }}>
      <style>{CSS}</style>

      {/* Header */}
      <div style={{ ...rise(0) }}>
        <div style={{ ...eyebrow, color: C.textMuted, display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span style={{ color: C.orange, fontWeight: 600 }}>{study.study_id}</span><span>·</span><span>{site.site_name}</span><span>·</span><span>{data.model?.title ?? 'CDISC ISF Reference Model'}</span>
        </div>
        <h1 style={{ fontSize: '32px', fontWeight: 760, letterSpacing: '-0.035em', margin: '8px 0 0', lineHeight: 1.08 }}>ISF Dashboard</h1>
        <div style={{ fontSize: '15px', color: C.textMuted, marginTop: '6px' }}>{site.site_name} · {study.study_id} · PI: {site.pi_name ?? '-'}</div>
      </div>

      {nextReviewDue && daysUntil(nextReviewDue, today) <= 14 && (
        <Notice kind={daysUntil(nextReviewDue, today) < 0 ? 'error' : 'warn'}>
          The access review (ISF Plan 7.2) {daysUntil(nextReviewDue, today) < 0 ? 'was due' : 'is due'} on {fmtDate(nextReviewDue)}.
          {isManager(me.role) ? ' ' : ' Ask the PI or the ISF owner to record it. '}
          <button type="button" onClick={() => go('settings')} style={{ background: 'none', border: 'none', padding: 0, color: 'inherit', textDecoration: 'underline', cursor: 'pointer', fontFamily: 'inherit', fontSize: 'inherit' }}>Open access review</button>
        </Notice>
      )}

      {/* Score band */}
      <section aria-label="ISF scores" style={{ position: 'relative', overflow: 'hidden', borderRadius: '22px', background: `radial-gradient(60% 140% at 100% 100%, rgba(241,89,15,.30), transparent 60%), linear-gradient(120deg, ${C.navy} 0%, ${C.navyLight} 100%)`, color: '#fff', padding: '28px 30px', boxShadow: '0 26px 54px -26px rgba(24,35,63,.6), 0 8px 18px -10px rgba(24,35,63,.3), inset 0 1px 1px rgba(255,255,255,.35)', ...rise(1) }}>
        <div aria-hidden="true" style={{ position: 'absolute', width: '420px', height: '420px', right: '-120px', top: '-180px', borderRadius: '50%', background: 'radial-gradient(circle, rgba(241,89,15,.26), transparent 65%)', animation: 'isfdrift 14s ease-in-out infinite' }} />
        <div style={{ position: 'relative', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '28px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '22px', flex: '1 1 340px', minWidth: 0 }}>
            <Gauge pct={health.score} size={150} stroke={13} color={C.brand} entered={entered}>
              <div style={{ fontSize: '38px', fontWeight: 600, letterSpacing: '-0.03em', lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>{health.score}</div>
              <div style={{ fontSize: '11px', color: 'rgba(255,255,255,.55)', marginTop: '2px' }}>of 100</div>
            </Gauge>
            <div style={{ minWidth: 0 }}>
              <div style={{ ...eyebrow, color: 'rgba(255,255,255,.6)' }}>ISF health score</div>
              <div style={{ fontSize: '21px', fontWeight: 600, lineHeight: 1.3, marginTop: '8px', letterSpacing: '-0.015em' }}>
                <span style={{ color: GLOW }}>{health.coreDone}</span> of {health.coreApplicable} Core placeholders complete
              </div>
              <div style={{ fontSize: '14px', color: 'rgba(255,255,255,.7)', marginTop: '6px' }}>
                {live.length} record{live.length === 1 ? '' : 's'} · {top.length} open problem type{top.length === 1 ? '' : 's'} · Core complete minus open problems
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '14px', flexWrap: 'wrap' }}>
                <button data-isf-ghost="" type="button" onClick={() => setShowHow(!showHow)} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '13.5px', fontWeight: 600, color: '#fff', background: 'rgba(255,255,255,.10)', border: '1px solid rgba(255,255,255,.5)', borderRadius: '999px', padding: '8px 16px', cursor: 'pointer', fontFamily: FONT }}>
                  How it&apos;s scored <i className="ti ti-info-circle" style={{ fontSize: '13px' }} />
                </button>
                {pill(status(health.score), tone(health.score))}
              </div>
            </div>
          </div>
          <div aria-hidden="true" style={{ width: '1px', alignSelf: 'stretch', background: 'rgba(255,255,255,.12)' }} />
          <div style={{ display: 'flex', gap: '26px', flexWrap: 'wrap' }}>
            {[
              { label: 'Core complete', value: health.completeness as number | null, title: 'Applicable Core placeholders with all expected records filed. Not Applicable and sponsor items excluded.', go: () => go('index') },
              { label: 'Filed on time', value: time.pct, title: `Records filed within ${TIMELY_BUSINESS_DAYS} business days of the received date (ISF Plan 9).`, go: () => document.getElementById('isf-timeliness')?.scrollIntoView({ behavior: 'smooth' }) },
            ].map((g) => (
              <button key={g.label} type="button" data-isf-ghost="" onClick={g.go} title={g.title} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px', width: '150px', background: 'transparent', border: 'none', borderRadius: '16px', padding: '4px', cursor: 'pointer', color: '#fff', fontFamily: FONT }}>
                <Gauge pct={g.value} size={112} stroke={10} color={g.value == null ? '#fff' : tone(g.value)} entered={entered}>
                  <div style={{ fontSize: '26px', fontWeight: 600, letterSpacing: '-0.02em', color: g.value == null ? 'rgba(255,255,255,.35)' : '#fff', fontVariantNumeric: 'tabular-nums' }}>{g.value == null ? '-' : `${g.value}%`}</div>
                </Gauge>
                <div style={{ ...eyebrow, color: 'rgba(255,255,255,.6)' }}>{g.label}</div>
                {g.value == null ? <span style={{ fontSize: '12px', color: 'rgba(255,255,255,.7)', border: '1px dashed rgba(255,255,255,.3)', borderRadius: '999px', padding: '3px 10px' }}>Nothing measured yet</span> : pill(status(g.value), tone(g.value))}
              </button>
            ))}
          </div>
        </div>
      </section>

      {showHow && (
        <Notice kind="info" onClose={() => setShowHow(false)}>
          <b>How the score is worked out.</b> Each zone starts from its Core completeness (Core placeholders that apply to this study with all expected records filed).
          Points come off for each open problem: {Object.entries(PENALTY).map(([k, v]) => `${k.replace('_', ' ')} −${v}`).join(', ')}. The overall score weights zones by their applicable Core placeholders.
          Not Applicable and Provided by Sponsor placeholders don&apos;t count. Timeliness counts business days (Mon to Fri; public holidays are not known) from the received date to filing.
        </Notice>
      )}

      {/* Work tiles */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '14px' }}>
        {tiles.map((t, i) => (
          <button key={t.label} type="button" data-isf-lift="" onClick={t.go} aria-label={`${t.label}: ${t.value}`}
            style={{ ...cardStyle, ...rise(2 + i), position: 'relative', overflow: 'hidden', textAlign: 'left', padding: '18px 18px 16px', cursor: 'pointer', fontFamily: FONT, display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <span aria-hidden="true" style={{ position: 'absolute', left: 0, top: '16px', bottom: '16px', width: '4px', borderRadius: '0 4px 4px 0', background: t.color }} />
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: '8px' }}>
              <span style={{ fontSize: '14px', fontWeight: 600, color: C.textSec }}>{t.label}</span>
              <span style={{ width: '36px', height: '36px', borderRadius: '12px', background: `${t.color}14`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <i className={`ti ${t.icon}`} style={{ fontSize: '16px', color: t.color }} />
              </span>
            </div>
            <div style={{ fontSize: '36px', fontWeight: 760, letterSpacing: '-0.035em', lineHeight: 1, color: t.value === '0' || t.value === '-' ? C.grey : C.text, fontVariantNumeric: 'tabular-nums' }}>{t.value}</div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%', gap: '8px' }}>
              <span style={{ fontSize: '13px', color: C.textMuted }}>{t.sub}</span>
              <span style={{ fontSize: '13px', fontWeight: 700, color: C.orange, display: 'inline-flex', alignItems: 'center', gap: '3px', whiteSpace: 'nowrap' }}>{t.link} <i className="ti ti-arrow-right" style={{ fontSize: '13px' }} /></span>
            </div>
          </button>
        ))}
      </div>

      {/* What needs attention */}
      <section aria-label="What needs attention" style={{ ...cardStyle, padding: '20px 8px 10px', ...rise(6) }}>
        <div style={{ padding: '0 12px 8px' }}>
          <h2 style={h2}>What needs attention</h2>
          <div style={{ fontSize: '13.5px', color: C.textMuted, marginTop: '4px' }}>High and medium problems across the ISF. Select one to open it.</div>
        </div>
        {top.length === 0 ? <div style={{ ...muted, padding: '6px 12px 12px', fontSize: '13.5px' }}>No high or medium problems. Low ones are listed per zone below.</div>
          : top.slice(0, 12).map((i, n) => (
            <button key={n} type="button" data-isf-row="" onClick={() => openIssue(i)}
              style={{ display: 'flex', alignItems: 'center', gap: '12px', width: '100%', textAlign: 'left', border: 'none', borderRadius: '10px', padding: '10px 12px', background: 'transparent', cursor: 'pointer', fontFamily: FONT }}>
              <Badge text={i.severity === 'high' ? 'High' : 'Medium'} color={sevLook[i.severity][0]} bg={sevLook[i.severity][1]} />
              <span style={{ fontSize: '14px', color: C.text, flex: 1 }}>{i.label}</span>
              <span style={{ fontSize: '12.5px', color: C.textMuted }}>{i.zone}</span>
              <i className="ti ti-chevron-right" style={{ fontSize: '14px', color: C.textMuted }} />
            </button>
          ))}
      </section>

      {/* Health by zone */}
      <section aria-label="Health by zone" style={{ ...cardStyle, padding: '20px 8px 14px', ...rise(7) }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 12px 10px' }}>
          <div>
            <h2 style={h2}>Health by zone</h2>
            <div style={{ fontSize: '13.5px', color: C.textMuted, marginTop: '4px' }}>Core filed per zone and its score. Select a zone to see its problems.</div>
          </div>
          <button type="button" onClick={() => go('index')} style={linkBtn}>ISF Index <i className="ti ti-arrow-right" style={{ fontSize: '13px' }} /></button>
        </div>
        {health.zones.map((z, idx) => (
          <Fragment key={z.code}>
            <button type="button" data-isf-row="" onClick={() => setOpenZone(openZone === z.code ? null : z.code)} aria-expanded={openZone === z.code}
              style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1.4fr) minmax(80px,1fr) 70px 44px minmax(120px,auto) 14px', alignItems: 'center', gap: '12px', width: '100%', padding: '10px 12px', border: 'none', background: 'transparent', borderRadius: '10px', cursor: 'pointer', textAlign: 'left', fontFamily: FONT }}>
              <span style={{ fontSize: '14px', fontWeight: 500, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                <span style={{ fontFamily: MONO, fontSize: '12px', color: C.textMuted, marginRight: '8px' }}>{z.code.replace('ISF_', '')}</span>{z.name}
              </span>
              <span style={{ height: '6px', background: TRACK, borderRadius: '6px', overflow: 'hidden' }}>
                <span style={{ display: 'block', height: '100%', width: `${entered ? z.completeness : 0}%`, minWidth: entered && z.completeness > 0 ? '4px' : 0, background: z.coreApplicable ? tone(z.completeness) : C.grey, borderRadius: '6px', transition: `width 1s ${EASE} ${200 + idx * 40}ms` }} />
              </span>
              <span style={{ fontFamily: MONO, fontSize: '12px', color: C.textMuted, textAlign: 'right' }}>{z.coreDone}/{z.coreApplicable}</span>
              <span title="Zone score" style={{ fontSize: '14px', fontWeight: 700, textAlign: 'right', color: tone(z.score), fontVariantNumeric: 'tabular-nums' }}>{z.score}</span>
              <span style={{ display: 'flex', gap: '4px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                {z.issues.length === 0 ? <span style={{ fontSize: '12.5px', color: C.greenDark }}>No problems</span>
                  : (['high', 'medium', 'low'] as const).map((s) => { const n = z.issues.filter((i) => i.severity === s).length; return n ? <Badge key={s} text={`${n} ${s}`} color={sevLook[s][0]} bg={sevLook[s][1]} /> : null; })}
              </span>
              <i className={`ti ${openZone === z.code ? 'ti-chevron-down' : 'ti-chevron-right'}`} style={{ fontSize: '14px', color: C.textMuted }} />
            </button>
            {openZone === z.code && z.issues.map((i) => (
              <div key={`${z.code}-${i.kind}`} style={{ margin: '2px 12px 8px 24px', padding: '10px 12px', background: C.bgSoft, borderRadius: '12px' }}>
                <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                  <Badge text={i.severity} color={sevLook[i.severity][0]} bg={sevLook[i.severity][1]} />
                  <span style={{ color: C.text, fontSize: '13.5px' }}>{i.label}</span>
                  {PENALTY[i.kind] ? <span style={muted}>−{PENALTY[i.kind]} each</span> : null}
                </div>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '8px' }}>
                  {i.items.slice(0, 8).map((it) => <Button key={it.id} small kind="secondary" onClick={() => openItem(it)}>{it.subartifact_code} {it.name}</Button>)}
                  {i.records.slice(0, 8).map((r) => <Button key={r.id} small kind="secondary" onClick={() => openRecord(r)}>{r.title}</Button>)}
                  {i.items.length + i.records.length > 8 && <span style={muted}>and {i.items.length + i.records.length - 8} more</span>}
                </div>
              </div>
            ))}
          </Fragment>
        ))}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '14px', margin: '10px 12px 0', paddingTop: '12px', borderTop: `1px solid ${C.border}` }}>
          {[{ c: C.green, l: '90 or more' }, { c: C.amber, l: '70 to 89' }, { c: C.red, l: 'Below 70' }].map((leg) => (
            <span key={leg.l} style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: C.textMuted }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '2px', background: leg.c }} />{leg.l}
            </span>
          ))}
        </div>
      </section>

      {/* Amendments, expiry, timeliness */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: '14px', alignItems: 'start' }}>
        <section aria-label="Protocol amendments" style={{ ...cardStyle, padding: '20px', ...rise(8) }}>
          <h2 style={h2}>Protocol amendments</h2>
          <div style={{ fontSize: '13px', color: C.textMuted, margin: '4px 0 10px' }}>For each amendment filed under ISF_02.04.02, the records that usually follow it. A step counts when a record is filed there on or after the amendment.</div>
          {amendments.length === 0 ? <div style={{ ...muted, fontSize: '13.5px' }}>No protocol amendment filed yet.</div> : amendments.map((a) => (
            <div key={a.amendment.id} style={{ borderTop: `1px solid ${C.divider}`, paddingTop: '10px', marginTop: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <button type="button" onClick={() => openRecord(a.amendment)} style={{ border: 'none', background: 'none', padding: 0, cursor: 'pointer', fontSize: '14px', fontWeight: 600, color: C.text, fontFamily: 'inherit', textAlign: 'left' }}>
                  {a.amendment.title}
                </button>
                <span style={muted}>{fmtDate(a.amendment.received_date ?? a.amendment.created_at)}</span>
                <span style={{ marginLeft: 'auto' }}>{a.open === 0 ? <Badge text="Complete" color={C.greenDark} bg={C.greenLight} /> : <Badge text={`${a.open} open`} color={C.amberDark} bg={C.amberLight} />}</span>
              </div>
              {a.steps.map(({ step, done }) => (
                <div key={step.key} style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', fontSize: '13px', padding: '4px 0' }}>
                  <i className={`ti ${done ? 'ti-circle-check' : 'ti-circle'}`} style={{ color: done ? C.green : step.optional ? C.grey : C.amber, fontSize: '16px' }} />
                  <div style={{ flex: 1 }}>
                    <div style={{ color: C.text }}>{step.label}{step.optional ? ' (optional)' : ''}</div>
                    <div style={muted}>{done ? `Filed: ${done.title}` : step.hint}</div>
                  </div>
                </div>
              ))}
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center', fontSize: '13px', padding: '4px 0' }}>
                <i className={`ti ${a.reassessed ? 'ti-circle-check' : 'ti-circle'}`} style={{ color: a.reassessed ? C.green : C.amber, fontSize: '16px' }} />
                <span style={{ flex: 1, color: C.text }}>Not Applicable items reassessed (ISF Plan 8.1)</span>
                {!a.reassessed && isManager(me.role) && <Button small kind="secondary" onClick={() => setReassessFor(a.amendment)}>Start reassessment</Button>}
              </div>
            </div>
          ))}
        </section>

        <section aria-label="Expiring records" style={{ ...cardStyle, padding: '20px', ...rise(9) }}>
          <h2 style={h2}>Expiring records</h2>
          <div style={{ fontSize: '13px', color: C.textMuted, margin: '4px 0 10px' }}>Licences, certificates, approvals and calibrations with an expiry date, within {EXPIRY_WARN_DAYS} days or already expired.</div>
          {expiring.length === 0 ? <div style={{ ...muted, fontSize: '13.5px' }}>Nothing expiring.</div> : expiring.slice(0, 15).map((r) => (
            <button key={r.id} type="button" data-isf-row="" onClick={() => openRecord(r)}
              style={{ display: 'flex', gap: '8px', alignItems: 'center', width: '100%', textAlign: 'left', border: 'none', borderTop: `1px solid ${C.divider}`, padding: '9px 4px', background: 'transparent', cursor: 'pointer', fontFamily: 'inherit' }}>
              <span style={{ fontSize: '13.5px', flex: 1, color: C.text }}>{r.title}{r.record_label ? ` · ${r.record_label}` : ''}</span>
              {expiryBadge(r, today)}
            </button>
          ))}
        </section>

        <section id="isf-timeliness" aria-label="Timeliness by person" style={{ ...cardStyle, padding: '20px', ...rise(10) }}>
          <h2 style={h2}>Timeliness by person</h2>
          <div style={{ fontSize: '13px', color: C.textMuted, margin: '4px 0 10px' }}>Records filed within {TIMELY_BUSINESS_DAYS} business days of the received date (ISF Plan 9). Records without a received date can&apos;t be measured.</div>
          {time.byPerson.length === 0 ? <div style={{ ...muted, fontSize: '13.5px' }}>No records yet.</div> : (
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead><tr>{['Person', 'On time', 'Late', 'Not measured'].map((h) => <th key={h} style={{ ...th, padding: '8px 6px' }}>{h}</th>)}</tr></thead>
              <tbody>{time.byPerson.map(({ who, t }) => (
                <tr key={who}>
                  <td style={{ ...td, padding: '8px 6px' }}>{who}</td>
                  <td style={{ ...td, padding: '8px 6px' }}>{t.pct === null ? '-' : `${t.pct}%`} ({t.onTime}/{t.measured})</td>
                  <td style={{ ...td, padding: '8px 6px', color: t.late ? C.redDark : C.textMuted }}>{t.late}</td>
                  <td style={{ ...td, padding: '8px 6px' }}>{t.notMeasured}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
          {time.lateRecords.length > 0 && <div style={{ ...muted, marginTop: '8px' }}>Latest late: {time.lateRecords.slice(0, 3).map((l) => `${l.record.title} (${l.days} business days)`).join('; ')}</div>}
          <div style={{ ...muted, marginTop: '8px' }}>Reviews waiting more than {REVIEW_OVERDUE_DAYS} days are counted as problems in the zone health.</div>
        </section>
      </div>

      {reassessFor && (
        <ReassessDialog amendment={reassessFor} onClose={() => setReassessFor(null)} onSave={async (reason) => { await startReassessment(reason); setReassessFor(null); }} />
      )}
    </div>
  );
}

function ReassessDialog({ amendment, onClose, onSave }: { amendment: IsfRecord; onClose: () => void; onSave: (reason: string) => Promise<void> }) {
  const [text, setText] = useState(`Protocol amendment filed: ${amendment.title}`);
  return (
    <Dialog title="Reassess Not Applicable items" onClose={onClose} saveLabel="Start reassessment" canSave={text.trim().length >= 3} onSave={() => onSave(text.trim())}
      next="Every Not Applicable placeholder is flagged 'Reassess'. The PI or ISF owner confirms each one or makes it Applicable from Reviews.">
      <Field label="Milestone *">{textarea(text, setText, '', 2)}</Field>
    </Dialog>
  );
}
