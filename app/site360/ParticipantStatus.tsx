'use client';
// Fix 19: change a participant's status from Site360's participant list. Writes only through
// POST /api/v1/site360/participants/status (the database checks the move, stamps dates and audits it).
// Part 65b: Withdrawn asks which kind of withdrawal (FDA 2008) and goes through POST /api/v1/site360/participants/withdraw.
import { useState } from 'react';
import { apiFetch, ApiClientError } from '../../lib/api/client';

const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', muted: '#8A91A8',
  border: '#E3E6EE', borderStrong: '#CBD0DB', bgCard: '#FFFFFF', bgSoft: '#F7F7FA',
  green: '#1F7A4A', greenLight: '#E3F4EA', red: '#B4232C', redLight: '#FDECEC', blue: '#2349A8', blueLight: '#EAF0FD',
  amber: '#9A5B00', amberLight: '#FDF4E3',
};
const FONT = "'Reddit Sans', system-ui, -apple-system, 'Segoe UI', sans-serif";
const BTN = 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)';

type Key = 'screening' | 'enrolled' | 'randomized' | 'active' | 'follow_up' | 'completed' | 'withdrawn' | 'screen_failed' | 'lost_to_follow_up';

/** 'Screen failed', 'follow-up', 'Enrolled' → one comparable key. Same rule as site360_status_key() in the database. */
export const statusKey = (s?: string | null) => (s ?? '').trim().toLowerCase().replace(/[\s_-]+/g, '_');

const LABEL: Record<Key, string> = {
  screening: 'Screening', enrolled: 'Enrolled', randomized: 'Randomized', active: 'Active', follow_up: 'Follow-up',
  completed: 'Completed', withdrawn: 'Withdrawn', screen_failed: 'Screen failed', lost_to_follow_up: 'Lost to follow-up',
};
export const statusLabel = (s?: string | null) => LABEL[statusKey(s) as Key] ?? (s || 'Not set');

// Forward moves only; must match site360_set_participant_status().
const NEXT: Record<string, Key[]> = {
  '': ['enrolled', 'screen_failed', 'withdrawn'],
  screening: ['enrolled', 'screen_failed', 'withdrawn'],
  enrolled: ['active', 'follow_up', 'completed', 'withdrawn', 'lost_to_follow_up'],
  randomized: ['active', 'follow_up', 'completed', 'withdrawn', 'lost_to_follow_up'],
  active: ['follow_up', 'completed', 'withdrawn', 'lost_to_follow_up'],
  follow_up: ['completed', 'withdrawn', 'lost_to_follow_up'],
};

const NEXT_STEP: Record<Key, string> = {
  screening: '',
  enrolled: 'the enrolment date is set to now, diary windows are created for every active schedule, and you can then invite the participant to Participant360.',
  randomized: '',
  active: 'diary windows stay as they are. You can invite the participant to Participant360 if you haven\'t yet.',
  follow_up: 'diary windows already created stay in place. No new invite is possible from this status.',
  completed: 'unanswered diary windows that haven\'t closed are cancelled. Answers already given are kept. This is final.',
  withdrawn: 'the withdrawal date is set to now, unanswered diary windows that haven\'t closed are cancelled and answers already given are kept. This is final.',
  screen_failed: 'the participant is not enrolled and gets no diary windows. This is final.',
  lost_to_follow_up: 'the withdrawal date is set to now and unanswered diary windows that haven\'t closed are cancelled. This is final.',
};

// Part 65b: kinds of withdrawal. The first two keep the participant in Follow-up (diary continues); the last ends it.
type WithdrawalType = 'treatment_stopped' | 'visits_stopped' | 'consent_withdrawn';
export const WITHDRAWAL_LABEL: Record<WithdrawalType, string> = {
  treatment_stopped: 'Stopped study treatment, still followed up',
  visits_stopped: 'Stopped visits, remote follow-up only',
  consent_withdrawn: 'Withdrew consent for further follow-up',
};
const WITHDRAWAL_NEXT: Record<WithdrawalType, string> = {
  treatment_stopped: 'the status becomes Follow-up. Diary windows and reminders continue. Data already collected is kept.',
  visits_stopped: 'the status becomes Follow-up. No more site visits are expected; diary windows and reminders continue. Data already collected is kept.',
  consent_withdrawn: "the status becomes Withdrawn and the withdrawal date is set to now. Unanswered diary windows that haven't closed are cancelled and reminders stop. Data already collected is kept. This is final.",
};
const IN_TREATMENT = ['enrolled', 'randomized', 'active', 'follow_up'];

type Participant = { id: string; participant_code: string; status?: string | null };

