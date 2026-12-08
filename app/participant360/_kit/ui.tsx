'use client';
// Participant360 sign-in screens (Part 45): the house design (docs/design-system.md) with larger, calmer type for
// participants. Used by /participant360/login, /activate and /reset.
import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { Eyebrow, GlassBackdrop } from './glass';

export const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', muted: '#5F6784',
  navy: '#1C2748', brand: '#F1590F', orange: '#C9470A', peach: '#FDF3EC', peachBorder: '#F6D3BC',
  bg: '#FBF8F5', bgCard: '#FFFFFF', border: '#E3E6EE', borderStrong: '#CBD0DB',
  green: '#1F7A4A', greenLight: '#E3F4EA', red: '#B4232C', redLight: '#FDECEC',
  blue: '#2349A8', blueLight: '#EAF0FD',
};
export const FONT = "'Reddit Sans', system-ui, -apple-system, 'Segoe UI', sans-serif";
const BTN = 'linear-gradient(180deg,#C9480F 0%,#A93A0A 100%)';

export type Lang = 'en' | 'es';
const LANG_KEY = 'p360_lang';

/** The participant's language choice, remembered on this device. */
export function useLang(initial?: Lang): [Lang, (l: Lang) => void] {
  const [lang, setLangState] = useState<Lang>(initial ?? 'en');
  useEffect(() => {
    if (initial) return;
    const saved = window.localStorage.getItem(LANG_KEY);
    if (saved === 'en' || saved === 'es') setLangState(saved);
  }, [initial]);
  const setLang = (l: Lang) => { setLangState(l); window.localStorage.setItem(LANG_KEY, l); };
  useDocumentLang(lang);
  return [lang, setLang];
}

/** Text size chosen in Settings (Small, Medium, Large, Extra large), remembered on this device. Applied with CSS
 *  zoom on each page's outer box so every fixed size grows and the layout still reflows (WCAG 1.4.4). */
export const TEXT_SCALES = [0.9, 1, 1.2, 1.4] as const;
const TEXT_KEY = 'p360_text_size';
export function useTextSize(): [number, (i: number) => void] {
  const [size, setSizeState] = useState(1);
  useEffect(() => {
    const saved = Number(window.localStorage.getItem(TEXT_KEY));
    if (saved >= 0 && saved < TEXT_SCALES.length && Number.isInteger(saved)) setSizeState(saved);
  }, []);
  const setSize = (i: number) => { setSizeState(i); window.localStorage.setItem(TEXT_KEY, String(i)); };
  return [size, setSize];
}

/** True on a wide screen (laptop or desktop, 900 px and up): the portal then uses its website layout. Follows the
 *  window as it is resized; false on the server and on phones. */
export function useWide(minWidth = 900): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(`(min-width: ${minWidth}px)`);
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [minWidth]);
  return wide;
}

/** Marks the page with the reading language so screen readers pronounce it correctly (WCAG 3.1.1); restores on leave. */
export function useDocumentLang(lang: Lang) {
  useEffect(() => {
    const el = document.documentElement;
    const before = el.lang;
    el.lang = lang;
    return () => { el.lang = before; };
  }, [lang]);
}

