'use client';
// Part 69d (docs/part69-plan.md, D230 to D232): the study's tasks at this site. A task is assigned to a member of the
// study team (picked from the team, never typed), may point at a participant, and is completed or cancelled with a
// reason, never deleted. Every change goes through /api/v1/site360/tasks and is in the Site360 audit trail.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { apiFetch } from '../../lib/api/client';

const FONT = "'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif";
const MONO = "'IBM Plex Mono',ui-monospace,monospace";
const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', muted: '#8A91A8', line: '#E3E6EE', lineSoft: '#EEF0F5', head: '#F7F7FA',
  orange: '#C9470A', peach: '#FDF3EC', green: '#1F7A4A', greenBg: '#E3F4EA', red: '#B4232C', redBg: '#FDECEC',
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
const pill = (text: string, color: string, bg: string) => <span style={{ fontSize: '11.5px', fontWeight: 700, padding: '2px 9px', borderRadius: '999px', color, background: bg, whiteSpace: 'nowrap' }}>{text}</span>;

type Task = { id: string; title: string; description: string | null; priority: 'High' | 'Medium' | 'Low'; due_date: string | null; status: 'Open' | 'Completed' | 'Cancelled';
  assigned_to: string | null; assigned_to_name: string | null; linked_panel: string | null; participant_id: string | null; occurrence_key: string | null; row_version: number;
  created_by_email: string | null; created_at: string; completed_at: string | null; cancelled_at: string | null; cancel_reason: string | null };
type Member = { user_id: string; name: string; role: string | null };
type Data = { tasks: Task[]; team: Member[]; me: string; can: { write: boolean } };
type Participant = { id: string; participant_code: string | null };
type Form = { title: string; description: string; priority: 'High' | 'Medium' | 'Low'; due_date: string; assigned_to: string; participant_id: string; linked_panel: string; reason: string };
type Filter = 'mine' | 'open' | 'done' | 'cancelled';

