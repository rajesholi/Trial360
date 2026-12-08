'use client';
// Part 65a (docs/part65-plan.md): one participant's own page in the Site360 study workspace,
// /site360/studies/<study>/participants/<participant>. Status change and the Participant360 invite reuse their cells;
// the diary tools (follow-up, site entry, corrections, PI review, AI brief) stay on Diary follow-up, opened for this
// participant, so each action has one home. Reads only; every write goes through the existing APIs.
import { useCallback, useEffect, useMemo, useState, type ComponentProps } from 'react';
import { supabase } from '../../lib/supabase';
import { apiFetch, ApiClientError } from '../../lib/api/client';
import { site360PageHref } from '../../lib/site360Study';
import { ParticipantStatusCell, WITHDRAWAL_LABEL, statusKey, statusLabel } from './ParticipantStatus';
import { ConsentTab, consentState, type ConsentData } from './Consent';
import EditParticipantDialog from './EditParticipant';
import { P360InviteCell } from './P360Invite';
import { RecordDialog } from './Supplies';

const FONT = "'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif";
const MONO = "'IBM Plex Mono',ui-monospace,monospace";
const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', muted: '#8A91A8',
  brand: '#F1590F', orange: '#C9470A', peach: '#FDF3EC',
  bgCard: '#FFFFFF', bgSoft: '#F7F7FA', border: '#E3E6EE', borderStrong: '#CBD0DB', divider: '#EEF0F5',
  green: '#1F7A4A', greenLight: '#E3F4EA', red: '#B4232C', redLight: '#FDECEC',
  amber: '#93590A', amberLight: '#FFF4E0', blue: '#2349A8', blueLight: '#EAF0FD',
};
const SHADOW = '0 18px 36px -26px rgba(31,43,77,.42), 0 4px 10px -6px rgba(31,43,77,.10)';
const BTN = 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)';
const card = (extra: React.CSSProperties = {}): React.CSSProperties => ({ background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: '20px', boxShadow: SHADOW, ...extra });
const primaryBtn: React.CSSProperties = { fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '9px 18px', background: BTN, color: '#fff', border: 'none', borderRadius: '999px', cursor: 'pointer', boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)', whiteSpace: 'nowrap', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '6px' };
const secondaryBtn: React.CSSProperties = { fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '8px 14px', background: C.bgCard, color: C.ink, border: '1px solid #DDE0E8', borderRadius: '999px', cursor: 'pointer', whiteSpace: 'nowrap', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: '6px' };
const th: React.CSSProperties = { textAlign: 'left', padding: '11px 14px', fontSize: '11px', fontWeight: 700, color: C.inkFaint, textTransform: 'uppercase', letterSpacing: '.05em', whiteSpace: 'nowrap', background: C.bgSoft };
const td: React.CSSProperties = { padding: '12px 14px', fontSize: '13.5px', color: C.inkSoft, borderTop: `1px solid ${C.divider}`, verticalAlign: 'top' };

type Participant = ComponentProps<typeof ParticipantStatusCell>['participant'] & ComponentProps<typeof P360InviteCell>['participant'] & {
  participant_code: string | null; full_name: string | null; email: string | null; phone?: string | null;
  language_preference?: string | null; enrolled_at?: string | null; withdrawn_at?: string | null; created_at?: string | null;
  withdrawal_type?: string | null; withdrawal_type_at?: string | null;
};
type Account = ComponentProps<typeof P360InviteCell>['account'];
type Ae = { id: string; participant_id: string | null; ae_number: string | null; description: string; onset_date: string | null; severity: string | null; relatedness: string | null; is_serious: boolean | null; status: string | null; report_date: string | null };
type Deviation = { id: string; participant_id: string | null; deviation_number: string | null; description: string; deviation_date: string | null; category: string | null; severity: string | null; status: string | null };
type Win = { id: string; questionnaire: string; window_start: string; window_end: string; status: string;
  response: { received_at: string; offline: boolean; entry_source?: string } | null;
  followup: { reason: string; contact_method: string; created_at: string; by: string | null } | null };
