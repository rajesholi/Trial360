'use client';
// Part 45 (P45-1): Participant360 account status and invite, shown in Site360's participant list. Reads only
// Participant360's own p360_accounts (row-level security: staff who can work with the participant) and writes only
// through POST /api/v1/p360/invites.
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { apiFetch, ApiClientError } from '../../lib/api/client';

const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', muted: '#8A91A8',
  orange: '#C9470A', peach: '#FDF3EC', border: '#E3E6EE', borderStrong: '#CBD0DB', bgCard: '#FFFFFF', bgSoft: '#F7F7FA',
  green: '#1F7A4A', greenLight: '#E3F4EA', red: '#B4232C', redLight: '#FDECEC', blue: '#2349A8', blueLight: '#EAF0FD',
};
const FONT = "'Reddit Sans', system-ui, -apple-system, 'Segoe UI', sans-serif";
const BTN = 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)';

export type P360AccountStatus = 'invited' | 'active' | 'disabled';
type Row = { participant_id: string; status: P360AccountStatus; invited_at: string | null; activated_at: string | null };

/** Participant360 account status for the participants on screen. */
export function useP360Accounts(participantIds: string[]) {
  const [accounts, setAccounts] = useState<Record<string, Row>>({});
  const key = participantIds.join(',');
  const reload = useCallback(async () => {
    if (!key) { setAccounts({}); return; }
    const { data } = await supabase.from('p360_accounts').select('participant_id, status, invited_at, activated_at').in('participant_id', key.split(','));
    setAccounts(Object.fromEntries((data ?? []).map((r: Row) => [r.participant_id, r])));
  }, [key]);
  useEffect(() => { void reload(); }, [reload]);
  return { accounts, reload };
}

type Participant = { id: string; participant_code: string; email?: string | null; status?: string | null; language_preference?: string | null };

const pill = (text: string, color: string, bg: string) => (
  <span style={{ fontSize: '11.5px', fontWeight: 700, padding: '3px 10px', borderRadius: '999px', color, background: bg, whiteSpace: 'nowrap', fontFamily: FONT }}>{text}</span>
);

