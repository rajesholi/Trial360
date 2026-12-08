'use client';
import { useState } from 'react';
import { supabase } from '../../../lib/supabase';

// House design (docs/design-system.md, sign-in reference AuthFrame in app/admin/_kit/ui.tsx): warm glows, floating
// glass header, liquid-glass card, pill buttons. Sign-in logic unchanged.
const C = {
  orange: '#C9470A',
  brand: '#F1590F',
  peach: '#FDF3EC',
  navy: '#1F2B4D',
  border: '#CBD0DB',
  line: '#DDE0E8',
  text: '#1F2B4D',
  textSec: '#4A5370',
  textMuted: '#5F6784',
  red: '#B4232C',
  redLight: '#FDECEC',
  green: '#1F7A4A',
  greenLight: '#E3F4EA',
};
const FONT = "'Reddit Sans', system-ui, -apple-system, 'Segoe UI', sans-serif";
const PAGE_BG = 'radial-gradient(760px 460px at -4% -8%, rgba(253,222,198,.95), transparent 70%), radial-gradient(620px 420px at 104% 62%, rgba(253,228,208,.75), transparent 70%), '
  + 'radial-gradient(420px 300px at 18% 88%, rgba(124,140,232,.20), transparent 70%), radial-gradient(380px 260px at 86% 18%, rgba(124,140,232,.16), transparent 70%), linear-gradient(180deg,#FFF7F1 0%,#FFFFFF 100%)';
const GLASS: React.CSSProperties = {
  background: 'linear-gradient(150deg, rgba(255,255,255,.88) 0%, rgba(255,255,255,.66) 50%, rgba(255,255,255,.8) 100%)',
  backdropFilter: 'blur(16px) saturate(1.6)', WebkitBackdropFilter: 'blur(16px) saturate(1.6)',
  boxShadow: 'inset 0 0 0 1px rgba(31,43,77,.08), inset 0 2px 1px -1px #fff, 0 30px 60px -30px rgba(31,43,77,.45), 0 8px 18px -10px rgba(31,43,77,.14)',
};
const BAR: React.CSSProperties = {
  background: 'radial-gradient(120% 140% at 18% -40%, rgba(255,255,255,.55), rgba(255,255,255,0) 50%), linear-gradient(135deg, rgba(255,255,255,.62) 0%, rgba(255,255,255,.42) 48%, rgba(255,255,255,.56) 100%)',
  backdropFilter: 'blur(10px) saturate(1.8)', WebkitBackdropFilter: 'blur(10px) saturate(1.8)',
  boxShadow: 'inset 0 1px 1px rgba(255,255,255,.95), 0 0 0 1px rgba(31,43,77,.05), 0 18px 40px -18px rgba(31,43,77,.32), 0 3px 10px -4px rgba(31,43,77,.10)',
};