export function ParticipantStatusCell({ participant, badge, onChange }: {
  participant: Participant; badge: React.ReactNode; onChange: () => void;
}) {
  const options = NEXT[statusKey(participant.status)] ?? [];
  const [open, setOpen] = useState<boolean>(false);
  const [to, setTo] = useState<Key | ''>('');
  const [reason, setReason] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [kind, setKind] = useState<WithdrawalType | ''>('');
  const kinds: WithdrawalType[] = IN_TREATMENT.includes(statusKey(participant.status))
    ? ['treatment_stopped', 'visits_stopped', 'consent_withdrawn'] : ['consent_withdrawn'];

  const valid = to !== '' && reason.trim().length >= 3 && (to !== 'withdrawn' || kind !== '');

  function close() { setOpen(false); setTo(''); setReason(''); setError(''); setKind(''); }

  async function save() {
    if (!valid) return;
    setBusy(true); setError('');
    try {
      if (to === 'withdrawn') {
        await apiFetch('/site360/participants/withdraw', {
          method: 'POST', body: JSON.stringify({ participant_id: participant.id, type: kind, reason: reason.trim() }),
        });
      } else {
        await apiFetch('/site360/participants/status', {
          method: 'POST', body: JSON.stringify({ participant_id: participant.id, status: to, reason: reason.trim() }),
        });
      }
      close();
      onChange();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : 'The status could not be changed. Please try again.');
    }
    setBusy(false);
  }

  const field = { display: 'block', width: '100%', marginTop: '6px', fontSize: '14px', padding: '10px 12px', border: `1px solid ${C.borderStrong}`, borderRadius: '12px', fontFamily: FONT, color: C.ink, background: C.bgCard, boxSizing: 'border-box' as const };

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontFamily: FONT }}>
      {badge}
      {options.length > 0 && (
        <button onClick={() => setOpen(true)} aria-label={`Change status of ${participant.participant_code}`} style={{ fontSize: '11.5px', fontWeight: 650, padding: '4px 11px', borderRadius: '999px', border: `1px solid ${C.borderStrong}`, background: C.bgCard, color: C.ink, cursor: 'pointer', fontFamily: FONT, whiteSpace: 'nowrap' }}>
          Change
        </button>
      )}

      {open && (
        <div role="dialog" aria-modal="true" aria-label="Change participant status" style={{ position: 'fixed', inset: 0, background: 'rgba(31,43,77,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
          <div style={{ background: C.bgCard, borderRadius: '20px', padding: '26px', width: '100%', maxWidth: '480px', boxShadow: '0 30px 60px -30px rgba(31,43,77,.5)', fontFamily: FONT, color: C.ink }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '14px' }}>
              <div style={{ fontSize: '18px', fontWeight: 700, letterSpacing: '-0.02em' }}>Change status</div>
              <button onClick={close} aria-label="Close" style={{ background: 'none', border: 'none', fontSize: '22px', cursor: 'pointer', color: C.muted }}>×</button>
            </div>
            <div style={{ fontSize: '13.5px', color: C.inkSoft, lineHeight: 1.55, marginBottom: '14px' }}>
              Participant <strong style={{ color: C.ink }}>{participant.participant_code}</strong> is now <strong style={{ color: C.ink }}>{statusLabel(participant.status)}</strong>.
            </div>
            <label style={{ fontSize: '13px', fontWeight: 600, display: 'block', marginBottom: '12px' }}>
              New status
              <select value={to} onChange={(e) => setTo(e.target.value as Key | '')} style={field}>
                <option value="">Choose a status</option>
                {options.map((k) => <option key={k} value={k}>{k === 'withdrawn' ? 'Withdrawal (choose the kind)' : LABEL[k]}</option>)}
              </select>
            </label>
            {to === 'withdrawn' && (
              <fieldset style={{ border: 'none', padding: 0, margin: '0 0 12px' }}>
                <legend style={{ fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>Kind of withdrawal</legend>
                {kinds.map((k) => (
                  <label key={k} style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '9px 12px', marginBottom: '6px', borderRadius: '12px', cursor: 'pointer', fontSize: '13.5px',
                    border: `1px solid ${kind === k ? C.borderStrong : C.border}`, background: kind === k ? C.bgSoft : C.bgCard }}>
                    <input type="radio" name="withdrawal-kind" checked={kind === k} onChange={() => setKind(k)} style={{ marginTop: '3px' }} />
                    <span>{WITHDRAWAL_LABEL[k]}</span>
                  </label>
                ))}
              </fieldset>
            )}
            <label style={{ fontSize: '13px', fontWeight: 600, display: 'block' }}>
              Reason
              <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={1000}
                placeholder={to === 'enrolled' ? 'For example: consent signed, eligibility confirmed by PI' : 'Why is the status changing?'}
                style={{ ...field, resize: 'vertical' as const }} />
            </label>
            {reason.length > 0 && reason.trim().length < 3 && <div style={{ fontSize: '12px', color: C.red, marginTop: '6px' }}>Give a reason of at least 3 characters.</div>}
            {to !== '' && (to !== 'withdrawn' || kind !== '') && (
              <p style={{ fontSize: '12.5px', color: C.inkFaint, lineHeight: 1.55, margin: '12px 0 0' }}>
                What happens next: {to === 'withdrawn' && kind ? WITHDRAWAL_NEXT[kind] : NEXT_STEP[to]} The change and your reason are recorded in the audit trail.
              </p>
            )}
            {error && <div role="alert" style={{ marginTop: '12px', padding: '10px 12px', borderRadius: '12px', background: C.redLight, color: C.red, fontSize: '13px' }}>{error}</div>}
            <div style={{ display: 'flex', gap: '10px', marginTop: '18px' }}>
              <button onClick={close} style={{ flex: 1, padding: '11px', border: `1px solid ${C.borderStrong}`, borderRadius: '999px', background: C.bgCard, cursor: 'pointer', fontSize: '14px', fontWeight: 600, color: C.ink, fontFamily: FONT }}>Cancel</button>
              <button onClick={() => void save()} disabled={!valid || busy} style={{ flex: 2, padding: '11px', background: BTN, color: '#fff', border: 'none', borderRadius: '999px', cursor: !valid || busy ? 'not-allowed' : 'pointer', fontSize: '14px', fontWeight: 600, fontFamily: FONT, opacity: !valid || busy ? 0.55 : 1, boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)' }}>
                {busy ? 'Saving...' : to === 'withdrawn' ? 'Record withdrawal' : to ? `Change to ${LABEL[to]}` : 'Change status'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