export function AuthShell({ lang, setLang, title, sub, children, footer }: {
  lang: Lang; setLang: (l: Lang) => void; title: string; sub?: string; children: ReactNode; footer?: ReactNode;
}) {
  return (
    <div style={{ minHeight: '100vh', fontFamily: FONT, color: C.ink, display: 'flex', flexDirection: 'column', position: 'relative' }}>
      <link rel="stylesheet" href="/fonts/fonts.css" />
      <GlassBackdrop />
      {/* Floating liquid-glass header pill (platform page header). */}
      <div style={{ position: 'relative', zIndex: 2, padding: '12px 14px 0', maxWidth: '1100px', width: '100%', margin: '0 auto', boxSizing: 'border-box' }}>
      <header data-p360-bar="" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', minHeight: '62px', padding: '8px 10px 8px 22px', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <img src="/images/home/logo-mark.png" alt="" width={30} height={30} style={{ display: 'block' }} />
          <span style={{ fontSize: '20px', fontWeight: 700, letterSpacing: '-0.02em' }}>Participant<span style={{ color: C.brand }}>360</span></span>
        </div>
        <button onClick={() => setLang(lang === 'en' ? 'es' : 'en')} aria-label={lang === 'en' ? 'Cambiar a español' : 'Switch to English'} data-p360-btn=""
          style={{ display: 'flex', alignItems: 'center', gap: '6px', padding: '9px 16px', borderRadius: '999px', border: '2px solid #CBD0DB',
            background: 'rgba(255,255,255,.7)', color: C.ink, fontSize: '14px', fontWeight: 600, cursor: 'pointer', fontFamily: FONT }}>
          <i className="ti ti-language" style={{ fontSize: '17px', color: C.brand }} />
          {lang === 'en' ? 'Español' : 'English'}
        </button>
      </header>
      </div>
      <main style={{ flex: 1, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '44px 16px 48px', position: 'relative', zIndex: 1 }}>
        <div style={{ width: '100%', maxWidth: '460px' }}>
          <div data-p360-glass="" data-p360-rise="" style={{ padding: '32px 30px' }}>
            <Eyebrow style={{ fontSize: '12px' }}>{lang === 'en' ? 'Participant portal' : 'Portal del participante'}</Eyebrow>
            <h1 style={{ fontSize: '28px', fontWeight: 700, letterSpacing: '-0.03em', margin: '0 0 8px', lineHeight: 1.15 }}>{title}</h1>
            {sub && <p style={{ fontSize: '16px', color: C.inkSoft, lineHeight: 1.55, margin: '0 0 22px' }}>{sub}</p>}
            {children}
          </div>
          {footer && <div style={{ marginTop: '18px' }}>{footer}</div>}
          <p style={{ textAlign: 'center', fontSize: '13px', color: C.inkFaint, marginTop: '22px', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px' }}>
            <i className="ti ti-lock" style={{ fontSize: '15px' }} />
            {lang === 'en' ? 'Your information is encrypted and only your study team can see it.' : 'Su información está cifrada y solo su equipo del estudio puede verla.'}
          </p>
          <p style={{ textAlign: 'center', fontSize: '12px', color: C.muted, margin: '6px 0 0' }}>Trial360 OS</p>
        </div>
      </main>
    </div>
  );
}

export function Field({ label, children, hint, error }: { label: string; children: ReactNode; hint?: string; error?: string }) {
  return (
    <div style={{ marginBottom: '16px' }}>
      <label style={{ fontSize: '15px', fontWeight: 650, color: C.ink, display: 'block', marginBottom: '7px' }}>
        {label}
        {children}
      </label>
      {hint && !error && <div style={{ fontSize: '13px', color: C.inkFaint, marginTop: '6px', lineHeight: 1.5 }}>{hint}</div>}
      {error && <div role="alert" style={{ fontSize: '13px', color: C.red, marginTop: '6px', lineHeight: 1.5 }}>{error}</div>}
    </div>
  );
}

export const inputStyle: CSSProperties = {
  display: 'block', width: '100%', fontSize: '16px', padding: '13px 15px', marginTop: '7px', border: `1px solid ${C.borderStrong}`,
  borderRadius: '14px', fontFamily: FONT, color: C.ink, background: C.bgCard, boxSizing: 'border-box',
};

export function PrimaryButton({ children, disabled, onClick, type = 'button' }: {
  children: ReactNode; disabled?: boolean; onClick?: () => void; type?: 'button' | 'submit';
}) {
  return (
    <button type={type} onClick={onClick} disabled={disabled} data-p360-btn=""
      style={{ width: '100%', padding: '15px', background: BTN, color: '#fff', border: 'none', borderRadius: '999px', fontSize: '16px',
        fontWeight: 700, fontFamily: FONT, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.55 : 1,
        boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)' }}>
      {children}
    </button>
  );
}

export function LinkButton({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick}
      style={{ background: 'none', border: 'none', padding: 0, color: C.orange, fontSize: '15px', fontWeight: 650, cursor: 'pointer', fontFamily: FONT, textDecoration: 'underline', textUnderlineOffset: '3px' }}>
      {children}
    </button>
  );
}

export function Notice({ tone, children }: { tone: 'info' | 'error' | 'success'; children: ReactNode }) {
  const map = { info: [C.blue, C.blueLight, 'ti-info-circle'], error: [C.red, C.redLight, 'ti-alert-circle'], success: [C.green, C.greenLight, 'ti-circle-check'] } as const;
  const [color, bg, icon] = map[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', padding: '12px 14px', borderRadius: '14px', background: bg, color, fontSize: '14.5px', lineHeight: 1.5, marginBottom: '16px' }}>
      <i className={`ti ${icon}`} style={{ fontSize: '19px', marginTop: '1px' }} />
      <div>{children}</div>
    </div>
  );
}

export function NextStep({ children }: { children: ReactNode }) {
  return <p style={{ fontSize: '13.5px', color: C.inkFaint, lineHeight: 1.55, margin: '4px 0 16px' }}>{children}</p>;
}

export function Spinner({ label }: { label: string }) {
  return (
    <div role="status" style={{ display: 'flex', alignItems: 'center', gap: '10px', color: C.inkSoft, fontSize: '15px', padding: '8px 0' }}>
      <i className="ti ti-loader-2" style={{ fontSize: '20px', color: C.brand }} /> {label}
    </div>
  );
}

/** Live password rule check (same rule as the server: lib/api/p360.ts passwordProblem). */
export function passwordChecks(pw: string, lang: Lang) {
  const es = lang === 'es';
  return [
    { ok: pw.length >= 10 && pw.length <= 72, text: es ? 'Al menos 10 caracteres' : 'At least 10 characters' },
    { ok: /[A-Za-z]/.test(pw), text: es ? 'Al menos una letra' : 'At least one letter' },
    { ok: /[0-9]/.test(pw), text: es ? 'Al menos un número' : 'At least one number' },
  ];
}

export function PasswordRules({ password, lang }: { password: string; lang: Lang }) {
  return (
    <ul style={{ listStyle: 'none', padding: 0, margin: '-6px 0 16px', display: 'grid', gap: '4px' }}>
      {passwordChecks(password, lang).map((r) => (
        <li key={r.text} style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '14px', color: r.ok ? C.green : C.inkFaint }}>
          <i className={`ti ${r.ok ? 'ti-circle-check-filled' : 'ti-circle'}`} style={{ fontSize: '16px' }} /> {r.text}
        </li>
      ))}
    </ul>
  );
}
