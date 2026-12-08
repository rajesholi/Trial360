'use client';
// Site360 > Participant360 > Safety alerts (Part 50, docs/part50-plan.md). Open alerts first (urgent, escalated, time
// left); acknowledge, then close with the outcome and a note. Investigators and PIs set the alert owner, backup and
// hours, and add or retire rules. Emails about alerts never contain answers; the answers are shown here only.
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../../../lib/supabase';
import { apiFetch, ApiClientError } from '../../../../lib/api/client';
import { SITE360_NO_STUDY_ACCESS, pickSite360Study, site360BackHref } from '../../../../lib/site360Study';
import { Badge, Button, C, FONT, Field, Modal, NextStep, Notice, P360Layout, card, inputStyle } from '../_ui';

type Study = { id: string; study_id: string; protocol: string | null };
type Alert = {
  id: string; rule_id: string; participant_id: string; participant_code: string; level: 'urgent' | 'review'; label: string; questionnaire: string;
  created_at: string; due_at: string; acknowledged_at: string | null; acknowledged_by_email: string | null; escalated_at: string | null;
  closed_at: string | null; closed_by_email: string | null; outcome: string | null; close_note: string | null;
  answer: unknown; question: string | null; failed_emails: number;
};
type Settings = { owner_id: string | null; backup_id: string | null; escalate_hours: number; close_hours: number; updated_at: string } | null;
type Rule = { id: string; instrument_version_id: string; link_id: string; operator: string; value: unknown; level: string; label: string;
  active: boolean; add_reason: string; created_at: string; retired_at: string | null; retire_reason: string | null };
type Item = { link_id: string; label_en: string | null; item_type: string; options_json: unknown };
type Version = { id: string; version_label: string; status: string; name: string; items: Item[] };
type Staff = { user_id: string; full_name: string | null; email: string | null; role: string };
type Data = { can_work: boolean; can_setup: boolean; studies: Study[]; alerts: Alert[]; settings: Settings; rules: Rule[]; versions: Version[]; staff: Staff[] };

const OUTCOMES = [
  { id: 'no_action', label: 'Contacted, no action needed' }, { id: 'advice', label: 'Contacted, medical advice given' },
  { id: 'urgent_care', label: 'Referred for urgent care' }, { id: 'ae_reported', label: 'Adverse event reported in Site360' },
  { id: 'unreachable', label: 'Could not reach the participant' }, { id: 'other', label: 'Other' },
];
const errText = (e: unknown) => (e instanceof ApiClientError ? e.message : 'Something went wrong. Please try again.');
const dt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-');
const options = (it: Item | undefined) => (Array.isArray(it?.options_json) ? (it!.options_json as { code: string; en?: string | null }[]) : []);
function valueText(it: Item | undefined, v: unknown): string {
  if (v === null || v === undefined) return '-';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  const o = options(it).find((x) => x.code === v);
  return o ? (o.en ?? String(v)) : String(v);
}
function timeLeft(due: string): { text: string; late: boolean } {
  const ms = new Date(due).getTime() - Date.now();
  const h = Math.floor(Math.abs(ms) / 3_600_000), m = Math.floor((Math.abs(ms) % 3_600_000) / 60_000);
  const t = h ? `${h} h ${m} min` : `${m} min`;
  return ms >= 0 ? { text: `${t} left`, late: false } : { text: `${t} overdue`, late: true };
}

