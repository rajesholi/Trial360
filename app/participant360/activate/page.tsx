'use client';
// Participant360 account set-up from a site invite (Part 45). The link works once and expires after 7 days.
import { useEffect, useRef, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { apiFetch, ApiClientError } from '../../../lib/api/client';
import { AuthShell, Field, LinkButton, NextStep, Notice, PasswordRules, PrimaryButton, Spinner, inputStyle, passwordChecks, useLang, type Lang } from '../_kit/ui';

type Lookup = { state: 'valid' | 'used' | 'revoked' | 'expired' | 'unknown'; language: Lang; first_name: string; email: string };

const T = {
  en: {
    title: 'Set up your study portal account',
    hello: (n: string) => (n ? `Hello ${n}. ` : ''),
    sub: (email: string) => `Choose a password for ${email}. You will use it to sign in.`,
    checking: 'Checking your link...',
    password: 'New password', confirm: 'Type the password again',
    mismatch: 'The two passwords do not match.',
    next: 'What happens next: your account is created, your study team can see that it is active, and you go straight to your portal.',
    button: 'Create my account', saving: 'Setting up...',
    dead: 'This link has already been used or has expired.',
    deadUsed: 'This link has already been used. If you set up your account, sign in with your email and password.',
    unknown: 'This link is not valid. Check that you opened the whole link from your invite email.',
    askNew: 'Ask your study team to send a new invite.',
    toSignIn: 'Go to sign in',
    general: 'Something went wrong. Please try again.',
  },
  es: {
    title: 'Configure su cuenta del portal del estudio',
    hello: (n: string) => (n ? `Hola ${n}. ` : ''),
    sub: (email: string) => `Elija una contraseña para ${email}. La usará para iniciar sesión.`,
    checking: 'Revisando su enlace...',
    password: 'Nueva contraseña', confirm: 'Escriba la contraseña otra vez',
    mismatch: 'Las dos contraseñas no coinciden.',
    next: 'Qué pasa después: se crea su cuenta, su equipo del estudio puede ver que está activa y usted entra directamente a su portal.',
    button: 'Crear mi cuenta', saving: 'Configurando...',
    dead: 'Este enlace ya se usó o venció.',
    deadUsed: 'Este enlace ya se usó. Si ya configuró su cuenta, inicie sesión con su correo y contraseña.',
    unknown: 'Este enlace no es válido. Asegúrese de abrir el enlace completo de su correo de invitación.',
    askNew: 'Pida a su equipo del estudio que le envíe una nueva invitación.',
    toSignIn: 'Ir a iniciar sesión',
    general: 'Algo salió mal. Por favor intente de nuevo.',
  },
};

export default function ActivatePage() {
  const [lang, setLang] = useLang();
  const t = T[lang];
  const [token, setToken] = useState<string>('');
  const [info, setInfo] = useState<Lookup | null>(null);
  const [loadError, setLoadError] = useState<boolean>(false);
  const [password, setPassword] = useState<string>('');
  const [confirm, setConfirm] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string>('');

  const started = useRef<boolean>(false);
  useEffect(() => {
    // Read the token once (React may run this effect twice in development, after the address bar is cleared).
    if (started.current) return;
    started.current = true;
    const tok = new URLSearchParams(window.location.search).get('token') ?? '';
    // Keep the token out of the address bar and browser history once read.
    window.history.replaceState(null, '', '/participant360/activate');
    setToken(tok);
    if (!tok) { setInfo({ state: 'unknown', language: 'en', first_name: '', email: '' }); return; }
    apiFetch<Lookup>('/p360/invites/lookup', { method: 'POST', body: JSON.stringify({ token: tok }) })
      .then((r) => { setInfo(r); if (!window.localStorage.getItem('p360_lang')) setLang(r.language); })
      .catch(() => setLoadError(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rulesOk = passwordChecks(password, lang).every((r) => r.ok);
  const matchOk = confirm.length > 0 && confirm === password;
  const canSubmit = rulesOk && matchOk && !busy;

  async function submit() {
    if (!canSubmit) return;
    setBusy(true); setError('');
    try {
      const r = await apiFetch<{ email: string }>('/p360/invites/accept', { method: 'POST', body: JSON.stringify({ token, password, language: lang, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }) });
      const { error: err } = await supabase.auth.signInWithPassword({ email: r.email, password });
      window.location.replace(err ? `/participant360/login?activated=1&email=${encodeURIComponent(r.email)}` : '/participant360');
    } catch (e) {
      if (e instanceof ApiClientError && (e.status === 410 || e.status === 404)) {
        setInfo((i) => (i ? { ...i, state: e.status === 404 ? 'unknown' : 'expired' } : i));
      } else {
        setError(e instanceof ApiClientError && e.status < 500 ? e.message : t.general);
      }
      setBusy(false);
    }
  }

  const goSignIn = () => window.location.assign('/participant360/login');

  let body;
  if (loadError) {
    body = <Notice tone="error">{t.general}</Notice>;
  } else if (!info) {
    body = <Spinner label={t.checking} />;
  } else if (info.state !== 'valid') {
    body = (
      <>
        <Notice tone="error">{info.state === 'unknown' ? t.unknown : info.state === 'used' ? t.deadUsed : t.dead} {info.state !== 'used' && t.askNew}</Notice>
        <LinkButton onClick={goSignIn}>{t.toSignIn}</LinkButton>
      </>
    );
  } else {
    body = (
      <form onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
        {error && <Notice tone="error">{error}</Notice>}
        <Field label={t.password}>
          <input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} style={inputStyle} />
        </Field>
        <PasswordRules password={password} lang={lang} />
        <Field label={t.confirm} error={confirm.length > 0 && !matchOk ? t.mismatch : undefined}>
          <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} style={inputStyle} />
        </Field>
        <NextStep>{t.next}</NextStep>
        <PrimaryButton type="submit" disabled={!canSubmit}>{busy ? t.saving : t.button}</PrimaryButton>
      </form>
    );
  }

  return (
    <AuthShell lang={lang} setLang={setLang} title={t.title}
      sub={info?.state === 'valid' ? `${t.hello(info.first_name)}${t.sub(info.email)}` : undefined}>
      {body}
    </AuthShell>
  );
}
