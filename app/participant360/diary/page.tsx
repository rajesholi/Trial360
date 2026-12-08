'use client';
// Participant360 diary (Part 45 sign-in, Part 46 questionnaire screen). Opens one activity (?activity=); its
// questions come from that activity's published questionnaire version (FHIR JSON). The server checks the window and
// the answers when they are sent; the screen never says "sent" unless the server saved them.
import { useEffect, useState } from 'react';
import { supabase } from '../../../lib/supabase';
import { apiFetch, ApiClientError } from '../../../lib/api/client';
import type { Answer, Lang } from '../../../lib/p360/questionnaire';
import Questionnaire from '../_kit/Questionnaire';
import AdaptiveQuestionnaire from '../_kit/AdaptiveQuestionnaire';
import { TEXT_SCALES, useDocumentLang, useTextSize } from '../_kit/ui';
import { GlassBackdrop } from '../_kit/glass';

const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', muted: '#5F6784', navy: '#1C2748',
  bg: '#FBF8F5', bgCard: '#FFFFFF', border: '#E3E6EE', borderStrong: '#CBD0DB',
  green: '#1F7A4A', greenLight: '#E3F4EA', amber: '#93590A', amberLight: '#FFF4E0',
};
const FONT = "'Reddit Sans', system-ui, -apple-system, 'Segoe UI', sans-serif";
const BTN = 'linear-gradient(180deg,#C9480F 0%,#A93A0A 100%)';

const L = {
  en: {
    loading: 'Loading your diary...', home: 'Back to my portal', nothing: 'Nothing is due right now. Open your diary from your portal when it is due.',
    sent: 'Thank you. Your answers were sent.', sentSub: 'Your study team can now see today’s entry.',
    savedOffline: 'Saved on this device. It will be sent when you are back online.', offline: 'You are offline. Your answers will be kept on this device and sent later.',
    failed: 'Your answers could not be saved. Please try again.',
    alertTitle: 'Your answers have been sent to your study team.',
    alertBody: 'This portal is not watched all the time. If you feel unwell, call your study team. In an emergency, call your local emergency number.',
  },
  es: {
    loading: 'Cargando su diario...', home: 'Volver a mi portal', nothing: 'No tiene nada pendiente ahora. Abra su diario desde su portal cuando esté pendiente.',
    sent: 'Gracias. Sus respuestas se enviaron.', sentSub: 'Su equipo del estudio ya puede ver la entrada de hoy.',
    savedOffline: 'Guardado en este dispositivo. Se enviará cuando vuelva a tener conexión.', offline: 'No tiene conexión. Sus respuestas se guardarán en este dispositivo y se enviarán después.',
    failed: 'No se pudieron guardar sus respuestas. Por favor intente de nuevo.',
    alertTitle: 'Sus respuestas se enviaron a su equipo del estudio.',
    alertBody: 'Este portal no se vigila en todo momento. Si se siente mal, llame a su equipo del estudio. En una emergencia, llame al número de emergencias de su zona.',
  },
};

