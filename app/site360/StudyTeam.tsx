'use client';
// Fix 21: the study team for one Site360 study. Lists who works on the study and in what role; site managers add an
// existing site user or end a membership with a reason (POST / PATCH /api/v1/site360/study-team). Nothing is deleted.
// Part 64a: a second tab holds the study's delegation log (DelegationLog.tsx).
import { useCallback, useEffect, useState } from 'react';
import DelegationLog from './DelegationLog';
import { supabase } from '../../lib/supabase';
import { apiFetch } from '../../lib/api/client';
import { SITE360_STUDY_ROLES } from '../../lib/site360Study';

const FONT = "'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif";
const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', muted: '#8A91A8', line: '#E3E6EE', lineSoft: '#EEF0F5', head: '#F7F7FA',
  orange: '#C9470A', peach: '#FDF3EC', green: '#1F7A4A', greenBg: '#E3F4EA', red: '#B4232C', redBg: '#FDECEC', white: '#FFFFFF',
};
const card: React.CSSProperties = { background: C.white, border: `1px solid ${C.line}`, borderRadius: '18px', boxShadow: '0 18px 36px -26px rgba(31,43,77,.42), 0 4px 10px -6px rgba(31,43,77,.10)' };
const primaryBtn = (off: boolean): React.CSSProperties => ({ fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '9px 18px', background: 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)', color: C.white, border: 'none', borderRadius: '999px', cursor: off ? 'not-allowed' : 'pointer', opacity: off ? 0.6 : 1, boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)' });
const secondaryBtn: React.CSSProperties = { fontSize: '13px', fontWeight: 600, fontFamily: FONT, padding: '9px 16px', background: C.white, color: C.ink, border: '1px solid #DDE0E8', borderRadius: '999px', cursor: 'pointer' };
const inputStyle: React.CSSProperties = { width: '100%', boxSizing: 'border-box', fontSize: '14px', fontFamily: FONT, padding: '9px 12px', border: '1px solid #CBD0DB', borderRadius: '12px', background: C.white, color: C.ink };
const label: React.CSSProperties = { display: 'block', fontSize: '13px', fontWeight: 700, color: C.ink, marginBottom: '5px' };

type Member = { id: string; user_id: string; full_name: string | null; email: string | null; role: string | null; added_by: string | null; added_at: string | null; is_active: boolean | null; deactivated_at: string | null; deactivation_reason: string | null };
type SiteUser = { user_id: string; full_name: string | null; email: string | null; role: string; status?: string | null; is_active?: boolean | null };

const day = (t: string | null) => (t ? new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '-');

