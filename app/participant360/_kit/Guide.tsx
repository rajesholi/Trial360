'use client';
// Part 57: first sign-in guide. Four short screens in the participant's language, shown once after activation and
// again from Settings. Finishing or skipping is recorded by the server (POST /p360/guide). Keyboard: focus moves into
// the guide when it opens, Escape skips it.
import { useEffect, useRef, useState } from 'react';
import type { Lang } from './ui';

const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', brand: '#F1590F', orange: '#C9470A', peach: '#FDF3EC',
  bgCard: '#FFFFFF', border: '#E3E6EE', borderStrong: '#CBD0DB', divider: '#EEF0F5', amberLight: '#FFF4E0',
};
const FONT = "'Reddit Sans', system-ui, -apple-system, 'Segoe UI', sans-serif";
const BTN = 'linear-gradient(180deg,#C9480F 0%,#A93A0A 100%)';

const STEPS: Record<Lang, { icon: string; title: string; body: string }[]> = {
  en: [
    { icon: 'ti-hand-click', title: 'Welcome', body: 'Your study team will ask you to answer short diaries or questionnaires on your phone or computer. This guide takes about a minute.' },
    { icon: 'ti-clock', title: 'When to answer', body: 'Each entry opens at a set time and stays open for a few hours. You can only answer while it is open. If you miss one, that is OK: your study team may check in with you.' },
    { icon: 'ti-list-check', title: 'Your answers', body: 'You see one question at a time and can go back before you send. There are no right or wrong answers. After sending, recent answers are in "My answers", where you can report a mistake.' },
    { icon: 'ti-first-aid-kit', title: 'If you feel unwell', body: 'This portal is not watched all the time. If you feel unwell, call your study team. In an emergency, call your local emergency number.' },
  ],
  es: [
    { icon: 'ti-hand-click', title: 'Bienvenido/a', body: 'Su equipo del estudio le pedirá que responda diarios o cuestionarios cortos en su teléfono o computadora. Esta guía toma alrededor de un minuto.' },
    { icon: 'ti-clock', title: 'Cuándo responder', body: 'Cada entrada se abre a una hora fija y queda abierta unas horas. Solo puede responder mientras está abierta. Si no responde una, no pasa nada: su equipo del estudio puede comunicarse con usted.' },
    { icon: 'ti-list-check', title: 'Sus respuestas', body: 'Verá una pregunta a la vez y puede volver atrás antes de enviar. No hay respuestas correctas ni incorrectas. Después de enviar, sus respuestas recientes están en "Mis respuestas", donde puede informar un error.' },
    { icon: 'ti-first-aid-kit', title: 'Si se siente mal', body: 'Este portal no se vigila en todo momento. Si se siente mal, llame a su equipo del estudio. En una emergencia, llame al número de emergencias de su zona.' },
  ],
};
const T = {
  en: { skip: 'Skip', back: 'Back', next: 'Next', done: 'Start', step: 'Step', of: 'of', label: 'How Participant360 works' },
  es: { skip: 'Omitir', back: 'Atrás', next: 'Siguiente', done: 'Empezar', step: 'Paso', of: 'de', label: 'Cómo funciona Participant360' },
};

export default function Guide({ lang, onFinish }: { lang: Lang; onFinish: (skipped: boolean) => void }) {
  const [i, setI] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const steps = STEPS[lang];
  const t = T[lang];
  const s = steps[i];
  const last = i === steps.length - 1;

  useEffect(() => { box.current?.focus(); }, [i]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onFinish(true); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onFinish]);

  return (
    <div role="dialog" aria-modal="true" aria-label={t.label} lang={lang} style={{ position: 'fixed', inset: 0, background: 'rgba(31,43,77,0.38)', backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px', fontFamily: FONT }}>
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@2.47.0/tabler-icons.min.css" integrity="sha384-PwEnNZvp50/uDLtKrd1s2D4Xe/y+fCVtEigigjik/PgHlDXUF1uJ32m7guk/XWYV" crossOrigin="anonymous" />
      <div ref={box} tabIndex={-1} data-testid="p360-guide" data-p360-glass="" data-p360-rise="" style={{ background: 'linear-gradient(150deg, rgba(255,255,255,.96) 0%, rgba(255,255,255,.88) 50%, rgba(255,255,255,.94) 100%)', borderRadius: '22px', width: '100%', maxWidth: '420px', padding: '24px 22px 20px', outline: 'none', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '16px' }}>
          <span style={{ fontSize: '13px', fontWeight: 600, color: C.inkFaint, flex: 1 }}>{t.step} {i + 1} {t.of} {steps.length}</span>
          {!last && <button type="button" onClick={() => onFinish(true)} style={{ background: 'none', border: 'none', color: C.inkFaint, fontSize: '15px', fontWeight: 600, cursor: 'pointer', fontFamily: FONT, padding: '6px 8px' }}>{t.skip}</button>}
        </div>
        <div aria-hidden="true" style={{ width: '56px', height: '56px', borderRadius: '16px', background: i === 3 ? C.amberLight : C.peach, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '14px' }}>
          <i className={`ti ${s.icon}`} style={{ fontSize: '28px', color: C.orange }} />
        </div>
        <h2 style={{ fontSize: '22px', fontWeight: 700, color: C.ink, margin: '0 0 8px' }}>{s.title}</h2>
        <p style={{ fontSize: '17px', lineHeight: 1.55, color: C.inkSoft, margin: 0 }}>{s.body}</p>
        <div aria-hidden="true" style={{ display: 'flex', gap: '6px', justifyContent: 'center', margin: '20px 0 16px' }}>
          {steps.map((_, k) => <span key={k} style={{ width: k === i ? '20px' : '8px', height: '8px', borderRadius: '999px', background: k === i ? C.brand : C.divider }} />)}
        </div>
        <div style={{ display: 'flex', gap: '10px' }}>
          {i > 0 && <button type="button" onClick={() => setI(i - 1)} style={{ flex: 1, padding: '14px', borderRadius: '999px', border: `1px solid ${C.borderStrong}`, background: C.bgCard, color: C.ink, fontSize: '16px', fontWeight: 600, cursor: 'pointer', fontFamily: FONT }}>{t.back}</button>}
          <button type="button" onClick={() => (last ? onFinish(false) : setI(i + 1))} style={{ flex: 2, padding: '14px', borderRadius: '999px', border: 'none', background: BTN, color: '#fff', fontSize: '16px', fontWeight: 700, cursor: 'pointer', fontFamily: FONT }}>{last ? t.done : t.next}</button>
        </div>
      </div>
    </div>
  );
}