export function P360InviteCell({ participant, account, onChange }: { participant: Participant; account?: Row; onChange: () => void }) {
  const [open, setOpen] = useState<boolean>(false);
  const [language, setLanguage] = useState<'en' | 'es'>(participant.language_preference === 'es' ? 'es' : 'en');
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [result, setResult] = useState<{ sent_to: string; email_sent: boolean; link?: string; expires_at: string } | null>(null);
  const [copied, setCopied] = useState<boolean>(false);

  const enrolled = ['enrolled', 'active', 'randomized'].includes((participant.status ?? '').toLowerCase());
  const hasEmail = !!participant.email?.trim();
  const status = account?.status;

  async function send() {
    setBusy(true); setError('');
    try {
      const r = await apiFetch<{ sent_to: string; email_sent: boolean; link?: string; expires_at: string }>('/p360/invites', {
        method: 'POST', body: JSON.stringify({ participant_id: participant.id, language }),
      });
      setResult(r);
      onChange();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : 'The invite could not be sent. Please try again.');
    }
    setBusy(false);
  }

  function close() { setOpen(false); setResult(null); setError(''); setCopied(false); }

  let chip;
  if (status === 'active') chip = pill('Active', C.green, C.greenLight);
  else if (status === 'invited') chip = pill('Invited', C.blue, C.blueLight);
  else if (status === 'disabled') chip = pill('Disabled', C.red, C.redLight);
  else chip = pill('Not invited', C.inkFaint, C.bgSoft);

  const canInvite = enrolled && hasEmail && status !== 'active' && status !== 'disabled';
  const why = !enrolled ? 'Invite becomes available when the participant is Enrolled or Active.' : !hasEmail ? 'Add an email address to invite this participant.' : '';

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontFamily: FONT }}>
      {chip}
      {canInvite && (
        <button onClick={() => setOpen(true)} style={{ fontSize: '11.5px', fontWeight: 650, padding: '4px 11px', borderRadius: '999px', border: `1px solid ${C.borderStrong}`, background: C.bgCard, color: C.ink, cursor: 'pointer', fontFamily: FONT }}>
          {status === 'invited' ? 'Resend invite' : 'Invite'}
        </button>
      )}
      {!canInvite && why && status !== 'active' && <span title={why} style={{ fontSize: '11px', color: C.muted }}><i className="ti ti-info-circle" /></span>}

      {open && (
        <div role="dialog" aria-modal="true" aria-label="Invite to Participant360" style={{ position: 'fixed', inset: 0, background: 'rgba(31,43,77,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
          <div style={{ background: C.bgCard, borderRadius: '20px', padding: '26px', width: '100%', maxWidth: '480px', boxShadow: '0 30px 60px -30px rgba(31,43,77,.5)', fontFamily: FONT, color: C.ink }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '14px' }}>
              <div style={{ fontSize: '18px', fontWeight: 700, letterSpacing: '-0.02em' }}>Invite to Participant360</div>
              <button onClick={close} aria-label="Close" style={{ background: 'none', border: 'none', fontSize: '22px', cursor: 'pointer', color: C.muted }}>×</button>
            </div>
            {result ? (
              <>
                <div role="status" style={{ padding: '12px 14px', borderRadius: '14px', background: C.greenLight, color: C.green, fontSize: '13.5px', lineHeight: 1.5, marginBottom: '14px' }}>
                  {result.email_sent ? `Invite emailed to ${result.sent_to}. The link works once and expires on ${new Date(result.expires_at).toLocaleDateString()}.` : `The invite is ready, but the email could not be sent. Give the participant this link in person or by a secure message. It works once and expires on ${new Date(result.expires_at).toLocaleDateString()}.`}
                </div>
                {result.link && (
                  <div style={{ display: 'flex', gap: '8px', marginBottom: '14px' }}>
                    <input readOnly value={result.link} aria-label="Invite link" style={{ flex: 1, fontSize: '12px', padding: '9px 12px', border: `1px solid ${C.borderStrong}`, borderRadius: '12px', fontFamily: FONT, color: C.ink }} />
                    <button onClick={() => { void navigator.clipboard.writeText(result.link ?? ''); setCopied(true); }} style={{ fontSize: '12.5px', fontWeight: 650, padding: '8px 14px', borderRadius: '999px', border: `1px solid ${C.borderStrong}`, background: C.bgCard, cursor: 'pointer', fontFamily: FONT }}>{copied ? 'Copied' : 'Copy'}</button>
                  </div>
                )}
                <button onClick={close} style={{ width: '100%', padding: '11px', border: `1px solid ${C.borderStrong}`, borderRadius: '999px', background: C.bgCard, cursor: 'pointer', fontSize: '14px', fontWeight: 600, color: C.ink, fontFamily: FONT }}>Done</button>
              </>
            ) : (
              <>
                <div style={{ fontSize: '13.5px', color: C.inkSoft, lineHeight: 1.55, marginBottom: '14px' }}>
                  Participant <strong style={{ color: C.ink }}>{participant.participant_code}</strong> will get an email at <strong style={{ color: C.ink }}>{participant.email}</strong> to set up their Participant360 account.
                </div>
                <label style={{ fontSize: '13px', fontWeight: 600, display: 'block', marginBottom: '6px' }}>
                  Email language
                  <select value={language} onChange={(e) => setLanguage(e.target.value === 'es' ? 'es' : 'en')} style={{ display: 'block', width: '100%', marginTop: '6px', fontSize: '14px', padding: '10px 12px', border: `1px solid ${C.borderStrong}`, borderRadius: '12px', fontFamily: FONT, color: C.ink, background: C.bgCard }}>
                    <option value="en">English</option>
                    <option value="es">Español</option>
                  </select>
                </label>
                <p style={{ fontSize: '12.5px', color: C.inkFaint, lineHeight: 1.55, margin: '12px 0 0' }}>
                  What happens next: the participant gets a link that works once and expires in 7 days. {status === 'invited' ? 'The earlier link stops working. ' : ''}The invite is recorded in the Participant360 audit trail.
                </p>
                {error && <div role="alert" style={{ marginTop: '12px', padding: '10px 12px', borderRadius: '12px', background: C.redLight, color: C.red, fontSize: '13px' }}>{error}</div>}
                <div style={{ display: 'flex', gap: '10px', marginTop: '18px' }}>
                  <button onClick={close} style={{ flex: 1, padding: '11px', border: `1px solid ${C.borderStrong}`, borderRadius: '999px', background: C.bgCard, cursor: 'pointer', fontSize: '14px', fontWeight: 600, color: C.ink, fontFamily: FONT }}>Cancel</button>
                  <button onClick={() => void send()} disabled={busy} style={{ flex: 2, padding: '11px', background: BTN, color: '#fff', border: 'none', borderRadius: '999px', cursor: busy ? 'not-allowed' : 'pointer', fontSize: '14px', fontWeight: 600, fontFamily: FONT, opacity: busy ? 0.7 : 1, boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)' }}>
                    {busy ? 'Sending...' : status === 'invited' ? 'Send new invite' : 'Send invite'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