export default function StudyTeam({ studyUuid, studyCode, canManage, siteUsers }: { studyUuid: string; studyCode: string; canManage: boolean; siteUsers: SiteUser[] }) {
  const [members, setMembers] = useState<Member[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [adding, setAdding] = useState(false);
  const [pick, setPick] = useState({ user_id: '', role: 'CRC' });
  const [ending, setEnding] = useState<Member | null>(null);
  const [endReason, setEndReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState('');
  const [showEnded, setShowEnded] = useState(false);
  const [tab, setTab] = useState<'team' | 'delegation'>('team');

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('study_members')
      .select('id, user_id, full_name, email, role, added_by, added_at, is_active, deactivated_at, deactivation_reason')
      .eq('study_id', studyUuid).order('added_at', { ascending: true });
    if (error) { setLoadError(error.message); return; }
    setLoadError(''); setMembers((data ?? []) as Member[]);
  }, [studyUuid]);
  useEffect(() => { void Promise.resolve().then(load); }, [load]);

  const active = (members ?? []).filter((m) => m.is_active !== false);
  const ended = (members ?? []).filter((m) => m.is_active === false);
  const onTeam = new Set(active.map((m) => m.user_id));
  const candidates = siteUsers.filter((u) => u.user_id && !onTeam.has(u.user_id) && u.is_active !== false && u.status !== 'Inactive');

  async function add() {
    setBusy(true); setFormError('');
    try {
      await apiFetch('/site360/study-team', { method: 'POST', body: JSON.stringify({ study: studyUuid, ...pick }) });
      const who = siteUsers.find((u) => u.user_id === pick.user_id);
      // Reload first so the list already shows the change when the confirmation appears.
      await load();
      setAdding(false); setPick({ user_id: '', role: 'CRC' });
      setNotice({ ok: true, text: `${who?.full_name || who?.email || 'The person'} was added to the ${studyCode} team.` });
    } catch (e) { setFormError((e as Error).message); }
    setBusy(false);
  }
  async function end() {
    if (!ending) return;
    setBusy(true); setFormError('');
    try {
      await apiFetch('/site360/study-team', { method: 'PATCH', body: JSON.stringify({ member_id: ending.id, reason: endReason.trim() }) });
      await load();
      setNotice({ ok: true, text: `${ending.full_name || ending.email} is no longer on the ${studyCode} team. The record is kept.` });
      setEnding(null); setEndReason('');
    } catch (e) { setFormError((e as Error).message); }
    setBusy(false);
  }

  const th: React.CSSProperties = { textAlign: 'left', padding: '10px 14px', fontSize: '11px', fontWeight: 700, color: C.inkFaint, textTransform: 'uppercase', letterSpacing: '.05em' };
  const td: React.CSSProperties = { padding: '12px 14px', fontSize: '13px', color: C.inkSoft, borderTop: `1px solid ${C.lineSoft}` };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', fontFamily: FONT, color: C.ink }}>
      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
        <div>
          <h1 style={{ fontSize: '26px', fontWeight: 740, letterSpacing: '-0.03em', margin: 0 }}>Study team</h1>
          <p style={{ fontSize: '14px', color: C.inkFaint, margin: '4px 0 0' }}>Who works on {studyCode}, in what role, and which tasks the PI has delegated to them.</p>
        </div>
        {tab === 'team' && canManage && <button onClick={() => { setFormError(''); setAdding(true); }} style={primaryBtn(false)}><i className="ti ti-plus" style={{ fontSize: '14px', marginRight: '6px' }} />Add to team</button>}
      </div>

      <div role="tablist" aria-label="Study team views" style={{ display: 'flex', gap: '6px' }}>
        {([['team', 'Team members', 'ti-users'], ['delegation', 'Delegation log', 'ti-list-check']] as const).map(([id, text, icon]) => {
          const on = tab === id;
          return (
            <button key={id} role="tab" aria-selected={on} onClick={() => setTab(id)} style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '13px', fontWeight: on ? 700 : 600, fontFamily: FONT, padding: '7px 14px', borderRadius: '999px', cursor: 'pointer', border: `1px solid ${on ? '#F6D3BC' : '#DDE0E8'}`, background: on ? C.peach : C.white, color: on ? C.orange : C.inkSoft }}>
              <i className={`ti ${icon}`} style={{ fontSize: '15px' }} />{text}
            </button>
          );
        })}
      </div>

      {tab === 'delegation' ? <DelegationLog studyUuid={studyUuid} studyCode={studyCode} /> : <>
      {notice && <div role="status" style={{ display: 'flex', gap: '10px', alignItems: 'center', fontSize: '13px', borderRadius: '12px', padding: '10px 14px', background: notice.ok ? C.greenBg : C.redBg, color: notice.ok ? C.green : C.red }}>
        <span style={{ flex: 1 }}>{notice.text}</span>
        <button onClick={() => setNotice(null)} aria-label="Dismiss" style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '16px', color: 'inherit' }}>×</button>
      </div>}

      {loadError ? <div role="alert" style={{ ...card, padding: '16px', color: C.red, fontSize: '14px' }}>Could not load the study team: {loadError}</div>
        : members === null ? <div style={{ ...card, padding: '2rem', textAlign: 'center', color: C.inkFaint, fontSize: '14px' }}>Loading the study team...</div>
        : (
          <div style={{ ...card, overflow: 'hidden', overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '720px' }}>
              <thead><tr style={{ background: C.head }}>{['Name', 'Study role', 'Added by', 'Added', canManage ? '' : null].filter((h) => h !== null).map((h) => <th key={h || 'act'} style={th}>{h}</th>)}</tr></thead>
              <tbody>
                {active.length === 0 && <tr><td colSpan={5} style={{ ...td, textAlign: 'center', padding: '2rem', color: C.inkFaint }}>{canManage ? 'No one is on this study team yet. Use Add to team.' : 'No one is on this study team yet.'}</td></tr>}
                {active.map((m) => (
                  <tr key={m.id}>
                    <td style={td}><div style={{ fontWeight: 700, color: C.ink }}>{m.full_name || '-'}</div><div style={{ fontSize: '12px', color: C.inkFaint }}>{m.email}</div></td>
                    <td style={td}><span style={{ fontSize: '12px', fontWeight: 700, padding: '3px 10px', borderRadius: '999px', background: C.peach, color: C.orange }}>{m.role || '-'}</span></td>
                    <td style={td}>{m.added_by || '-'}</td>
                    <td style={td}>{day(m.added_at)}</td>
                    {canManage && <td style={{ ...td, textAlign: 'right' }}><button onClick={() => { setFormError(''); setEndReason(''); setEnding(m); }} aria-label={`Remove ${m.full_name || m.email} from the team`} style={{ ...secondaryBtn, padding: '5px 12px', fontSize: '12px' }}>Remove</button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

      {ended.length > 0 && (
        <div>
          <button onClick={() => setShowEnded((v) => !v)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontFamily: FONT, fontSize: '13px', fontWeight: 600, color: C.orange, padding: 0 }}>
            {showEnded ? 'Hide' : 'Show'} ended memberships ({ended.length})
          </button>
          {showEnded && <div style={{ ...card, marginTop: '10px', overflow: 'hidden' }}>
            {ended.map((m) => (
              <div key={m.id} style={{ padding: '12px 16px', borderTop: `1px solid ${C.lineSoft}`, fontSize: '13px', color: C.inkSoft }}>
                <strong style={{ color: C.ink }}>{m.full_name || m.email}</strong> · {m.role} · ended {day(m.deactivated_at)}{m.deactivation_reason ? `: ${m.deactivation_reason}` : ''}
              </div>
            ))}
          </div>}
        </div>
      )}
      </>}

      {adding && (
        <Dialog title="Add to the study team" onClose={() => setAdding(false)}>
          <label style={label} htmlFor="st-person">Person</label>
          <select id="st-person" value={pick.user_id} onChange={(e) => setPick((p) => ({ ...p, user_id: e.target.value }))} style={inputStyle}>
            <option value="">Choose a site user</option>
            {candidates.map((u) => <option key={u.user_id} value={u.user_id}>{u.full_name || u.email} ({u.role})</option>)}
          </select>
          {candidates.length === 0 && <p style={{ fontSize: '13px', color: C.inkFaint, margin: '6px 0 0' }}>Everyone at the site is already on this team. Invite new people in User management first.</p>}
          <label style={{ ...label, marginTop: '12px' }} htmlFor="st-role">Study role</label>
          <select id="st-role" value={pick.role} onChange={(e) => setPick((p) => ({ ...p, role: e.target.value }))} style={inputStyle}>
            {SITE360_STUDY_ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
          <div style={{ fontSize: '13px', color: C.inkSoft, background: C.peach, borderRadius: '12px', padding: '10px 12px', marginTop: '14px' }}><strong>What happens next:</strong> the person is listed on the {studyCode} team with this role. The change is recorded in the audit trail with your name and the time.</div>
          {formError && <div role="alert" style={{ marginTop: '10px', fontSize: '13px', color: C.red, background: C.redBg, borderRadius: '12px', padding: '10px 12px' }}>{formError}</div>}
          <div style={{ display: 'flex', gap: '8px', marginTop: '18px' }}>
            <button onClick={() => setAdding(false)} style={{ ...secondaryBtn, flex: 1 }}>Cancel</button>
            <button onClick={add} disabled={busy || !pick.user_id} style={{ ...primaryBtn(busy || !pick.user_id), flex: 2 }}>{busy ? 'Adding...' : 'Add to team'}</button>
          </div>
        </Dialog>
      )}

      {ending && (
        <Dialog title={`Remove ${ending.full_name || ending.email}`} onClose={() => setEnding(null)}>
          <label style={label} htmlFor="st-reason">Reason</label>
          <textarea id="st-reason" rows={3} value={endReason} onChange={(e) => setEndReason(e.target.value)} placeholder="For example: left the site, moved to another study" style={{ ...inputStyle, resize: 'vertical' }} />
          {endReason.trim().length > 0 && endReason.trim().length < 3 && <p style={{ fontSize: '12px', color: C.red, margin: '4px 0 0' }}>Give a reason of at least 3 characters.</p>}
          <div style={{ fontSize: '13px', color: C.inkSoft, background: C.peach, borderRadius: '12px', padding: '10px 12px', marginTop: '14px' }}><strong>What happens next:</strong> the membership ends now. The record, your reason and the time are kept and shown under ended memberships. The person can be added back later.</div>
          {formError && <div role="alert" style={{ marginTop: '10px', fontSize: '13px', color: C.red, background: C.redBg, borderRadius: '12px', padding: '10px 12px' }}>{formError}</div>}
          <div style={{ display: 'flex', gap: '8px', marginTop: '18px' }}>
            <button onClick={() => setEnding(null)} style={{ ...secondaryBtn, flex: 1 }}>Cancel</button>
            <button onClick={end} disabled={busy || endReason.trim().length < 3} style={{ ...primaryBtn(busy || endReason.trim().length < 3), flex: 2 }}>{busy ? 'Saving...' : 'Remove from team'}</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(31,43,77,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div role="dialog" aria-label={title} style={{ background: C.white, borderRadius: '20px', padding: '24px', width: '100%', maxWidth: '480px', fontFamily: FONT, boxShadow: '0 24px 48px -20px rgba(31,43,77,.38)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <div style={{ fontSize: '19px', fontWeight: 720, letterSpacing: '-0.02em', color: C.ink }}>{title}</div>
          <button onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', fontSize: '22px', cursor: 'pointer', color: C.inkFaint }}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
}