export default function DiaryPage() {
  const [lang, setLang] = useState<Lang>('en');
  useDocumentLang(lang);
  const [textSize] = useTextSize();
  const [opts, setOpts] = useState<{ readAloud: boolean; fixedText: boolean; adaptive: unknown }>({ readAloud: false, fixedText: false, adaptive: null });
  const [questionnaire, setQuestionnaire] = useState<unknown>(null);
  const [activityId, setActivityId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState<'sent' | 'offline' | null>(null);
  const [error, setError] = useState('');
  const [alerted, setAlerted] = useState(false);
  const [online, setOnline] = useState(true);
  const t = L[lang];

  const load = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { window.location.replace('/participant360/login'); return; }
      try {
        const me = await apiFetch<{ id: string; language: Lang }>('/p360/me');
        setLang(me.language === 'es' ? 'es' : 'en');
      } catch (e) {
        if (e instanceof ApiClientError && (e.status === 401 || e.status === 404)) {
          await supabase.auth.signOut();
          window.location.replace('/participant360/login');
          return;
        }
        throw e;
      }
      const id = new URLSearchParams(window.location.search).get('activity');
      if (id) {
        const { data: act } = await supabase.from('participant_activities')
          .select('id, instrument_version_id, status').eq('id', id).maybeSingle();
        if (act?.instrument_version_id && act.status !== 'completed') {
          const { data: ver } = await supabase.from('instrument_versions')
            .select('questionnaire, status, allow_read_aloud, fixed_text_size, adaptive').eq('id', act.instrument_version_id).maybeSingle();
          if (ver?.questionnaire && (ver.status === 'published' || ver.status === 'retired')) {
            setActivityId(act.id);
            setQuestionnaire(ver.questionnaire);
            // Part 59: the version's read-aloud and fixed-text-size settings.
            setOpts({ readAloud: ver.allow_read_aloud !== false, fixedText: !!ver.fixed_text_size, adaptive: ver.adaptive ?? null });
          }
        }
      }
    } catch {
      setError(L.en.failed);
    }
    setLoading(false);
  };

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    void Promise.resolve().then(() => { setOnline(navigator.onLine); return load(); });
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submit(answers: Record<string, Answer>) {
    if (!activityId) return;
    setError('');
    // Device time and zone are information only; the server records when it received the entry (Rule 10).
    const entry = {
      activity_id: activityId,
      payload: answers,
      entered_at_device: new Date().toISOString(),
      device_timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      timezone_offset: -new Date().getTimezoneOffset(),
      submitted_offline: !navigator.onLine,
    };
    if (!navigator.onLine) {
      const pending = JSON.parse(localStorage.getItem('p360_pending_responses') || '[]');
      pending.push(entry);
      localStorage.setItem('p360_pending_responses', JSON.stringify(pending));
      setDone('offline');
      return;
    }
    setSubmitting(true);
    try {
      const r = await apiFetch<{ alert?: boolean }>('/p360/responses', { method: 'POST', body: JSON.stringify(entry) });
      setAlerted(!!r?.alert); // Part 50: an answer that raised a safety alert shows the safety message.
      setDone('sent');
    } catch (e) {
      setError(e instanceof ApiClientError && e.status < 500 ? e.message : t.failed);
    }
    setSubmitting(false);
  }

  const page = (children: React.ReactNode) => (
    <div style={{ minHeight: '100vh', fontFamily: FONT, color: C.ink, maxWidth: '520px', margin: '0 auto', display: 'flex', flexDirection: 'column', position: 'relative', zIndex: 1, zoom: opts.fixedText ? 1 : TEXT_SCALES[textSize] }}>
      <link rel="stylesheet" href="/fonts/fonts.css" />
      <GlassBackdrop />
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@2.47.0/tabler-icons.min.css" integrity="sha384-PwEnNZvp50/uDLtKrd1s2D4Xe/y+fCVtEigigjik/PgHlDXUF1uJ32m7guk/XWYV" crossOrigin="anonymous" />
      {!online && <div style={{ background: C.navy, color: '#fff', fontSize: '13px', padding: '8px 16px', textAlign: 'center' }}>{t.offline}</div>}
      {children}
    </div>
  );
  const homeBtn = (
    <button type="button" data-p360-btn="" onClick={() => window.location.assign('/participant360')} style={{ marginTop: '22px', width: '100%', maxWidth: '320px', padding: '15px', borderRadius: '999px', border: 'none', background: BTN, color: '#fff', fontSize: '16px', fontWeight: 700, cursor: 'pointer', fontFamily: FONT, boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)' }}>{t.home}</button>
  );
  const centred = (children: React.ReactNode) => page(
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '24px', textAlign: 'center' }}>{children}</div>,
  );

  if (loading) return centred(<div style={{ color: C.muted, fontSize: '15px' }}>{t.loading}</div>);
  if (done) {
    return centred(
      <>
        <div style={{ width: '72px', height: '72px', borderRadius: '50%', background: done === 'sent' ? C.greenLight : C.amberLight, display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: '18px' }}>
          <i className={done === 'sent' ? 'ti ti-check' : 'ti ti-cloud-upload'} style={{ fontSize: '34px', color: done === 'sent' ? C.green : C.amber }} />
        </div>
        <div style={{ fontSize: '22px', fontWeight: 720, marginBottom: '8px' }}>{done === 'sent' ? t.sent : t.savedOffline}</div>
        {done === 'sent' && !alerted && <div style={{ fontSize: '15px', color: C.inkSoft }}>{t.sentSub}</div>}
        {done === 'sent' && alerted && (
          <div role="alert" data-testid="safety-message" style={{ marginTop: '6px', maxWidth: '400px', background: C.amberLight, color: C.ink, borderRadius: '16px', padding: '14px 16px', fontSize: '15px', lineHeight: 1.55, textAlign: 'left' }}>
            <strong style={{ display: 'block', marginBottom: '4px' }}>{t.alertTitle}</strong>{t.alertBody}
          </div>
        )}
        {homeBtn}
      </>,
    );
  }
  if (!questionnaire) return centred(<><div style={{ fontSize: '16px', color: C.inkSoft }}>{error || t.nothing}</div>{homeBtn}</>);
  return page(<div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>{opts.adaptive
    ? <AdaptiveQuestionnaire questionnaire={questionnaire} adaptive={opts.adaptive} lang={lang} submitting={submitting} error={error} onSubmit={submit} readAloud={opts.readAloud} glass />
    : <Questionnaire questionnaire={questionnaire} lang={lang} submitting={submitting} error={error} onSubmit={submit} readAloud={opts.readAloud} glass />}</div>);
}