type Timeline = { streak: number; windows: Win[]; reviews: { note: string; created_at: string; by: string | null }[] };
type Alert = { id: string; level: string; label: string; created_at: string; acknowledged_at: string | null; closed_at: string | null; outcome: string | null };
type Item = { id: string; item_name: string; lot_number: string | null; expiry_date: string | null; storage_condition: string | null; unit: string; quantity_on_site: number; status: string; retired_at: string | null; retired_reason: string | null };
type Txn = { id: string; item_id: string; txn_type: string; quantity: number; event_date: string; notes: string | null; reason: string | null; recorded_by_email: string | null; recorded_at: string };
type Event = { id: string; at: string; source: 'Site360' | 'Participant360'; action: string; who: string | null; detail: string };

type Tab = 'consent' | 'diary' | 'safety' | 'ip' | 'history';
const TABS: { key: Tab; label: string; icon: string }[] = [
  { key: 'consent', label: 'Consent', icon: 'ti-file-certificate' },
  { key: 'diary', label: 'Diary & questionnaires', icon: 'ti-notebook' },
  { key: 'safety', label: 'Safety', icon: 'ti-shield-exclamation' },
  { key: 'ip', label: 'IP', icon: 'ti-pill' },
  { key: 'history', label: 'History', icon: 'ti-history' },
];

