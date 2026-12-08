'use client';
// Participant360 question screen (Part 46, P46-4/P46-5). Used by the participant diary and by the staff preview in
// the questionnaire library, so the preview is the live screen. Rules (eCOA-15): one question per screen, nothing
// pre-selected, no auto-advance, Back allowed, progress bar, review screen before submit, questions hidden by
// "only ask if" are skipped and their answers cleared. The server checks the answers again (p360_check_answers).
import { useEffect, useMemo, useState } from 'react';
import {
  MAX_ANSWER_TEXT, checkAnswers, cleanAnswers, itemText, optionText, parseQuestionnaire, visibleItems,
  type Answer, type Answers, type Item, type Lang,
} from '../../../lib/p360/questionnaire';

const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', muted: '#5F6784',
  brand: '#F1590F', orange: '#C9470A', peach: '#FDF3EC', peachBorder: '#F6D3BC',
  bg: '#FBF8F5', bgCard: '#FFFFFF', border: '#E3E6EE', borderStrong: '#CBD0DB', divider: '#EEF0F5',
  green: '#1F7A4A', greenLight: '#E3F4EA', red: '#B4232C', redLight: '#FDECEC', blue: '#2349A8', blueLight: '#EAF0FD',
};
const FONT = "'Reddit Sans', system-ui, -apple-system, 'Segoe UI', sans-serif";
const BTN = 'linear-gradient(180deg,#C9480F 0%,#A93A0A 100%)';

const T = {
  en: {
    question: 'Question', of: 'of', optional: 'Optional', next: 'Next', back: 'Back', review: 'Review your answers',
    reviewSub: 'Check your answers. Tap Change to fix one before you send.', change: 'Change', notAnswered: 'Not answered',
    send: 'Send my answers', sending: 'Sending...', yes: 'Yes', no: 'No', needAnswer: 'Answer this question to continue.',
    wholeNumber: 'Enter a whole number.', number: 'Enter a number.', between: (a: string, b: string) => `Enter a number from ${a} to ${b}.`,
    atLeast: (a: string) => `Enter ${a} or more.`, atMost: (b: string) => `Enter ${b} or less.`, typeHere: 'Type your answer here',
    next1: 'What happens next: your answers go to your study team. You can’t change them after sending; if something is wrong, tell your study team.',
    previewNote: 'Preview: answers are not saved.', broken: 'This questionnaire can’t be shown. Contact your study team.',
    info: 'Information', readAloud: 'Read aloud', stopReading: 'Stop reading',
  },
  es: {
    question: 'Pregunta', of: 'de', optional: 'Opcional', next: 'Siguiente', back: 'Atrás', review: 'Revise sus respuestas',
    reviewSub: 'Revise sus respuestas. Toque Cambiar para corregir una antes de enviar.', change: 'Cambiar', notAnswered: 'Sin respuesta',
    send: 'Enviar mis respuestas', sending: 'Enviando...', yes: 'Sí', no: 'No', needAnswer: 'Responda esta pregunta para continuar.',
    wholeNumber: 'Escriba un número entero.', number: 'Escriba un número.', between: (a: string, b: string) => `Escriba un número de ${a} a ${b}.`,
    atLeast: (a: string) => `Escriba ${a} o más.`, atMost: (b: string) => `Escriba ${b} o menos.`, typeHere: 'Escriba su respuesta aquí',
    next1: 'Qué pasa después: sus respuestas van a su equipo del estudio. No puede cambiarlas después de enviar; si algo está mal, avise a su equipo del estudio.',
    previewNote: 'Vista previa: las respuestas no se guardan.', broken: 'Este cuestionario no se puede mostrar. Contacte a su equipo del estudio.',
    info: 'Información', readAloud: 'Leer en voz alta', stopReading: 'Dejar de leer',
  },
};

type Props = {
  questionnaire: unknown;
  lang: Lang;
  preview?: boolean;
  submitting?: boolean;
  error?: string;
  onSubmit: (answers: Record<string, Answer>) => void;
  /** Final button text, when someone other than the participant is entering (Part 49: site staff). */
  sendLabel?: string;
  /** Part 59 (D34): show "Read aloud" on each question (the questionnaire version allows it). */
  readAloud?: boolean;
  /** Participant portal: floating glass bars over the page glows (the platform look). Staff screens leave it off. */
  glass?: boolean;
};