export default function Site360LoginPage() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function handleLogin() {
    if (!email.trim() || !password.trim()) return;
    setError('');
    setLoading(true);

    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });

    if (authError || !authData.user) {
      setError('Invalid email or password. Please try again.');
      setLoading(false);
      return;
    }

    // Authentication succeeded, but TMF360 and Site360 share the same
    // Supabase project (same auth.users table) — a valid login here doesn't
    // mean this account is actually a Site360 account. Check the
    // organization type before letting them in; sign back out if it's not
    // a Site-type org, so credentials that work for TMF360 can't be used
    // to reach Site360's dashboard.
    const { data: userRole } = await supabase
      .from('user_roles')
      .select('org_id')
      .eq('user_id', authData.user.id)
      .single();

    if (!userRole?.org_id) {
      await supabase.auth.signOut();
      setError('No Site360 account found for this login. Contact your administrator.');
      setLoading(false);
      return;
    }

    const { data: org } = await supabase
      .from('organizations')
      .select('type')
      .eq('id', userRole.org_id)
      .single();

    if (org?.type !== 'Site') {
      await supabase.auth.signOut();
      setError('This account isn\'t set up for Site360. If you\'re trying to reach TMF360, use the platform link below.');
      setLoading(false);
      return;
    }

    // Confirmed a genuine Site360 account — redirect to dashboard
    window.location.href = '/site360';
  }

  const inputStyle: React.CSSProperties = {
    width: '100%',
    fontSize: '15px',
    padding: '13px 15px',
    border: `1px solid ${C.border}`,
    borderRadius: '12px',
    color: C.text,
    background: 'rgba(255,255,255,.9)',
    fontFamily: FONT,
    boxSizing: 'border-box',
  };
  const disabled = loading || !email.trim() || !password.trim();

  return (
    <div style={{ minHeight: '100vh', background: PAGE_BG, display: 'flex', flexDirection: 'column', fontFamily: FONT, color: C.text }}>
      <link rel="stylesheet" href="/fonts/fonts.css" />

      {/* Floating glass header */}
      <div style={{ padding: '12px 16px 0', maxWidth: '1100px', width: '100%', margin: '0 auto', boxSizing: 'border-box' }}>
        <header style={{ ...BAR, borderRadius: '999px', minHeight: '64px', padding: '8px 10px 8px 24px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', boxSizing: 'border-box' }}>
          <a href="/site360/home" style={{ display: 'flex', alignItems: 'center', gap: '10px', textDecoration: 'none' }} aria-label="Site360 home">
            <img src="/images/home/logo-mark.png" alt="" width={32} height={28} style={{ display: 'block', width: '32px', height: 'auto' }} />
            <span style={{ fontSize: '21px', fontWeight: 700, color: C.navy, letterSpacing: '-0.02em' }}>Site<span style={{ color: C.brand }}>360</span></span>
          </a>
          <a href="/site360/home" style={{ display: 'inline-flex', alignItems: 'center', height: '44px', padding: '0 20px', borderRadius: '999px', border: `2px solid ${C.orange}`, background: '#fff', color: C.navy, fontSize: '14.5px', fontWeight: 600, textDecoration: 'none', whiteSpace: 'nowrap' }}>
            Back to Site360
          </a>
        </header>
      </div>

      {/* Sign-in card */}
      <main style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '40px 16px' }}>
        <div style={{ ...GLASS, borderRadius: '24px', padding: '36px 34px 30px', width: '100%', maxWidth: '440px', boxSizing: 'border-box' }}>

          <div style={{ marginBottom: '26px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', fontSize: '12.5px', fontWeight: 800, letterSpacing: '.06em', textTransform: 'uppercase', color: C.navy, marginBottom: '12px' }}>
              <span aria-hidden="true" style={{ width: '30px', height: '3px', borderRadius: '3px', background: C.brand, flex: 'none' }} />
              Site360 · Sign in
            </div>
            <h1 style={{ fontSize: '28px', fontWeight: 700, color: C.navy, letterSpacing: '-0.03em', lineHeight: 1.15, margin: '0 0 8px' }}>
              Sign in to Site360
            </h1>
            <p style={{ fontSize: '15px', color: C.textSec, lineHeight: 1.55, margin: 0 }}>
              Your site dashboard, ISF, participants, safety reporting and monitoring visits.
            </p>
          </div>

          <div style={{ marginBottom: '16px' }}>
            <label htmlFor="s3-email" style={{ fontSize: '13.5px', fontWeight: 700, color: C.navy, display: 'block', marginBottom: '7px' }}>
              Work email
            </label>
            <input
              id="s3-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              placeholder="you@organisation.com"
              onKeyDown={e => e.key === 'Enter' && handleLogin()}
              style={inputStyle}
            />
          </div>

          <div style={{ marginBottom: '20px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '7px' }}>
              <label htmlFor="s3-password" style={{ fontSize: '13.5px', fontWeight: 700, color: C.navy }}>Password</label>
              <button
                type="button"
                onClick={async () => {
                  if (!email.trim()) { setError('Enter your email first.'); return; }
                  setError(''); setNotice('');
                  const { error: e } = await supabase.auth.resetPasswordForEmail(email.trim(), {
                    redirectTo: `${window.location.origin}/site360`,
                  });
                  if (e) setError(e.message); else setNotice(`If an account exists for ${email.trim()}, a password reset email is on its way.`);
                }}
                style={{ fontSize: '13.5px', color: C.orange, background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600, fontFamily: FONT, padding: 0, textDecoration: 'underline', textUnderlineOffset: '3px' }}
              >
                Forgot password?
              </button>
            </div>
            <input
              id="s3-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="••••••••"
              onKeyDown={e => e.key === 'Enter' && handleLogin()}
              style={inputStyle}
            />
          </div>

          {notice && (
            <div role="status" style={{ marginBottom: '16px', fontSize: '14px', color: C.green, padding: '11px 14px', background: C.greenLight, borderRadius: '12px', lineHeight: 1.5 }}>{notice}</div>
          )}

          {error && (
            <div role="alert" style={{ marginBottom: '16px', fontSize: '14px', color: C.red, padding: '11px 14px', background: C.redLight, borderRadius: '12px', lineHeight: 1.5 }}>
              {error}
            </div>
          )}

          <button
            onClick={handleLogin}
            disabled={disabled}
            style={{
              width: '100%',
              height: '52px',
              background: 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)',
              color: '#fff',
              border: 'none',
              borderRadius: '999px',
              fontSize: '16px',
              fontWeight: 600,
              cursor: loading ? 'not-allowed' : 'pointer',
              opacity: disabled ? 0.6 : 1,
              fontFamily: FONT,
              marginBottom: '16px',
              boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)',
            }}
          >
            {loading ? 'Signing in...' : 'Sign in to Site360'}
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '16px' }}>
            <div style={{ flex: 1, height: '1px', background: C.line }} />
            <span style={{ fontSize: '13px', color: C.textMuted }}>or</span>
            <div style={{ flex: 1, height: '1px', background: C.line }} />
          </div>

          <a
            href="/trial360.html"
            style={{
              display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%', height: '50px', boxSizing: 'border-box',
              background: 'rgba(255,255,255,.7)', border: `2px solid ${C.border}`, borderRadius: '999px',
              fontSize: '15px', fontWeight: 600, color: C.navy, textDecoration: 'none',
            }}
          >
            Go to the Trial360 OS platform
          </a>

          <p style={{ marginTop: '20px', marginBottom: 0, padding: '12px 14px', background: 'rgba(253,243,236,.85)', borderRadius: '12px', fontSize: '13.5px', color: C.textSec, lineHeight: 1.55, textAlign: 'center' }}>
            Your account is created by your sponsor or CRO. Contact your administrator if you need access.
          </p>
        </div>
      </main>

      <footer style={{ padding: '18px 16px 24px', textAlign: 'center', fontSize: '13px', color: C.textMuted }}>
        Site360 · Part of Trial360 OS
      </footer>
    </div>
  );
}
