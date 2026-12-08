'use client';
// Part 60 (D32): adaptive questionnaire screen. The CAT engine (lib/p360/cat.ts) picks each next question from the
// answers so far; the server replays the same engine before saving. Screen rules as for every questionnaire (D08):
// one question per screen, nothing pre-selected, no auto-advance, Back allowed (changing an earlier answer clears
// the later ones, because the test may then ask different questions), review before sending.
import { useEffect, useMemo, useState } from 'react';
import { bankFromVersion, toCatAnswers } from '../../../lib/p360/adaptive';
import { nextItem } from '../../../lib/p360/cat';
import { itemText, optionText, type Answer, type Lang } from '../../../lib/p360/questionnaire';

const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', brand: '#F1590F', orange: '#C9470A', peach: '#FDF3EC',
  bg: '#FBF8F5', bgCard: '#FFFFFF', border: '#E3E6EE', borderStrong: '#CBD0DB', divider: '#EEF0F5', red: '#B4232C', redLight: '#FDECEC',
};
const FONT = "'Reddit Sans', system-ui, -apple-system, 'Segoe UI', sans-serif";
const BTN = 'linear-gradient(180deg,#C9480F 0%,#A93A0A 100%)';
const T = {
  en: { question: 'Question', upTo: 'up to', next: 'Next', back: 'Back', review: 'Review your answers', reviewSub: 'This questionnaire chooses each question from your earlier answers, so you may not see every question. Tap Change to fix one before you send.',
    change: 'Change', send: 'Send my answers', sending: 'Sending...', needAnswer: 'Choose an answer to continue.', broken: 'This questionnaire can’t be shown. Contact your study team.',
    readAloud: 'Read aloud', stopReading: 'Stop reading', next1: 'What happens next: your answers go to your study team. You can’t change them after sending; if something is wrong, tell your study team.' },
  es: { question: 'Pregunta', upTo: 'hasta', next: 'Siguiente', back: 'Atrás', review: 'Revise sus respuestas', reviewSub: 'Este cuestionario elige cada pregunta según sus respuestas anteriores, así que puede que no vea todas las preguntas. Toque Cambiar para corregir una antes de enviar.',
    change: 'Cambiar', send: 'Enviar mis respuestas', sending: 'Enviando...', needAnswer: 'Elija una respuesta para continuar.', broken: 'Este cuestionario no se puede mostrar. Contacte a su equipo del estudio.',
    readAloud: 'Leer en voz alta', stopReading: 'Dejar de leer', next1: 'Qué pasa después: sus respuestas van a su equipo del estudio. No puede cambiarlas después de enviar; si algo está mal, avise a su equipo del estudio.' },
};
const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

type Props = { questionnaire: unknown; adaptive: unknown; lang: Lang; submitting?: boolean; error?: string; readAloud?: boolean; glass?: boolean; onSubmit: (answers: Record<string, Answer>) => void };

