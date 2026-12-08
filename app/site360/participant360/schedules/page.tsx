'use client';
// Site360 > Participant360 > Schedules (Part 47, docs/part47-plan.md). Which published questionnaire each study gives
// to its enrolled participants, how often and when. Coordinators draft; an Investigator or PI activates or ends, with
// a reason. The database creates each participant's windows at enrolment (in their time zone) and marks missed ones.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../../../../lib/supabase';
import { apiFetch, ApiClientError } from '../../../../lib/api/client';
import { SITE360_NO_STUDY_ACCESS, pickSite360Study, site360BackHref } from '../../../../lib/site360Study';
import {
  BURDEN_WARNING_MINUTES, minutesPerWeek, scheduleProblems, summary, windows, type Frequency, type Schedule,
} from '../../../../lib/p360/schedule';
import { Badge, Button, C, FONT, Field, Modal, NextStep, Notice, P360Layout, card, dateText, inputStyle } from '../_ui';

type Study = { id: string; study_id: string; protocol: string | null };
type Version = { id: string; version_label: string; status: string; instrument_id: string; name: string; estimated_minutes: number | null };
type Row = Schedule & {
  id: string; study_id: string; instrument_version_id: string; label: string | null; status: string; created_at: string;
  activated_at: string | null; activate_reason: string | null; ended_at: string | null; end_reason: string | null;
  missed_is_deviation: boolean;
};
type Data = { can_edit: boolean; can_publish: boolean; studies: Study[]; schedules: Row[]; versions: Version[]; enrolled: Record<string, number> };
type Form = {
  instrument_version_id: string; label: string; frequency: Frequency; repeat_every_days: string; occurrences: string; start_day: string;
  open_time: string; window_hours: string; default_timezone: string; missed_is_deviation: boolean;
};

