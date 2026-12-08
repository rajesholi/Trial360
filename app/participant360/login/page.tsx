'use client';
// Participant360 sign-in (Part 45): password, emailed sign-in link (existing accounts only, P45-2) and "Forgot
// password". Accounts are created only from a site invite (/participant360/activate).
import { useEffect, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { apiFetch, ApiClientError } from '../../../lib/api/client';
import { AuthShell, C, Field, LinkButton, NextStep, Notice, PrimaryButton, inputStyle, useLang, type Lang } from '../_kit/ui';

type Mode = 'password' | 'link' | 'forgot';

const T = {
  en: {
    title: 'Sign in to your study portal',
    sub: 'Complete your study diary and see what is due.',
    email: 'Email address', password: 'Password',
    signIn: 'Sign in', signingIn: 'Signing in...',
    sendLink: 'Email me a sign-in link', sending: 'Sending...',
    sendReset: 'Email me a reset link',
    useLink: 'Sign in without a password', usePassword: 'Sign in with my password', forgot: 'Forgot password?', back: 'Back to sign in',
    linkNext: 'What happens next: we email you a link. Open it on this device to sign in. It works once.',
    resetNext: 'What happens next: we email you a link to choose a new password. It works once and expires in 1 hour.',
    linkSent: 'If this email has a study portal account, a sign-in link is on its way. Check your inbox and spam folder.',
    resetSent: 'If this email has a study portal account, a reset link is on its way. Check your inbox and spam folder.',
    badLogin: 'That email and password do not match. Try again, or use "Forgot password?".',
    notParticipant: 'This login is not linked to a study portal account. Contact your study team.',
    activated: 'Your account is ready. Sign in with your email and new password.',
    resetDone: 'Your password has been changed. Sign in with your new password.',
    general: 'Something went wrong. Please try again.',
    emailBad: 'Enter a valid email address.',
    noAccount: 'Accounts are set up by your study team. If you have not received an invite email, contact your site coordinator.',
  },
  es: {
    title: 'Inicie sesión en su portal del estudio',
    sub: 'Complete su diario del estudio y vea lo que tiene pendiente.',
    email: 'Correo electrónico', password: 'Contraseña',
    signIn: 'Iniciar sesión', signingIn: 'Iniciando sesión...',
    sendLink: 'Enviarme un enlace para iniciar sesión', sending: 'Enviando...',
    sendReset: 'Enviarme un enlace para restablecer',
    useLink: 'Iniciar sesión sin contraseña', usePassword: 'Iniciar sesión con mi contraseña', forgot: '¿Olvidó su contraseña?', back: 'Volver a iniciar sesión',
    linkNext: 'Qué pasa después: le enviamos un enlace por correo. Ábralo en este dispositivo para iniciar sesión. Funciona una sola vez.',
    resetNext: 'Qué pasa después: le enviamos un enlace para elegir una nueva contraseña. Funciona una sola vez y vence en 1 hora.',
    linkSent: 'Si este correo tiene una cuenta del portal, le enviamos un enlace para iniciar sesión. Revise su bandeja de entrada y la carpeta de spam.',
    resetSent: 'Si este correo tiene una cuenta del portal, le enviamos un enlace para restablecer su contraseña. Revise su bandeja de entrada y la carpeta de spam.',
    badLogin: 'El correo y la contraseña no coinciden. Intente de nuevo o use "¿Olvidó su contraseña?".',
    notParticipant: 'Este inicio de sesión no está vinculado a una cuenta del portal. Comuníquese con su equipo del estudio.',
    activated: 'Su cuenta está lista. Inicie sesión con su correo y su nueva contraseña.',
    resetDone: 'Su contraseña se cambió. Inicie sesión con su nueva contraseña.',
    general: 'Algo salió mal. Por favor intente de nuevo.',
    emailBad: 'Escriba un correo electrónico válido.',
    noAccount: 'Su equipo del estudio crea las cuentas. Si no recibió un correo de invitación, comuníquese con el coordinador del sitio.',
  },
} satisfies Record<Lang, Record<string, string>>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function ParticipantLoginPage() {
  const [lang, setLang] = useLang();
  const t = T[lang];
  const [mode, setMode] = useState<Mode>('password');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [sent, setSent] = useState<'' | 'link' | 'reset'>('');
  const [banner, setBanner] = useState<'' | 'activated' | 'reset'>('');
  const [touched, setTouched] = useState<boolean>(false);

  const emailOk = EMAIL_RE.test(email.trim());
  const canSubmit = emailOk && (mode !== 'password' || password.length > 0) && !busy;

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get('activated') === '1') setBanner('activated');
    if (q.get('reset') === '1') setBanner('reset');
    if (q.get('email')) setEmail(q.get('email') ?? '');
    // Already signed in as a participant: go straight to the portal.
    supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session) return;
      try { await apiFetch('/p360/me'); window.location.replace('/participant360'); } catch { /* stay on sign-in */ }
    });
  }, []);

  function switchMode(m: Mode) { setMode(m); setError(''); setSent(''); }

  async function submit() {
    setTouched(true);
    if (!canSubmit) return;
    setError(''); setBusy(true);
    const addr = email.trim().toLowerCase();
    try {
      if (mode === 'password') {
        const { error: err } = await supabase.auth.signInWithPassword({ email: addr, password });
        if (err) { setError(t.badLogin); return; }
        try {
          await apiFetch('/p360/me');
        } catch (e) {
          await supabase.auth.signOut();
          setError(e instanceof ApiClientError && e.status === 404 ? t.notParticipant : t.general);
          return;
        }
        window.location.replace('/participant360');
      } else if (mode === 'link') {
        // shouldCreateUser: false. A sign-in link never creates a login; accounts come only from site invites.
        await supabase.auth.signInWithOtp({ email: addr, options: { shouldCreateUser: false, emailRedirectTo: `${window.location.origin}/participant360` } });
        setSent('link'); // Same message whether or not the account exists.
      } else {
        await supabase.auth.resetPasswordForEmail(addr, { redirectTo: `${window.location.origin}/participant360/reset` });
        setSent('reset');
      }
    } catch {
      setError(t.general);
    } finally {
      setBusy(false);
    }
  }

  const title = mode === 'forgot' ? t.forgot : t.title;
  return (
    <AuthShell lang={lang} setLang={setLang} title={title} sub={mode === 'forgot' ? undefined : t.sub}
      footer={<p style={{ fontSize: '14px', color: C.inkSoft, lineHeight: 1.55, textAlign: 'center', margin: 0 }}>{t.noAccount}</p>}>
      {banner && <Notice tone="success">{banner === 'activated' ? t.activated : t.resetDone}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
      {sent ? (
        <>
          <Notice tone="success">{sent === 'link' ? t.linkSent : t.resetSent}</Notice>
          <LinkButton onClick={() => switchMode('password')}>{t.back}</LinkButton>
        </>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
          <Field label={t.email} error={touched && !emailOk ? t.emailBad : undefined}>
            <input type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)}
              onBlur={() => setTouched(true)} style={inputStyle} />
          </Field>
          {mode === 'password' && (
            <Field label={t.password}>
              <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} style={inputStyle} />
            </Field>
          )}
          {mode === 'link' && <NextStep>{t.linkNext}</NextStep>}
          {mode === 'forgot' && <NextStep>{t.resetNext}</NextStep>}
          <PrimaryButton type="submit" disabled={!canSubmit}>
            {mode === 'password' ? (busy ? t.signingIn : t.signIn) : busy ? t.sending : mode === 'link' ? t.sendLink : t.sendReset}
          </PrimaryButton>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '12px', marginTop: '20px' }}>
            {mode === 'password' && <LinkButton onClick={() => switchMode('forgot')}>{t.forgot}</LinkButton>}
            {mode === 'password' && <LinkButton onClick={() => switchMode('link')}>{t.useLink}</LinkButton>}
            {mode !== 'password' && <LinkButton onClick={() => switchMode('password')}>{t.usePassword}</LinkButton>}
          </div>
        </form>
      )}
    </AuthShell>
  );
}