const day = (d: string | null | undefined) => (d ? new Date(d.length === 10 ? `${d}T00:00:00` : d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '-');
const when = (d: string | null | undefined) => (d ? new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '-');
const pill = (text: string, color: string, bg: string) => <span style={{ fontSize: '11.5px', fontWeight: 700, padding: '3px 10px', borderRadius: '999px', color, background: bg, whiteSpace: 'nowrap' }}>{text}</span>;
const errText = (e: unknown) => (e instanceof ApiClientError ? e.message : e instanceof Error ? e.message : 'Something went wrong.');
// Part 62c: voided events (entered in error) don't count.
const isOpenAe = (a: Ae) => !['closed', 'resolved', 'voided'].includes((a.status ?? '').toLowerCase());

function statusTone(s: string | null | undefined): [string, string] {
  const k = statusKey(s);
  if (['enrolled', 'active', 'randomized', 'completed'].includes(k)) return [C.green, C.greenLight];
  if (['withdrawn', 'screen_failed', 'lost_to_follow_up'].includes(k)) return [C.red, C.redLight];
  if (k === 'follow_up') return [C.amber, C.amberLight];
  return [C.blue, C.blueLight];
}

function windowTone(w: Win): [string, string, string] {
  const now = Date.now();
  if (w.status === 'completed') return w.response?.entry_source === 'site' ? ['Entered by site', C.blue, C.blueLight] : [w.response?.offline ? 'Done offline' : 'Done', C.green, C.greenLight];
  if (w.status === 'missing') return ['Missed', C.red, C.redLight];
  if (w.status === 'cancelled') return ['Cancelled', C.inkFaint, C.bgSoft];
  if (new Date(w.window_start).getTime() <= now && new Date(w.window_end).getTime() > now) return ['Open now', C.blue, C.blueLight];
  if (new Date(w.window_end).getTime() <= now) return ['Closing', C.amber, C.amberLight];
  return ['Upcoming', C.inkFaint, C.bgSoft];
}

/** A Participant360 audit detail ({ from, to, reason, ... }) as one readable line. */
function detailText(d: unknown): string {
  if (!d || typeof d !== 'object') return '';
  const o = d as Record<string, unknown>;
  const parts: string[] = [];
  if (o.from !== undefined || o.to !== undefined) parts.push(`${statusLabel(String(o.from ?? ''))} to ${statusLabel(String(o.to ?? ''))}`);
  // Part 65d: details changed, { changes: { name: { from, to }, ... } }.
  if (o.changes && typeof o.changes === 'object') {
    for (const [k, c] of Object.entries(o.changes as Record<string, { from?: unknown; to?: unknown }>)) parts.push(`${k[0].toUpperCase()}${k.slice(1)}: ${String(c?.from ?? '-') || '-'} to ${String(c?.to ?? '-') || '-'}`);
  }
  // Part 65b: consent entries.
  for (const k of ['form', 'version', 'signed_on', 'withdrawal']) if (o[k] !== undefined && o[k] !== null && o[k] !== '') parts.push(`${k === 'signed_on' ? 'Signed' : `${k[0].toUpperCase()}${k.slice(1)}`}: ${String(o[k])}`);
  for (const k of ['reason', 'note', 'outcome', 'language', 'level', 'windows']) if (o[k] !== undefined && o[k] !== null && o[k] !== '') parts.push(`${k[0].toUpperCase()}${k.slice(1)}: ${String(o[k])}`);
  return parts.join(' · ');
}

export default function ParticipantDetail({ participant, account, studyUuid, studyCode, siteName, aes, deviations, canRecordIp, consentData, canRecordConsent, onBack, onChanged, onReportAe, visitsCard }: {
  participant: Participant | null; account: Account; studyUuid: string; studyCode: string; siteName: string;
  aes: Ae[]; deviations: Deviation[]; canRecordIp: boolean; consentData: ConsentData | null; canRecordConsent: boolean;
  onBack: () => void; onChanged: () => void; onReportAe: (participantId: string) => void;
  /** Part 69c: the participant's next visits (Visits.tsx), shown under the header. */
  visitsCard?: React.ReactNode;
}) {
  const [tab, setTab] = useState<Tab>('diary');
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [timelineErr, setTimelineErr] = useState('');
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [txns, setTxns] = useState<Txn[] | null>(null);
  const [events, setEvents] = useState<Event[] | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [record, setRecord] = useState<Item | null>(null);
  const [notice, setNotice] = useState('');
  const [editing, setEditing] = useState(false);
  const pid = participant?.id ?? '';

  const load = useCallback(async () => {
    if (!pid) return;
    setLoadErr('');
    void apiFetch<Timeline>(`/p360/followups/participants/${pid}`).then((t) => { setTimeline(t); setTimelineErr(''); }).catch((e) => setTimelineErr(errText(e)));
    const [al, it, tx, pa, sa] = await Promise.all([
      supabase.from('p360_alerts').select('id, level, label, created_at, acknowledged_at, closed_at, outcome').eq('participant_id', pid).order('created_at', { ascending: false }),
      supabase.from('ip_inventory').select('id, item_name, lot_number, expiry_date, storage_condition, unit, quantity_on_site, status, retired_at, retired_reason').eq('study_id', studyUuid).order('created_at'),
      supabase.from('ip_transactions').select('id, item_id, txn_type, quantity, event_date, notes, reason, recorded_by_email, recorded_at').eq('study_id', studyUuid).eq('participant_id', pid).order('recorded_at', { ascending: false }),
      supabase.from('p360_audit_trail').select('id, action, actor_email, actor_type, detail, created_at').eq('participant_id', pid).order('created_at', { ascending: false }).limit(300),
      supabase.from('site360_audit_trail').select('id, action, actor_email, new_value, reason, created_at').eq('entity_id', pid).order('created_at', { ascending: false }).limit(300),
    ]);
    const failed = [al, it, tx, pa, sa].find((r) => r.error);
    if (failed?.error) { setLoadErr(failed.error.message); return; }
    setAlerts((al.data ?? []) as Alert[]); setItems((it.data ?? []) as Item[]); setTxns((tx.data ?? []) as Txn[]);
    setEvents([
      ...(pa.data ?? []).map((r) => ({ id: r.id, at: r.created_at, source: 'Participant360' as const, action: r.action,
        who: r.actor_email ?? (r.actor_type === 'system' ? 'System' : r.actor_type === 'participant' ? 'Participant' : null), detail: detailText(r.detail) })),
      ...(sa.data ?? []).map((r) => ({ id: r.id, at: r.created_at, source: 'Site360' as const, action: r.action, who: r.actor_email,
        detail: [r.new_value, r.reason && `Reason: ${r.reason}`].filter(Boolean).join(' · ') })),
    ].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)));
  }, [pid, studyUuid]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const myAes = useMemo(() => aes.filter((a) => a.participant_id === pid && a.status !== 'Voided'), [aes, pid]);
  const myDevs = useMemo(() => deviations.filter((d) => d.participant_id === pid), [deviations, pid]);
  const itemOf = useMemo(() => Object.fromEntries(items.map((i) => [i.id, i])), [items]);

  if (!participant) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontFamily: FONT }}>
        <button onClick={onBack} style={{ ...secondaryBtn, alignSelf: 'flex-start' }}><i className="ti ti-chevron-left" style={{ fontSize: '14px' }} />Participants</button>
        <div style={card({ padding: '28px', textAlign: 'center', color: C.inkFaint, fontSize: '14px' })}>This participant does not exist in {studyCode} at this site, or you do not have access to them.</div>
      </div>
    );
  }

  const [sc, sbg] = statusTone(participant.status);
  const now = Date.now();
  const wins = timeline?.windows ?? [];
  const next = wins.filter((w) => w.status !== 'completed' && w.status !== 'missing' && w.status !== 'cancelled' && new Date(w.window_end).getTime() > now)
    .sort((a, b) => Date.parse(a.window_start) - Date.parse(b.window_start))[0];
  const lastEntry = wins.map((w) => w.response?.received_at).filter(Boolean).sort().pop();
  const missed = wins.filter((w) => w.status === 'missing').length;
  const openAlerts = (alerts ?? []).filter((a) => !a.closed_at).length;
  const followUpHref = `${site360PageHref('/site360/participant360/follow-up', studyUuid)}&participant=${encodeURIComponent(pid)}`;
  const reload = () => { onChanged(); void load(); };

  const consent = consentState(pid, consentData);
  const facts: { label: string; value: string; sub?: string; tone?: string; go?: Tab }[] = [
    { label: 'Consent', value: consent.label, sub: consent.sub, tone: consent.color === C.green ? undefined : consent.color, go: 'consent' },
    { label: 'Next diary window', value: next ? day(next.window_start) : '-', sub: next ? next.questionnaire : timeline ? 'Nothing scheduled' : 'Loading...', go: 'diary' },
    { label: 'Last diary entry', value: lastEntry ? day(lastEntry) : '-', sub: lastEntry ? new Date(lastEntry).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : 'None yet', go: 'diary' },
    { label: 'Missed entries', value: String(missed), sub: timeline?.streak ? `${timeline.streak} in a row` : 'in total', tone: missed ? C.red : undefined, go: 'diary' },
    { label: 'Open safety alerts', value: alerts ? String(openAlerts) : '-', tone: openAlerts ? C.red : undefined, go: 'safety' },
    { label: 'Open AEs', value: String(myAes.filter(isOpenAe).length), sub: myAes.some((a) => a.is_serious) ? 'includes an SAE' : undefined, tone: myAes.some((a) => isOpenAe(a) && a.is_serious) ? C.red : undefined, go: 'safety' },
  ];

  const table = (cols: string[], body: React.ReactNode, empty: string, rows: number) => (
    <div style={card({ padding: 0, overflow: 'hidden', overflowX: 'auto' })}>
      <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '640px' }}>
        <thead><tr>{cols.map((c) => <th key={c} style={th}>{c}</th>)}</tr></thead>
        <tbody>{rows === 0 ? <tr><td colSpan={cols.length} style={{ ...td, textAlign: 'center', color: C.inkFaint, padding: '28px 14px' }}>{empty}</td></tr> : body}</tbody>
      </table>
    </div>
  );
  const section = (title: string, right?: React.ReactNode) => (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', marginTop: '6px' }}>
      <div style={{ fontSize: '16px', fontWeight: 700, color: C.ink, letterSpacing: '-0.01em' }}>{title}</div>{right}
    </div>
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontFamily: FONT, color: C.ink }}>
      <button onClick={onBack} style={{ ...secondaryBtn, alignSelf: 'flex-start', padding: '6px 13px', fontSize: '12.5px' }}><i className="ti ti-chevron-left" style={{ fontSize: '14px' }} />Participants</button>

      {/* Header: who, status, Participant360 account */}
      <div style={card({ padding: '22px 24px' })}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px', flexWrap: 'wrap' }}>
              <h1 style={{ margin: 0, fontSize: '26px', fontWeight: 740, letterSpacing: '-0.03em', fontFamily: MONO, color: C.orange }}>{participant.participant_code || 'No code'}</h1>
              <span style={{ fontSize: '19px', fontWeight: 650, color: C.ink }}>{participant.full_name || '-'}</span>
            </div>
            <div style={{ fontSize: '13.5px', color: C.inkFaint, marginTop: '4px', display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>{studyCode} · {siteName}
              {canRecordConsent && <button onClick={() => setEditing(true)} style={{ ...secondaryBtn, padding: '4px 11px', fontSize: '12px' }}><i className="ti ti-pencil" style={{ fontSize: '13px' }} />Edit details</button>}
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'flex-end' }}>
            <ParticipantStatusCell participant={participant} badge={pill(statusLabel(participant.status), sc, sbg)} onChange={reload} />
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: C.inkFaint }}>Participant360 <P360InviteCell participant={participant} account={account} onChange={reload} /></div>
          </div>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: '12px 20px', marginTop: '18px', paddingTop: '16px', borderTop: `1px solid ${C.divider}` }}>
          {[['Email', participant.email || '-'], ['Phone', participant.phone || '-'], ['Language', participant.language_preference === 'es' ? 'Spanish' : 'English'],
            ['Added', day(participant.created_at)], ['Enrolled', day(participant.enrolled_at)], ...(participant.withdrawn_at ? [['Withdrawn', day(participant.withdrawn_at)]] : []),
            ...(participant.withdrawal_type && participant.withdrawal_type in WITHDRAWAL_LABEL ? [['Withdrawal', `${WITHDRAWAL_LABEL[participant.withdrawal_type as keyof typeof WITHDRAWAL_LABEL]} (${day(participant.withdrawal_type_at)})`]] : [])].map(([k, v]) => (
            <div key={k} style={{ minWidth: 0 }}>
              <div style={{ fontSize: '11px', fontWeight: 700, color: C.inkFaint, textTransform: 'uppercase', letterSpacing: '.05em' }}>{k}</div>
              <div style={{ fontSize: '14px', color: C.ink, marginTop: '3px', overflowWrap: 'anywhere' }}>{v}</div>
            </div>
          ))}
        </div>
      </div>

      {visitsCard}

      {/* Key facts: each opens the tab it comes from */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', gap: '10px' }}>
        {facts.map((f) => (
          <button key={f.label} onClick={() => f.go && setTab(f.go)} style={{ ...card({ padding: '14px 16px' }), textAlign: 'left', cursor: 'pointer', fontFamily: FONT, display: 'flex', flexDirection: 'column', justifyContent: 'flex-start', alignItems: 'stretch' }}>
            <div style={{ fontSize: '12.5px', color: C.inkFaint }}>{f.label}</div>
            <div style={{ fontSize: '22px', fontWeight: 740, color: f.tone ?? C.ink, letterSpacing: '-0.02em', marginTop: '2px' }}>{f.value}</div>
            {f.sub && <div style={{ fontSize: '12px', color: C.muted, marginTop: '1px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{f.sub}</div>}
          </button>
        ))}
      </div>

      {loadErr && <div role="alert" style={{ ...card({ padding: '12px 16px' }), color: C.red, fontSize: '13.5px' }}>Some details could not be loaded: {loadErr}</div>}
      {notice && <div role="status" style={{ display: 'flex', gap: '10px', alignItems: 'center', fontSize: '13.5px', borderRadius: '12px', padding: '10px 14px', background: C.greenLight, color: C.green }}>
        <span style={{ flex: 1 }}>{notice}</span>
        <button onClick={() => setNotice('')} aria-label="Dismiss" style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '16px', color: 'inherit' }}>×</button>
      </div>}

      {/* Tabs */}
      <div role="tablist" aria-label="Participant sections" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', borderBottom: `1px solid ${C.border}`, paddingBottom: '8px' }}>
        {TABS.map((t) => {
          const on = tab === t.key;
          return (
            <button key={t.key} role="tab" aria-selected={on} onClick={() => setTab(t.key)} style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', fontSize: '13.5px', fontWeight: on ? 700 : 600, fontFamily: FONT, padding: '8px 14px', borderRadius: '999px', cursor: 'pointer',
              background: on ? C.peach : 'transparent', color: on ? C.orange : C.inkSoft, border: on ? '1.5px solid rgba(241,89,15,.35)' : '1.5px solid transparent' }}>
              <i className={`ti ${t.icon}`} style={{ fontSize: '16px', color: on ? C.brand : C.muted }} />{t.label}
            </button>
          );
        })}
      </div>

      {tab === 'consent' && <ConsentTab participant={participant} studyId={studyUuid} data={consentData} canRecord={canRecordConsent} onChanged={onChanged} />}

      {tab === 'diary' && (
        <div role="tabpanel" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {section('Diary windows', <a href={followUpHref} style={primaryBtn}><i className="ti ti-phone-call" style={{ fontSize: '14px' }} />Open diary tools</a>)}
          <div style={{ fontSize: '13px', color: C.inkFaint }}>Record a follow-up, enter answers given on paper or by phone, request a correction, record a PI review or get the AI brief in Diaries, which opens on this participant.</div>
          {timelineErr ? <div role="alert" style={{ ...card({ padding: '14px 16px' }), color: C.red, fontSize: '13.5px' }}>Could not load the diary: {timelineErr}</div>
            : !timeline ? <div style={card({ padding: '24px', textAlign: 'center', color: C.inkFaint, fontSize: '14px' })}>Loading diary...</div>
            : table(['Window', 'Questionnaire', 'State', 'Answered', 'Follow-up'], [...wins].sort((a, b) => Date.parse(b.window_start) - Date.parse(a.window_start)).map((w) => {
              const [label, c, bg] = windowTone(w);
              return (
                <tr key={w.id}>
                  <td style={td}>{day(w.window_start)}<div style={{ fontSize: '12px', color: C.muted }}>to {when(w.window_end)}</div></td>
                  <td style={{ ...td, color: C.ink, fontWeight: 600 }}>{w.questionnaire}</td>
                  <td style={td}>{pill(label, c, bg)}</td>
                  <td style={td}>{w.response ? when(w.response.received_at) : '-'}</td>
                  <td style={td}>{w.followup ? <>{w.followup.reason}<div style={{ fontSize: '12px', color: C.muted }}>{w.followup.contact_method} · {day(w.followup.created_at)}</div></> : '-'}</td>
                </tr>
              );
            }), statusKey(participant.status) === 'screening' ? 'Diary windows are created when the participant is Enrolled.' : 'No diary windows for this participant yet.', wins.length)}
          {timeline && timeline.reviews.length > 0 && <>
            {section('PI reviews')}
            {table(['Date', 'By', 'Note'], timeline.reviews.map((r, i) => (
              <tr key={i}><td style={td}>{when(r.created_at)}</td><td style={td}>{r.by || '-'}</td><td style={{ ...td, color: C.ink }}>{r.note}</td></tr>
            )), '', timeline.reviews.length)}
          </>}
        </div>
      )}

      {tab === 'safety' && (
        <div role="tabpanel" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {section('Adverse events', <button onClick={() => onReportAe(pid)} style={primaryBtn}><i className="ti ti-plus" style={{ fontSize: '14px' }} />Report AE</button>)}
          {table(['AE #', 'Description', 'Onset', 'Severity', 'Serious', 'Relatedness', 'Status'], myAes.map((a) => (
            <tr key={a.id}>
              <td style={{ ...td, fontFamily: MONO, color: C.orange, whiteSpace: 'nowrap' }}>{a.ae_number || '-'}</td>
              <td style={{ ...td, color: C.ink }}>{a.description}</td>
              <td style={td}>{day(a.onset_date)}</td>
              <td style={td}>{a.severity || '-'}</td>
              <td style={td}>{a.is_serious ? pill('SAE', C.red, C.redLight) : pill('AE', C.blue, C.blueLight)}</td>
              <td style={td}>{a.relatedness || '-'}</td>
              <td style={td}>{pill(a.status || 'Open', isOpenAe(a) ? C.amber : C.green, isOpenAe(a) ? C.amberLight : C.greenLight)}</td>
            </tr>
          )), 'No adverse events reported for this participant.', myAes.length)}

          {section('Participant360 safety alerts', <a href={site360PageHref('/site360/participant360/alerts', studyUuid)} style={secondaryBtn}>Open Safety alerts</a>)}
          {alerts === null ? <div style={card({ padding: '20px', textAlign: 'center', color: C.inkFaint, fontSize: '14px' })}>Loading alerts...</div>
            : table(['Raised', 'Alert', 'Level', 'State'], alerts.map((a) => (
              <tr key={a.id}>
                <td style={td}>{when(a.created_at)}</td>
                <td style={{ ...td, color: C.ink, fontWeight: 600 }}>{a.label}</td>
                <td style={td}>{a.level}</td>
                <td style={td}>{a.closed_at ? pill(`Closed${a.outcome ? `: ${a.outcome}` : ''}`, C.green, C.greenLight) : a.acknowledged_at ? pill('Acknowledged', C.amber, C.amberLight) : pill('Open', C.red, C.redLight)}</td>
              </tr>
            )), 'No safety alerts from this participant\'s answers.', alerts.length)}

          {section('Protocol deviations')}
          {table(['Number', 'Description', 'Date', 'Category', 'Status'], myDevs.map((d) => (
            <tr key={d.id}>
              <td style={{ ...td, fontFamily: MONO, whiteSpace: 'nowrap' }}>{d.deviation_number || '-'}</td>
              <td style={{ ...td, color: C.ink }}>{d.description}</td>
              <td style={td}>{day(d.deviation_date)}</td>
              <td style={td}>{d.category || '-'}</td>
              <td style={td}>{d.status || '-'}</td>
            </tr>
          )), 'No protocol deviations for this participant.', myDevs.length)}
        </div>
      )}

      {tab === 'ip' && (
        <div role="tabpanel" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {section('Given and returned')}
          {txns === null ? <div style={card({ padding: '20px', textAlign: 'center', color: C.inkFaint, fontSize: '14px' })}>Loading...</div>
            : table(['Date', 'What happened', 'Product', 'Lot', 'Quantity', 'Notes or reason', 'Recorded by'], txns.map((t) => {
              const i = itemOf[t.item_id];
              return (
                <tr key={t.id}>
                  <td style={td}>{day(t.event_date)}</td>
                  <td style={{ ...td, color: C.ink, fontWeight: 600 }}>{t.txn_type}</td>
                  <td style={td}>{i?.item_name ?? '-'}</td>
                  <td style={{ ...td, fontFamily: MONO, fontSize: '12.5px' }}>{i?.lot_number || '-'}</td>
                  <td style={{ ...td, fontVariantNumeric: 'tabular-nums' }}>{Math.abs(Number(t.quantity))} {i?.unit ?? ''}</td>
                  <td style={td}>{[t.notes, t.reason && `Reason: ${t.reason}`].filter(Boolean).join(' · ') || '-'}</td>
                  <td style={td}>{(t.recorded_by_email || '').split('@')[0] || '-'}<div style={{ fontSize: '12px', color: C.muted }}>{when(t.recorded_at)}</div></td>
                </tr>
              );
            }), 'Nothing given to or returned by this participant yet.', txns.length)}
          {canRecordIp && <>
            {section('Record for this participant')}
            {items.filter((i) => !i.retired_at).length === 0
              ? <div style={card({ padding: '20px', textAlign: 'center', color: C.inkFaint, fontSize: '14px' })}>No supply items yet. Add them in IP & Supplies.</div>
              : <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {items.filter((i) => !i.retired_at).map((i) => (
                  <button key={i.id} onClick={() => setRecord(i)} style={secondaryBtn}>
                    <i className="ti ti-pill" style={{ fontSize: '14px', color: C.brand }} />{i.item_name}{i.lot_number ? ` · lot ${i.lot_number}` : ''} <span style={{ color: C.muted, fontWeight: 500 }}>({Number(i.quantity_on_site)} {i.unit} on hand)</span>
                  </button>
                ))}
              </div>}
          </>}
          {!canRecordIp && <div style={{ fontSize: '13px', color: C.inkFaint }}>Your role can view this but not record dispensing or returns.</div>}
        </div>
      )}

      {tab === 'history' && (
        <div role="tabpanel" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <div style={{ fontSize: '13px', color: C.inkFaint }}>Read only. Every change to this participant in Site360 and Participant360, with who, when and why. Times are the server&apos;s. Participant360 entries are chained with SHA-256 so a change would show.</div>
          {events === null ? <div style={card({ padding: '20px', textAlign: 'center', color: C.inkFaint, fontSize: '14px' })}>Loading history...</div>
            : table(['When', 'Source', 'What happened', 'By', 'Details'], events.map((e) => (
              <tr key={`${e.source}-${e.id}`}>
                <td style={{ ...td, whiteSpace: 'nowrap' }}>{when(e.at)}</td>
                <td style={td}>{pill(e.source, e.source === 'Site360' ? C.orange : C.blue, e.source === 'Site360' ? C.peach : C.blueLight)}</td>
                <td style={{ ...td, color: C.ink, fontWeight: 600 }}>{e.action}</td>
                <td style={td}>{e.who || '-'}</td>
                <td style={td}>{e.detail || '-'}</td>
              </tr>
            )), 'No recorded changes yet.', events.length)}
        </div>
      )}

      {editing && <EditParticipantDialog participant={participant} emailLocked={!!account && (account.status === 'active' || account.status === 'disabled')}
        onClose={() => setEditing(false)} onDone={() => { setEditing(false); setNotice('Details saved. The change and your reason are in the History tab.'); onChanged(); void load(); }} />}
      {record && <RecordDialog item={record} participants={[participant]} lockParticipant={participant}
        onClose={() => setRecord(null)} onDone={(t) => { const n = `${t} recorded for ${participant.participant_code || 'this participant'}.`; setRecord(null); void load(); onChanged(); setNotice(n); }} />}
    </div>
  );
}