const STATE: Record<string, { label: string; color: string; bg: string }> = {
  draft: { label: 'Draft', color: C.amber, bg: C.amberLight },
  active: { label: 'Active', color: C.green, bg: C.greenLight },
  ended: { label: 'Ended', color: C.inkFaint, bg: C.bgSoft },
};
const FREQ: { id: Frequency; label: string }[] = [
  { id: 'daily', label: 'Every day' }, { id: 'weekly', label: 'Every week' }, { id: 'every_n_days', label: 'Every few days' }, { id: 'once', label: 'Once' },
];
const browserZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Chicago'; } catch { return 'America/Chicago'; } };
const zones = (): string[] => { try { return (Intl as unknown as { supportedValuesOf: (k: string) => string[] }).supportedValuesOf('timeZone'); } catch { return [browserZone()]; } };
const errText = (e: unknown) => (e instanceof ApiClientError ? e.message : 'Something went wrong. Please try again.');
const blankForm = (versionId = ''): Form => ({
  instrument_version_id: versionId, label: '', frequency: 'daily', repeat_every_days: '3', occurrences: '28', start_day: '1',
  open_time: '18:00', window_hours: '6', default_timezone: browserZone(), missed_is_deviation: false,
});
const toSchedule = (f: Form): Schedule => ({
  frequency: f.frequency, repeat_every_days: f.frequency === 'every_n_days' ? Number(f.repeat_every_days) : null,
  occurrences: f.frequency === 'once' ? 1 : Number(f.occurrences), start_day: Number(f.start_day), open_time: f.open_time,
  window_hours: Number(f.window_hours), default_timezone: f.default_timezone,
});
const fromRow = (r: Row): Form => ({
  instrument_version_id: r.instrument_version_id, label: r.label ?? '', frequency: r.frequency, repeat_every_days: String(r.repeat_every_days ?? 3),
  occurrences: String(r.occurrences), start_day: String(r.start_day), open_time: String(r.open_time).slice(0, 5),
  window_hours: String(r.window_hours), default_timezone: r.default_timezone, missed_is_deviation: !!r.missed_is_deviation,
});
const rowSchedule = (r: Row): Schedule => ({ ...r, open_time: String(r.open_time).slice(0, 5) });
const when = (d: Date, tz: string) => d.toLocaleString(undefined, { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function SchedulesPage() {
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState('');
  const [studyId, setStudyId] = useState<string>('');
  const [modal, setModal] = useState<null | 'edit' | 'activate' | 'end' | 'discard'>(null);
  const [editing, setEditing] = useState<Row | null>(null);
  const [form, setForm] = useState<Form>(blankForm());
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [modalErr, setModalErr] = useState('');
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const zoneList = useMemo(() => zones(), []);

  const load = useCallback(async () => {
    try {
      const d = await apiFetch<Data>('/p360/schedules');
      setData(d);
      const pick = pickSite360Study(d.studies);
      if (pick.denied) { setLoadError(SITE360_NO_STUDY_ACCESS); return; }
      setLoadError('');
      setStudyId((cur) => (cur && d.studies.some((s) => s.id === cur) ? cur : pick.study?.id ?? ''));
    } catch (e) { setLoadError(errText(e)); }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { window.location.href = '/site360/login'; return; }
      await load();
    });
  }, [load]);

  const close = () => { setModal(null); setModalErr(''); setReason(''); setEditing(null); };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setModalErr('');
    try { await fn(); } catch (e) { setModalErr(errText(e)); }
    setBusy(false);
  };

  const published = (data?.versions ?? []).filter((v) => v.status === 'published');
  const versionOf = (id: string) => data?.versions.find((v) => v.id === id);
  const formSchedule = toSchedule(form);
  const formProblems = [
    ...(form.instrument_version_id ? [] : ['Choose a questionnaire.']),
    ...scheduleProblems(formSchedule),
  ];
  const study = data?.studies.find((s) => s.id === studyId) ?? null;
  const enrolled = (studyId && data?.enrolled[studyId]) || 0;

  const shell = (children: React.ReactNode) => (
    <div style={{ minHeight: '100vh', background: C.bg, fontFamily: FONT, color: C.ink }}>
      <link rel="stylesheet" href="/fonts/fonts.css" />
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@2.47.0/tabler-icons.min.css" integrity="sha384-PwEnNZvp50/uDLtKrd1s2D4Xe/y+fCVtEigigjik/PgHlDXUF1uJ32m7guk/XWYV" crossOrigin="anonymous" />
      <header style={{ height: '50px', borderBottom: '1px solid #E9EBF1', background: 'linear-gradient(90deg,#FFF7F1 0%,#FFFFFF 40%)', display: 'flex', alignItems: 'center', gap: '10px', padding: '0 20px', position: 'sticky', top: 0, zIndex: 10 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/home/logo-mark.png" alt="" width={28} height={28} />
        <span style={{ fontSize: '18px', fontWeight: 760, letterSpacing: '-0.02em' }}>Site<span style={{ color: C.brand }}>360</span></span>
        <span style={{ fontSize: '11.5px', color: C.inkFaint }}>Participant360 · Schedules</span>
        <span style={{ flex: 1 }} />
        <a href={site360BackHref(studyId)} style={{ fontSize: '12px', padding: '6px 13px', borderRadius: '999px', border: '1px solid #DDE0E8', background: C.bgCard, color: C.ink, fontWeight: 600, textDecoration: 'none' }}>
          <i aria-hidden="true" className="ti ti-arrow-left" style={{ fontSize: '13px', marginRight: '4px' }} />{studyId ? 'Back to study' : 'Back to Site360'}
        </a>
      </header>
      <P360Layout active="schedules" maxWidth="1120px">
        {children}
      </P360Layout>
      {renderModal()}
    </div>
  );

  function renderModal() {
    if (!modal || !data) return null;
    const err = modalErr && <Notice tone="error">{modalErr}</Notice>;
    if (modal === 'edit') {
      const v = versionOf(form.instrument_version_id);
      const preview = formProblems.length ? [] : windows(formSchedule, new Date(), form.default_timezone, 3);
      const perWeek = v?.estimated_minutes ? minutesPerWeek(formSchedule, v.estimated_minutes) : null;
      const set = (p: Partial<Form>) => setForm((f) => ({ ...f, ...p }));
      const num = (v: string) => v.replace(/\D/g, '').slice(0, 3);
      return (
        <Modal title={editing ? 'Change draft schedule' : 'New schedule'} onClose={close} width={660} footer={<>
          <Button onClick={close}>Cancel</Button>
          <Button kind="primary" disabled={formProblems.length > 0 || busy} onClick={() => run(async () => {
            const body = { study_id: studyId, instrument_version_id: form.instrument_version_id, label: form.label.trim() || null, ...formSchedule, missed_is_deviation: form.missed_is_deviation };
            if (editing) await apiFetch(`/p360/schedules/${editing.id}`, { method: 'PUT', body: JSON.stringify(body) });
            else await apiFetch('/p360/schedules', { method: 'POST', body: JSON.stringify(body) });
            close(); await load(); setNotice({ tone: 'success', text: 'Draft schedule saved.' });
          })}>{busy ? 'Saving...' : 'Save draft'}</Button>
        </>}>
          {err}
          <Field label="Questionnaire" hint="Only published versions can be scheduled.">
            <select aria-label="Questionnaire" value={form.instrument_version_id} onChange={(e) => set({ instrument_version_id: e.target.value })} style={inputStyle}>
              <option value="">Choose...</option>
              {published.map((p) => <option key={p.id} value={p.id}>{p.name} · version {p.version_label}</option>)}
            </select>
          </Field>
          <Field label="Name on this schedule (optional)"><input aria-label="Schedule name" value={form.label} maxLength={200} onChange={(e) => set({ label: e.target.value })} style={inputStyle} placeholder="For example: Evening diary, treatment period" /></Field>
          <div role="radiogroup" aria-label="How often" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '14px' }}>
            {FREQ.map((f) => (
              <button key={f.id} type="button" role="radio" aria-checked={form.frequency === f.id} onClick={() => set({ frequency: f.id, occurrences: f.id === 'once' ? '1' : form.occurrences === '1' ? '28' : form.occurrences, window_hours: f.id === 'weekly' ? '48' : form.window_hours })}
                style={{ padding: '8px 14px', borderRadius: '999px', border: `1px solid ${form.frequency === f.id ? C.brand : C.borderStrong}`, background: form.frequency === f.id ? C.peach : C.bgCard, color: form.frequency === f.id ? C.orange : C.ink, fontWeight: 600, fontSize: '13px', cursor: 'pointer', fontFamily: FONT }}>{f.label}</button>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px' }}>
            {form.frequency === 'every_n_days' && <Field label="Every how many days"><input aria-label="Every how many days" inputMode="numeric" value={form.repeat_every_days} onChange={(e) => set({ repeat_every_days: num(e.target.value) })} style={inputStyle} /></Field>}
            {form.frequency !== 'once' && <Field label="Number of windows"><input aria-label="Number of windows" inputMode="numeric" value={form.occurrences} onChange={(e) => set({ occurrences: num(e.target.value) })} style={inputStyle} /></Field>}
            <Field label="First window, days after enrolment" hint="0 = the day of enrolment"><input aria-label="Days after enrolment" inputMode="numeric" value={form.start_day} onChange={(e) => set({ start_day: num(e.target.value) })} style={inputStyle} /></Field>
            <Field label="Opens at (participant's time)"><input aria-label="Opens at" type="time" value={form.open_time} onChange={(e) => set({ open_time: e.target.value })} style={inputStyle} /></Field>
            <Field label="Stays open (hours)"><input aria-label="Hours open" inputMode="numeric" value={form.window_hours} onChange={(e) => set({ window_hours: num(e.target.value) })} style={inputStyle} /></Field>
          </div>
          <Field label="Default time zone" hint="Used until the participant sets up their account; then their phone's time zone is used for windows that haven't started.">
            <select aria-label="Default time zone" value={form.default_timezone} onChange={(e) => set({ default_timezone: e.target.value })} style={inputStyle}>
              {(zoneList.includes(form.default_timezone) ? zoneList : [form.default_timezone, ...zoneList]).map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}
            </select>
          </Field>
          <label style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', fontSize: '13.5px', marginBottom: '14px', cursor: 'pointer' }}>
            <input type="checkbox" aria-label="A missed entry is a protocol deviation" checked={form.missed_is_deviation} onChange={(e) => set({ missed_is_deviation: e.target.checked })} style={{ marginTop: '3px', width: '16px', height: '16px', accentColor: C.orange }} />
            <span><strong>A missed entry is a protocol deviation</strong><span style={{ display: 'block', color: C.inkFaint, fontSize: '12.5px' }}>Each missed window creates a suggested deviation in Site360 that staff confirm or dismiss. Use for entries the protocol requires, such as a primary-endpoint diary.</span></span>
          </label>
          {formProblems.length > 0 ? (
            <Notice tone="warn"><ul style={{ margin: 0, paddingLeft: '18px' }}>{formProblems.map((p) => <li key={p}>{p}</li>)}</ul></Notice>
          ) : (
            <div style={{ background: C.bgSoft, border: `1px solid ${C.divider}`, borderRadius: '14px', padding: '12px 14px', fontSize: '13.5px', lineHeight: 1.6 }}>
              <div style={{ fontWeight: 700 }}>{summary(formSchedule)}</div>
              <div style={{ color: C.inkSoft }}>For someone enrolled today ({form.default_timezone.replace(/_/g, ' ')}):</div>
              <ul style={{ margin: '4px 0 0', paddingLeft: '18px', color: C.inkSoft }}>
                {preview.map((w) => <li key={w.occurrence}>Window {w.occurrence}: {when(w.start, form.default_timezone)} to {when(w.end, form.default_timezone)}</li>)}
              </ul>
              {perWeek !== null && (
                <div style={{ marginTop: '6px', color: perWeek > BURDEN_WARNING_MINUTES ? C.amber : C.inkSoft, fontWeight: perWeek > BURDEN_WARNING_MINUTES ? 700 : 400 }}>
                  About {perWeek} minutes per participant per week{perWeek > BURDEN_WARNING_MINUTES ? `: above ${BURDEN_WARNING_MINUTES} minutes, consider fewer or shorter questionnaires.` : '.'}
                </div>
              )}
            </div>
          )}
          <NextStep>the schedule is saved as a draft. Participants get nothing until an Investigator or PI activates it.</NextStep>
        </Modal>
      );
    }
    if (editing) {
      const v = versionOf(editing.instrument_version_id);
      const name = `${v?.name ?? 'Questionnaire'} v${v?.version_label ?? ''}`;
      const cfg = {
        activate: { title: 'Activate schedule', button: 'Activate', kind: 'primary' as const,
          next: `${name} is given to every participant of ${study?.study_id ?? 'this study'} who is enrolled, now (${enrolled}) and later. Their windows are created in their own time zone; windows that would already have closed are skipped. The schedule is then locked. Your name, the time and this reason go to the audit trail.` },
        end: { title: 'End schedule', button: 'End schedule', kind: 'danger' as const,
          next: 'windows that have not started yet are cancelled for every participant. Windows open right now stay open, and answers already given are kept. Your name, the time and this reason go to the audit trail.' },
        discard: { title: 'Discard draft schedule', button: 'Discard', kind: 'danger' as const,
          next: 'the draft is closed and hidden. It is kept, not deleted, for the audit trail. Participants were never affected.' },
      }[modal];
      return (
        <Modal title={cfg.title} onClose={close} footer={<>
          <Button onClick={close}>Cancel</Button>
          <Button kind={cfg.kind} disabled={!reason.trim() || busy} onClick={() => run(async () => {
            const r = await apiFetch<{ windows: number | null }>(`/p360/schedules/${editing.id}/${modal}`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) });
            const text = modal === 'activate' ? `Schedule activated. ${r.windows ?? 0} diary window${r.windows === 1 ? '' : 's'} created.`
              : modal === 'end' ? `Schedule ended. ${r.windows ?? 0} future window${r.windows === 1 ? '' : 's'} cancelled.` : 'Draft discarded.';
            close(); await load(); setNotice({ tone: 'success', text });
          })}>{busy ? 'Working...' : cfg.button}</Button>
        </>}>
          {err}
          <p style={{ fontSize: '14px', margin: '0 0 12px', color: C.inkSoft }}><strong style={{ color: C.ink }}>{name}</strong>: {summary(rowSchedule(editing))}</p>
          <Field label="Reason"><textarea aria-label="Reason" rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} style={{ ...inputStyle, resize: 'vertical' }}
            placeholder={modal === 'activate' ? 'For example: matches protocol section 8.2, diary schedule' : ''} /></Field>
          <NextStep>{cfg.next}</NextStep>
        </Modal>
      );
    }
    return null;
  }

  if (loadError) return shell(<Notice tone="error">{loadError}</Notice>);
  if (!data) return shell(<div style={{ color: C.muted, fontSize: '14px' }}>Loading schedules...</div>);
  if (!data.can_edit) return shell(<Notice tone="info">Schedules are for Site Coordinators, Investigators and PIs. Ask your site administrator if you need access.</Notice>);

  const rows = data.schedules.filter((s) => s.study_id === studyId);
  return shell(
    <>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '14px', marginBottom: '18px', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: '260px' }}>
          <div style={{ fontSize: '12px', fontWeight: 700, color: C.orange, textTransform: 'uppercase', letterSpacing: '.07em' }}>Participant360</div>
          <h1 style={{ fontSize: '28px', fontWeight: 740, letterSpacing: '-0.02em', margin: '4px 0 6px' }}>Diary schedules</h1>
          <p style={{ fontSize: '14.5px', color: C.inkSoft, margin: 0, maxWidth: '660px' }}>Choose which questionnaires each study gives its enrolled participants, and when. Windows are created at enrolment in each participant&rsquo;s time zone, open and close on time, and are marked missed by the server.</p>
        </div>
        {data.studies.length > 0 && (
          <div style={{ fontSize: '13px', fontWeight: 600 }}>
            <span style={{ display: 'block', marginBottom: '4px' }}>Study</span>
            <span aria-label="Study" style={{ display: 'inline-block', padding: '8px 14px', borderRadius: '999px', background: '#FDF3EC', color: '#C9470A', fontWeight: 700, border: '1px solid rgba(241,89,15,.25)' }}>{(() => { const cur = data.studies.find((x) => x.id === studyId); return cur ? `${cur.study_id}${cur.protocol ? ` · ${cur.protocol}` : ''}` : ''; })()}</span>
          </div>
        )}
      </div>
      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
      {data.studies.length === 0 ? (
        <Notice tone="info">This site has no studies yet. Add the study in Site360 first.</Notice>
      ) : (
        <>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '12px', flexWrap: 'wrap' }}>
            <Badge text={`${enrolled} enrolled participant${enrolled === 1 ? '' : 's'}`} color={C.blue} bg={C.blueLight} />
            <span style={{ flex: 1 }} />
            {published.length === 0
              ? <span style={{ fontSize: '13px', color: C.inkFaint }}>Publish a questionnaire first (Questionnaires tab).</span>
              : <Button kind="primary" onClick={() => { setEditing(null); setForm(blankForm(published[0]?.id ?? '')); setModalErr(''); setModal('edit'); }}><i aria-hidden="true" className="ti ti-plus" />New schedule</Button>}
          </div>
          {rows.length === 0 ? (
            <div style={{ ...card(), textAlign: 'center', padding: '40px 20px' }}>
              <i aria-hidden="true" className="ti ti-calendar-time" style={{ fontSize: '38px', color: C.brand }} />
              <div style={{ fontSize: '18px', fontWeight: 700, marginTop: '8px' }}>No schedules for this study yet</div>
              <p style={{ fontSize: '14px', color: C.inkSoft, maxWidth: '460px', margin: '6px auto 0' }}>Add one to send a published questionnaire to enrolled participants, for example a daily evening diary for 28 days.</p>
            </div>
          ) : rows.map((r) => {
            const v = versionOf(r.instrument_version_id);
            const st = STATE[r.status] ?? STATE.draft;
            const s = rowSchedule(r);
            const perWeek = v?.estimated_minutes ? minutesPerWeek(s, v.estimated_minutes) : null;
            return (
              <section key={r.id} data-testid={`schedule-${r.id}`} style={card({ marginBottom: '12px' })}>
                <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <h2 style={{ fontSize: '17px', fontWeight: 720, margin: 0 }}>{r.label || v?.name || 'Questionnaire'}</h2>
                  <Badge text={st.label} color={st.color} bg={st.bg} />
                  <span style={{ flex: 1 }} />
                  {r.status === 'draft' && (
                    <>
                      <Button small onClick={() => { setEditing(r); setForm(fromRow(r)); setModalErr(''); setModal('edit'); }}><i aria-hidden="true" className="ti ti-pencil" />Edit</Button>
                      <Button small kind="danger" onClick={() => { setEditing(r); setReason(''); setModalErr(''); setModal('discard'); }}>Discard</Button>
                      {data.can_publish
                        ? <Button small kind="primary" onClick={() => { setEditing(r); setReason(''); setModalErr(''); setModal('activate'); }}><i aria-hidden="true" className="ti ti-player-play" />Activate</Button>
                        : <span style={{ fontSize: '12.5px', color: C.inkFaint }}>An Investigator or PI activates schedules.</span>}
                    </>
                  )}
                  {r.status === 'active' && data.can_publish && <Button small kind="danger" onClick={() => { setEditing(r); setReason(''); setModalErr(''); setModal('end'); }}>End schedule</Button>}
                </div>
                <div style={{ fontSize: '13.5px', color: C.inkSoft, marginTop: '8px', lineHeight: 1.6 }}>
                  <div>{v ? `${v.name} · version ${v.version_label}${v.status === 'retired' ? ' (retired)' : ''}` : 'Questionnaire'}</div>
                  <div style={{ color: C.ink, fontWeight: 600 }}>{summary(s)}</div>
                  {r.missed_is_deviation && <div style={{ color: C.orangeDark, fontWeight: 600 }}>A missed entry is a protocol deviation (suggested in Site360)</div>}
                  <div>Default time zone {r.default_timezone.replace(/_/g, ' ')}{perWeek !== null ? ` · about ${perWeek} min per participant per week` : ''}</div>
                  {perWeek !== null && perWeek > BURDEN_WARNING_MINUTES && <div style={{ color: C.amber, fontWeight: 700 }}>Above {BURDEN_WARNING_MINUTES} minutes a week: heavy for participants.</div>}
                  {r.status === 'active' && <div>Activated {dateText(r.activated_at)}{r.activate_reason ? `: ${r.activate_reason}` : ''}</div>}
                  {r.status === 'ended' && <div>Ended {dateText(r.ended_at)}{r.end_reason ? `: ${r.end_reason}` : ''}</div>}
                </div>
              </section>
            );
          })}
        </>
      )}
    </>,
  );
}
