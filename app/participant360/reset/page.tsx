'use client';
// Participant360: choose a new password from a "Forgot password" email (Part 45). Supabase turns the link into a
// recovery session; the server (/api/v1/p360/password) checks that session again and writes the audit entry.
import { useEffect, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { apiFetch, ApiClientError } from '../../../lib/api/client';
import { AuthShell, Field, LinkButton, NextStep, Notice, PasswordRules, PrimaryButton, Spinner, inputStyle, passwordChecks, useLang } from '../_kit/ui';

const T = {
  en: {
    title: 'Choose a new password',
    checking: 'Checking your link...',
    sub: 'Only you will know this password.',
    password: 'New password', confirm: 'Type the password again', mismatch: 'The two passwords do not match.',
    next: 'What happens next: your password changes, the change is recorded, and you sign in again with the new password.',
    button: 'Save new password', saving: 'Saving...',
    dead: 'This link is not valid any more. Links work once and expire after 1 hour. Use "Forgot password?" on the sign-in page to get a new one.',
    toSignIn: 'Go to sign in', general: 'Something went wrong. Please try again.',
  },
  es: {
    title: 'Elija una nueva contraseña',
    checking: 'Revisando su enlace...',
    sub: 'Solo usted conocerá esta contraseña.',
    password: 'Nueva contraseña', confirm: 'Escriba la contraseña otra vez', mismatch: 'Las dos contraseñas no coinciden.',
    next: 'Qué pasa después: su contraseña cambia, el cambio queda registrado y usted inicia sesión otra vez con la nueva contraseña.',
    button: 'Guardar nueva contraseña', saving: 'Guardando...',
    dead: 'Este enlace ya no es válido. Los enlaces funcionan una sola vez y vencen después de 1 hora. Use "¿Olvidó su contraseña?" en la página de inicio de sesión para recibir uno nuevo.',
    toSignIn: 'Ir a iniciar sesión', general: 'Algo salió mal. Por favor intente de nuevo.',
  },
};

// A reset-link session is marked "otp" by Supabase ("recovery" in older versions); the server makes the final check.
function isRecoverySession(token: string | undefined): boolean {
  if (!token) return false;
  try {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { amr?: { method?: string }[] };
    return Array.isArray(payload.amr) && payload.amr.some((m) => m?.method === 'recovery' || m?.method === 'otp');
  } catch {
    return false;
  }
}

export default function ParticipantResetPage() {
  const [lang, setLang] = useLang();
  const t = T[lang];
  const [ready, setReady] = useState<boolean | null>(null);
  const [password, setPassword] = useState<string>('');
  const [confirm, setConfirm] = useState<string>('');
  const [busy, setBusy] = useState<boolean>(false);
  const [error, setError] = useState<string>('');

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY' || isRecoverySession(session?.access_token)) setReady(true);
    });
    const timer = setTimeout(() => supabase.auth.getSession().then(({ data }) => setReady((r) => r ?? isRecoverySession(data.session?.access_token))), 1500);
    return () => { sub.subscription.unsubscribe(); clearTimeout(timer); };
  }, []);

  const rulesOk = passwordChecks(password, lang).every((r) => r.ok);
  const matchOk = confirm.length > 0 && confirm === password;
  const canSubmit = rulesOk && matchOk && !busy;

  async function save() {
    if (!canSubmit) return;
    setBusy(true); setError('');
    try {
      await apiFetch('/p360/password', { method: 'POST', body: JSON.stringify({ new_password: password, language: lang }) });
      await supabase.auth.signOut();
      window.location.replace('/participant360/login?reset=1');
    } catch (e) {
      setError(e instanceof ApiClientError && e.status < 500 ? e.message : t.general);
      setBusy(false);
    }
  }

  return (
    <AuthShell lang={lang} setLang={setLang} title={t.title} sub={ready ? t.sub : undefined}>
      {ready === null && <Spinner label={t.checking} />}
      {ready === false && (
        <>
          <Notice tone="error">{t.dead}</Notice>
          <LinkButton onClick={() => window.location.assign('/participant360/login')}>{t.toSignIn}</LinkButton>
        </>
      )}
      {ready && (
        <form onSubmit={(e) => { e.preventDefault(); void save(); }} noValidate>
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
      )}
    </AuthShell>
  );
}
