'use client';
// Fix 24: full-page notice when the browser's shared login is not (or is no longer) this page's Site360 user.
// It covers the page so nothing can be saved under the wrong name. Used by the Site360 workspace and the ISF.
import { signOutTo } from '../../lib/useAccountWatch';

const C = { text: '#1F2B4D', textSec: '#4A5370', textMuted: '#5F6784', border: '#E3E6EE', orange: '#C9470A' };
const FONT = "'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif";
const PRIMARY_BG = 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)';

export type AccountNoticeKind = 'not-site360' | 'switched' | 'signed-out';

export default function AccountNotice({ kind, email, wasEmail }: { kind: AccountNoticeKind; email?: string | null; wasEmail?: string | null }) {
  const title = kind === 'not-site360' ? "This account isn't set up for Site360"
    : kind === 'switched' ? 'Another tab signed in as a different account'
    : 'You were signed out in another tab';
  const body = kind === 'not-site360'
    ? <>You are signed in as <b>{email || 'an account'}</b>, which is not a Site360 site user. TMF360 and Site360 share one sign-in per browser, so a TMF360 sign-in in another tab shows here too.</>
    : kind === 'switched'
      ? <>This page was opened as <b>{wasEmail || 'you'}</b>, but this browser is now signed in as <b>{email || 'another account'}</b>. The page is paused so nothing is saved under the wrong name.</>
      : <>This browser has no one signed in now, so this page is paused.</>;
  const signedOut = kind === 'signed-out';
  const btn: React.CSSProperties = { border: 'none', borderRadius: '999px', padding: '10px 22px', cursor: 'pointer', fontSize: '14px', fontWeight: 600, fontFamily: FONT };
  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="account-notice-title"
      style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(251,248,245,.96)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', fontFamily: FONT }}>
      <div style={{ maxWidth: '460px', background: '#FFFFFF', border: `1px solid ${C.border}`, borderRadius: '20px', padding: '28px 30px', boxShadow: '0 18px 36px -26px rgba(31,43,77,.42), 0 4px 10px -6px rgba(31,43,77,.10)', color: C.textSec, fontSize: '14px', lineHeight: 1.5 }}>
        <div id="account-notice-title" style={{ fontSize: '18px', fontWeight: 700, color: C.text, marginBottom: '8px' }}>{title}</div>
        <div style={{ marginBottom: '10px' }}>{body}</div>
        <div style={{ fontSize: '13px', color: C.textMuted, marginBottom: '18px' }}>
          What happens next: {signedOut
            ? 'Sign in opens the Site360 login. Sign in with your Site360 account to carry on.'
            : 'Sign out ends this sign-in in every tab of this browser (including TMF360) and opens the Site360 login. To use both products at once, open one of them in a private window.'}
        </div>
        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          {signedOut
            ? <button onClick={() => { window.location.href = '/site360/login'; }} style={{ ...btn, background: PRIMARY_BG, color: '#fff' }}>Sign in</button>
            : <button onClick={() => void signOutTo('/site360/login')} style={{ ...btn, background: PRIMARY_BG, color: '#fff' }}>Sign out</button>}
          {kind === 'switched' && (
            <button onClick={() => window.location.reload()} style={{ ...btn, background: '#fff', color: C.orange, border: `1.5px solid ${C.orange}` }}>Continue as {email || 'this account'}</button>
          )}
        </div>
      </div>
    </div>
  );
}