export default function AlertsPage() {
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState('');
  const [studyId, setStudyId] = useState('');
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [modalErr, setModalErr] = useState('');
  const [closing, setClosing] = useState<Alert | null>(null);
  const [outcome, setOutcome] = useState('');
  const [note, setNote] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sForm, setSForm] = useState({ owner_id: '', backup_id: '', escalate_hours: '4', close_hours: '24' });
  const [ruleOpen, setRuleOpen] = useState(false);
  const [rForm, setRForm] = useState({ version: '', link_id: '', operator: '>=', value: '', level: 'urgent', label: '', reason: '' });
  const [retiring, setRetiring] = useState<Rule | null>(null);
  const [retireReason, setRetireReason] = useState('');
  const [showClosed, setShowClosed] = useState(false);

  const load = useCallback(async (study?: string) => {
    try {
      let chosen = study ?? '';
      if (!chosen) {
        const first = await apiFetch<Data>('/p360/alerts');
        const pick = pickSite360Study(first.studies);
        if (pick.denied) { setData(first); setLoadError(SITE360_NO_STUDY_ACCESS); return; }
        chosen = pick.study?.id ?? '';
        if (!chosen) { setData(first); setLoadError(''); return; }
      }
      setData(await apiFetch<Data>(`/p360/alerts?study=${chosen}`)); setStudyId(chosen); setLoadError('');
    } catch (e) { setLoadError(errText(e)); }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { window.location.href = '/site360/login'; return; }
      await load();
    });
  }, [load]);

  const act = async (fn: () => Promise<void>, ok: string) => {
    setBusy(true); setModalErr('');
    // Show the message once the page shows the change.
    try { await fn(); await load(studyId); setNotice({ tone: 'success', text: ok }); return true; }
    catch (e) { setModalErr(errText(e)); setNotice({ tone: 'error', text: errText(e) }); return false; }
    finally { setBusy(false); }
  };

  const versionOf = (id: string) => data?.versions.find((v) => v.id === id);
  const itemOf = (vid: string, link: string) => versionOf(vid)?.items.find((i) => i.link_id === link);
  const staffName = (id: string | null | undefined) => {
    const s = data?.staff.find((x) => x.user_id === id);
    return s ? `${s.full_name || s.email} (${s.role})` : 'Not set';
  };

  const shell = (children: React.ReactNode) => (
    <div style={{ minHeight: '100vh', background: C.bg, fontFamily: FONT, color: C.ink }}>
      <link rel="stylesheet" href="/fonts/fonts.css" />
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@2.47.0/tabler-icons.min.css" integrity="sha384-PwEnNZvp50/uDLtKrd1s2D4Xe/y+fCVtEigigjik/PgHlDXUF1uJ32m7guk/XWYV" crossOrigin="anonymous" />
      <header style={{ height: '50px', borderBottom: '1px solid #E9EBF1', background: 'linear-gradient(90deg,#FFF7F1 0%,#FFFFFF 40%)', display: 'flex', alignItems: 'center', gap: '10px', padding: '0 20px', position: 'sticky', top: 0, zIndex: 10 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/home/logo-mark.png" alt="" width={28} height={28} />
        <span style={{ fontSize: '18px', fontWeight: 760, letterSpacing: '-0.02em' }}>Site<span style={{ color: C.brand }}>360</span></span>
        <span style={{ fontSize: '11.5px', color: C.inkFaint }}>Participant360 · Safety alerts</span>
        <span style={{ flex: 1 }} />
        <a href={site360BackHref(studyId)} style={{ fontSize: '12px', padding: '6px 13px', borderRadius: '999px', border: '1px solid #DDE0E8', background: C.bgCard, color: C.ink, fontWeight: 600, textDecoration: 'none' }}>
          <i aria-hidden="true" className="ti ti-arrow-left" style={{ fontSize: '13px', marginRight: '4px' }} />{studyId ? 'Back to study' : 'Back to Site360'}
        </a>
      </header>
      <P360Layout active="alerts" maxWidth="1180px">
        {children}
      </P360Layout>
      {renderModals()}
    </div>
  );

  function renderModals() {
    if (!data) return null;
    if (closing) {
      const valid = !!outcome && note.trim().length >= 3;
      return (
        <Modal title="Close safety alert" onClose={() => setClosing(null)} footer={<>
          <Button onClick={() => setClosing(null)}>Cancel</Button>
          <Button kind="primary" disabled={!valid || busy} onClick={() => void act(async () => {
            await apiFetch(`/p360/alerts/${closing.id}`, { method: 'POST', body: JSON.stringify({ action: 'close', outcome, note: note.trim() }) });
            setClosing(null);
          }, `Alert closed for ${closing.participant_code}.`)}>{busy ? 'Saving...' : 'Close alert'}</Button>
        </>}>
          <p style={{ fontSize: '14px', color: C.inkSoft, margin: '0 0 12px' }}><strong style={{ color: C.ink }}>{closing.participant_code}</strong> · {closing.label}</p>
          <Field label="Outcome">
            <select aria-label="Outcome" value={outcome} onChange={(e) => setOutcome(e.target.value)} style={inputStyle}>
              <option value="">Choose the outcome</option>
              {OUTCOMES.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </Field>
          <Field label="Note (required)" hint={`${note.length}/2000`} error={note.length > 0 && note.trim().length < 3 ? 'Add at least 3 characters.' : undefined}>
            <textarea aria-label="Close note" value={note} maxLength={2000} rows={3} onChange={(e) => setNote(e.target.value)} style={{ ...inputStyle, resize: 'vertical' }} placeholder="What you did and what the participant said" />
          </Field>
          {outcome === 'ae_reported' && <Notice tone="info">Record the adverse event itself in Site360 under Safety Reporting.</Notice>}
          {modalErr && <Notice tone="error">{modalErr}</Notice>}
          <NextStep>the alert is closed with your name, the time, the outcome and your note in the audit trail. A closed alert can&rsquo;t be changed.</NextStep>
        </Modal>
      );
    }
    if (settingsOpen) {
      const people = data.staff;
      const eh = Number(sForm.escalate_hours), ch = Number(sForm.close_hours);
      const valid = Number.isInteger(eh) && eh >= 1 && eh <= 24 && Number.isInteger(ch) && ch >= 1 && ch <= 168 && (!sForm.owner_id || sForm.owner_id !== sForm.backup_id);
      return (
        <Modal title="Alert settings" onClose={() => setSettingsOpen(false)} footer={<>
          <Button onClick={() => setSettingsOpen(false)}>Cancel</Button>
          <Button kind="primary" disabled={!valid || busy} onClick={() => void act(async () => {
            await apiFetch('/p360/alerts', { method: 'PUT', body: JSON.stringify({ study_id: studyId, owner_id: sForm.owner_id || null, backup_id: sForm.backup_id || null, escalate_hours: eh, close_hours: ch }) });
            setSettingsOpen(false);
          }, 'Alert settings saved.')}>{busy ? 'Saving...' : 'Save settings'}</Button>
        </>}>
          <Field label="Alert owner" hint="Gets the email when an alert is raised. With no owner, every Coordinator, PI and Investigator of the study is emailed.">
            <select aria-label="Alert owner" value={sForm.owner_id} onChange={(e) => setSForm({ ...sForm, owner_id: e.target.value })} style={inputStyle}>
              <option value="">No owner (email everyone)</option>
              {people.map((p) => <option key={p.user_id} value={p.user_id}>{p.full_name || p.email} ({p.role})</option>)}
            </select>
          </Field>
          <Field label="Backup" hint="Gets the email if nobody acknowledges the alert in time." error={sForm.owner_id && sForm.owner_id === sForm.backup_id ? 'Choose a different person from the owner.' : undefined}>
            <select aria-label="Backup" value={sForm.backup_id} onChange={(e) => setSForm({ ...sForm, backup_id: e.target.value })} style={inputStyle}>
              <option value="">No backup (email everyone)</option>
              {people.map((p) => <option key={p.user_id} value={p.user_id}>{p.full_name || p.email} ({p.role})</option>)}
            </select>
          </Field>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
            <Field label="Escalate after (hours)" hint="1 to 24"><input aria-label="Escalate after hours" inputMode="numeric" value={sForm.escalate_hours} onChange={(e) => setSForm({ ...sForm, escalate_hours: e.target.value.replace(/\D/g, '').slice(0, 2) })} style={inputStyle} /></Field>
            <Field label="Close within (hours)" hint="1 to 168"><input aria-label="Close within hours" inputMode="numeric" value={sForm.close_hours} onChange={(e) => setSForm({ ...sForm, close_hours: e.target.value.replace(/\D/g, '').slice(0, 3) })} style={inputStyle} /></Field>
          </div>
          {modalErr && <Notice tone="error">{modalErr}</Notice>}
          <NextStep>new alerts use these settings. Your name, the time and the old and new settings go to the audit trail.</NextStep>
        </Modal>
      );
    }
    if (ruleOpen) {
      const v = versionOf(rForm.version);
      const it = v?.items.find((i) => i.link_id === rForm.link_id);
      const numeric = it && ['integer', 'decimal'].includes(it.item_type);
      const valueOk = !!it && (numeric ? rForm.value.trim() !== '' && !Number.isNaN(Number(rForm.value)) : rForm.value !== '');
      const valid = valueOk && rForm.label.trim().length >= 3 && rForm.reason.trim().length >= 3;
      const value = numeric ? Number(rForm.value) : it?.item_type === 'boolean' ? rForm.value === 'true' : rForm.value;
      return (
        <Modal title="Add alert rule" width={600} onClose={() => setRuleOpen(false)} footer={<>
          <Button onClick={() => setRuleOpen(false)}>Cancel</Button>
          <Button kind="primary" disabled={!valid || busy} onClick={() => void act(async () => {
            await apiFetch('/p360/alerts/rules', { method: 'POST', body: JSON.stringify({ study_id: studyId, instrument_version_id: rForm.version, link_id: rForm.link_id,
              operator: numeric ? rForm.operator : '=', value, level: rForm.level, label: rForm.label.trim(), reason: rForm.reason.trim() }) });
            setRuleOpen(false);
          }, 'Alert rule added.')}>{busy ? 'Saving...' : 'Add rule'}</Button>
        </>}>
          <Field label="Questionnaire" hint="Published versions only. A new version needs its own rules.">
            <select aria-label="Rule questionnaire" value={rForm.version} onChange={(e) => setRForm({ ...rForm, version: e.target.value, link_id: '', value: '' })} style={inputStyle}>
              <option value="">Choose</option>
              {data.versions.filter((x) => x.items.length > 0).map((x) => <option key={x.id} value={x.id}>{x.name} · version {x.version_label}{x.status === 'retired' ? ' (retired)' : ''}</option>)}
            </select>
          </Field>
          {v && (
            <Field label="Question" hint="Number, yes/no and choice questions can have rules.">
              <select aria-label="Rule question" value={rForm.link_id} onChange={(e) => setRForm({ ...rForm, link_id: e.target.value, value: '' })} style={inputStyle}>
                <option value="">Choose</option>
                {v.items.map((i) => <option key={i.link_id} value={i.link_id}>{i.label_en ?? i.link_id}</option>)}
              </select>
            </Field>
          )}
          {it && (
            <div style={{ display: 'grid', gridTemplateColumns: numeric ? '1fr 1fr' : '1fr', gap: '12px' }}>
              {numeric && (
                <Field label="Alert when the answer is">
                  <select aria-label="Rule test" value={rForm.operator} onChange={(e) => setRForm({ ...rForm, operator: e.target.value })} style={inputStyle}>
                    <option value=">=">this or higher</option><option value="<=">this or lower</option><option value="=">exactly this</option>
                  </select>
                </Field>
              )}
              <Field label={numeric ? 'Value' : 'Alert when the answer is'}>
                {numeric ? <input aria-label="Rule value" inputMode="decimal" value={rForm.value} onChange={(e) => setRForm({ ...rForm, value: e.target.value })} style={inputStyle} />
                  : it.item_type === 'boolean' ? (
                    <select aria-label="Rule value" value={rForm.value} onChange={(e) => setRForm({ ...rForm, value: e.target.value })} style={inputStyle}>
                      <option value="">Choose</option><option value="true">Yes</option><option value="false">No</option>
                    </select>
                  ) : (
                    <select aria-label="Rule value" value={rForm.value} onChange={(e) => setRForm({ ...rForm, value: e.target.value })} style={inputStyle}>
                      <option value="">Choose</option>
                      {options(it).map((o) => <option key={o.code} value={o.code}>{o.en ?? o.code}</option>)}
                    </select>
                  )}
              </Field>
            </div>
          )}
          <div role="radiogroup" aria-label="Level" style={{ display: 'flex', gap: '8px', marginBottom: '14px' }}>
            {[['urgent', 'Urgent'], ['review', 'Review']].map(([id, l]) => (
              <button key={id} type="button" role="radio" aria-checked={rForm.level === id} onClick={() => setRForm({ ...rForm, level: id })}
                style={{ padding: '8px 14px', borderRadius: '999px', border: `1px solid ${rForm.level === id ? C.brand : C.borderStrong}`, background: rForm.level === id ? C.peach : C.bgCard, color: rForm.level === id ? C.orange : C.ink, fontWeight: 600, fontSize: '13px', cursor: 'pointer', fontFamily: FONT }}>{l}</button>
            ))}
          </div>
          <Field label="Short name staff will see"><input aria-label="Rule name" value={rForm.label} maxLength={200} onChange={(e) => setRForm({ ...rForm, label: e.target.value })} style={inputStyle} placeholder="For example: Severe pain (8 or more)" /></Field>
          <Field label="Reason (protocol section)"><input aria-label="Rule reason" value={rForm.reason} maxLength={1000} onChange={(e) => setRForm({ ...rForm, reason: e.target.value })} style={inputStyle} placeholder="For example: Protocol section 8.3, safety monitoring" /></Field>
          {modalErr && <Notice tone="error">{modalErr}</Notice>}
          <NextStep>every answer to this question received from now on is checked. When it meets the rule, an alert is raised and the owner is emailed (without the answer). Your name, the time and the reason go to the audit trail.</NextStep>
        </Modal>
      );
    }
    if (retiring) {
      return (
        <Modal title="Retire alert rule" onClose={() => setRetiring(null)} footer={<>
          <Button onClick={() => setRetiring(null)}>Cancel</Button>
          <Button kind="danger" disabled={retireReason.trim().length < 3 || busy} onClick={() => void act(async () => {
            await apiFetch('/p360/alerts/rules', { method: 'DELETE', body: JSON.stringify({ rule_id: retiring.id, reason: retireReason.trim() }) });
            setRetiring(null);
          }, 'Rule retired.')}>{busy ? 'Saving...' : 'Retire rule'}</Button>
        </>}>
          <p style={{ fontSize: '14px', color: C.inkSoft, margin: '0 0 12px' }}>{retiring.label}</p>
          <Field label="Reason (required)"><input aria-label="Retire reason" value={retireReason} maxLength={1000} onChange={(e) => setRetireReason(e.target.value)} style={inputStyle} /></Field>
          {modalErr && <Notice tone="error">{modalErr}</Notice>}
          <NextStep>the rule stops raising new alerts. It is kept, not deleted, and alerts it already raised stay open until closed.</NextStep>
        </Modal>
      );
    }
    return null;
  }

  if (loadError) return shell(<Notice tone="error">{loadError}</Notice>);
  if (!data) return shell(<div style={{ color: C.muted, fontSize: '14px' }}>Loading safety alerts...</div>);

  const open = data.alerts.filter((a) => !a.closed_at);
  const closed = data.alerts.filter((a) => a.closed_at);
  const th = (h: string) => <th key={h} style={{ textAlign: 'left', padding: '12px 14px', fontSize: '11px', fontWeight: 700, color: C.inkFaint, textTransform: 'uppercase', letterSpacing: '.05em' }}>{h}</th>;
  const td: React.CSSProperties = { padding: '12px 14px', fontSize: '13px', color: C.inkSoft, borderTop: `1px solid ${C.divider}`, verticalAlign: 'top' };
  const alertRow = (a: Alert) => {
    const r = data.rules.find((x) => x.id === a.rule_id);
    const it = r ? itemOf(r.instrument_version_id, r.link_id) : undefined;
    const left = timeLeft(a.due_at);
    return (
      <tr key={a.id} data-testid={`alert-${a.id}`}>
        <td style={td}>
          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
            {a.level === 'urgent' ? <Badge text="Urgent" color={C.red} bg={C.redLight} /> : <Badge text="Review" color={C.amber} bg={C.amberLight} />}
            {a.escalated_at && !a.closed_at && <Badge text="Escalated" color={C.orangeDark} bg={C.peach} />}
          </div>
        </td>
        <td style={td}><span style={{ color: C.orange, fontWeight: 700, fontFamily: 'monospace' }}>{a.participant_code}</span></td>
        <td style={td}><div style={{ color: C.ink, fontWeight: 600 }}>{a.label}</div><div>{a.question ?? a.questionnaire}: <strong style={{ color: C.ink }}>{valueText(it, a.answer)}</strong></div></td>
        <td style={td}>{dt(a.created_at)}{a.failed_emails > 0 && <div style={{ color: C.red, fontSize: '12px' }}>{a.failed_emails} email{a.failed_emails === 1 ? '' : 's'} not delivered</div>}</td>
        <td style={td}>
          {a.closed_at ? <><div>{OUTCOMES.find((o) => o.id === a.outcome)?.label ?? a.outcome}</div><div style={{ fontSize: '12px', color: C.muted }}>{a.close_note}</div><div style={{ fontSize: '12px', color: C.muted }}>{a.closed_by_email} · {dt(a.closed_at)}</div></>
            : <><div style={{ color: left.late ? C.red : C.ink, fontWeight: 600 }}>{left.text}</div>{a.acknowledged_at ? <div style={{ fontSize: '12px', color: C.muted }}>Acknowledged by {a.acknowledged_by_email} · {dt(a.acknowledged_at)}</div> : <div style={{ fontSize: '12px', color: C.red }}>Not acknowledged</div>}</>}
        </td>
        <td style={{ ...td, textAlign: 'right' }}>
          {!a.closed_at && data.can_work && (
            <div style={{ display: 'inline-flex', gap: '6px' }}>
              {!a.acknowledged_at && <Button small onClick={() => void act(async () => { await apiFetch(`/p360/alerts/${a.id}`, { method: 'POST', body: JSON.stringify({ action: 'acknowledge' }) }); }, `Alert acknowledged for ${a.participant_code}.`)}>Acknowledge</Button>}
              <Button small kind="primary" onClick={() => { setClosing(a); setOutcome(''); setNote(''); setModalErr(''); }}>Close</Button>
            </div>
          )}
        </td>
      </tr>
    );
  };

  return shell(
    <>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '14px', marginBottom: '18px', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: '260px' }}>
          <div style={{ fontSize: '12px', fontWeight: 700, color: C.orange, textTransform: 'uppercase', letterSpacing: '.07em' }}>Participant360</div>
          <h1 style={{ fontSize: '28px', fontWeight: 740, letterSpacing: '-0.02em', margin: '4px 0 6px' }}>Safety alerts</h1>
          <p style={{ fontSize: '14.5px', color: C.inkSoft, margin: 0, maxWidth: '680px' }}>Diary answers that met a safety rule. Acknowledge each alert, contact the participant, then close it with the outcome. Unacknowledged alerts escalate to the backup.</p>
        </div>
        {data.studies.length > 0 && (
          <div style={{ fontSize: '13px', fontWeight: 600 }}>
            <span style={{ display: 'block', marginBottom: '4px' }}>Study</span>
            <span aria-label="Study" style={{ display: 'inline-block', padding: '8px 14px', borderRadius: '999px', background: '#FDF3EC', color: '#C9470A', fontWeight: 700, border: '1px solid rgba(241,89,15,.25)' }}>{(() => { const cur = data.studies.find((x) => x.id === studyId); return cur ? `${cur.study_id}${cur.protocol ? ` · ${cur.protocol}` : ''}` : ''; })()}</span>
          </div>
        )}
      </div>
      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
      {data.studies.length === 0 ? <Notice tone="info">This site has no studies yet. Add the study in Site360 first.</Notice> : (
        <>
          {!data.settings?.owner_id && <Notice tone="warn">No alert owner is set for this study, so every Coordinator, PI and Investigator of the study is emailed about each alert.{data.can_setup ? ' Set an owner and a backup below.' : ' An Investigator or PI can set one.'}</Notice>}
          <h2 style={{ fontSize: '18px', fontWeight: 720, margin: '0 0 10px' }}>Open alerts ({open.length})</h2>
          {open.length === 0 ? (
            <div style={{ ...card({ marginBottom: '22px' }), textAlign: 'center', padding: '28px 20px' }}>
              <i aria-hidden="true" className="ti ti-shield-check" style={{ fontSize: '34px', color: C.green }} />
              <div style={{ fontSize: '16px', fontWeight: 700, marginTop: '6px' }}>No open alerts</div>
              <p style={{ fontSize: '13.5px', color: C.inkSoft, margin: '4px auto 0', maxWidth: '460px' }}>{data.rules.some((r) => r.active) ? 'When a diary answer meets one of the rules below, it appears here.' : 'No rules are set for this study yet, so no alerts can be raised.'}</p>
            </div>
          ) : (
            <div style={card({ padding: 0, overflowX: 'auto', marginBottom: '22px' })}>
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '820px' }}>
                <thead><tr style={{ background: C.bgSoft }}>{['Level', 'Participant', 'Rule and answer', 'Raised', 'Deadline', ''].map(th)}</tr></thead>
                <tbody>{open.map(alertRow)}</tbody>
              </table>
            </div>
          )}
          {closed.length > 0 && (
            <div style={{ marginBottom: '22px' }}>
              <Button small kind="ghost" onClick={() => setShowClosed(!showClosed)}>{showClosed ? 'Hide' : 'Show'} closed alerts ({closed.length})</Button>
              {showClosed && (
                <div style={card({ padding: 0, overflowX: 'auto', marginTop: '8px' })}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '820px' }}>
                    <thead><tr style={{ background: C.bgSoft }}>{['Level', 'Participant', 'Rule and answer', 'Raised', 'Outcome', ''].map(th)}</tr></thead>
                    <tbody>{closed.map(alertRow)}</tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: '14px' }}>
            <section style={card()}>
              <div style={{ display: 'flex', alignItems: 'center', marginBottom: '10px' }}>
                <h2 style={{ fontSize: '16px', fontWeight: 720, margin: 0, flex: 1 }}>Who is alerted</h2>
                {data.can_setup && <Button small onClick={() => { const s = data.settings; setSForm({ owner_id: s?.owner_id ?? '', backup_id: s?.backup_id ?? '', escalate_hours: String(s?.escalate_hours ?? 4), close_hours: String(s?.close_hours ?? 24) }); setModalErr(''); setSettingsOpen(true); }}>Change</Button>}
              </div>
              <div style={{ fontSize: '13.5px', color: C.inkSoft, lineHeight: 1.8 }}>
                <div>Owner: <strong style={{ color: C.ink }}>{staffName(data.settings?.owner_id)}</strong></div>
                <div>Backup: <strong style={{ color: C.ink }}>{staffName(data.settings?.backup_id)}</strong></div>
                <div>Escalate after <strong style={{ color: C.ink }}>{data.settings?.escalate_hours ?? 4} hours</strong> without acknowledgement</div>
                <div>Close within <strong style={{ color: C.ink }}>{data.settings?.close_hours ?? 24} hours</strong></div>
              </div>
              {!data.can_setup && <div style={{ fontSize: '12.5px', color: C.muted, marginTop: '6px' }}>An Investigator or PI changes these.</div>}
            </section>
            <section style={card()}>
              <div style={{ display: 'flex', alignItems: 'center', marginBottom: '10px' }}>
                <h2 style={{ fontSize: '16px', fontWeight: 720, margin: 0, flex: 1 }}>Rules</h2>
                {data.can_setup && <Button small kind="primary" onClick={() => { setRForm({ version: '', link_id: '', operator: '>=', value: '', level: 'urgent', label: '', reason: '' }); setModalErr(''); setRuleOpen(true); }}><i aria-hidden="true" className="ti ti-plus" />Add rule</Button>}
              </div>
              {data.rules.filter((r) => r.active).length === 0 ? <div style={{ fontSize: '13.5px', color: C.inkSoft }}>No rules yet.{data.can_setup ? ' Add one for each answer that needs a quick look, for example severe pain.' : ''}</div>
                : data.rules.filter((r) => r.active).map((r) => {
                  const v = versionOf(r.instrument_version_id);
                  const it = itemOf(r.instrument_version_id, r.link_id);
                  const test = r.operator === '>=' ? 'or higher' : r.operator === '<=' ? 'or lower' : '';
                  return (
                    <div key={r.id} data-testid={`rule-${r.id}`} style={{ padding: '10px 0', borderTop: `1px solid ${C.divider}`, fontSize: '13.5px' }}>
                      <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                        <strong style={{ flex: 1 }}>{r.label}</strong>
                        {r.level === 'urgent' ? <Badge text="Urgent" color={C.red} bg={C.redLight} /> : <Badge text="Review" color={C.amber} bg={C.amberLight} />}
                        {data.can_setup && <Button small kind="ghost" onClick={() => { setRetiring(r); setRetireReason(''); setModalErr(''); }}>Retire</Button>}
                      </div>
                      <div style={{ color: C.inkSoft }}>{v ? `${v.name} v${v.version_label}` : 'Questionnaire'} · {it?.label_en ?? r.link_id}: {valueText(it, r.value)} {test}</div>
                    </div>
                  );
                })}
            </section>
          </div>
        </>
      )}
    </>,
  );
}
