'use client';
// Site360 > Participant360 > Reports (Part 53, docs/part53-plan.md). KPIs counted on the server, the study export
// (CSV, participant codes only) and each participant's certified copy (ZIP with checksums). Every download is audited
// and its SHA-256 is shown here, so the file can be checked later. Part 53b: a certified copy can be filed into the
// study's ISF at the participant's site (docs/part53b-plan.md).
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../../../lib/supabase';
import { apiFetch, ApiClientError, authHeaders } from '../../../../lib/api/client';
import { SITE360_NO_STUDY_ACCESS, pickSite360Study, site360BackHref } from '../../../../lib/site360Study';
import { Button, C, FONT, Field, Modal, NextStep, Notice, P360Layout, card, inputStyle } from '../_ui';

type Study = { id: string; study_id: string; protocol: string | null };
type Kpis = {
  weeks: { week: string; closed: number; completed: number }[];
  followup: { on_time: number; late: number; waiting: number };
  alerts: { median_minutes_to_acknowledge: number | null; acknowledged: number; open_unacknowledged: number };
  no_sync: number;
  corrections: { median_hours_to_decide: number | null; decided: number; waiting: number };
  reminders: { sent: number; failed: number; skipped: number };
};
type ExportRow = { created_at: string; action: string; participant_code: string | null; actor_email: string | null; sha256: string | null; row_count: number | null };
type Person = { participant_id: string; participant_code: string; status: string; closed: number; completed: number };
type Report = { kpis: Kpis; exports: ExportRow[]; participants: Person[] };
type IsfItem = { id: string; code: string; name: string; suggested: boolean };
type IsfFiling = { person: Person; ready: boolean | null; reason: string | null; items: IsfItem[]; itemId: string; title: string; saving: boolean; error: string };

const errText = (e: unknown) => (e instanceof ApiClientError ? e.message : 'Something went wrong. Please try again.');
const dt = (iso: string) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '-');
const statusLabel = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '-');

