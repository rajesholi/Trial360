'use client';
// Part 64a: the delegation log of one Site360 study (docs/part64-plan.md). Who may do which study tasks, from when,
// until when, signed by the PI. Coordinators add and end delegations; the PI signs with a password re-check. Nothing is
// edited or deleted: to change a delegation, end it and add a new one. API: /api/v1/site360/delegations.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../../lib/api/client';
import { DELEGATION_SIGNATURE_MEANING, DELEGATION_TASKS, taskLabels, type DelegationRow, type DelegationStatus } from '../../lib/site360Delegation';

const FONT = "'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif";
const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', muted: '#8A91A8', line: '#E3E6EE', lineSoft: '#EEF0F5', head: '#F7F7FA',
  borderStrong: '#CBD0DB', orange: '#C9470A', peach: '#FDF3EC', green: '#1F7A4A', greenBg: '#E3F4EA', red: '#B4232C', redBg: '#FDECEC',
  amber: '#93590A', amberBg: '#FFF4E0', blue: '#2349A8', blueBg: '#EAF0FD', white: '#FFFFFF',
};
const card: React.CSSProperties = { background: C.white, border: `1px solid ${C.line}`, borderRadius: '18px', boxShadow: '0 18px 36px -26px rgba(31,43,77,.42), 0 4px 10px -6px rgba(31,43,77,.10)' };
const primaryBtn = (off: boolean): React.CSSProperties => ({ fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '9px 18px', background: 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)', color: C.white, border: 'none', borderRadius: '999px', cursor: off ? 'not-allowed' : 'pointer', opacity: off ? 0.6 : 1, boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)' });
const secondaryBtn: React.CSSProperties = { fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '9px 16px', background: C.white, color: C.ink, border: '1px solid #DDE0E8', borderRadius: '999px', cursor: 'pointer' };
const inputStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', fontSize: '14px', fontFamily: FONT, padding: '9px 12px', border: `1px solid ${C.borderStrong}`, borderRadius: '12px', background: C.white, color: C.ink };
const label: React.CSSProperties = { display: 'block', fontSize: '13px', fontWeight: 700, color: C.ink, marginBottom: '5px' };
const nextStep: React.CSSProperties = { fontSize: '13px', color: C.inkSoft, background: C.peach, borderRadius: '12px', padding: '10px 12px', marginTop: '14px' };
const errorBox: React.CSSProperties = { marginTop: '10px', fontSize: '13px', color: C.red, background: C.redBg, borderRadius: '12px', padding: '10px 12px' };

type Row = DelegationRow & { status: DelegationStatus; warnings: string[] };
type TeamMember = { user_id: string; full_name: string | null; email: string | null; role: string | null };
type Data = { today: string; can_edit: boolean; can_sign: boolean; delegations: Row[]; team: TeamMember[] };
type AddForm = { staff_user_id: string; role: string; task_codes: string[]; other_task: string; effective_date: string; expiry_date: string };

const STATUS: Record<DelegationStatus, { color: string; bg: string }> = {
  Active: { color: C.green, bg: C.greenBg },
  'Awaiting PI signature': { color: C.amber, bg: C.amberBg },
  'Not started yet': { color: C.blue, bg: C.blueBg },
  Expired: { color: C.red, bg: C.redBg },
  Ended: { color: C.inkFaint, bg: C.head },
};
// Date-only values (YYYY-MM-DD) shown as calendar dates, never shifted by time zone.
const dateOnly = (d: string | null) => {
  if (!d) return '-';
  const [y, m, day] = d.slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, day).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
};
const stamp = (t: string | null) => (t ? new Date(t).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const localToday = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const blankForm = (): AddForm => ({ staff_user_id: '', role: '', task_codes: [], other_task: '', effective_date: localToday(), expiry_date: '' });
const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string));