/** Device voice (Web Speech API), when the browser has one. */
const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';

const fmt = (n: number) => String(n);

/** Text typed into a number box → number, or a message. */
function readNumber(raw: string, it: Item, t: (typeof T)['en']): { value: number | null; problem: string | null } {
  const s = raw.trim().replace(',', '.');
  if (s === '') return { value: null, problem: null };
  if (!/^-?\d+(\.\d+)?$/.test(s)) return { value: null, problem: it.type === 'integer' ? t.wholeNumber : t.number };
  const n = Number(s);
  if (it.type === 'integer' && !Number.isInteger(n)) return { value: null, problem: t.wholeNumber };
  if ((it.min !== null && n < it.min) || (it.max !== null && n > it.max)) {
    const msg = it.min !== null && it.max !== null ? t.between(fmt(it.min), fmt(it.max)) : it.min !== null ? t.atLeast(fmt(it.min)) : t.atMost(fmt(it.max!));
    return { value: null, problem: msg };
  }
  return { value: n, problem: null };
}

export default function Questionnaire({ questionnaire, lang, preview = false, submitting = false, error, onSubmit, sendLabel, readAloud = false, glass = false }: Props) {
  const t = T[lang];
  const [speaking, setSpeaking] = useState(false);
  const [voiceOk, setVoiceOk] = useState(false);
  useEffect(() => { void Promise.resolve().then(() => setVoiceOk(canSpeak())); }, []);
  const parsed = useMemo(() => parseQuestionnaire(questionnaire), [questionnaire]);
  const items: Item[] = parsed.ok ? parsed.items : [];
  const groups = useMemo(() => new Map(items.filter((i) => i.type === 'group').map((g) => [g.linkId, g])), [items]);
  const [answers, setAnswers] = useState<Answers>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [pos, setPos] = useState(0);
  const [reviewing, setReviewing] = useState(false);
  const [touched, setTouched] = useState(false);
  // Part 59: stop reading when the question changes or the screen closes.
  useEffect(() => () => { if (canSpeak()) window.speechSynthesis.cancel(); }, [pos, reviewing]);
  useEffect(() => { void Promise.resolve().then(() => setSpeaking(false)); }, [pos, reviewing]);

  const shown = visibleItems(items, answers);
  const screens = items.filter((i) => i.type !== 'group' && shown.has(i.linkId));
  const current = screens[Math.min(pos, Math.max(0, screens.length - 1))];

  if (!parsed.ok || screens.length === 0) {
    return <div style={{ fontFamily: FONT, padding: '24px', color: C.red, background: C.redLight, borderRadius: '14px', fontSize: '15px' }}>{t.broken}</div>;
  }

  const setAnswer = (id: string, v: Answer | null) => setAnswers((a) => ({ ...a, [id]: v }));
  const numberProblem = current && (current.type === 'integer' || current.type === 'decimal') && drafts[current.linkId] !== undefined
    ? readNumber(drafts[current.linkId], current, t).problem : null;
  const value = current ? answers[current.linkId] : undefined;
  const answered = value !== null && value !== undefined && value !== '';
  const canGoOn = current?.type === 'display' || (!numberProblem && (answered || !current?.required));

  const goNext = () => {
    setTouched(true);
    if (!canGoOn) return;
    setTouched(false);
    if (pos >= screens.length - 1) setReviewing(true); else setPos(pos + 1);
  };
  const goBack = () => { setTouched(false); if (reviewing) { setReviewing(false); setPos(screens.length - 1); } else if (pos > 0) setPos(pos - 1); };
  const send = () => {
    const clean = cleanAnswers(items, answers);
    if (checkAnswers(items, clean)) { setReviewing(false); setPos(0); return; }
    onSubmit(clean);
  };

  const shell = (children: React.ReactNode, footer: React.ReactNode, progress: number, heading: string) => (
    <div lang={lang} style={{ fontFamily: FONT, color: C.ink, display: 'flex', flexDirection: 'column', minHeight: '100%', background: glass ? 'transparent' : C.bg }}>
      {preview && <div style={{ background: C.blueLight, color: C.blue, fontSize: '12.5px', fontWeight: 600, padding: '8px 14px', textAlign: 'center' }}>{t.previewNote}</div>}
      <div style={glass ? { margin: '10px 10px 0', borderRadius: '22px', padding: '14px 22px 12px' } : { padding: '14px 22px 12px', background: C.bgCard, borderBottom: `1px solid ${C.divider}` }} {...(glass ? { 'data-p360-bar': '' } : {})}>
        <div style={{ fontSize: '13px', fontWeight: 600, color: C.inkFaint, marginBottom: '8px' }}>{heading}</div>
        <div role="progressbar" aria-label={heading} aria-valuetext={heading} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)} style={{ height: '6px', borderRadius: '999px', background: C.divider }}>
          <div style={{ height: '100%', width: `${progress}%`, borderRadius: '999px', background: C.brand, transition: 'width .25s ease' }} />
        </div>
      </div>
      <div style={{ flex: 1, padding: '24px 20px' }}>{children}</div>
      <div style={glass ? { margin: '0 10px calc(10px + env(safe-area-inset-bottom))', borderRadius: '30px', padding: '10px' } : { padding: '14px 20px 24px', background: C.bgCard, borderTop: `1px solid ${C.divider}` }} {...(glass ? { 'data-p360-bar': '' } : {})}>{footer}</div>
    </div>
  );

  const backBtn = (
    <button type="button" onClick={goBack} style={{ flex: 1, padding: '14px', borderRadius: '999px', border: `1px solid ${C.borderStrong}`, background: C.bgCard, color: C.ink, fontSize: '16px', fontWeight: 600, cursor: 'pointer', fontFamily: FONT }}>{t.back}</button>
  );
  const primary = (label: string, onClick: () => void, disabled = false) => (
    <button type="button" onClick={onClick} disabled={disabled} aria-disabled={disabled} style={{ flex: 2, padding: '14px', borderRadius: '999px', border: 'none', background: BTN, color: '#fff', fontSize: '16px', fontWeight: 700, cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.55 : 1, fontFamily: FONT, boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)' }}>{label}</button>
  );

  // ── Review screen ──
  if (reviewing) {
    const display = (it: Item) => {
      const v = answers[it.linkId];
      if (v === null || v === undefined || v === '') return t.notAnswered;
      if (it.type === 'boolean') return v ? t.yes : t.no;
      if (it.type === 'choice') { const o = it.options?.find((x) => x.code === v); return o ? optionText(o, lang) : String(v); }
      return String(v);
    };
    const questions = screens.filter((s) => s.type !== 'display');
    return shell(
      <>
        <h2 style={{ fontSize: '22px', fontWeight: 720, margin: '0 0 6px', letterSpacing: '-0.01em' }}>{t.review}</h2>
        <p style={{ fontSize: '15px', color: C.inkSoft, margin: '0 0 18px' }}>{t.reviewSub}</p>
        <div style={{ background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: '16px', overflow: 'hidden' }}>
          {questions.map((it, i) => (
            <div key={it.linkId} style={{ padding: '14px 16px', borderTop: i ? `1px solid ${C.divider}` : 'none', display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
              <div style={{ flex: 1 }}>
                <div style={{ fontSize: '14px', color: C.inkFaint, marginBottom: '4px' }}>{itemText(it, lang)}</div>
                <div style={{ fontSize: '16px', fontWeight: 650, color: answers[it.linkId] === undefined || answers[it.linkId] === null || answers[it.linkId] === '' ? C.muted : C.ink, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{display(it)}</div>
              </div>
              <button type="button" onClick={() => { setReviewing(false); setPos(screens.indexOf(it)); }} aria-label={`${t.change}: ${itemText(it, lang)}`} style={{ background: 'none', border: 'none', color: C.orange, fontWeight: 700, fontSize: '14px', cursor: 'pointer', fontFamily: FONT, padding: '4px 0' }}>{t.change}</button>
            </div>
          ))}
        </div>
        {!preview && <p style={{ fontSize: '14px', color: C.inkSoft, margin: '16px 0 0', lineHeight: 1.5 }}>{t.next1}</p>}
        {error && <div role="alert" style={{ marginTop: '14px', fontSize: '14px', color: C.red, padding: '10px 14px', background: C.redLight, borderRadius: '10px' }}>{error}</div>}
      </>,
      <div style={{ display: 'flex', gap: '10px' }}>{backBtn}{primary(submitting ? t.sending : (sendLabel ?? t.send), send, submitting)}</div>,
      100, t.review,
    );
  }

  /** Reads the exact question and answer wording in the participant's language (D34); a second press stops. */
  const speak = (q: Item) => {
    if (!canSpeak()) return;
    const synth = window.speechSynthesis;
    if (speaking) { synth.cancel(); setSpeaking(false); return; }
    const parts = [`${q.prefix ? `${q.prefix} ` : ''}${itemText(q, lang)}`];
    if (q.type === 'boolean') parts.push(t.yes, t.no);
    else if (q.type === 'choice') for (const o of q.options ?? []) parts.push(optionText(o, lang));
    else if (q.slider && q.min !== null && q.max !== null) parts.push(`${fmt(q.min)} ${t.of === 'of' ? 'to' : 'a'} ${fmt(q.max)}`);
    const u = new SpeechSynthesisUtterance(parts.join('. '));
    u.lang = lang === 'es' ? 'es-US' : 'en-US';
    u.rate = 0.95;
    u.onend = () => setSpeaking(false);
    u.onerror = () => setSpeaking(false);
    synth.cancel();
    synth.speak(u);
    setSpeaking(true);
  };

  // ── One question ──
  const it = current!;
  const group = it.group ? groups.get(it.group) : null;
  const choiceBtn = (key: string, label: string, selected: boolean, onClick: () => void) => (
    <button key={key} type="button" role="radio" aria-checked={selected} onClick={onClick} style={{ width: '100%', textAlign: 'left', padding: '16px 18px', borderRadius: '14px', border: `2px solid ${selected ? C.brand : C.border}`, background: selected ? C.peach : C.bgCard, color: selected ? C.orange : C.ink, fontSize: '17px', fontWeight: selected ? 700 : 500, cursor: 'pointer', fontFamily: FONT, display: 'flex', alignItems: 'center', gap: '12px' }}>
      <span aria-hidden style={{ width: '20px', height: '20px', borderRadius: '50%', border: `2px solid ${selected ? C.brand : C.borderStrong}`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
        {selected && <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: C.brand }} />}
      </span>
      {label}
    </button>
  );

  let control: React.ReactNode = null;
  if (it.type === 'boolean') {
    control = <div role="radiogroup" aria-labelledby={`q-${it.linkId}`} style={{ display: 'grid', gap: '10px' }}>{[true, false].map((b) => choiceBtn(String(b), b ? t.yes : t.no, value === b, () => setAnswer(it.linkId, b)))}</div>;
  } else if (it.type === 'choice') {
    control = <div role="radiogroup" aria-labelledby={`q-${it.linkId}`} style={{ display: 'grid', gap: '10px' }}>{(it.options ?? []).map((o) => choiceBtn(o.code, optionText(o, lang), value === o.code, () => setAnswer(it.linkId, o.code)))}</div>;
  } else if (it.slider && it.min !== null && it.max !== null && it.max - it.min <= 10) {
    const steps = Array.from({ length: it.max - it.min + 1 }, (_, i) => it.min! + i);
    control = (
      <div role="radiogroup" aria-labelledby={`q-${it.linkId}`} style={{ display: 'grid', gridTemplateColumns: `repeat(${Math.min(steps.length, 6)}, 1fr)`, gap: '8px' }}>
        {steps.map((n) => (
          <button key={n} type="button" role="radio" aria-checked={value === n} onClick={() => setAnswer(it.linkId, n)} style={{ padding: '14px 0', borderRadius: '12px', border: `2px solid ${value === n ? C.brand : C.border}`, background: value === n ? C.brand : C.bgCard, color: value === n ? '#fff' : C.ink, fontSize: '18px', fontWeight: 700, cursor: 'pointer', fontFamily: FONT }}>{n}</button>
        ))}
      </div>
    );
  } else if (it.type === 'integer' || it.type === 'decimal') {
    const raw = drafts[it.linkId] ?? (typeof value === 'number' ? String(value) : '');
    control = (
      <input aria-label={itemText(it, lang)} inputMode={it.type === 'integer' ? 'numeric' : 'decimal'} value={raw}
        onChange={(e) => { const r = readNumber(e.target.value, it, t); setDrafts((d) => ({ ...d, [it.linkId]: e.target.value })); setAnswer(it.linkId, r.value); }}
        style={{ width: '100%', boxSizing: 'border-box', fontSize: '28px', fontWeight: 700, textAlign: 'center', padding: '18px', borderRadius: '14px', border: `2px solid ${numberProblem ? C.red : C.borderStrong}`, color: C.ink, background: C.bgCard, fontFamily: FONT }} />
    );
  } else if (it.type === 'string' || it.type === 'text') {
    const s = typeof value === 'string' ? value : '';
    const common = { 'aria-label': itemText(it, lang), value: s, maxLength: MAX_ANSWER_TEXT, placeholder: t.typeHere,
      onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setAnswer(it.linkId, e.target.value === '' ? null : e.target.value),
      style: { width: '100%', boxSizing: 'border-box' as const, fontSize: '17px', padding: '14px 16px', borderRadius: '14px', border: `2px solid ${C.borderStrong}`, color: C.ink, background: C.bgCard, fontFamily: FONT, lineHeight: 1.5 } };
    control = (
      <>
        {it.type === 'text' ? <textarea rows={5} {...common} /> : <input {...common} />}
        <div style={{ textAlign: 'right', fontSize: '12px', color: C.muted, marginTop: '4px' }}>{s.length} / {MAX_ANSWER_TEXT}</div>
      </>
    );
  }

  const progress = ((pos + 1) / (screens.length + 1)) * 100;
  return shell(
    <>
      {group && <div style={{ fontSize: '13px', fontWeight: 700, color: C.orange, textTransform: 'uppercase', letterSpacing: '.06em', marginBottom: '10px' }}>{itemText(group, lang)}</div>}
      {it.type === 'display' && <div style={{ fontSize: '13px', fontWeight: 700, color: C.inkFaint, marginBottom: '8px' }}>{t.info}</div>}
      <h2 id={`q-${it.linkId}`} style={{ fontSize: '21px', fontWeight: 700, lineHeight: 1.4, margin: '0 0 6px', letterSpacing: '-0.01em' }}>
        {it.prefix ? `${it.prefix} ` : ''}{itemText(it, lang)}
      </h2>
      {readAloud && voiceOk && (
        <button type="button" aria-pressed={speaking} onClick={() => speak(it)}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', margin: '4px 0 10px', padding: '8px 14px', minHeight: '40px', borderRadius: '999px', border: `1px solid ${C.borderStrong}`, background: C.bgCard, color: C.ink, fontSize: '15px', fontWeight: 600, cursor: 'pointer', fontFamily: FONT }}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5z" />{speaking ? <path d="M22 9l-6 6M16 9l6 6" /> : <path d="M15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14" />}</svg>
          {speaking ? t.stopReading : t.readAloud}
        </button>
      )}
      {it.type !== 'display' && !it.required && <div style={{ fontSize: '14px', color: C.muted, marginBottom: '14px' }}>{t.optional}</div>}
      <div style={{ marginTop: it.required ? '20px' : '6px' }}>{control}</div>
      {(numberProblem || (touched && !canGoOn)) && (
        <div role="alert" style={{ marginTop: '12px', fontSize: '14px', color: C.red, padding: '10px 14px', background: C.redLight, borderRadius: '10px' }}>{numberProblem ?? t.needAnswer}</div>
      )}
    </>,
    <div style={{ display: 'flex', gap: '10px' }}>{pos > 0 && backBtn}{primary(t.next, goNext)}</div>,
    progress, `${t.question} ${pos + 1} ${t.of} ${screens.length}`,
  );
}
