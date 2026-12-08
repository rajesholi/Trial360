'use client';
// Participant360 > My answers (Part 51, docs/part51-plan.md). The participant's recent entries with the answers in
// force, and "Report a mistake" within the study's time limit. A report never changes the answer: it goes to the study
// team, and an Investigator approves or rejects it. English and Spanish.
import { useEffect, useRef, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { apiFetch, ApiClientError } from '../../../lib/api/client';
import { TEXT_SCALES, useDocumentLang, useTextSize } from '../_kit/ui';
import { Eyebrow, GlassBackdrop } from '../_kit/glass';

const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', muted: '#5F6784', navy: '#1C2748', orange: '#C9470A', brand: '#F1590F', peach: '#FDF3EC',
  bg: '#FBF8F5', bgCard: '#FFFFFF', border: '#E3E6EE', borderStrong: '#CBD0DB',
  green: '#1F7A4A', greenLight: '#E3F4EA', amber: '#93590A', amberLight: '#FFF4E0', red: '#B4232C', redLight: '#FDECEC',
};
const FONT = "'Reddit Sans', system-ui, -apple-system, 'Segoe UI', sans-serif";
const BTN = 'linear-gradient(180deg,#C9480F 0%,#A93A0A 100%)';
type Lang = 'en' | 'es';
type Item = { link_id: string; en: string | null; es: string | null; type: string; options: { code: string; en?: string | null; es?: string | null }[] | null; min: number | null; max: number | null };
type Entry = {
  response_id: string; questionnaire: string; received_at: string; instrument_version_id?: string; show_trend?: boolean; view_period_days?: number; answers_in_force: Record<string, unknown>; can_report: boolean;
  corrections: { state: string; changes: Record<string, unknown>; created_at: string; decided_at: string | null }[]; items: Item[] | null;
};

const L = {
  en: {
    title: 'My answers', back: 'Back to my portal', loading: 'Loading your answers...', none: 'You have no recent answers to show.', trend: 'My trend', oldestNewest: 'oldest to newest',
    sent: 'Sent', report: 'Report a mistake', pending: 'Correction waiting for your study team', approved: 'Corrected', rejected: 'Correction not accepted',
    which: 'Which answer is wrong?', choose: 'Choose', correct: 'The correct answer', yes: 'Yes', no: 'No', what: 'What happened?',
    whatPh: 'For example: I tapped 8 but meant 3', noticed: 'When did you notice?', send: 'Send to my study team', sending: 'Sending...', cancel: 'Cancel',
    next: 'What happens next: your answer is not changed now. Your study team checks your request, and an investigator accepts or rejects it. Your original answer is always kept.',
    done: 'Thank you. Your request was sent to your study team.', failed: 'Your request could not be sent. Please try again.',
    late: 'The time to report a mistake has passed. If an answer is wrong, call your study team.', between: (a: number, b: number) => `Enter a whole number from ${a} to ${b}.`,
  },
  es: {
    title: 'Mis respuestas', back: 'Volver a mi portal', loading: 'Cargando sus respuestas...', none: 'No tiene respuestas recientes para mostrar.', trend: 'Mi tendencia', oldestNewest: 'de la más antigua a la más reciente',
    sent: 'Enviado', report: 'Informar un error', pending: 'Corrección pendiente de su equipo del estudio', approved: 'Corregido', rejected: 'Corrección no aceptada',
    which: '¿Qué respuesta está mal?', choose: 'Elija', correct: 'La respuesta correcta', yes: 'Sí', no: 'No', what: '¿Qué pasó?',
    whatPh: 'Por ejemplo: toqué 8 pero quería 3', noticed: '¿Cuándo lo notó?', send: 'Enviar a mi equipo del estudio', sending: 'Enviando...', cancel: 'Cancelar',
    next: 'Qué pasa después: su respuesta no se cambia ahora. Su equipo del estudio revisa su solicitud y un investigador la acepta o la rechaza. Su respuesta original siempre se conserva.',
    done: 'Gracias. Su solicitud se envió a su equipo del estudio.', failed: 'No se pudo enviar su solicitud. Por favor intente de nuevo.',
    late: 'Ya pasó el plazo para informar un error. Si una respuesta está mal, llame a su equipo del estudio.', between: (a: number, b: number) => `Escriba un número entero de ${a} a ${b}.`,
  },
};

const today = () => { const d = new Date(); const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 10); };