export default function DelegationLog({ studyUuid, studyCode }: { studyUuid: string; studyCode: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const [modal, setModal] = useState<null | 'add' | 'sign' | 'end'>(null);
  const [form, setForm] = useState<AddForm>(blankForm());
  const [signIds, setSignIds] = useState<string[]>([]);
  const [password, setPassword] = useState('');
  const [ending, setEnding] = useState<Row | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [showEnded, setShowEnded] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await apiFetch<Data>(`/site360/delegations?study=${studyUuid}`);
      setData(d); setLoadError('');
    } catch (e) { setLoadError((e as Error).message); }
  }, [studyUuid]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const open = useMemo(() => (data?.delegations ?? []).filter((d) => !d.ended_at), [data]);
  const ended = useMemo(() => (data?.delegations ?? []).filter((d) => d.ended_at), [data]);
  const awaiting = open.filter((d) => !d.signed_at);
  const withOpen = new Set(open.map((d) => d.staff_user_id));
  const candidates = (data?.team ?? []).filter((m) => !withOpen.has(m.user_id));
  const warnCount = open.filter((d) => d.warnings.length > 0).length;

  const addProblem = !form.staff_user_id ? 'Choose the person'
    : form.task_codes.length === 0 ? 'Choose at least one task'
    : form.task_codes.includes('other') && form.other_task.trim().length < 3 ? 'Describe the other task (at least 3 characters)'
    : !form.effective_date ? 'Enter the start date'
    : form.expiry_date && form.expiry_date < form.effective_date ? 'The end date must be on or after the start date'
    : '';

  function openModal(m: 'add' | 'sign') {
    setFormError(''); setPassword('');
    if (m === 'add') setForm(blankForm());
    if (m === 'sign') setSignIds(awaiting.map((d) => d.id));
    setModal(m);
  }
  function close() { setModal(null); setEnding(null); setPassword(''); setFormError(''); }

  async function add() {
    setBusy(true); setFormError('');
    try {
      await apiFetch('/site360/delegations', { method: 'POST', body: JSON.stringify({
        study: studyUuid, staff_user_id: form.staff_user_id, role: form.role, task_codes: form.task_codes,
        other_task: form.other_task, effective_date: form.effective_date, expiry_date: form.expiry_date || null,
      }) });
      const who = data?.team.find((m) => m.user_id === form.staff_user_id);
      await load();
      close();
      setNotice(`Delegation for ${who?.full_name || who?.email || 'the person'} added. It applies once the PI signs it.`);
    } catch (e) { setFormError((e as Error).message); }
    setBusy(false);
  }
  async function sign() {
    setBusy(true); setFormError('');
    try {
      const r = await apiFetch<{ signed: number }>('/site360/delegations/sign', { method: 'POST', body: JSON.stringify({ study: studyUuid, ids: signIds, password }) });
      await load();
      close();
      setNotice(`You signed ${r.signed} delegation${r.signed === 1 ? '' : 's'}. ${r.signed === 1 ? 'It is' : 'They are'} now in force.`);
    } catch (e) { setFormError((e as Error).message); setPassword(''); }
    setBusy(false);
  }
  async function end() {
    if (!ending) return;
    setBusy(true); setFormError('');
    try {
      await apiFetch(`/site360/delegations/${ending.id}/end`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) });
      const name = ending.staff_name;
      await load();
      close();
      setNotice(`The delegation for ${name} has ended. It stays on the log under ended delegations.`);
    } catch (e) { setFormError((e as Error).message); }
    setBusy(false);
  }

  function printLog() {
    if (!data) return;
    const rows = data.delegations.map((d) => `<tr><td>${esc(d.staff_name || '-')}<br><small>${esc(d.role || '')}</small></td>`
      + `<td>${esc(taskLabels(d.task_codes, d.other_task).join(', '))}</td><td>${esc(dateOnly(d.effective_date))}</td><td>${esc(dateOnly(d.expiry_date))}</td>`
      + `<td>${d.signed_at ? `${esc(d.signed_by_email || '')}<br><small>${esc(stamp(d.signed_at))}</small>` : 'Not signed'}</td>`
      + `<td>${d.ended_at ? `${esc(stamp(d.ended_at))}<br><small>${esc(d.end_reason || '')}</small>` : '-'}</td></tr>`).join('');
    const w = window.open('', '_blank');
    if (!w) { setNotice('Your browser blocked the print window. Allow pop-ups for this site and try again.'); return; }
    w.document.write(`<!DOCTYPE html><html><head><title>Delegation log ${esc(studyCode)}</title><link rel="stylesheet" href="/fonts/fonts.css">`
      + `<style>body{font-family:${FONT.replace(/"/g, '')};color:#1F2B4D;margin:24px}h1{font-size:20px;margin:0 0 4px}p{color:#5F6784;font-size:12px;margin:0 0 16px}`
      + `table{width:100%;border-collapse:collapse;font-size:12px}th,td{border:1px solid #CBD0DB;padding:6px 8px;text-align:left;vertical-align:top}th{background:#F7F7FA}small{color:#5F6784}</style></head>`
      + `<body><h1>Delegation log · ${esc(studyCode)}</h1><p>Printed ${esc(stamp(new Date().toISOString()))}. Signatures are electronic, with a password re-check, and recorded in the Site360 audit trail.</p>`
      + `<table><thead><tr><th>Person and role</th><th>Delegated tasks</th><th>From</th><th>Until</th><th>PI signature</th><th>Ended</th></tr></thead><tbody>${rows || '<tr><td colspan="6">No delegations recorded.</td></tr>'}</tbody></table></body></html>`);
    w.document.close();
    w.focus();
    w.print();
  }

  const th: React.CSSProperties = { textAlign: 'left', padding: '10px 14px', fontSize: '11px', fontWeight: 700, color: C.inkFaint, textTransform: 'uppercase', letterSpacing: '.05em' };
  const td: React.CSSProperties = { padding: '12px 14px', fontSize: '13px', color: C.inkSoft, borderTop: `1px solid ${C.lineSoft}`, verticalAlign: 'top' };
  const badge = (s: DelegationStatus) => <span style={{ fontSize: '11.5px', fontWeight: 700, padding: '3px 10px', borderRadius: '999px', color: STATUS[s].color, background: STATUS[s].bg, whiteSpace: 'nowrap' }}>{s}</span>;
  const canEnd = !!data && (data.can_edit || data.can_sign);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', fontFamily: FONT, color: C.ink }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <p style={{ fontSize: '14px', color: C.inkFaint, margin: 0, maxWidth: '640px' }}>
          Which study tasks each person may do on {studyCode}, signed by the PI. To change a delegation, end it and add a new one.
        </p>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
          {data && data.delegations.length > 0 && <button onClick={printLog} style={secondaryBtn}><i className="ti ti-printer" style={{ fontSize: '14px', marginRight: '6px' }} />Print log</button>}
          {data?.can_sign && awaiting.length > 0 && <button onClick={() => openModal('sign')} style={primaryBtn(false)}><i className="ti ti-signature" style={{ fontSize: '14px', marginRight: '6px' }} />Sign {awaiting.length} as PI</button>}
          {data?.can_edit && <button onClick={() => openModal('add')} style={data.can_sign && awaiting.length > 0 ? secondaryBtn : primaryBtn(false)}><i className="ti ti-plus" style={{ fontSize: '14px', marginRight: '6px' }} />Add delegation</button>}
        </div>
      </div>

      {notice && <div role="status" style={{ display: 'flex', gap: '10px', alignItems: 'center', fontSize: '13px', borderRadius: '12px', padding: '10px 14px', background: C.greenBg, color: C.green }}>
        <span style={{ flex: 1 }}>{notice}</span>
        <button onClick={() => setNotice('')} aria-label="Dismiss" style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '16px', color: 'inherit' }}>×</button>
      </div>}

      {data && (awaiting.length > 0 || warnCount > 0) && (
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          {awaiting.length > 0 && <div style={{ fontSize: '13px', fontWeight: 600, color: C.amber, background: C.amberBg, borderRadius: '12px', padding: '8px 12px' }}><i className="ti ti-clock" style={{ marginRight: '6px' }} />{awaiting.length} awaiting the PI&apos;s signature{data.can_sign ? '' : '. Ask the PI to sign them.'}</div>}
          {warnCount > 0 && <div style={{ fontSize: '13px', fontWeight: 600, color: C.red, background: C.redBg, borderRadius: '12px', padding: '8px 12px' }}><i className="ti ti-alert-triangle" style={{ marginRight: '6px' }} />{warnCount} delegation{warnCount === 1 ? ' needs' : 's need'} attention</div>}
        </div>
      )}

      {loadError ? <div role="alert" style={{ ...card, padding: '16px', color: C.red, fontSize: '14px' }}>Could not load the delegation log: {loadError}</div>
        : data === null ? <div style={{ ...card, padding: '2rem', textAlign: 'center', color: C.inkFaint, fontSize: '14px' }}>Loading the delegation log...</div>
        : (
          <div style={{ ...card, overflow: 'hidden', overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '860px' }}>
              <thead><tr style={{ background: C.head }}>{['Person', 'Delegated tasks', 'Dates', 'Status', 'PI signature', canEnd ? '' : null].filter((h) => h !== null).map((h) => <th key={h || 'act'} style={th}>{h}</th>)}</tr></thead>
              <tbody>
                {open.length === 0 && <tr><td colSpan={6} style={{ ...td, textAlign: 'center', padding: '2rem', color: C.inkFaint }}>
                  <i className="ti ti-list-check" style={{ fontSize: '26px', color: C.muted, display: 'block', marginBottom: '6px' }} />
                  {data.can_edit ? 'No delegations yet. Use Add delegation for each person on the study team.' : 'No delegations recorded yet.'}
                </td></tr>}
                {open.map((d) => (
                  <tr key={d.id}>
                    <td style={td}><div style={{ fontWeight: 700, color: C.ink }}>{d.staff_name || '-'}</div><div style={{ fontSize: '12px', color: C.inkFaint }}>{d.role || d.staff_email}</div></td>
                    <td style={td}>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px' }}>{taskLabels(d.task_codes, d.other_task).map((t) => <span key={t} style={{ fontSize: '12px', padding: '2px 8px', borderRadius: '999px', background: C.head, border: `1px solid ${C.line}`, color: C.ink }}>{t}</span>)}</div>
                      {d.warnings.map((w) => <div key={w} style={{ fontSize: '12px', color: C.red, marginTop: '6px' }}><i className="ti ti-alert-triangle" style={{ marginRight: '4px' }} />{w}</div>)}
                    </td>
                    <td style={{ ...td, whiteSpace: 'nowrap' }}>{dateOnly(d.effective_date)}<div style={{ fontSize: '12px', color: C.inkFaint }}>{d.expiry_date ? `until ${dateOnly(d.expiry_date)}` : 'no end date'}</div></td>
                    <td style={td}>{badge(d.status)}</td>
                    <td style={td}>{d.signed_at ? <><div>{d.signed_by_email}</div><div style={{ fontSize: '12px', color: C.inkFaint }}>{stamp(d.signed_at)}</div></> : '-'}</td>
                    {canEnd && <td style={{ ...td, textAlign: 'right' }}><button onClick={() => { setFormError(''); setReason(''); setEnding(d); setModal('end'); }} aria-label={`End the delegation for ${d.staff_name}`} style={{ ...secondaryBtn, padding: '5px 12px', fontSize: '12px' }}>End</button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

      {ended.length > 0 && (
        <div>
          <button onClick={() => setShowEnded((v) => !v)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontFamily: FONT, fontSize: '13px', fontWeight: 600, color: C.orange, padding: 0 }}>
            {showEnded ? 'Hide' : 'Show'} ended delegations ({ended.length})
          </button>
          {showEnded && <div style={{ ...card, marginTop: '10px', overflow: 'hidden' }}>
            {ended.map((d) => (
              <div key={d.id} style={{ padding: '12px 16px', borderTop: `1px solid ${C.lineSoft}`, fontSize: '13px', color: C.inkSoft }}>
                <strong style={{ color: C.ink }}>{d.staff_name}</strong> · {taskLabels(d.task_codes, d.other_task).join(', ')} · {dateOnly(d.effective_date)} to {dateOnly(d.expiry_date)}
                {' · '}{d.signed_at ? `signed by ${d.signed_by_email}` : 'never signed'} · ended {stamp(d.ended_at)} by {d.ended_by_email}{d.end_reason ? `: ${d.end_reason}` : ''}
              </div>
            ))}
          </div>}
        </div>
      )}

      {modal === 'add' && data && (
        <Dialog title="Add a delegation" onClose={close}>
          <label style={label} htmlFor="dl-person">Person</label>
          <select id="dl-person" value={form.staff_user_id} onChange={(e) => {
            const m = data.team.find((t) => t.user_id === e.target.value);
            setForm((f) => ({ ...f, staff_user_id: e.target.value, role: f.role || m?.role || '' }));
          }} style={inputStyle}>
            <option value="">Choose someone on the study team</option>
            {candidates.map((m) => <option key={m.user_id} value={m.user_id}>{m.full_name || m.email}{m.role ? ` (${m.role})` : ''}</option>)}
          </select>
          {candidates.length === 0 && <p style={{ fontSize: '13px', color: C.inkFaint, margin: '6px 0 0' }}>Everyone on the study team already has a delegation. Add people to the team first, or end a delegation to replace it.</p>}

          <label style={{ ...label, marginTop: '12px' }} htmlFor="dl-role">Role on the study</label>
          <input id="dl-role" value={form.role} maxLength={100} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))} placeholder="For example: Research nurse, Sub-Investigator" style={inputStyle} />

          <div style={{ ...label, marginTop: '12px' }} id="dl-tasks">Delegated tasks</div>
          <div role="group" aria-labelledby="dl-tasks" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(190px,1fr))', gap: '6px' }}>
            {DELEGATION_TASKS.map((t) => {
              const on = form.task_codes.includes(t.code);
              return (
                <label key={t.code} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', color: C.ink, padding: '7px 10px', borderRadius: '10px', cursor: 'pointer', border: `1px solid ${on ? '#F6D3BC' : C.line}`, background: on ? C.peach : C.white }}>
                  <input type="checkbox" checked={on} onChange={() => setForm((f) => ({ ...f, task_codes: on ? f.task_codes.filter((c) => c !== t.code) : [...f.task_codes, t.code] }))} />
                  {t.label}
                </label>
              );
            })}
          </div>
          {form.task_codes.includes('other') && <>
            <label style={{ ...label, marginTop: '12px' }} htmlFor="dl-other">Other task</label>
            <input id="dl-other" value={form.other_task} maxLength={200} onChange={(e) => setForm((f) => ({ ...f, other_task: e.target.value }))} placeholder="Describe the task" style={inputStyle} />
          </>}

          <div style={{ display: 'flex', gap: '10px', marginTop: '12px' }}>
            <div style={{ flex: 1 }}>
              <label style={label} htmlFor="dl-from">Start date</label>
              <input id="dl-from" type="date" value={form.effective_date} onChange={(e) => setForm((f) => ({ ...f, effective_date: e.target.value }))} style={inputStyle} />
            </div>
            <div style={{ flex: 1 }}>
              <label style={label} htmlFor="dl-until">End date (optional)</label>
              <input id="dl-until" type="date" value={form.expiry_date} min={form.effective_date} onChange={(e) => setForm((f) => ({ ...f, expiry_date: e.target.value }))} style={inputStyle} />
            </div>
          </div>
          {addProblem && form.staff_user_id && <p style={{ fontSize: '12px', color: C.red, margin: '6px 0 0' }}>{addProblem}.</p>}

          <div style={nextStep}><strong>What happens next:</strong> the delegation is added as awaiting the PI&apos;s signature. It is in force only once the PI signs it. It is recorded in the audit trail with your name and the time, and can&apos;t be edited afterwards.</div>
          {formError && <div role="alert" style={errorBox}>{formError}</div>}
          <div style={{ display: 'flex', gap: '8px', marginTop: '18px' }}>
            <button onClick={close} style={{ ...secondaryBtn, flex: 1 }}>Cancel</button>
            <button onClick={add} disabled={busy || !!addProblem} style={{ ...primaryBtn(busy || !!addProblem), flex: 2 }}>{busy ? 'Adding...' : 'Add delegation'}</button>
          </div>
        </Dialog>
      )}

      {modal === 'sign' && (
        <Dialog title="Sign the delegation log" onClose={close}>
          <div style={{ fontSize: '13px', color: C.inkSoft, marginBottom: '8px' }}>Choose the delegations to sign:</div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '220px', overflowY: 'auto' }}>
            {awaiting.map((d) => {
              const on = signIds.includes(d.id);
              return (
                <label key={d.id} style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', fontSize: '13px', padding: '8px 10px', borderRadius: '10px', border: `1px solid ${C.line}`, cursor: 'pointer' }}>
                  <input type="checkbox" checked={on} onChange={() => setSignIds((ids) => (on ? ids.filter((i) => i !== d.id) : [...ids, d.id]))} style={{ marginTop: '2px' }} />
                  <span><strong style={{ color: C.ink }}>{d.staff_name}</strong>{d.role ? ` · ${d.role}` : ''}<br /><span style={{ color: C.inkFaint }}>{taskLabels(d.task_codes, d.other_task).join(', ')} · from {dateOnly(d.effective_date)}{d.expiry_date ? ` until ${dateOnly(d.expiry_date)}` : ''}</span>
                    {d.warnings.map((w) => <span key={w} style={{ display: 'block', color: C.red, fontSize: '12px', marginTop: '2px' }}>{w}</span>)}</span>
                </label>
              );
            })}
          </div>
          <div style={{ fontSize: '13px', color: C.ink, background: C.head, borderRadius: '12px', padding: '10px 12px', marginTop: '12px' }}>
            <strong>Meaning of your signature:</strong> {DELEGATION_SIGNATURE_MEANING}
          </div>
          <label style={{ ...label, marginTop: '12px' }} htmlFor="dl-pw">Your password</label>
          <input id="dl-pw" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} style={inputStyle} />
          <div style={nextStep}><strong>What happens next:</strong> your electronic signature is recorded on each chosen delegation with your name and the time, and the delegations are in force from their start date. A signed delegation can&apos;t be changed, only ended.</div>
          {formError && <div role="alert" style={errorBox}>{formError}</div>}
          <div style={{ display: 'flex', gap: '8px', marginTop: '18px' }}>
            <button onClick={close} style={{ ...secondaryBtn, flex: 1 }}>Cancel</button>
            <button onClick={sign} disabled={busy || signIds.length === 0 || !password} style={{ ...primaryBtn(busy || signIds.length === 0 || !password), flex: 2 }}>{busy ? 'Signing...' : `Sign ${signIds.length}`}</button>
          </div>
        </Dialog>
      )}

      {modal === 'end' && ending && (
        <Dialog title={`End the delegation for ${ending.staff_name}`} onClose={close}>
          <label style={label} htmlFor="dl-reason">Reason</label>
          <textarea id="dl-reason" rows={3} value={reason} maxLength={2000} onChange={(e) => setReason(e.target.value)} placeholder="For example: left the site, tasks changed, delegation expired" style={{ ...inputStyle, resize: 'vertical' }} />
          {reason.trim().length > 0 && reason.trim().length < 3 && <p style={{ fontSize: '12px', color: C.red, margin: '4px 0 0' }}>Give a reason of at least 3 characters.</p>}
          <div style={nextStep}><strong>What happens next:</strong> the delegation ends now. It stays on the log with your reason and the time, under ended delegations. You can then add a new delegation for this person if needed.</div>
          {formError && <div role="alert" style={errorBox}>{formError}</div>}
          <div style={{ display: 'flex', gap: '8px', marginTop: '18px' }}>
            <button onClick={close} style={{ ...secondaryBtn, flex: 1 }}>Cancel</button>
            <button onClick={end} disabled={busy || reason.trim().length < 3} style={{ ...primaryBtn(busy || reason.trim().length < 3), flex: 2 }}>{busy ? 'Saving...' : 'End delegation'}</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(31,43,77,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div role="dialog" aria-modal="true" aria-label={title} style={{ background: C.white, borderRadius: '20px', padding: '24px', width: '100%', maxWidth: '620px', maxHeight: '88vh', overflowY: 'auto', fontFamily: FONT, boxShadow: '0 24px 48px -20px rgba(31,43,77,.38)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <div style={{ fontSize: '19px', fontWeight: 720, letterSpacing: '-0.02em', color: C.ink }}>{title}</div>
          <button onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', fontSize: '22px', cursor: 'pointer', color: C.inkFaint }}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
}