export default function AdaptiveQuestionnaire({ questionnaire, adaptive, lang, submitting = false, error, readAloud = false, glass = false, onSubmit }: Props) {
  const t = T[lang];
  const { bank, items } = useMemo(() => bankFromVersion(questionnaire, adaptive), [questionnaire, adaptive]);
  const [path, setPath] = useState<string[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [pos, setPos] = useState(0);
  const [reviewing, setReviewing] = useState(false);
  const [touched, setTouched] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voiceOk, setVoiceOk] = useState(false);
  useEffect(() => { void Promise.resolve().then(() => setVoiceOk(canSpeak())); }, []);
  useEffect(() => () => { if (canSpeak()) window.speechSynthesis.cancel(); }, [pos, reviewing]);
  useEffect(() => { void Promise.resolve().then(() => setSpeaking(false)); }, [pos, reviewing]);

  if (!bank) return <div style={{ fontFamily: FONT, padding: '24px', color: C.red, background: C.redLight, borderRadius: '14px', fontSize: '15px' }}>{t.broken}</div>;
  const answered = Object.fromEntries(path.map((id) => [id, answers[id]]));
  const cat = toCatAnswers(items, answered) ?? {};
  const currentId = pos < path.length ? path[pos] : nextItem(bank, path, cat);
  const current = items.find((i) => i.linkId === currentId) ?? null;
  const value = currentId ? answers[currentId] : undefined;

  const choose = (code: string) => {
    if (!currentId) return;
    if (pos < path.length && answers[currentId] !== code) {
      // A changed answer can change which questions come next: drop the later ones.
      const keep = path.slice(0, pos + 1);
      setPath(keep);
      setAnswers((a) => Object.fromEntries(Object.entries({ ...a, [currentId]: code }).filter(([k]) => keep.includes(k))));
      return;
    }
    setAnswers((a) => ({ ...a, [currentId]: code }));
  };
  const goNext = () => {
    setTouched(true);
    if (!currentId || !value) return;
    setTouched(false);
    const newPath = pos < path.length ? path : [...path, currentId];
    setPath(newPath);
    const after = toCatAnswers(items, Object.fromEntries(newPath.map((id) => [id, id === currentId ? value : answers[id]]))) ?? {};
    if (pos + 1 < newPath.length || nextItem(bank, newPath, after)) setPos(pos + 1); else setReviewing(true);
  };
  const goBack = () => { setTouched(false); if (reviewing) { setReviewing(false); setPos(path.length - 1); } else if (pos > 0) setPos(pos - 1); };
  const speak = () => {
    if (!canSpeak() || !current) return;
    const synth = window.speechSynthesis;
    if (speaking) { synth.cancel(); setSpeaking(false); return; }
    const u = new SpeechSynthesisUtterance([itemText(current, lang), ...(current.options ?? []).map((o) => optionText(o, lang))].join('. '));
    u.lang = lang === 'es' ? 'es-US' : 'en-US'; u.rate = 0.95;
    u.onend = () => setSpeaking(false); u.onerror = () => setSpeaking(false);
    synth.cancel(); synth.speak(u); setSpeaking(true);
  };

  const backBtn = <button type="button" onClick={goBack} style={{ flex: 1, padding: '14px', borderRadius: '999px', border: `1px solid ${C.borderStrong}`, background: C.bgCard, color: C.ink, fontSize: '16px', fontWeight: 600, cursor: 'pointer', fontFamily: FONT }}>{t.back}</button>;
  const primary = (label: string, onClick: () => void, disabled = false) => (
    <button type="button" onClick={onClick} disabled={disabled} style={{ flex: 2, padding: '14px', borderRadius: '999px', border: 'none', background: BTN, color: '#fff', fontSize: '16px', fontWeight: 700, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.55 : 1, fontFamily: FONT }}>{label}</button>
  );
  const heading = reviewing ? t.review : `${t.question} ${pos + 1} (${t.upTo} ${bank.max_items})`;
  const progress = reviewing ? 100 : ((pos + 1) / (bank.max_items + 1)) * 100;

  return (
    <div lang={lang} style={{ fontFamily: FONT, color: C.ink, display: 'flex', flexDirection: 'column', minHeight: '100%', background: glass ? 'transparent' : C.bg }}>
      <div style={glass ? { margin: '10px 10px 0', borderRadius: '22px', padding: '14px 22px 12px' } : { padding: '14px 22px 12px', background: C.bgCard, borderBottom: `1px solid ${C.divider}` }} {...(glass ? { 'data-p360-bar': '' } : {})}>
        <div style={{ fontSize: '13px', fontWeight: 600, color: C.inkFaint, marginBottom: '8px' }}>{heading}</div>
        <div role="progressbar" aria-label={heading} aria-valuetext={heading} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)} style={{ height: '6px', borderRadius: '999px', background: C.divider }}>
          <div style={{ height: '100%', width: `${progress}%`, borderRadius: '999px', background: C.brand }} />
        </div>
      </div>
      <div style={{ flex: 1, padding: '24px 20px' }}>
        {reviewing ? (
          <>
            <h2 style={{ fontSize: '21px', fontWeight: 700, margin: '0 0 6px' }}>{t.review}</h2>
            <p style={{ fontSize: '15px', color: C.inkSoft, margin: '0 0 14px', lineHeight: 1.5 }}>{t.reviewSub}</p>
            {path.map((id, k) => {
              const it = items.find((i) => i.linkId === id)!;
              const o = (it.options ?? []).find((x) => x.code === answers[id]);
              return (
                <div key={id} style={{ display: 'flex', gap: '10px', alignItems: 'center', padding: '10px 0', borderTop: `1px solid ${C.border}` }}>
                  <div style={{ flex: 1 }}><div style={{ fontSize: '14px', color: C.inkSoft }}>{itemText(it, lang)}</div><div style={{ fontSize: '16px', fontWeight: 700 }}>{o ? optionText(o, lang) : ''}</div></div>
                  <button type="button" onClick={() => { setReviewing(false); setPos(k); }} style={{ background: 'none', border: `1px solid ${C.borderStrong}`, borderRadius: '999px', padding: '8px 14px', fontSize: '14px', fontWeight: 600, color: C.ink, cursor: 'pointer', fontFamily: FONT }}>{t.change}</button>
                </div>
              );
            })}
            <p style={{ fontSize: '14px', color: C.inkSoft, marginTop: '16px', lineHeight: 1.5 }}>{t.next1}</p>
            {error && <div role="alert" style={{ marginTop: '14px', fontSize: '14px', color: C.red, padding: '10px 14px', background: C.redLight, borderRadius: '10px' }}>{error}</div>}
          </>
        ) : current && (
          <>
            <h2 id={`q-${current.linkId}`} style={{ fontSize: '21px', fontWeight: 700, lineHeight: 1.4, margin: '0 0 6px' }}>{itemText(current, lang)}</h2>
            {readAloud && voiceOk && (
              <button type="button" aria-pressed={speaking} onClick={speak} style={{ margin: '4px 0 10px', padding: '8px 14px', minHeight: '40px', borderRadius: '999px', border: `1px solid ${C.borderStrong}`, background: C.bgCard, color: C.ink, fontSize: '15px', fontWeight: 600, cursor: 'pointer', fontFamily: FONT }}>{speaking ? t.stopReading : t.readAloud}</button>
            )}
            <div role="radiogroup" aria-labelledby={`q-${current.linkId}`} style={{ display: 'grid', gap: '10px', marginTop: '16px' }}>
              {(current.options ?? []).map((o) => {
                const sel = value === o.code;
                return (
                  <button key={o.code} type="button" role="radio" aria-checked={sel} onClick={() => choose(o.code)} style={{ width: '100%', textAlign: 'left', padding: '16px 18px', borderRadius: '14px', border: `2px solid ${sel ? C.brand : C.border}`, background: sel ? C.peach : C.bgCard, color: sel ? C.orange : C.ink, fontSize: '17px', fontWeight: sel ? 700 : 500, cursor: 'pointer', fontFamily: FONT }}>
                    {optionText(o, lang)}
                  </button>
                );
              })}
            </div>
            {touched && !value && <div role="alert" style={{ marginTop: '12px', fontSize: '14px', color: C.red, padding: '10px 14px', background: C.redLight, borderRadius: '10px' }}>{t.needAnswer}</div>}
          </>
        )}
      </div>
      <div style={glass ? { margin: '0 10px calc(10px + env(safe-area-inset-bottom))', borderRadius: '30px', padding: '10px' } : { padding: '14px 18px 22px', background: C.bgCard, borderTop: `1px solid ${C.divider}` }} {...(glass ? { 'data-p360-bar': '' } : {})}>
        <div style={{ display: 'flex', gap: '10px' }}>
          {(pos > 0 || reviewing) && backBtn}
          {reviewing ? primary(submitting ? t.sending : t.send, () => onSubmit(Object.fromEntries(path.map((id) => [id, answers[id]]))), submitting) : primary(t.next, goNext)}
        </div>
      </div>
    </div>
  );
}