export default function ReportsPage() {
  const [studies, setStudies] = useState<Study[] | null>(null);
  const [studyId, setStudyId] = useState('');
  const [report, setReport] = useState<Report | null>(null);
  const [loadError, setLoadError] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string; sha?: string } | null>(null);
  const [filing, setFiling] = useState<IsfFiling | null>(null);

  const load = useCallback(async (study?: string) => {
    try {
      let chosen = study ?? '';
      if (!chosen) {
        const first = await apiFetch<{ studies: Study[] }>('/p360/followups');
        setStudies(first.studies);
        const pick = pickSite360Study(first.studies);
        if (pick.denied) { setLoadError(SITE360_NO_STUDY_ACCESS); return; }
        chosen = pick.study?.id ?? '';
        if (!chosen) { setLoadError(''); return; }
      }
      setReport(await apiFetch<Report>(`/p360/reports?study=${chosen}`)); setStudyId(chosen); setLoadError('');
    } catch (e) { setLoadError(errText(e)); }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { window.location.href = '/site360/login'; return; }
      await load();
    });
  }, [load]);

  async function download(path: string, what: string, key: string) {
    setBusy(key); setNotice(null);
    try {
      const res = await fetch(`/api/v1${path}`, { headers: await authHeaders() });
      if (!res.ok) {
        const body = await res.json().catch(() => null) as { error?: { message?: string } } | null;
        throw new Error(body?.error?.message ?? 'The file could not be made. Please try again.');
      }
      const sha = res.headers.get('X-Content-SHA256') ?? '';
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? 'participant360-export';
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url; a.download = name; a.click();
      URL.revokeObjectURL(url);
      await load(studyId);
      setNotice({ tone: 'success', text: `${what} downloaded (${name}). Keep this checksum with the file:`, sha });
    } catch (e) { setNotice({ tone: 'error', text: e instanceof Error ? e.message : 'The file could not be made. Please try again.' }); }
    setBusy('');
  }

  async function openFiling(person: Person) {
    const today = new Date().toISOString().slice(0, 10);
    setNotice(null);
    setFiling({ person, ready: null, reason: null, items: [], itemId: '', title: `Participant360 certified copy, ${person.participant_code}, ${today}`, saving: false, error: '' });
    try {
      const r = await apiFetch<{ ready: boolean; reason: string | null; items: IsfItem[] }>(`/p360/exports/participant/${person.participant_id}/isf`);
      setFiling((f) => f && { ...f, ready: r.ready, reason: r.reason, items: r.items, itemId: (r.items.find((i) => i.suggested) ?? r.items[0])?.id ?? '' });
    } catch (e) { setFiling((f) => f && { ...f, ready: false, reason: errText(e) }); }
  }

  async function fileToIsf() {
    if (!filing) return;
    const f = filing;
    setFiling({ ...f, saving: true, error: '' });
    try {
      const r = await apiFetch<{ record_id: string; placeholder: string; sha256: string; already_filed: boolean }>(`/p360/exports/participant/${f.person.participant_id}/isf`, {
        method: 'POST', body: JSON.stringify({ item_id: f.itemId, title: f.title.trim() }),
      });
      setFiling(null);
      await load(studyId);
      setNotice({ tone: 'success', text: `Certified copy for ${f.person.participant_code} filed into the ISF under ${r.placeholder} as a Draft record. Review and approve it in the ISF.${r.already_filed ? ' The same file was already in this ISF.' : ''} Checksum:`, sha: r.sha256 });
    } catch (e) { setFiling((x) => x && { ...x, saving: false, error: errText(e) }); }
  }

  const shell = (children: React.ReactNode) => (
    <div style={{ minHeight: '100vh', background: C.bg, fontFamily: FONT, color: C.ink }}>
      <link rel="stylesheet" href="/fonts/fonts.css" />
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@2.47.0/tabler-icons.min.css" integrity="sha384-PwEnNZvp50/uDLtKrd1s2D4Xe/y+fCVtEigigjik/PgHlDXUF1uJ32m7guk/XWYV" crossOrigin="anonymous" />
      <header style={{ height: '50px', borderBottom: '1px solid #E9EBF1', background: 'linear-gradient(90deg,#FFF7F1 0%,#FFFFFF 40%)', display: 'flex', alignItems: 'center', gap: '10px', padding: '0 20px', position: 'sticky', top: 0, zIndex: 10 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/home/logo-mark.png" alt="" width={28} height={28} />
        <span style={{ fontSize: '18px', fontWeight: 760, letterSpacing: '-0.02em' }}>Site<span style={{ color: C.brand }}>360</span></span>
        <span style={{ fontSize: '11.5px', color: C.inkFaint }}>Participant360 · Reports</span>
        <span style={{ flex: 1 }} />
        <a href={site360BackHref(studyId)} style={{ fontSize: '12px', padding: '6px 13px', borderRadius: '999px', border: '1px solid #DDE0E8', background: C.bgCard, color: C.ink, fontWeight: 600, textDecoration: 'none' }}>
          <i aria-hidden="true" className="ti ti-arrow-left" style={{ fontSize: '13px', marginRight: '4px' }} />{studyId ? 'Back to study' : 'Back to Site360'}
        </a>
      </header>
      <P360Layout active="reports" maxWidth="1180px">
        {children}
      </P360Layout>
    </div>
  );

  if (loadError) return shell(<Notice tone="error">{loadError}</Notice>);
  if (!studies) return shell(<div style={{ color: C.muted, fontSize: '14px' }}>Loading reports...</div>);
  if (studies.length === 0) return shell(<Notice tone="info">This site has no studies yet. Add the study in Site360 first.</Notice>);
  if (!report) return shell(<div style={{ color: C.muted, fontSize: '14px' }}>Loading reports...</div>);

  const k = report.kpis;
  const closed = k.weeks.reduce((n, w) => n + w.closed, 0), done = k.weeks.reduce((n, w) => n + w.completed, 0);
  const maxClosed = Math.max(1, ...k.weeks.map((w) => w.closed));
  const fuJudged = k.followup.on_time + k.followup.late;
  const remTried = k.reminders.sent + k.reminders.failed;
  const cards = [
    { id: 'completion', label: 'Entries completed in their window', value: pct(done, closed), icon: 'ti-circle-check', tone: C.green, bg: C.greenLight,
      how: closed ? `${done} of ${closed} windows that closed in the last 8 weeks.` : 'No windows have closed in the last 8 weeks.' },
    { id: 'followup', label: 'Missed entries followed up within 2 business days', value: pct(k.followup.on_time, fuJudged), icon: 'ti-phone-call', tone: C.orange, bg: C.peach,
      how: `${k.followup.on_time} on time, ${k.followup.late} late, ${k.followup.waiting} still within 2 business days (last 90 days).` },
    { id: 'alerts', label: 'Median time to acknowledge a safety alert', value: k.alerts.median_minutes_to_acknowledge === null ? '-' : `${k.alerts.median_minutes_to_acknowledge} min`, icon: 'ti-alert-triangle', tone: C.red, bg: C.redLight,
      how: `${k.alerts.acknowledged} acknowledged, ${k.alerts.open_unacknowledged} open and not yet acknowledged (last 90 days).` },
    { id: 'nosync', label: 'Participants with no sync in 8 days', value: String(k.no_sync), icon: 'ti-wifi-off', tone: C.amber, bg: C.amberLight,
      how: 'Active accounts with a recent closed window and no answer or sign-in for 8 days.' },
    { id: 'corrections', label: 'Median time to decide a correction', value: k.corrections.median_hours_to_decide === null ? '-' : `${k.corrections.median_hours_to_decide} h`, icon: 'ti-edit', tone: C.blue, bg: C.blueLight,
      how: `${k.corrections.decided} decided, ${k.corrections.waiting} waiting (last 90 days).` },
    { id: 'reminders', label: 'Reminder emails delivered', value: pct(k.reminders.sent, remTried), icon: 'ti-mail', tone: C.green, bg: C.greenLight,
      how: `${k.reminders.sent} sent, ${k.reminders.failed} failed, ${k.reminders.skipped} not sent by rule (last 30 days).` },
  ];
  const th = (h: string) => <th key={h} style={{ textAlign: 'left', padding: '12px 14px', fontSize: '11px', fontWeight: 700, color: C.inkFaint, textTransform: 'uppercase', letterSpacing: '.05em' }}>{h}</th>;
  const td: React.CSSProperties = { padding: '12px 14px', fontSize: '13px', color: C.inkSoft, borderTop: `1px solid ${C.divider}` };

  return shell(
    <>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '14px', marginBottom: '18px', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: '260px' }}>
          <div style={{ fontSize: '12px', fontWeight: 700, color: C.orange, textTransform: 'uppercase', letterSpacing: '.07em' }}>Participant360</div>
          <h1 style={{ fontSize: '28px', fontWeight: 740, letterSpacing: '-0.02em', margin: '4px 0 6px' }}>Reports</h1>
          <p style={{ fontSize: '14.5px', color: C.inkSoft, margin: 0, maxWidth: '680px' }}>How the study is going, the study data as a CSV with participant codes only, and each participant&rsquo;s certified copy for the site&rsquo;s own records.</p>
        </div>
        <div style={{ fontSize: '13px', fontWeight: 600 }}>
          <span style={{ display: 'block', marginBottom: '4px' }}>Study</span>
          <span aria-label="Study" style={{ display: 'inline-block', padding: '8px 14px', borderRadius: '999px', background: '#FDF3EC', color: '#C9470A', fontWeight: 700, border: '1px solid rgba(241,89,15,.25)' }}>{(() => { const cur = studies.find((x) => x.id === studyId); return cur ? `${cur.study_id}${cur.protocol ? ` · ${cur.protocol}` : ''}` : ''; })()}</span>
        </div>
      </div>
      {filing && (
        <Modal title="File into the ISF" onClose={() => { if (!filing.saving) setFiling(null); }} width={560}
          footer={filing.ready ? <>
            <Button onClick={() => setFiling(null)} disabled={filing.saving}>Cancel</Button>
            <Button kind="primary" disabled={filing.saving || !filing.itemId || filing.title.trim().length < 2} onClick={() => void fileToIsf()}>{filing.saving ? 'Filing...' : 'File certified copy'}</Button>
          </> : <Button onClick={() => setFiling(null)}>Close</Button>}>
          <p style={{ fontSize: '13.5px', color: C.inkSoft, margin: '0 0 14px' }}>
            Participant <strong style={{ fontFamily: 'monospace', color: C.orange }}>{filing.person.participant_code}</strong>. A new certified copy is made and filed into this study&rsquo;s ISF at the participant&rsquo;s site.
          </p>
          {filing.ready === null && <div style={{ color: C.muted, fontSize: '13.5px' }}>Checking the ISF...</div>}
          {filing.ready === false && <Notice tone="warn">{filing.reason}</Notice>}
          {filing.ready && (
            <>
              <Field label="ISF placeholder" hint="CDISC ISF Reference Model v1.0. Final Participant Data (13.03.03) or Participant Reported Outcome Data (03.03.02).">
                <select aria-label="ISF placeholder" value={filing.itemId} onChange={(e) => setFiling({ ...filing, itemId: e.target.value })} style={inputStyle}>
                  {filing.items.map((i) => <option key={i.id} value={i.id}>{i.code} · {i.name}{i.suggested ? ' (suggested)' : ''}</option>)}
                </select>
              </Field>
              <Field label="Record title" error={filing.title.trim().length < 2 ? 'Give the record a title' : undefined}>
                <input aria-label="Record title" value={filing.title} maxLength={300} onChange={(e) => setFiling({ ...filing, title: e.target.value })} style={inputStyle} />
              </Field>
              <NextStep>the copy is filed as a <strong>Draft</strong> record (version 1) with its SHA-256. It then follows the ISF&rsquo;s own review and approval. Your name, the time, the placeholder and the checksum go to both audit trails.</NextStep>
              {filing.error && <div style={{ marginTop: '10px' }}><Notice tone="error">{filing.error}</Notice></div>}
            </>
          )}
        </Modal>
      )}
      {notice && (
        <Notice tone={notice.tone}>
          {notice.text}
          {notice.sha && <div data-testid="download-sha" style={{ fontFamily: 'monospace', fontSize: '12.5px', marginTop: '4px', wordBreak: 'break-all' }}>SHA-256 {notice.sha}</div>}
        </Notice>
      )}

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '12px', marginBottom: '22px' }}>
        {cards.map((c) => (
          <div key={c.id} data-testid={`kpi-${c.id}`} style={card({ padding: '16px 18px' })}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <div style={{ width: '36px', height: '36px', borderRadius: '11px', background: c.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <i aria-hidden="true" className={`ti ${c.icon}`} style={{ fontSize: '18px', color: c.tone }} />
              </div>
              <div style={{ fontSize: '13px', color: C.inkFaint, lineHeight: 1.3 }}>{c.label}</div>
            </div>
            <div style={{ fontSize: '30px', fontWeight: 760, marginTop: '8px', lineHeight: 1.1 }}>{c.value}</div>
            <div style={{ fontSize: '12px', color: C.muted, marginTop: '4px', lineHeight: 1.45 }}>{c.how}</div>
            {c.id === 'completion' && k.weeks.length > 0 && (
              <div aria-label="Completed entries by week" role="img" style={{ display: 'flex', alignItems: 'flex-end', gap: '6px', height: '54px', marginTop: '10px' }}>
                {k.weeks.map((w) => (
                  <div key={w.week} title={`Week of ${new Date(`${w.week}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}: ${w.completed} of ${w.closed}`}
                    style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', height: '100%' }}>
                    <div style={{ height: `${Math.max(4, (w.closed / maxClosed) * 100)}%`, background: C.bgSoft, borderRadius: '4px', display: 'flex', alignItems: 'flex-end', overflow: 'hidden' }}>
                      <div style={{ width: '100%', height: `${w.closed ? (w.completed / w.closed) * 100 : 0}%`, background: C.green }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      <PersonalTiming key={studyId} studyId={studyId} />

      <h2 style={{ fontSize: '18px', fontWeight: 720, margin: '0 0 4px' }}>Study export</h2>
      <p style={{ fontSize: '13.5px', color: C.inkSoft, margin: '0 0 10px' }}>One row per answer, with the answer in force and the original if it was corrected. Participant codes only: no names, emails, phone numbers or free-text notes, so it can go to the sponsor.</p>
      <div style={card({ marginBottom: '22px', padding: '16px 18px', display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' })}>
        <div style={{ flex: 1, minWidth: '240px', fontSize: '13.5px', color: C.inkSoft }}>
          <strong style={{ color: C.ink }}>What happens next:</strong> a CSV file downloads. Your name, the time, the number of rows and the file&rsquo;s checksum go to the audit trail.
        </div>
        <Button kind="primary" disabled={!!busy} onClick={() => void download(`/p360/exports/study/${studyId}`, 'Study export', 'study')}>{busy === 'study' ? 'Preparing...' : 'Download study CSV'}</Button>
      </div>

      <h2 style={{ fontSize: '18px', fontWeight: 720, margin: '0 0 4px' }}>Certified copies</h2>
      <p style={{ fontSize: '13.5px', color: C.inkSoft, margin: '0 0 10px' }}>Everything Participant360 holds on one participant&rsquo;s entries, with the audit trail, as a ZIP file with a checksum for every file. The site keeps it; no sponsor is involved.</p>
      {report.participants.length === 0 ? (
        <div style={{ ...card({ marginBottom: '22px' }), textAlign: 'center', padding: '28px 20px' }}>
          <i aria-hidden="true" className="ti ti-users" style={{ fontSize: '34px', color: C.brand }} />
          <div style={{ fontSize: '16px', fontWeight: 700, marginTop: '6px' }}>No participants in Participant360 yet</div>
        </div>
      ) : (
        <div style={card({ padding: 0, overflowX: 'auto', marginBottom: '22px' })}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '620px' }}>
            <thead><tr style={{ background: C.bgSoft }}>{['Participant', 'Status', 'Completed', ''].map(th)}</tr></thead>
            <tbody>
              {report.participants.map((p) => (
                <tr key={p.participant_id} data-testid={`copy-${p.participant_code}`}>
                  <td style={td}><span style={{ color: C.orange, fontWeight: 700, fontFamily: 'monospace' }}>{p.participant_code}</span></td>
                  <td style={td}>{statusLabel(p.status)}</td>
                  <td style={td}>{p.closed ? `${p.completed} of ${p.closed}` : '-'}</td>
                  <td style={{ ...td, textAlign: 'right' }}>
                    <div style={{ display: 'inline-flex', gap: '8px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      <Button small disabled={!!busy} onClick={() => void download(`/p360/exports/participant/${p.participant_id}`, `Certified copy for ${p.participant_code}`, p.participant_id)}>
                        {busy === p.participant_id ? 'Preparing...' : 'Download certified copy'}
                      </Button>
                      <Button small disabled={!!busy} onClick={() => void openFiling(p)}>File into ISF</Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <h2 style={{ fontSize: '18px', fontWeight: 720, margin: '0 0 10px' }}>Recent exports</h2>
      {report.exports.length === 0 ? <p style={{ fontSize: '13.5px', color: C.muted }}>No exports yet.</p> : (
        <div style={card({ padding: 0, overflowX: 'auto' })}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '760px' }}>
            <thead><tr style={{ background: C.bgSoft }}>{['When', 'What', 'By', 'Rows', 'SHA-256'].map(th)}</tr></thead>
            <tbody>
              {report.exports.map((x, i) => (
                <tr key={`${x.created_at}-${i}`} data-testid="export-row">
                  <td style={td}>{dt(x.created_at)}</td>
                  <td style={td}>{x.action === 'Study data exported' ? 'Study CSV' : `${x.action === 'Certified copy filed to ISF' ? 'Filed to ISF' : 'Certified copy'} · ${x.participant_code ?? ''}`}</td>
                  <td style={td}>{x.actor_email ?? '-'}</td>
                  <td style={td}>{x.row_count ?? '-'}</td>
                  <td style={{ ...td, fontFamily: 'monospace', fontSize: '11.5px', wordBreak: 'break-all' }}>{x.sha256 ?? '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

type Timing = {
  on: boolean; started_at: string | null; can_edit: boolean; reminders_on: boolean;
  before?: { completed: number; closed: number; rate: number | null }; after?: { completed: number; closed: number; rate: number | null };
  personal_reminders_sent?: number; verdict?: 'not_enough_data' | 'better' | 'worse' | 'no_change';
};
const VERDICT: Record<NonNullable<Timing['verdict']>, { text: string; color: string; bg: string }> = {
  not_enough_data: { text: 'Not enough data yet (at least 10 closed entries before and after)', color: C.inkSoft, bg: C.bgSoft },
  better: { text: 'Better: on-time completion went up by 5 points or more', color: C.green, bg: C.greenLight },
  no_change: { text: 'No clear change (less than 5 points either way). Consider switching it off.', color: C.amber, bg: C.amberLight },
  worse: { text: 'Worse: on-time completion went down by 5 points or more. Switch it off.', color: C.red, bg: C.redLight },
};

/** Part 58 (D33): personal reminder timing, its switch and the before/after check. */
function PersonalTiming({ studyId }: { studyId: string }) {
  const [t, setT] = useState<Timing | null>(null);
  const [err, setErr] = useState('');
  const [edit, setEdit] = useState<{ on: boolean; reason: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!studyId) return;
    void apiFetch<Timing>(`/p360/reminders/personal?study=${studyId}`).then(setT).catch((e) => setErr(errText(e)));
  }, [studyId]);
  if (!studyId) return null;
  const save = async () => {
    if (!edit || edit.reason.trim().length < 3) return;
    setBusy(true); setErr('');
    try {
      setT(await apiFetch<Timing>('/p360/reminders/personal', { method: 'PUT', body: JSON.stringify({ study_id: studyId, on: edit.on, reason: edit.reason.trim() }) }));
      setEdit(null);
    } catch (e) { setErr(errText(e)); }
    setBusy(false);
  };
  const rate = (x?: { completed: number; closed: number; rate: number | null }) => (x && x.closed ? `${x.rate}% (${x.completed} of ${x.closed})` : '-');
  return (
    <>
      <h2 style={{ fontSize: '18px', fontWeight: 720, margin: '0 0 4px' }}>Personal reminder timing</h2>
      <p style={{ fontSize: '13.5px', color: C.inkSoft, margin: '0 0 10px', maxWidth: '760px' }}>When on, each participant&rsquo;s &ldquo;entry ready&rdquo; email goes out at the time they usually answer (after 14 days and 5 answers), instead of when the entry opens. The check below compares on-time completion in the 14 days before switching on with the time since.</p>
      <div data-testid="personal-timing" style={card({ marginBottom: '22px', padding: '16px 18px' })}>
        {err && <Notice tone="error">{err}</Notice>}
        {!t ? <div style={{ fontSize: '13.5px', color: C.muted }}>Loading...</div> : (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: '240px' }}>
                <div style={{ fontSize: '15px', fontWeight: 700 }}>Personal timing: {t.on ? 'On' : 'Off'}</div>
                <div style={{ fontSize: '13px', color: C.inkSoft }}>{t.started_at ? `First switched on ${dt(t.started_at)}` : t.reminders_on ? 'Never switched on for this study.' : 'Email reminders are off for this study, so this can\u2019t be switched on yet.'}</div>
              </div>
              {t.can_edit ? (
                <Button small disabled={!t.on && !t.reminders_on} onClick={() => { setEdit({ on: !t.on, reason: '' }); setErr(''); }}>{t.on ? 'Switch off' : 'Switch on'}</Button>
              ) : <span style={{ fontSize: '12px', color: C.muted }}>An Investigator or PI changes this.</span>}
            </div>
            {t.started_at && t.verdict && (
              <div style={{ marginTop: '12px', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '10px' }}>
                <div style={{ fontSize: '13px', color: C.inkSoft }}><div style={{ fontWeight: 700, color: C.ink }}>14 days before</div>{rate(t.before)}</div>
                <div style={{ fontSize: '13px', color: C.inkSoft }}><div style={{ fontWeight: 700, color: C.ink }}>Since</div>{rate(t.after)}</div>
                <div style={{ fontSize: '13px', color: C.inkSoft }}><div style={{ fontWeight: 700, color: C.ink }}>Personal-time emails sent</div>{t.personal_reminders_sent ?? 0}</div>
                <div style={{ gridColumn: '1 / -1', fontSize: '13px', fontWeight: 600, color: VERDICT[t.verdict].color, background: VERDICT[t.verdict].bg, borderRadius: '10px', padding: '8px 12px' }}>{VERDICT[t.verdict].text}</div>
              </div>
            )}
          </>
        )}
      </div>
      {edit && (
        <Modal title={edit.on ? 'Switch on personal timing' : 'Switch off personal timing'} width={520} onClose={() => setEdit(null)} footer={<>
          <Button onClick={() => setEdit(null)}>Cancel</Button>
          <Button kind="primary" disabled={edit.reason.trim().length < 3 || busy} onClick={() => void save()}>{busy ? 'Saving...' : edit.on ? 'Switch on' : 'Switch off'}</Button>
        </>}>
          <Field label="Reason (required)"><input aria-label="Reason" value={edit.reason} maxLength={500} onChange={(e) => setEdit({ ...edit, reason: e.target.value })} style={inputStyle} /></Field>
          {err && <Notice tone="error">{err}</Notice>}
          <NextStep>{edit.on ? 'new "entry ready" emails use each participant\u2019s usual time once they have enough history; others are unchanged. ' : '"entry ready" emails go out when entries open again. '}Your name, the time and the reason go to the audit trail.</NextStep>
        </Modal>
      )}
    </>
  );
}