export default function EntriesPage() {
  const [lang, setLang] = useState<Lang>('en');
  useDocumentLang(lang);
  const [textSize] = useTextSize();
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<Entry | null>(null);
  const opener = useRef<HTMLElement | null>(null);
  // Keyboard: the dialog takes focus when it opens, Escape closes it, and focus goes back to the button that opened it.
  useEffect(() => {
    if (!open) { opener.current?.focus(); return; }
    const onKey = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setOpen(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const [linkId, setLinkId] = useState('');
  const [value, setValue] = useState('');
  const [why, setWhy] = useState('');
  const [noticed, setNoticed] = useState(today());
  const [busy, setBusy] = useState(false);
  const [formErr, setFormErr] = useState('');
  const [doneMsg, setDoneMsg] = useState('');
  const t = L[lang];

  const load = async () => {
    try {
      const r = await apiFetch<{ entries: Entry[] }>('/p360/corrections');
      setEntries(r.entries);
    } catch { setError(L.en.failed); }
  };

  useEffect(() => {
    void Promise.resolve().then(async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { window.location.replace('/participant360/login'); return; }
      try {
        const me = await apiFetch<{ language: Lang }>('/p360/me');
        setLang(me.language === 'es' ? 'es' : 'en');
      } catch (e) {
        if (e instanceof ApiClientError && (e.status === 401 || e.status === 404)) { window.location.replace('/participant360/login'); return; }
      }
      await load();
    });
  }, []);

  const label = (it: Item) => (lang === 'es' ? it.es || it.en : it.en) ?? it.link_id;
  const show = (it: Item | undefined, v: unknown) => {
    if (v === undefined || v === null || v === '') return '-';
    if (typeof v === 'boolean') return v ? t.yes : t.no;
    const o = it?.options?.find((x) => x.code === v);
    return o ? ((lang === 'es' ? o.es || o.en : o.en) ?? String(v)) : String(v);
  };

  const item = open?.items?.find((i) => i.link_id === linkId);
  const parsed = (): { ok: boolean; v?: unknown; msg?: string } => {
    if (!item || value === '') return { ok: false };
    if (item.type === 'integer' || item.type === 'decimal') {
      const n = Number(value);
      const lo = item.min ?? -Infinity, hi = item.max ?? Infinity;
      if (!Number.isFinite(n) || (item.type === 'integer' && !Number.isInteger(n)) || n < lo || n > hi) return { ok: false, msg: t.between(item.min ?? 0, item.max ?? 100) };
      return { ok: true, v: n };
    }
    if (item.type === 'boolean') return { ok: true, v: value === 'true' };
    return { ok: true, v: value };
  };
  const p = parsed();
  const valid = p.ok && why.trim().length >= 3 && !!noticed;

  async function send() {
    if (!open || !valid) return;
    setBusy(true); setFormErr('');
    try {
      await apiFetch('/p360/corrections', { method: 'POST', body: JSON.stringify({ response_id: open.response_id, changes: { [linkId]: p.v }, reason: why.trim(), noticed_on: noticed }) });
      setOpen(null); setDoneMsg(t.done); await load();
    } catch (e) { setFormErr(e instanceof ApiClientError && e.status < 500 ? e.message : t.failed); }
    setBusy(false);
  }

  const input: React.CSSProperties = { width: '100%', fontSize: '16px', padding: '12px 14px', border: `1px solid ${C.borderStrong}`, borderRadius: '12px', fontFamily: FONT, color: C.ink, background: C.bgCard, boxSizing: 'border-box' };
  const lbl: React.CSSProperties = { display: 'block', fontSize: '15px', fontWeight: 600, margin: '14px 0 6px' };

  return (
    <div style={{ minHeight: '100vh', fontFamily: FONT, color: C.ink, maxWidth: '560px', margin: '0 auto', padding: '20px 16px 40px', position: 'relative', zIndex: 1, zoom: TEXT_SCALES[textSize] }}>
      <link rel="stylesheet" href="/fonts/fonts.css" />
      <GlassBackdrop />
      <a href="/participant360" style={{ fontSize: '14px', color: C.orange, fontWeight: 600, textDecoration: 'none' }}>‹ {t.back}</a>
      <div data-p360-rise="" style={{ margin: '18px 0 16px' }}><Eyebrow>{lang === 'es' ? 'Mi estudio' : 'My study'}</Eyebrow><h1 style={{ fontSize: '28px', fontWeight: 700, letterSpacing: '-0.03em', lineHeight: 1.15, margin: 0 }}>{t.title}</h1></div>
      {doneMsg && <div role="status" style={{ background: C.greenLight, color: C.green, borderRadius: '14px', padding: '12px 14px', fontSize: '15px', marginBottom: '14px' }}>{doneMsg}</div>}
      {error && <div role="alert" style={{ background: C.redLight, color: C.red, borderRadius: '14px', padding: '12px 14px', fontSize: '15px' }}>{error}</div>}
      {!entries && !error && <div style={{ color: C.muted }}>{t.loading}</div>}
      {entries && entries.length === 0 && <div style={{ color: C.inkSoft, fontSize: '15px' }}>{t.none}</div>}
      {entries && <Trends entries={entries} label={label} lang={lang} />}
      {entries?.map((e) => {
        const last = e.corrections[e.corrections.length - 1];
        return (
          <section key={e.response_id} data-testid={`entry-${e.response_id}`} data-p360-glass="" data-p360-rise="" style={{ borderRadius: '22px', padding: '18px', marginBottom: '14px' }}>
            <div style={{ fontWeight: 700, fontSize: '16px' }}>{e.questionnaire}</div>
            <div style={{ fontSize: '13px', color: C.muted, marginBottom: '8px' }}>{t.sent} {new Date(e.received_at).toLocaleString(lang === 'es' ? 'es' : 'en', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</div>
            {(e.items ?? []).filter((it) => it.link_id in e.answers_in_force).map((it) => (
              <div key={it.link_id} style={{ display: 'flex', gap: '10px', fontSize: '15px', padding: '6px 0', borderTop: `1px solid ${C.border}` }}>
                <span style={{ flex: 1, color: C.inkSoft }}>{label(it)}</span><strong>{show(it, e.answers_in_force[it.link_id])}</strong>
              </div>
            ))}
            {last && (
              <div style={{ marginTop: '8px', fontSize: '13.5px', fontWeight: 600, color: last.state === 'pending' ? C.amber : last.state === 'approved' ? C.green : C.inkSoft }}>
                {last.state === 'pending' ? t.pending : last.state === 'approved' ? t.approved : t.rejected}
              </div>
            )}
            {e.can_report && (
              <button type="button" onClick={(ev) => { opener.current = ev.currentTarget; setOpen(e); setLinkId(''); setValue(''); setWhy(''); setNoticed(today()); setFormErr(''); setDoneMsg(''); }}
                style={{ marginTop: '10px', padding: '10px 16px', borderRadius: '999px', border: `1px solid ${C.borderStrong}`, background: C.bgCard, color: C.ink, fontSize: '15px', fontWeight: 600, cursor: 'pointer', fontFamily: FONT }}>{t.report}</button>
            )}
          </section>
        );
      })}

      {open && (
        <div role="dialog" aria-modal="true" aria-label={t.report} style={{ position: 'fixed', inset: 0, background: 'rgba(31,43,77,0.45)', zIndex: 1000, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
          <div style={{ background: C.bgCard, borderRadius: '22px 22px 0 0', padding: '22px 18px 28px', width: '100%', maxWidth: '560px', maxHeight: '92vh', overflowY: 'auto', fontFamily: FONT }}>
            <div style={{ fontSize: '20px', fontWeight: 740, marginBottom: '4px' }}>{t.report}</div>
            <div style={{ fontSize: '14px', color: C.muted }}>{open.questionnaire}</div>
            <label style={lbl}>{t.which}
              <select autoFocus aria-label={t.which} value={linkId} onChange={(ev) => { setLinkId(ev.target.value); setValue(''); }} style={{ ...input, marginTop: '6px' }}>
                <option value="">{t.choose}</option>
                {(open.items ?? []).filter((it) => it.link_id in open.answers_in_force).map((it) => <option key={it.link_id} value={it.link_id}>{label(it)} ({show(it, open.answers_in_force[it.link_id])})</option>)}
              </select>
            </label>
            {item && (
              <label style={lbl}>{t.correct}
                {item.type === 'boolean' ? (
                  <select aria-label={t.correct} value={value} onChange={(ev) => setValue(ev.target.value)} style={{ ...input, marginTop: '6px' }}>
                    <option value="">{t.choose}</option><option value="true">{t.yes}</option><option value="false">{t.no}</option>
                  </select>
                ) : item.type === 'choice' ? (
                  <select aria-label={t.correct} value={value} onChange={(ev) => setValue(ev.target.value)} style={{ ...input, marginTop: '6px' }}>
                    <option value="">{t.choose}</option>
                    {(item.options ?? []).map((o) => <option key={o.code} value={o.code}>{(lang === 'es' ? o.es || o.en : o.en) ?? o.code}</option>)}
                  </select>
                ) : (
                  <input aria-label={t.correct} inputMode={item.type === 'integer' || item.type === 'decimal' ? 'decimal' : 'text'} value={value} onChange={(ev) => setValue(ev.target.value)} style={{ ...input, marginTop: '6px' }} />
                )}
                {p.msg && <span style={{ display: 'block', color: C.red, fontSize: '14px', marginTop: '4px', fontWeight: 400 }}>{p.msg}</span>}
              </label>
            )}
            <label style={lbl}>{t.what}
              <textarea aria-label={t.what} value={why} maxLength={2000} rows={3} onChange={(ev) => setWhy(ev.target.value)} placeholder={t.whatPh} style={{ ...input, marginTop: '6px', resize: 'vertical' }} />
            </label>
            <label style={lbl}>{t.noticed}
              <input aria-label={t.noticed} type="date" value={noticed} max={today()} onChange={(ev) => setNoticed(ev.target.value)} style={{ ...input, marginTop: '6px' }} />
            </label>
            <p style={{ fontSize: '14px', color: C.inkSoft, background: C.peach, borderRadius: '12px', padding: '10px 12px', lineHeight: 1.5 }}>{t.next}</p>
            {formErr && <div role="alert" style={{ background: C.redLight, color: C.red, borderRadius: '12px', padding: '10px 12px', fontSize: '14px', marginBottom: '10px' }}>{formErr}</div>}
            <div style={{ display: 'flex', gap: '10px' }}>
              <button type="button" onClick={() => setOpen(null)} style={{ flex: 1, padding: '14px', borderRadius: '999px', border: `1px solid ${C.borderStrong}`, background: C.bgCard, color: C.ink, fontSize: '16px', fontWeight: 600, cursor: 'pointer', fontFamily: FONT }}>{t.cancel}</button>
              <button type="button" disabled={!valid || busy} onClick={() => void send()} style={{ flex: 2, padding: '14px', borderRadius: '999px', border: 'none', background: BTN, color: '#fff', fontSize: '16px', fontWeight: 700, cursor: !valid || busy ? 'not-allowed' : 'pointer', opacity: !valid || busy ? 0.55 : 1, fontFamily: FONT }}>{busy ? t.sending : t.send}</button>
            </div>
          </div>
        </div>
      )}
      {entries && entries.some((e) => !e.can_report && e.corrections.length === 0) && <p style={{ fontSize: '13px', color: C.muted, marginTop: '10px' }}>{t.late}</p>}
    </div>
  );
}

/** Part 59: "My trend", only for questionnaires whose version shows it: one small chart per number question,
 *  oldest to newest, with the values also given as text for screen readers. */
function Trends({ entries, label, lang }: { entries: Entry[]; label: (it: Item) => string; lang: Lang }) {
  const t = L[lang];
  const charts: { key: string; title: string; points: { at: string; v: number }[] }[] = [];
  const byVersion = new Map<string, Entry[]>();
  for (const e of entries) if (e.show_trend && e.instrument_version_id) byVersion.set(e.instrument_version_id, [...(byVersion.get(e.instrument_version_id) ?? []), e]);
  for (const [vid, list] of byVersion) {
    const sorted = [...list].sort((a, b) => a.received_at.localeCompare(b.received_at));
    for (const it of sorted[0].items ?? []) {
      if (it.type !== 'integer' && it.type !== 'decimal') continue;
      const points = sorted.map((e) => ({ at: e.received_at, v: e.answers_in_force[it.link_id] })).filter((p): p is { at: string; v: number } => typeof p.v === 'number');
      if (points.length >= 2) charts.push({ key: `${vid}-${it.link_id}`, title: `${sorted[0].questionnaire}: ${label(it)}`, points });
    }
  }
  if (!charts.length) return null;
  const W = 300, H = 80, P = 8;
  return (
    <section data-testid="my-trend" data-p360-glass="" data-p360-rise="" style={{ borderRadius: '22px', padding: '18px', marginBottom: '14px' }}>
      <h2 style={{ fontSize: '17px', fontWeight: 700, margin: '0 0 8px' }}>{t.trend}</h2>
      {charts.map((c) => {
        const vs = c.points.map((p) => p.v);
        const lo = Math.min(...vs), hi = Math.max(...vs), span = hi - lo || 1;
        const xy = c.points.map((p, i) => [P + (i * (W - 2 * P)) / (c.points.length - 1), H - P - ((p.v - lo) * (H - 2 * P)) / span]);
        return (
          <figure key={c.key} style={{ margin: '0 0 14px' }}>
            <figcaption style={{ fontSize: '14px', color: C.inkSoft, marginBottom: '4px' }}>{c.title}</figcaption>
            <svg aria-hidden="true" viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', maxWidth: `${W}px`, height: 'auto', display: 'block' }}>
              <line x1={P} y1={H - P} x2={W - P} y2={H - P} stroke={C.border} strokeWidth="1" />
              <polyline points={xy.map((q) => q.join(',')).join(' ')} fill="none" stroke={C.orange} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
              {xy.map((q, i) => <circle key={i} cx={q[0]} cy={q[1]} r="3.5" fill={C.orange} />)}
            </svg>
            <div style={{ fontSize: '13px', color: C.muted, marginTop: '2px' }}>{vs.join(', ')} ({t.oldestNewest})</div>
          </figure>
        );
      })}
    </section>
  );
}