const PRIORITY: Record<string, [string, string]> = { High: [C.red, C.redBg], Medium: [C.amber, C.amberBg], Low: [C.inkFaint, C.grey] };
const STATUS: Record<string, [string, string]> = { Open: [C.blue, C.blueBg], Completed: [C.green, C.greenBg], Cancelled: [C.inkFaint, C.grey] };
const PANELS = ['', 'ISF', 'Participants', 'Visits & follow-ups', 'Safety Reporting', 'Protocol deviations', 'Monitoring Visits', 'IP & Supplies', 'Payments'];
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const fmt = (iso: string | null) => iso ? new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : '-';
const emptyForm = (): Form => ({ title: '', description: '', priority: 'Medium', due_date: '', assigned_to: '', participant_id: '', linked_panel: '', reason: '' });

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(31,43,77,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div role="dialog" aria-modal="true" aria-label={title} style={{ background: C.white, borderRadius: '20px', padding: '24px', width: '100%', maxWidth: '540px', maxHeight: '90vh', overflowY: 'auto', fontFamily: FONT, boxShadow: '0 24px 48px -20px rgba(31,43,77,.38)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h2 style={{ fontSize: '19px', fontWeight: 720, letterSpacing: '-0.02em', color: C.ink, margin: 0 }}>{title}</h2>
          <button onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', fontSize: '22px', cursor: 'pointer', color: C.inkFaint }}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
}
const Next = ({ children }: { children: React.ReactNode }) => <p style={{ fontSize: '13px', color: C.inkSoft, background: C.peach, borderRadius: '12px', padding: '10px 12px', margin: '14px 0 0' }}><strong>What happens next:</strong> {children}</p>;

export default function Tasks({ studyId, studyCode, participants, onChanged, onOpenParticipant }: {
  studyId: string; studyCode: string; participants: Participant[]; onChanged: () => void; onOpenParticipant: (id: string) => void;
}) {
  const [data, setData] = useState<Data | null>(null);
  const [loadErr, setLoadErr] = useState('');
  const [filter, setFilter] = useState<Filter>('mine');
  const [dialog, setDialog] = useState<null | { kind: 'form'; task: Task | null } | { kind: 'cancel'; task: Task }>(null);
  const [form, setForm] = useState<Form>(emptyForm());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try { setData(await apiFetch<Data>(`/site360/tasks?study=${studyId}`, { cache: 'no-store' })); setLoadErr(''); }
    catch (e) { setLoadErr(e instanceof Error ? e.message : 'Tasks could not be loaded'); }
  }, [studyId]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const codeOf = useMemo(() => new Map(participants.map((p) => [p.id, p.participant_code ?? 'Participant'])), [participants]);
  const today = todayIso();
  const tasks = data?.tasks ?? [];
  const shown = tasks.filter((t) => filter === 'mine' ? t.status === 'Open' && t.assigned_to === data?.me : filter === 'open' ? t.status === 'Open' : filter === 'done' ? t.status === 'Completed' : t.status === 'Cancelled');
  const counts = { mine: tasks.filter((t) => t.status === 'Open' && t.assigned_to === data?.me).length, open: tasks.filter((t) => t.status === 'Open').length,
    done: tasks.filter((t) => t.status === 'Completed').length, cancelled: tasks.filter((t) => t.status === 'Cancelled').length };
  const canWrite = !!data?.can.write;

  const openForm = (task: Task | null) => {
    setForm(task ? { title: task.title, description: task.description ?? '', priority: task.priority, due_date: task.due_date ?? '', assigned_to: task.assigned_to ?? '',
      participant_id: task.participant_id ?? '', linked_panel: task.linked_panel ?? '', reason: '' } : emptyForm());
    setErr(''); setDialog({ kind: 'form', task });
  };
  async function send(method: 'POST' | 'PATCH', body: Record<string, unknown>, done: string) {
    setBusy(true); setErr('');
    try { await apiFetch('/site360/tasks', { method, body: JSON.stringify(body) }); setDialog(null); setNotice(done); await load(); onChanged(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Could not save. Try again.'); }
    finally { setBusy(false); }
  }
  const fields = () => ({ study: studyId, title: form.title.trim(), description: form.description.trim(), priority: form.priority, due_date: form.due_date || null,
    assigned_to: form.assigned_to || null, participant_id: form.participant_id || null, linked_panel: form.linked_panel });
  const nameOf = (uid: string) => data?.team.find((m) => m.user_id === uid)?.name ?? 'them';
  async function setStatus(t: Task, status: 'Open' | 'Completed') {
    setNotice('');
    try { await apiFetch('/site360/tasks', { method: 'PATCH', body: JSON.stringify({ action: 'status', id: t.id, row_version: t.row_version, status }) }); setNotice(status === 'Completed' ? `"${t.title}" completed.` : `"${t.title}" reopened.`); await load(); onChanged(); }
    catch (e) { setNotice(''); setLoadErr(e instanceof Error ? e.message : 'Could not save'); }
  }

  const formOk = form.title.trim().length >= 3 && form.title.trim().length <= 200;
  const editing = dialog?.kind === 'form' ? dialog.task : null;
  const assigneeGone = !!editing?.assigned_to && !data?.team.some((m) => m.user_id === editing.assigned_to);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', fontFamily: FONT }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
        <div style={{ flex: 1 }}>
          <h1 style={{ fontSize: '26px', fontWeight: 740, letterSpacing: '-0.03em', color: C.ink, margin: 0 }}>Tasks</h1>
          <p style={{ fontSize: '14px', color: C.inkFaint, margin: '4px 0 0' }}>{studyCode} · Assign work to the study team. Tasks are completed or cancelled, never deleted.</p>
        </div>
        {canWrite && <button onClick={() => openForm(null)} style={primaryBtn()}>+ Add task</button>}
      </div>
      {notice && <div role="status" style={{ display: 'flex', gap: '10px', alignItems: 'center', fontSize: '13.5px', borderRadius: '12px', padding: '10px 14px', background: C.greenBg, color: C.green }}>
        <span style={{ flex: 1 }}>{notice}</span><button onClick={() => setNotice('')} aria-label="Dismiss" style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '16px', color: 'inherit' }}>×</button>
      </div>}
      {loadErr && <div role="alert" style={{ ...card, padding: '12px 16px', color: C.red, fontSize: '13.5px' }}>{loadErr}</div>}
      {data && !canWrite && <div style={{ fontSize: '13px', color: C.inkSoft, background: C.lineSoft, borderRadius: '12px', padding: '10px 14px' }}>Your role can view tasks but not change them.</div>}
      <div role="tablist" aria-label="Tasks" style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
        {([['mine', 'My tasks'], ['open', 'All open'], ['done', 'Completed'], ['cancelled', 'Cancelled']] as const).map(([k, l]) => (
          <button key={k} role="tab" aria-selected={filter === k} onClick={() => setFilter(k)} style={{ ...secondaryBtn, ...(filter === k ? { background: C.peach, color: C.orange, borderColor: 'rgba(241,89,15,.45)' } : {}) }}>{l} ({counts[k]})</button>
        ))}
      </div>
      {!data && !loadErr && <div style={{ ...card, padding: '2rem', textAlign: 'center', color: C.inkFaint, fontSize: '14px' }}>Loading tasks...</div>}
      {data && (
        <div style={{ ...card, padding: 0, overflow: 'hidden', overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead><tr>{['', 'Task', 'Priority', 'Due', 'Assigned to', 'Status', ''].map((h, i) => <th key={i} style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {shown.length === 0 ? <tr><td colSpan={7} style={{ ...td, textAlign: 'center', padding: '2.25rem', color: C.inkFaint }}>
                {filter === 'mine' ? 'No open tasks assigned to you.' : filter === 'open' ? 'No open tasks.' : filter === 'done' ? 'No completed tasks.' : 'No cancelled tasks.'}
              </td></tr> : shown.map((t) => (
                <tr key={t.id} style={{ opacity: t.status === 'Open' ? 1 : 0.7 }}>
                  <td style={{ ...td, width: '36px' }}>{t.status !== 'Cancelled' && <input type="checkbox" checked={t.status === 'Completed'} disabled={!canWrite}
                    aria-label={t.status === 'Completed' ? `Reopen ${t.title}` : `Complete ${t.title}`} onChange={() => void setStatus(t, t.status === 'Completed' ? 'Open' : 'Completed')} style={{ cursor: canWrite ? 'pointer' : 'default' }} />}</td>
                  <td style={td}>
                    <div style={{ fontWeight: 600, color: C.ink, textDecoration: t.status === 'Completed' ? 'line-through' : 'none' }}>{t.title}</div>
                    <div style={{ fontSize: '12px', color: C.inkFaint, display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '2px' }}>
                      {t.participant_id && <button onClick={() => onOpenParticipant(t.participant_id!)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: MONO, fontSize: '12px', color: C.orange, fontWeight: 700 }}>{codeOf.get(t.participant_id) ?? 'Participant'}</button>}
                      {t.linked_panel && <span>{t.linked_panel}</span>}
                      {t.description && <span>{t.description}</span>}
                      {t.status === 'Cancelled' && t.cancel_reason && <span>Cancelled: {t.cancel_reason}</span>}
                    </div>
                  </td>
                  <td style={td}>{pill(t.priority, ...(PRIORITY[t.priority] ?? PRIORITY.Low))}</td>
                  <td style={{ ...td, whiteSpace: 'nowrap', color: t.status === 'Open' && t.due_date && t.due_date < today ? C.red : C.inkSoft, fontWeight: t.status === 'Open' && t.due_date && t.due_date < today ? 700 : 400 }}>{fmt(t.due_date)}</td>
                  <td style={td}>{t.assigned_to_name ?? <span style={{ color: C.muted }}>Not assigned</span>}{t.assigned_to === data.me && <span style={{ fontSize: '11.5px', color: C.orange, fontWeight: 700 }}> (you)</span>}</td>
                  <td style={td}>{pill(t.status, ...(STATUS[t.status] ?? STATUS.Open))}</td>
                  <td style={{ ...td, textAlign: 'right', whiteSpace: 'nowrap' }}>{canWrite && t.status === 'Open' && <span style={{ display: 'inline-flex', gap: '6px' }}>
                    <button onClick={() => openForm(t)} aria-label={`Edit ${t.title}`} style={smallBtn}>Edit</button>
                    <button onClick={() => { setForm({ ...emptyForm(), reason: '' }); setErr(''); setDialog({ kind: 'cancel', task: t }); }} aria-label={`Cancel ${t.title}`} style={{ ...smallBtn, color: C.red }}>Cancel</button>
                  </span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {dialog?.kind === 'form' && data && (
        <Dialog title={editing ? 'Edit task' : 'Add task'} onClose={() => setDialog(null)}>
          <label htmlFor="tk-title" style={labelStyle}>Task</label>
          <input id="tk-title" value={form.title} maxLength={200} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="For example: Order lab kits for C3D1" style={inputStyle} />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <div><label htmlFor="tk-pri" style={labelStyle}>Priority</label>
              <select id="tk-pri" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as Form['priority'] })} style={inputStyle}>{['High', 'Medium', 'Low'].map((p) => <option key={p}>{p}</option>)}</select></div>
            <div><label htmlFor="tk-due" style={labelStyle}>Due date (optional)</label>
              <input id="tk-due" type="date" value={form.due_date} onChange={(e) => setForm({ ...form, due_date: e.target.value })} style={inputStyle} /></div>
          </div>
          <label htmlFor="tk-to" style={labelStyle}>Assign to</label>
          <select id="tk-to" value={form.assigned_to} onChange={(e) => setForm({ ...form, assigned_to: e.target.value })} style={inputStyle}>
            <option value="">Not assigned</option>
            {data.team.map((m) => <option key={m.user_id} value={m.user_id}>{m.name}{m.role ? ` (${m.role})` : ''}{m.user_id === data.me ? ' · you' : ''}</option>)}
          </select>
          {data.team.length === 0 && <div style={{ fontSize: '12px', color: C.inkFaint, marginTop: '4px' }}>No one is on this study&rsquo;s team yet. Add people in Study team to assign tasks to them.</div>}
          {assigneeGone && <div style={{ fontSize: '12px', color: C.amber, marginTop: '4px' }}>{editing?.assigned_to_name} is no longer on the study team. Choose someone else or Not assigned.</div>}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <div><label htmlFor="tk-p" style={labelStyle}>Participant (optional)</label>
              <select id="tk-p" value={form.participant_id} onChange={(e) => setForm({ ...form, participant_id: e.target.value })} style={inputStyle}>
                <option value="">None</option>{participants.map((p) => <option key={p.id} value={p.id}>{p.participant_code ?? p.id.slice(0, 8)}</option>)}
              </select></div>
            <div><label htmlFor="tk-panel" style={labelStyle}>Page (optional)</label>
              <select id="tk-panel" value={form.linked_panel} onChange={(e) => setForm({ ...form, linked_panel: e.target.value })} style={inputStyle}>{PANELS.map((p) => <option key={p} value={p}>{p || 'None'}</option>)}</select></div>
          </div>
          <label htmlFor="tk-desc" style={labelStyle}>Details (optional)</label>
          <textarea id="tk-desc" rows={2} value={form.description} maxLength={2000} onChange={(e) => setForm({ ...form, description: e.target.value })} style={{ ...inputStyle, resize: 'vertical' }} />
          {editing && <><label htmlFor="tk-reason" style={labelStyle}>Reason for the change (optional)</label>
            <input id="tk-reason" value={form.reason} maxLength={1000} onChange={(e) => setForm({ ...form, reason: e.target.value })} style={inputStyle} /></>}
          <Next>{form.assigned_to ? `the task shows in ${nameOf(form.assigned_to)}'s My tasks and on their Summary.` : 'the task shows in All open for the study team.'} Your name and the time are recorded.</Next>
          {err && <p role="alert" style={{ color: C.red, fontSize: '13.5px', margin: '10px 0 0' }}>{err}</p>}
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '16px' }}>
            <button onClick={() => setDialog(null)} style={secondaryBtn}>Cancel</button>
            <button disabled={busy || !formOk || assigneeGone && form.assigned_to === editing?.assigned_to} style={primaryBtn(busy || !formOk || (assigneeGone && form.assigned_to === editing?.assigned_to))}
              onClick={() => void (editing
                ? send('PATCH', { action: 'edit', id: editing.id, row_version: editing.row_version, reason: form.reason.trim(), ...fields() }, `"${form.title.trim()}" saved.`)
                : send('POST', fields(), `"${form.title.trim()}" added${form.assigned_to ? ` for ${nameOf(form.assigned_to)}` : ''}.`))}>
              {busy ? 'Saving...' : editing ? 'Save changes' : 'Add task'}
            </button>
          </div>
        </Dialog>
      )}

      {dialog?.kind === 'cancel' && (
        <Dialog title="Cancel task" onClose={() => setDialog(null)}>
          <p style={{ fontSize: '13.5px', color: C.inkSoft, margin: '8px 0 0' }}>{dialog.task.title}</p>
          <label htmlFor="tk-cancel" style={labelStyle}>Reason</label>
          <input id="tk-cancel" value={form.reason} maxLength={1000} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="For example: no longer needed, visit moved" style={inputStyle} />
          <Next>the task is kept as Cancelled with your reason (never deleted) and leaves the open lists.</Next>
          {err && <p role="alert" style={{ color: C.red, fontSize: '13.5px', margin: '10px 0 0' }}>{err}</p>}
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '16px' }}>
            <button onClick={() => setDialog(null)} style={secondaryBtn}>Keep task</button>
            <button disabled={busy || form.reason.trim().length < 3} style={{ ...primaryBtn(busy || form.reason.trim().length < 3), background: C.red, boxShadow: 'none' }}
              onClick={() => void send('PATCH', { action: 'status', id: dialog.task.id, row_version: dialog.task.row_version, status: 'Cancelled', reason: form.reason.trim() }, `"${dialog.task.title}" cancelled.`)}>
              {busy ? 'Saving...' : 'Cancel task'}
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
