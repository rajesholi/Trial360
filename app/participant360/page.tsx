'use client';
import { useEffect, useState, useCallback } from 'react';
import { supabase } from '../../lib/supabase';
import { apiFetch, ApiClientError } from '../../lib/api/client';
import { TEXT_SCALES, useDocumentLang, useTextSize, useWide } from './_kit/ui';
import Guide from './_kit/Guide';
import { CountUp, Eyebrow, GlassBackdrop, rise } from './_kit/glass';
import SiteSidebar from '../site360/SiteSidebar';

// Liquid-glass card that rises in on load (platform page look, see _kit/glass.tsx).
const G = { 'data-p360-glass': '', 'data-p360-rise': '' } as Record<string, string>;

// ── Translation strings ──────────────────────────────────────────────────────
const STRINGS = {
  en: {
    appName: 'Participant360',
    tagline: 'Your journey matters',
    dashboard: 'Dashboard',
    activities: 'Activities',
    diary: 'Diary',
    messages: 'Messages',
    settings: 'Settings',
    welcome: 'Welcome back',
    thankYou: 'Thank you for being part of this important research study.',
    studyDetails: 'Study details',
    upcomingActivities: 'Upcoming activities',
    activitiesCompleted: 'Activities completed',
    actionNeeded: 'Action needed',
    participation: 'Study participation',
    onTrack: 'On track',
    myUpcomingActivities: 'My upcoming activities',
    viewAll: 'View all',
    myProgress: 'My progress',
    diaryCompletion: 'Diary completion',
    visitAttendance: 'Visit attendance',
    questionnaires: 'Questionnaires',
    myStudyJourney: 'My study journey',
    enrolled: 'Enrolled',
    screening: 'Screening',
    activeTreatment: 'Active treatment',
    followUp: 'Follow-up',
    completed: 'Completed',
    currentStage: 'Current stage',
    upcoming: 'Upcoming',
    recentMessages: 'Messages',
    quickLinks: 'Quick links',
    myDiary: 'My diary',
    visitCompanion: 'Visit companion',
    studyResources: 'Study resources',
    contactStudyTeam: 'Contact study team',
    importantInfo: 'Important information',
    studyHandbook: 'Study handbook',
    emergencyContact: 'Emergency contact',
    privacy: 'Privacy and your data',
    startNow: 'Start now',
    viewDetails: 'View details',
    dueToday: 'Due today',
    dueIn: 'Due in',
    days: 'days',
    getSupport: 'Get support',
    needHelp: 'Need help?',
    contactSiteTeam: 'Contact your study team or get support',
    language: 'Language',
    notifications: 'Notifications',
    accessibility: 'Accessibility',
    textSize: 'Text size',
    highContrast: 'High contrast mode',
    signOut: 'Sign out',
    myStudy: 'My study',
    myConsent: 'My consent',
    completedAt: 'Completed',
    noActivities: 'No upcoming activities',
    noMessages: 'No messages yet',
    enterResponses: 'Enter your responses',
    prepareVisits: 'Prepare for your visits',
    learnMore: 'Learn more',
    sendMessage: 'Send a message',
    keyInfo: 'Key information about your participation',
    support247: '24/7 study support',
    howWeProtect: 'How we protect your information',
    dailyDiary: 'Daily diary',
    completeDailyHealth: 'Complete your daily health diary',
    weeklyPain: 'Weekly pain assessment',
    clinicVisit: 'Clinic visit',
    studyTeam: 'Study team',
    nurseCoordinator: 'Nurse coordinator',
    offlineBanner: 'You are offline. Diary entries will sync when the connection returns',
    syncPending: 'Syncing entries...',
    percentOnTrack: '% on track',
  },
  es: {
    appName: 'Participant360',
    tagline: 'Tu camino importa',
    dashboard: 'Panel',
    activities: 'Actividades',
    diary: 'Diario',
    messages: 'Mensajes',
    settings: 'Ajustes',
    welcome: 'Bienvenido de nuevo',
    thankYou: 'Gracias por ser parte de este importante estudio de investigación.',
    studyDetails: 'Detalles del estudio',
    upcomingActivities: 'Actividades próximas',
    activitiesCompleted: 'Actividades completadas',
    actionNeeded: 'Acción requerida',
    participation: 'Participación en el estudio',
    onTrack: 'En curso',
    myUpcomingActivities: 'Mis próximas actividades',
    viewAll: 'Ver todo',
    myProgress: 'Mi progreso',
    diaryCompletion: 'Diario completado',
    visitAttendance: 'Asistencia a visitas',
    questionnaires: 'Cuestionarios',
    myStudyJourney: 'Mi camino en el estudio',
    enrolled: 'Inscrito',
    screening: 'Selección',
    activeTreatment: 'Tratamiento activo',
    followUp: 'Seguimiento',
    completed: 'Completado',
    currentStage: 'Etapa actual',
    upcoming: 'Próximo',
    recentMessages: 'Mensajes',
    quickLinks: 'Accesos rápidos',
    myDiary: 'Mi diario',
    visitCompanion: 'Compañero de visita',
    studyResources: 'Recursos del estudio',
    contactStudyTeam: 'Contactar al equipo del estudio',
    importantInfo: 'Información importante',
    studyHandbook: 'Manual del estudio',
    emergencyContact: 'Contacto de emergencia',
    privacy: 'Privacidad y sus datos',
    startNow: 'Empezar ahora',
    viewDetails: 'Ver detalles',
    dueToday: 'Vence hoy',
    dueIn: 'Vence en',
    days: 'días',
    getSupport: 'Obtener apoyo',
    needHelp: '¿Necesita ayuda?',
    contactSiteTeam: 'Comuníquese con su equipo de estudio o solicite apoyo',
    language: 'Idioma',
    notifications: 'Notificaciones',
    accessibility: 'Accesibilidad',
    textSize: 'Tamaño de texto',
    highContrast: 'Modo de alto contraste',
    signOut: 'Cerrar sesión',
    myStudy: 'Mi estudio',
    myConsent: 'Mi consentimiento',
    completedAt: 'Completado',
    noActivities: 'Sin actividades próximas',
    noMessages: 'Sin mensajes aún',
    enterResponses: 'Ingresar respuestas',
    prepareVisits: 'Prepararse para las visitas',
    learnMore: 'Aprender más',
    sendMessage: 'Enviar mensaje',
    keyInfo: 'Información clave sobre su participación',
    support247: 'Apoyo del estudio 24/7',
    howWeProtect: 'Cómo protegemos su información',
    dailyDiary: 'Diario diario',
    completeDailyHealth: 'Complete su diario de salud diario',
    weeklyPain: 'Evaluación semanal del dolor',
    clinicVisit: 'Visita a la clínica',
    studyTeam: 'Equipo del estudio',
    nurseCoordinator: 'Coordinadora de enfermería',
    offlineBanner: 'Está desconectado. Las entradas del diario se sincronizarán cuando se restablezca la conexión',
    syncPending: 'Sincronizando entradas...',
    percentOnTrack: '% en curso',
  },
};

// ── Colour tokens: the house design (docs/design-system.md), with two AA contrast exceptions from the G5 review:
// text orange #B93D0A (house #C9470A is 4.4:1 on peach) and grey #5F6784 (house muted #8A91A8 is 3.1:1). ─────────
const C = {
  orange: '#B93D0A',      // text and buttons (AA on white and peach)
  brand: '#F1590F',       // decoration only: icons, bars, "360"
  orangeLight: '#FDF3EC', // peach
  peachBorder: '#F6D3BC',
  navy: '#1C2748',
  navyLight: '#25335E',
  bg: '#FBF8F5',
  bgSoft: '#F7F7FA',
  bgCard: '#FFFFFF',
  border: '#E3E6EE',
  borderStrong: '#CBD0DB',
  divider: '#EEF0F5',
  textPrimary: '#1F2B4D', // ink
  textSec: '#4A5370',     // ink soft
  textMuted: '#5F6784',   // ink faint (AA)
  green: '#1F7A4A',
  greenLight: '#E3F4EA',
  blue: '#2349A8',
  blueLight: '#EAF0FD',
  purple: '#2349A8',
  purpleLight: '#EAF0FD',
  red: '#B4232C',
  redLight: '#FDECEC',
};
const FONT = "'Reddit Sans', system-ui, -apple-system, 'Segoe UI', sans-serif";
const BTN = 'linear-gradient(180deg,#C9480F 0%,#A93A0A 100%)'; // house button, darker top for AA white text (G5)

// ── SVG Icons ────────────────────────────────────────────────────────────────
const Icon = ({ name, size = 20, color = 'currentColor' }: { name: string; size?: number; color?: string }) => {
  const icons: Record<string, string> = {
    home: 'M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M9 22V12h6v10',
    clipboard: 'M9 5H7a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2 M9 3h6a1 1 0 0 1 1 1v1H8V4a1 1 0 0 1 1-1z M9 12h6 M9 16h4',
    edit: 'M12 20h9 M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z',
    mail: 'M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z M22 6l-10 7L2 6',
    settings: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
    check: 'M20 6L9 17l-5-5',
    calendar: 'M3 4h18a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M16 2v4 M8 2v4 M1 10h22',
    users: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M23 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75',
    bell: 'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9 M13.73 21a2 2 0 0 1-3.46 0',
    bar: 'M18 20V10 M12 20V4 M6 20v-6',
    map: 'M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z M12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20 M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z',
    message: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
    shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
    externalLink: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6 M15 3h6v6 M10 14L21 3',
    chevronRight: 'M9 18l6-6-6-6',
    chevronDown: 'M6 9l6 6 6-6',
    arrowRight: 'M5 12h14 M12 5l7 7-7 7',
    globe: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M2 12h20 M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z',
    wifi: 'M5 12.55a11 11 0 0 1 14.08 0 M1.42 9a16 16 0 0 1 21.16 0 M8.53 16.11a6 6 0 0 1 6.95 0 M12 20h.01',
    wifiOff: 'M1 1l22 22 M16.72 11.06A10.94 10.94 0 0 1 19 12.55 M5 12.55a10.94 10.94 0 0 1 5.17-2.39 M10.71 5.05A16 16 0 0 1 22.56 9 M1.42 9a15.91 15.91 0 0 1 4.7-2.88 M8.53 16.11a6 6 0 0 1 6.95 0 M12 20h.01',
    user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
    headphones: 'M3 18v-6a9 9 0 0 1 18 0v6 M21 19a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3z M3 19a2 2 0 0 0 2 2h1a2 2 0 0 0 2-2v-3a2 2 0 0 0-2-2H3z',
    fileText: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M16 13H8 M16 17H8 M10 9H8',
    fileWarn: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M12 13v4 M12 11v.01',
    sync: 'M23 4v6h-6 M1 20v-6h6 M3.51 9a9 9 0 0 1 14.85-3.36L23 10 M1 14l4.64 4.36A9 9 0 0 0 20.49 15',
    x: 'M18 6L6 18 M6 6l12 12',
    logOut: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4 M16 17l5-5-5-5 M21 12H9',
  };
  const d = icons[name] || '';
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
      {d.split(' M').map((seg, i) => (
        <path key={i} d={i === 0 ? seg : 'M' + seg} />
      ))}
    </svg>
  );
};

// ── Logo ─────────────────────────────────────────────────────────────────────
const Logo = ({ size = 36 }: { size?: number }) => (
  <img src="/images/home/logo-mark.png" alt="" aria-hidden="true" width={size} height={size} style={{ objectFit: 'contain', flexShrink: 0 }} />
);

// ── Types ────────────────────────────────────────────────────────────────────
type Lang = 'en' | 'es';
type Tab = 'dashboard' | 'activities' | 'diary' | 'messages' | 'settings';

interface Participant {
  id: string;
  full_name: string;
  participant_code: string;
  status: string;
  language_preference: Lang;
  enrolled_at?: string | null;
  study?: { study_id: string; sponsor?: string; protocol?: string };
}

interface Activity {
  id: string;
  activity_type: string;
  window_start: string;
  window_end: string;
  status: string;
  completed_at?: string;
  // Fix 18: the questionnaire's real name (participants may read their own versions and questionnaires).
  instrument_versions?: { version_label: string; instruments?: { name: string } | null } | null;
}

// ── Main Component ────────────────────────────────────────────────────────────
export default function Participant360Page() {
  const [lang, setLang] = useState<Lang>('en');
  useDocumentLang(lang);
  const [textSize, setTextSize] = useTextSize();
  // Website layout on a laptop or desktop, phone layout otherwise (no setting to choose: it follows the screen).
  const wide = useWide();
  const [tab, setTab] = useState<Tab>('dashboard');
  const [participant, setParticipant] = useState<Participant | null>(null);
  const [showGuide, setShowGuide] = useState(false);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [isOnline, setIsOnline] = useState(true);
  const [syncPending, setSyncPending] = useState(false);
  const [diaryNotice, setDiaryNotice] = useState('');
  const [stats, setStats] = useState({ upcoming: 0, completed: 0, actionNeeded: 0, missed: 0, participation: 100 });
  const tx = (en: string, es: string) => (lang === 'es' ? es : en);
  // The participant's study status in their language (the database stores an English code).
  const STATUS: Record<string, [string, string]> = {
    screening: ['Screening', 'En selección'], enrolled: ['Enrolled', 'Inscrito/a'], randomized: ['Randomized', 'Aleatorizado/a'],
    active: ['Active', 'Activo/a'], completed: ['Completed', 'Completado'], withdrawn: ['Withdrawn', 'Retirado/a'],
    screen_failed: ['Not eligible', 'No elegible'], lost_to_follow_up: ['Lost to follow-up', 'Sin seguimiento'],
  };
  const statusLabel = (s?: string | null) => { const v = STATUS[(s ?? '').toLowerCase()]; return v ? tx(v[0], v[1]) : (s ?? ''); };
  // Part 52: reminder emails sent to this participant (the Messages tab) and their reminder choice.
  const [reminders, setReminders] = useState<{ reminders_off: boolean; study_on: boolean; messages: { kind: 'ready' | 'closing'; sent_at: string; window_end: string }[] } | null>(null);
  const [reminderBusy, setReminderBusy] = useState(false);
  const [reminderErr, setReminderErr] = useState('');
  const fmtWhen = (iso: string) => new Date(iso).toLocaleString(lang === 'es' ? 'es' : 'en', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const messages = (reminders?.messages ?? []).map((m) => ({
    from: tx('Study portal reminder', 'Recordatorio del portal del estudio'),
    text: m.kind === 'closing'
      ? tx(`An entry was still open, closing ${fmtWhen(m.window_end)}.`, `Una entrada seguía abierta, con cierre el ${fmtWhen(m.window_end)}.`)
      : tx('A new entry was ready to complete.', 'Una nueva entrada estaba lista para completar.'),
    time: fmtWhen(m.sent_at), color: C.orange, unread: false,
  }));

  const t = STRINGS[lang];

  // Online/offline detection
  useEffect(() => {
    const handleOnline = () => { setIsOnline(true); syncOfflineEntries(); };
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    void Promise.resolve().then(() => setIsOnline(navigator.onLine));
    return () => { window.removeEventListener('online', handleOnline); window.removeEventListener('offline', handleOffline); };
  }, []);

  // Load participant data
  useEffect(() => {
    loadParticipantData();
  }, []);

  async function loadParticipantData() {
    setLoading(true);
    try {
      // Part 45: signed-out visitors go to sign-in; the participant record comes from the server (/p360/me).
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { window.location.replace('/participant360/login'); return; }
      let me: { id: string; full_name: string; participant_code: string; status: string; language: Lang; enrolled_at?: string | null; study?: Participant['study']; guide_done?: boolean };
      try {
        me = await apiFetch('/p360/me');
      } catch (e) {
        if (e instanceof ApiClientError && (e.status === 401 || e.status === 404)) {
          await supabase.auth.signOut();
          window.location.replace('/participant360/login');
          return;
        }
        throw e;
      }

      const p = me;
      if (p) {
        setParticipant({ id: p.id, full_name: p.full_name, participant_code: p.participant_code, status: p.status, language_preference: p.language, enrolled_at: p.enrolled_at, study: p.study });
        setLang(p.language || 'en');
        // Part 57: the first sign-in guide, once.
        if (p.guide_done === false) setShowGuide(true);

        // Load activities
        const { data: acts } = await supabase
          .from('participant_activities')
          .select('*, instrument_versions(version_label, instruments(name))')
          .eq('participant_id', p.id)
          .order('window_start', { ascending: true });

        if (acts) {
          setActivities(acts);
          // Part 47: open/upcoming by the clock; participation counts only windows that have closed.
          const now = Date.now();
          const live = (a: Activity) => (a.status === 'scheduled' || a.status === 'due') && (!a.window_end || Date.parse(a.window_end) >= now);
          const upcoming = acts.filter(live).length;
          const completed = acts.filter(a => a.status === 'completed').length;
          const actionNeeded = acts.filter(a => live(a) && (!a.window_start || Date.parse(a.window_start) <= now)).length;
          const missed = acts.filter(a => a.status === 'missing' || a.status === 'missed').length;
          const participation = completed + missed > 0 ? Math.round((completed / (completed + missed)) * 100) : 100;
          setStats({ upcoming, completed, actionNeeded, missed, participation });
        }

        // Part 52: real reminder messages only; on failure the tab shows its empty state.
        try { setReminders(await apiFetch('/p360/reminders')); } catch { setReminders(null); }
      }
    } catch (e) {
      console.error('Load error:', e);
    }
    setLoading(false);
  }

  // Entries saved while offline go to the server, which stamps the received time and checks the window.
  // Entries the server refuses (window closed, already done) are dropped; network failures stay queued.
  async function syncOfflineEntries() {
    const pending: Record<string, unknown>[] = JSON.parse(localStorage.getItem('p360_pending_responses') || '[]');
    if (pending.length === 0) return;
    setSyncPending(true);
    const keep: Record<string, unknown>[] = [];
    for (const entry of pending) {
      if (!entry.activity_id) continue;
      try {
        await apiFetch('/p360/responses', { method: 'POST', body: JSON.stringify({ ...entry, submitted_offline: true }) });
      } catch (e) {
        if (!(e instanceof ApiClientError) || e.status >= 500) keep.push(entry);
      }
    }
    if (keep.length) localStorage.setItem('p360_pending_responses', JSON.stringify(keep));
    else localStorage.removeItem('p360_pending_responses');
    setSyncPending(false);
    if (pending.length !== keep.length) loadParticipantData();
  }

  const isOpen = (a: Activity) => {
    const now = Date.now();
    return a.status !== 'completed' && a.status !== 'missing' && a.status !== 'missed' && a.status !== 'cancelled'
      && (!a.window_start || Date.parse(a.window_start) <= now) && (!a.window_end || now <= Date.parse(a.window_end));
  };
  const openDiary = (a?: Activity) => { if (a) window.location.assign(`/participant360/diary?activity=${a.id}`); };
  const nextOpenDiary = activities.find((a) => a.activity_type === 'diary' && isOpen(a));

  const getActivityLabel = (a: Activity) => {
    const name = a.instrument_versions?.instruments?.name;
    if (name) return name;
    if (a.activity_type === 'diary') return t.dailyDiary;
    if (a.activity_type === 'questionnaire') return t.weeklyPain;
    if (a.activity_type === 'visit') return t.clinicVisit;
    return a.activity_type;
  };

  // Fix 18: the window's own date, never made-up text.
  const getActivitySub = (a: Activity) => (a.window_start
    ? new Date(a.window_start).toLocaleDateString(lang === 'es' ? 'es' : 'en', { weekday: 'long', day: 'numeric', month: 'long' })
    : '');

  // Part 47: "Open until 23:59" while open, otherwise when it opens (participant's own clock).
  const getDueLabel = (a: Activity) => {
    const fmt = (iso: string, withDay: boolean) => new Date(iso).toLocaleString(lang === 'es' ? 'es' : 'en', withDay
      ? { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' });
    if (isOpen(a)) return a.window_end ? `${lang === 'es' ? 'Abierto hasta' : 'Open until'} ${fmt(a.window_end, false)}` : t.dueToday;
    return a.window_start ? `${lang === 'es' ? 'Abre' : 'Opens'} ${fmt(a.window_start, true)}` : t.upcoming;
  };

  const upcomingActivities = activities.filter(a => (a.status === 'scheduled' || a.status === 'due') && (!a.window_end || Date.parse(a.window_end) >= Date.now())).slice(0, 3);
  const completedActivities = activities.filter(a => a.status === 'completed');
  // Fix 18: only real counts; done out of the entries that have closed (completed + missed).
  const closedOf = (type: string) => activities.filter(a => a.activity_type === type && ['completed', 'missing', 'missed'].includes(a.status)).length;
  const progressRows = [
    { label: t.diaryCompletion, val: completedActivities.filter(a => a.activity_type === 'diary').length, total: closedOf('diary') },
    { label: t.visitAttendance, val: completedActivities.filter(a => a.activity_type === 'visit').length, total: closedOf('visit') },
    { label: t.questionnaires, val: completedActivities.filter(a => a.activity_type === 'questionnaire').length, total: closedOf('questionnaire') },
  ].filter((x) => x.total > 0);

  // Fix 18: the journey comes from the participant's real status and enrolment date only.
  const pStatus = (participant?.status ?? '').toLowerCase();
  const ended = ['withdrawn', 'completed', 'screen failed', 'screen fail', 'lost to follow-up', 'lost to follow up'].includes(pStatus);
  const enrolledOn = participant?.enrolled_at
    ? new Date(participant.enrolled_at).toLocaleDateString(lang === 'es' ? 'es' : 'en', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  const journeyStages: { key: string; label: string; done?: boolean; current?: boolean; date: string }[] = [
    { key: 'enrolled', label: t.enrolled, done: true, date: enrolledOn ? tx(`Enrolled ${enrolledOn}`, `Inscrito el ${enrolledOn}`) : '' },
    { key: 'active', label: tx('Taking part', 'Participando'), done: ended, current: !ended, date: ended ? '' : t.currentStage },
    { key: 'end', label: ended ? (statusLabel(participant?.status) || t.completed) : t.completed, done: ended, current: false, date: ended ? '' : tx('When your study team tells you', 'Cuando su equipo del estudio se lo indique') },
  ];

  // ── Shared card style ──────────────────────────────────────────────────────
  // Background, rim, glint and shadow come from the glass rules ({...G}); only layout here.
  const card: React.CSSProperties = {
    borderRadius: '22px',
    padding: wide ? '20px 22px' : '18px 18px',
  };

  const cardHead: React.CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: '14px',
  };

  const cardTitle: React.CSSProperties = {
    fontSize: wide ? '18px' : '17px',
    fontWeight: 700,
    letterSpacing: '-0.02em',
    color: C.textPrimary,
  };

  const pageH1: React.CSSProperties = {
    fontSize: wide ? '34px' : '26px', fontWeight: 700, letterSpacing: '-0.03em', lineHeight: 1.1, color: C.textPrimary, margin: 0,
  };

  const cardLink: React.CSSProperties = {
    fontSize: '12px',
    fontWeight: 600,
    color: C.orange,
    display: 'flex',
    alignItems: 'center',
    gap: '4px',
    cursor: 'pointer',
  };

  // ── Render ─────────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: FONT }}>
        <link rel="stylesheet" href="/fonts/fonts.css" />
        <GlassBackdrop />
        <div style={{ textAlign: 'center', position: 'relative', zIndex: 1 }}>
          <Logo size={48} />
          <div style={{ marginTop: '16px', fontSize: '14px', color: C.textMuted }}>Loading your portal...</div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100vh', position: 'relative' }}>
    <link rel="stylesheet" href="/fonts/fonts.css" />
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@2.47.0/tabler-icons.min.css" integrity="sha384-PwEnNZvp50/uDLtKrd1s2D4Xe/y+fCVtEigigjik/PgHlDXUF1uJ32m7guk/XWYV" crossOrigin="anonymous" />
    <GlassBackdrop />
    <div style={{ minHeight: '100vh', fontFamily: FONT, color: C.textPrimary, maxWidth: wide ? '1240px' : '480px', margin: '0 auto', position: 'relative', zIndex: 1, zoom: TEXT_SCALES[textSize] }}>

      {showGuide && <Guide lang={lang} onFinish={(skipped) => { setShowGuide(false); void apiFetch('/p360/guide', { method: 'POST', body: JSON.stringify({ skipped }) }).catch(() => undefined); }} />}

      {/* Offline banner */}
      {!isOnline && (
        <div style={{ background: C.navy, color: C.bgCard, fontSize: '12px', padding: '10px 16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Icon name="wifiOff" size={14} color="#fff" />
          {t.offlineBanner}
        </div>
      )}
      {syncPending && (
        <div style={{ background: C.orange, color: '#fff', fontSize: '12px', padding: '8px 16px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Icon name="sync" size={14} color="#fff" />
          {t.syncPending}
        </div>
      )}

      {/* Top bar */}
      {/* Floating liquid-glass header pill (platform page header). */}
      <div style={{ position: 'sticky', top: 0, zIndex: 100, padding: wide ? '12px 24px 0' : '8px 10px 0' }}>
      <header data-p360-bar="" style={{ minHeight: wide ? '66px' : '58px', padding: wide ? '8px 12px 8px 26px' : '7px 8px 7px 16px', display: 'flex', flexWrap: 'wrap', rowGap: '8px', alignItems: 'center', justifyContent: 'space-between', boxSizing: 'border-box' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <Logo size={wide ? 32 : 28} />
          <div>
            <div style={{ fontSize: wide ? '21px' : '18px', fontWeight: 700, color: C.textPrimary, letterSpacing: '-0.02em', lineHeight: 1.1 }}>Participant<span style={{ color: C.brand }}>360</span></div>
            <div style={{ fontSize: '11.5px', color: C.textMuted }}>{t.tagline}</div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          {/* Language toggle */}
          <button
            type="button"
            aria-label={lang === 'en' ? 'Language: English. Cambiar a español' : 'Idioma: español. Switch to English'}
            onClick={() => setLang(lang === 'en' ? 'es' : 'en')}
            data-p360-btn=""
            style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'rgba(255,255,255,.7)', border: '2px solid #CBD0DB', borderRadius: '999px', padding: wide ? '9px 16px' : '7px 12px', fontSize: wide ? '14px' : '12.5px', color: C.textPrimary, cursor: 'pointer', fontWeight: 600, fontFamily: FONT }}
          >
            <Icon name="globe" size={wide ? 15 : 13} color={C.brand} />
            {lang === 'en' ? 'EN' : 'ES'}
          </button>
          {/* Avatar */}
          <div style={{ width: wide ? '44px' : '38px', height: wide ? '44px' : '38px', borderRadius: '50%', background: BTN, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: wide ? '15px' : '13px', flexShrink: 0, boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)' }}>
            {participant?.full_name?.slice(0, 2).toUpperCase() || 'P1'}
          </div>
        </div>
      </header>
      </div>

      <div style={wide ? { display: 'flex', alignItems: 'flex-start' } : undefined}>
      {/* Website layout: the menu down the left side instead of the bottom tabs. */}
      {/* The Site360 glass sidebar (owner 2026-12-05): folds to an icon strip; look and fold only, no search or user card. */}
      {wide && (
        <div data-p360-rise="" style={{ position: 'sticky', top: '86px', flexShrink: 0, padding: '16px 0 16px 12px' }}>
          <SiteSidebar label={lang === 'es' ? 'Menú' : 'Menu'} search={false} glows={false} storeKey="p360-portal-sidebar-collapsed"
            text={lang === 'es'
              ? { fold: 'Plegar el menú', unfold: 'Desplegar el menú', foldSub: 'Plegar subpáginas', unfoldSub: 'Desplegar subpáginas' }
              : { fold: 'Fold menu', unfold: 'Unfold menu', foldSub: 'Fold sub-pages', unfoldSub: 'Unfold sub-pages' }}
            groups={[{ label: lang === 'es' ? 'Mi estudio' : 'My study', items: [
              { key: 'dashboard', icon: 'ti-home', label: t.dashboard },
              { key: 'activities', icon: 'ti-clipboard-list', label: t.activities },
              { key: 'diary', icon: 'ti-edit', label: t.diary },
              { key: 'messages', icon: 'ti-mail', label: t.messages },
              { key: 'settings', icon: 'ti-settings', label: t.settings },
            ] }]}
            active={tab}
            badge={(k) => (k === 'messages' ? messages.filter(m => m.unread).length : 0)}
            onSelect={(i) => setTab(i.key as Tab)} />
        </div>
      )}

      {/* Main content */}
      <div style={{ padding: wide ? '30px 24px 48px 28px' : '18px 16px', paddingBottom: wide ? '48px' : '100px', display: 'flex', flexDirection: 'column', gap: wide ? '16px' : '14px', flex: 1, minWidth: 0, maxWidth: wide && tab !== 'dashboard' ? '880px' : undefined }}>

        {/* ── DASHBOARD ──────────────────────────────────────── */}
        {tab === 'dashboard' && (
          <>
            {/* Welcome, with the study as a badge on the right. */}
            <div data-p360-rise="" style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: '16px', flexWrap: 'wrap', marginBottom: wide ? '6px' : 0 }}>
              <div style={{ minWidth: 0 }}>
                <Eyebrow>{tx('My study', 'Mi estudio')}</Eyebrow>
                <h1 style={{ fontSize: wide ? '40px' : '28px', fontWeight: 700, letterSpacing: '-0.03em', lineHeight: 1.1, color: C.textPrimary, margin: 0, textWrap: 'balance' }}>{t.welcome}{participant?.full_name ? `, ${participant.full_name.split(' ')[0]}!` : '!'}</h1>
                <p style={{ fontSize: wide ? '17px' : '15px', color: C.textSec, margin: '10px 0 0', lineHeight: 1.55 }}>{t.thankYou}</p>
              </div>
              {participant?.study && (
                <div {...G} style={{ borderRadius: '999px', padding: '8px 18px 8px 8px', display: 'flex', alignItems: 'center', gap: '10px', maxWidth: '100%', boxSizing: 'border-box' }}>
                  <div style={{ width: '36px', height: '36px', borderRadius: '50%', background: C.orangeLight, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <Icon name="users" size={17} color={C.orange} />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: C.textPrimary, lineHeight: 1.2 }}>{participant.study.study_id || 'Study'}</div>
                    {(participant.study.protocol || participant.study.sponsor) && <div style={{ fontSize: '12px', color: C.textMuted, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '260px' }}>{participant.study.protocol || participant.study.sponsor}</div>}
                  </div>
                </div>
              )}
            </div>

            {/* Stat cards: four in a row (desktop), two by two (phone), all the same height. */}
            <div style={{ display: 'grid', gridTemplateColumns: wide ? 'repeat(4, 1fr)' : '1fr 1fr', gap: wide ? '16px' : '10px' }}>
              {[
                { val: stats.upcoming, label: t.upcomingActivities, detail: upcomingActivities[0] ? `${tx('Next', 'Siguiente')}: ${getActivityLabel(upcomingActivities[0])}` : tx('Nothing scheduled', 'Nada programado'), color: C.orange, bg: C.orangeLight, icon: 'calendar' },
                { val: stats.completed, label: t.activitiesCompleted, detail: tx('Answers sent', 'Respuestas enviadas'), color: C.green, bg: C.greenLight, icon: 'check' },
                { val: stats.actionNeeded, label: t.actionNeeded, detail: stats.actionNeeded ? tx('Open now', 'Abierto ahora') : tx('Nothing to do now', 'Nada pendiente ahora'), color: C.orange, bg: C.orangeLight, icon: 'bell' },
                { val: stats.completed + stats.missed > 0 ? `${stats.participation}%` : '-', label: t.participation, detail: stats.completed + stats.missed > 0 ? tx('Of entries that have closed', 'De las entradas ya cerradas') : tx('No entries have closed yet', 'Aún no se ha cerrado ninguna entrada'), color: C.blue, bg: C.blueLight, icon: 'bar' },
              ].map((s, i) => (
                <div key={i} {...G} style={{ ...card, ...rise(i + 1), display: 'flex', flexDirection: 'column', padding: wide ? '18px 20px' : '14px' }}>
                  <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: s.bg, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name={s.icon} size={19} color={s.color} />
                  </div>
                  <div style={{ fontSize: wide ? '36px' : '30px', fontWeight: 760, color: C.textPrimary, lineHeight: 1, letterSpacing: '-0.03em', marginTop: '14px' }}><CountUp value={s.val} /></div>
                  <div style={{ fontSize: '14px', fontWeight: 650, color: C.textPrimary, marginTop: '8px' }}>{s.label}</div>
                  <div style={{ fontSize: '12.5px', color: C.textMuted, marginTop: '3px', lineHeight: 1.4 }}>{s.detail}</div>
                </div>
              ))}
            </div>

            {/* Row: upcoming activities beside progress, same height. */}
            <div style={{ display: 'grid', gridTemplateColumns: wide ? '3fr 2fr' : '1fr', gap: wide ? '16px' : '14px', alignItems: 'stretch' }}>
            <div {...G} style={{ ...card, display: 'flex', flexDirection: 'column' }}>
              <div style={cardHead}>
                <div style={cardTitle}>{t.myUpcomingActivities}</div>
                <button type="button" style={{ ...cardLink, background: 'none', border: 'none', padding: 0, fontFamily: FONT }} onClick={() => setTab('activities')}>{t.viewAll} <Icon name="arrowRight" size={12} color={C.orange} /></button>
              </div>
              {upcomingActivities.length === 0 ? (
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '10px', padding: '18px 0', minHeight: '110px' }}>
                  <div style={{ width: '44px', height: '44px', borderRadius: '50%', background: C.orangeLight, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="calendar" size={20} color={C.orange} /></div>
                  <div style={{ fontSize: '14px', color: C.textMuted }}>{t.noActivities}</div>
                </div>
              ) : upcomingActivities.map((a, i) => (
                <div key={i} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', padding: '12px 0', borderTop: i > 0 ? `1px solid ${C.border}` : 'none' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', minWidth: 0 }}>
                    <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: C.orangeLight, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                      <Icon name={a.activity_type === 'visit' ? 'map' : 'fileText'} size={18} color={C.orange} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: '14px', fontWeight: 650, color: C.textPrimary }}>{getActivityLabel(a)}</div>
                      <div style={{ fontSize: '12px', color: C.textMuted, marginTop: '2px' }}>{getActivitySub(a)} · <span style={{ color: isOpen(a) ? C.red : C.blue, fontWeight: 600 }}>{getDueLabel(a)}</span></div>
                    </div>
                  </div>
                  {isOpen(a) && (
                    <button type="button" data-p360-btn="" onClick={() => openDiary(a)} style={{ fontSize: '13px', fontWeight: 700, padding: '9px 18px', borderRadius: '999px', background: BTN, color: C.bgCard, border: 'none', cursor: 'pointer', whiteSpace: 'nowrap', fontFamily: FONT, boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)', flexShrink: 0 }}>
                      {t.startNow}
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div {...G} style={{ ...card, display: 'flex', flexDirection: 'column' }}>
              <div style={cardHead}>
                <div style={cardTitle}>{t.myProgress}</div>
              </div>
              {progressRows.length === 0 && (
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '10px', padding: '18px 0', minHeight: '110px', textAlign: 'center' }}>
                  <div style={{ width: '44px', height: '44px', borderRadius: '50%', background: C.blueLight, display: 'flex', alignItems: 'center', justifyContent: 'center' }}><Icon name="bar" size={20} color={C.blue} /></div>
                  <div style={{ fontSize: '14px', color: C.textMuted, maxWidth: '260px', lineHeight: 1.45 }}>{tx('Your progress shows here once your first entry has closed.', 'Su progreso aparecerá aquí cuando se cierre su primera entrada.')}</div>
                </div>
              )}
              {progressRows.map((p, i) => {
                const pct = Math.round((p.val / p.total) * 100);
                return (
                  <div key={i} style={{ marginBottom: i < progressRows.length - 1 ? '16px' : 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '13px', marginBottom: '7px' }}>
                      <span style={{ fontWeight: 600, color: C.textPrimary }}>{p.label}</span>
                      <span style={{ color: C.textMuted }}>{p.val} / {p.total || '-'}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <div style={{ flex: 1, height: '8px', background: C.border, borderRadius: '20px', overflow: 'hidden' }}>
                        <div style={{ height: '100%', width: `${pct}%`, background: C.orange, borderRadius: '20px', transition: 'width 0.6s ease' }} />
                      </div>
                      <span style={{ fontSize: '12px', fontWeight: 700, color: C.orange, width: '36px', textAlign: 'right' }}>{pct}%</span>
                    </div>
                  </div>
                );
              })}
            </div>
            </div>

            {/* Row: journey beside a column of quick links and help, same height. */}
            <div style={{ display: 'grid', gridTemplateColumns: wide ? '3fr 2fr' : '1fr', gap: wide ? '16px' : '14px', alignItems: 'stretch' }}>
            <div {...G} style={card}>
              <div style={cardHead}>
                <div style={cardTitle}>{t.myStudyJourney}</div>
                <span style={{ fontSize: '12px', fontWeight: 700, padding: '4px 12px', borderRadius: '20px', background: C.greenLight, color: C.green }}>{statusLabel(participant?.status) || t.enrolled}</span>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                {journeyStages.map((s, i) => (
                  <div key={i} style={{ display: 'flex', gap: '12px', paddingBottom: i < journeyStages.length - 1 ? '20px' : 0, position: 'relative' }}>
                    {i < journeyStages.length - 1 && (
                      <div style={{ position: 'absolute', left: '11px', top: '24px', bottom: 0, width: '2px', background: C.border }} />
                    )}
                    <div style={{ width: '24px', height: '24px', borderRadius: '50%', flexShrink: 0, zIndex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', background: s.done ? C.orange : C.bgCard, border: s.done ? 'none' : `2px solid ${s.current ? C.orange : C.border}` }}>
                      {s.done && <Icon name="check" size={12} color="#fff" />}
                      {s.current && <div style={{ width: '8px', height: '8px', borderRadius: '50%', background: C.orange }} />}
                    </div>
                    <div style={{ paddingTop: '2px' }}>
                      <div style={{ fontSize: '14px', fontWeight: 700, color: C.textPrimary }}>{s.label}</div>
                      <div style={{ fontSize: '12px', color: s.current ? C.orange : C.textMuted, marginTop: '2px', fontWeight: s.current ? 600 : 400 }}>{s.date}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: wide ? '16px' : '14px' }}>
              <div {...G} style={card}>
                <div style={cardHead}>
                  <div style={cardTitle}>{t.quickLinks}</div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                  {[
                    { label: t.myDiary, sub: t.enterResponses, icon: 'fileText', color: C.orange, bg: C.orangeLight, action: () => setTab('diary') },
                    { label: tx('My activities', 'Mis actividades'), sub: tx('Everything that is due', 'Todo lo pendiente'), icon: 'calendar', color: C.blue, bg: C.blueLight, action: () => setTab('activities') },
                  ].map((q, i) => (
                    <button key={i} type="button" data-p360-btn="" onClick={q.action}
                      style={{ display: 'flex', gap: '10px', alignItems: 'center', textAlign: 'left', padding: '10px', borderRadius: '14px', border: `1px solid ${C.border}`, background: 'rgba(255,255,255,.7)', cursor: 'pointer', fontFamily: FONT, minWidth: 0 }}>
                      <div style={{ width: '36px', height: '36px', borderRadius: '10px', background: q.bg, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                        <Icon name={q.icon} size={17} color={q.color} />
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '13px', fontWeight: 650, color: C.textPrimary }}>{q.label}</div>
                        <div style={{ fontSize: '11.5px', color: C.textMuted }}>{q.sub}</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div data-p360-navy="" data-p360-rise="" style={{ ...card, flex: 1, display: 'flex', alignItems: 'center' }}>
                <div style={{ display: 'flex', gap: '12px', alignItems: 'flex-start' }}>
                  <div style={{ width: '40px', height: '40px', borderRadius: '50%', background: 'rgba(241,89,15,.22)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    <Icon name="headphones" size={19} color={C.brand} />
                  </div>
                  <div>
                    <div style={{ fontSize: '16px', fontWeight: 700, color: C.bgCard }}>{t.needHelp}</div>
                    <div style={{ fontSize: '13.5px', color: 'rgba(255,255,255,.85)', marginTop: '3px', lineHeight: 1.5 }}>{tx('Contact your study team using the phone number or email they gave you.', 'Comuníquese con su equipo del estudio con el teléfono o correo que le dieron.')}</div>
                  </div>
                </div>
              </div>
            </div>
            </div>

            {/* Fix 18 / D14: an honest safety note instead of links that went nowhere. One slim strip, full width. */}
            <div role="note" {...G} style={{ ...card, padding: '14px 20px', background: 'linear-gradient(150deg, rgba(253,236,236,.92) 0%, rgba(253,236,236,.78) 60%, rgba(255,255,255,.80) 100%)', boxShadow: 'inset 0 0 0 1px rgba(180,35,44,.45), 0 18px 36px -24px rgba(31,43,77,.42)' }}>
              <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                <Icon name="fileWarn" size={18} color={C.red} />
                <div style={{ fontSize: '13.5px', color: C.textPrimary, lineHeight: 1.5 }}>
                  {tx('This portal is not watched all the time. If you feel unwell, call your study team. In an emergency, call your local emergency number.',
                    'Este portal no se revisa todo el tiempo. Si se siente mal, llame a su equipo del estudio. En una emergencia, llame al número de emergencias local.')}
                </div>
              </div>
            </div>
          </>
        )}

        {/* ── ACTIVITIES ─────────────────────────────────────── */}
        {tab === 'activities' && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <div data-p360-rise="" style={{ flex: 1 }}><Eyebrow>{tx('My study', 'Mi estudio')}</Eyebrow><h1 style={pageH1}>{t.activities}</h1></div>
              {/* Part 51: see recent answers and report a mistake. */}
              {completedActivities.length > 0 && (
                <a href="/participant360/entries" style={{ fontSize: '13px', fontWeight: 600, color: C.orange, textDecoration: 'none' }}>
                  {tx('My answers and corrections', 'Mis respuestas y correcciones')} ›
                </a>
              )}
            </div>
            {activities.length === 0 ? (
              <div {...G} style={{ ...card, textAlign: 'center', padding: '40px 20px', color: C.textMuted, fontSize: '13px' }}>{t.noActivities}</div>
            ) : activities.map((a, i) => (
              <div key={i} {...G} style={{ ...card, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px' }}>
                <div style={{ width: '44px', height: '44px', borderRadius: '12px', background: a.status === 'completed' ? C.greenLight : C.orangeLight, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <Icon name={a.activity_type === 'visit' ? 'map' : 'fileText'} size={20} color={a.status === 'completed' ? C.green : C.orange} />
                </div>
                <div style={{ flex: '1 1 140px', minWidth: 0 }}>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: C.textPrimary }}>{getActivityLabel(a)}</div>
                  <div style={{ fontSize: '11px', color: C.textMuted, marginTop: '2px' }}>{getActivitySub(a)}</div>
                </div>
                <div style={{ flexShrink: 0, marginLeft: 'auto' }}>
                  {a.status === 'completed' ? (
                    <span style={{ fontSize: '10px', fontWeight: 600, padding: '4px 10px', borderRadius: '20px', background: C.greenLight, color: C.green }}>{t.completedAt}</span>
                  ) : isOpen(a) ? (
                    <button type="button" data-p360-btn="" onClick={() => openDiary(a)} style={{ fontSize: '12.5px', fontWeight: 700, padding: '8px 16px', borderRadius: '999px', background: BTN, color: C.bgCard, border: 'none', cursor: 'pointer', whiteSpace: 'nowrap', fontFamily: FONT, boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)' }}>{t.startNow}</button>
                  ) : (
                    <span style={{ fontSize: '10px', fontWeight: 600, padding: '4px 10px', borderRadius: '20px', background: C.bgSoft, color: C.textSec, border: `1px solid ${C.border}` }}>{a.status === 'missing' || a.status === 'missed' ? (lang === 'en' ? 'Missed' : 'No completado') : a.status === 'cancelled' ? (lang === 'en' ? 'Cancelled' : 'Cancelado') : getDueLabel(a)}</span>
                  )}
                </div>
              </div>
            ))}
          </>
        )}

        {/* ── DIARY ──────────────────────────────────────────── */}
        {tab === 'diary' && (
          <>
            <div data-p360-rise=""><Eyebrow>{tx('My study', 'Mi estudio')}</Eyebrow><h1 style={pageH1}>{t.myDiary}</h1></div>
            <div {...G} style={{ ...card, textAlign: 'center', padding: '40px 20px' }}>
              <div style={{ width: '56px', height: '56px', borderRadius: '50%', background: C.orangeLight, display: 'flex', alignItems: 'center', justifyContent: 'center', margin: '0 auto 16px' }}>
                <Icon name="edit" size={24} color={C.orange} />
              </div>
              <div style={{ fontSize: '16px', fontWeight: 600, color: C.textPrimary, marginBottom: '8px' }}>{t.dailyDiary}</div>
              <div style={{ fontSize: '13px', color: C.textMuted, marginBottom: '20px' }}>{t.completeDailyHealth}</div>
              {nextOpenDiary ? (
                <button
                  data-p360-btn=""
                  onClick={() => openDiary(nextOpenDiary)}
                  style={{ background: BTN, color: C.bgCard, border: 'none', borderRadius: '999px', padding: '15px 28px', fontSize: '16px', fontWeight: 700, cursor: 'pointer', width: '100%', maxWidth: '360px', fontFamily: FONT, boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)' }}
                >
                  {t.startNow}
                </button>
              ) : (
                <div role="status" style={{ fontSize: '13px', color: C.textMuted }}>
                  {lang === 'en' ? 'Nothing is due right now. Your next diary will appear here when it opens.' : 'No tiene nada pendiente ahora. Su próximo diario aparecerá aquí cuando se abra.'}
                </div>
              )}
              {diaryNotice && <div role="status" style={{ marginTop: '10px', fontSize: '12px', color: C.green, background: C.greenLight, borderRadius: '12px', padding: '8px 12px' }}>{diaryNotice}</div>}
              {!isOnline && (
                <div style={{ marginTop: '10px', fontSize: '11px', color: C.textMuted, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px' }}>
                  <Icon name="wifiOff" size={12} color={C.textMuted} />
                  Entry will be saved offline with your timestamp
                </div>
              )}
            </div>
          </>
        )}

        {/* ── MESSAGES ───────────────────────────────────────── */}
        {tab === 'messages' && (
          <>
            <div data-p360-rise=""><Eyebrow>{tx('My study', 'Mi estudio')}</Eyebrow><h1 style={pageH1}>{t.messages}</h1></div>
            {messages.length === 0 ? (
              <div {...G} style={{ ...card, textAlign: 'center', padding: '40px 20px', color: C.textMuted, fontSize: '13px' }}>{t.noMessages}</div>
            ) : messages.map((m, i) => (
              <div key={i} {...G} style={{ ...card, display: 'flex', gap: '12px' }}>
                <div style={{ width: '40px', height: '40px', borderRadius: '50%', background: m.color + '22', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                  <Icon name="mail" size={18} color={m.color} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', marginBottom: '4px' }}>
                    <span style={{ fontSize: '13px', fontWeight: 600, color: C.textPrimary }}>
                      {m.from}
                      {m.unread && <span style={{ display: 'inline-block', width: '6px', height: '6px', borderRadius: '50%', background: C.orange, marginLeft: '6px', verticalAlign: 'middle' }} />}
                    </span>
                    <span style={{ fontSize: '10px', color: C.textMuted, whiteSpace: 'nowrap' }}>{m.time}</span>
                  </div>
                  <div style={{ fontSize: '12px', color: C.textMuted }}>{m.text}</div>
                </div>
              </div>
            ))}
          </>
        )}

        {/* ── SETTINGS ───────────────────────────────────────── */}
        {tab === 'settings' && (
          <>
            <div data-p360-rise=""><Eyebrow>{tx('My study', 'Mi estudio')}</Eyebrow><h1 style={pageH1}>{t.settings}</h1></div>

            {/* Profile */}
            <div {...G} style={card}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                <div style={{ width: '52px', height: '52px', borderRadius: '50%', background: C.orange, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '18px', flexShrink: 0 }}>
                  {participant?.full_name?.slice(0, 2).toUpperCase() || 'P'}
                </div>
                <div>
                  <div style={{ fontSize: '15px', fontWeight: 700, color: C.textPrimary }}>{participant?.full_name || 'Participant'}</div>
                  <div style={{ fontSize: '12px', color: C.textMuted }}>{participant?.participant_code || ''}</div>
                  <div style={{ fontSize: '11px', color: C.green, marginTop: '2px', fontWeight: 600 }}>{statusLabel(participant?.status)}</div>
                </div>
              </div>
            </div>

            {/* Language */}
            <div {...G} style={card}>
              <div style={{ fontSize: '13px', fontWeight: 600, color: C.textMuted, marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{t.language}</div>
              <div style={{ display: 'flex', gap: '8px' }}>
                {(['en', 'es'] as Lang[]).map(l => (
                  <button key={l} onClick={() => setLang(l)} style={{ flex: 1, minHeight: '44px', padding: '10px', borderRadius: '999px', fontFamily: FONT, border: `1px solid ${lang === l ? C.orange : C.borderStrong}`, background: lang === l ? C.orangeLight : C.bgCard, color: lang === l ? C.orange : C.textSec, fontWeight: lang === l ? 700 : 400, cursor: 'pointer', fontSize: '13px' }}>
                    {l === 'en' ? 'English' : 'Español'}
                  </button>
                ))}
              </div>
            </div>

            {/* Part 52: email reminders */}
            <div {...G} style={card}>
              <div style={{ fontSize: '13px', fontWeight: 600, color: C.textMuted, marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{tx('Reminders', 'Recordatorios')}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: '14px', fontWeight: 600, color: C.textPrimary }}>{tx('Email reminders', 'Recordatorios por correo')}</div>
                  <div style={{ fontSize: '12px', color: C.textMuted, marginTop: '2px' }}>
                    {!reminders?.study_on
                      ? tx('Your study team has not switched reminders on yet.', 'Su equipo del estudio todavía no ha activado los recordatorios.')
                      : reminders.reminders_off
                        ? tx('Off. You will not get reminder emails.', 'Desactivados. No recibirá correos de recordatorio.')
                        : tx('On. We email you when an entry is ready and before it closes.', 'Activados. Le enviamos un correo cuando una entrada está lista y antes de que se cierre.')}
                  </div>
                </div>
                {reminders?.study_on && (
                  <button type="button" role="switch" aria-checked={!reminders.reminders_off} aria-label={tx('Email reminders', 'Recordatorios por correo')} disabled={reminderBusy}
                    onClick={async () => {
                      setReminderBusy(true); setReminderErr('');
                      try {
                        await apiFetch('/p360/reminders', { method: 'PATCH', body: JSON.stringify({ off: !reminders.reminders_off }) });
                        setReminders({ ...reminders, reminders_off: !reminders.reminders_off });
                      } catch { setReminderErr(tx('Your choice could not be saved. Please try again.', 'No se pudo guardar su elección. Por favor intente de nuevo.')); }
                      setReminderBusy(false);
                    }}
                    style={{ width: '52px', height: '30px', borderRadius: '999px', border: 'none', background: reminders.reminders_off ? C.border : C.green, position: 'relative', cursor: reminderBusy ? 'wait' : 'pointer', flexShrink: 0 }}>
                    <span style={{ position: 'absolute', top: '3px', left: reminders.reminders_off ? '3px' : '25px', width: '24px', height: '24px', borderRadius: '50%', background: '#fff', transition: 'left .15s' }} />
                  </button>
                )}
              </div>
              {reminderErr && <div role="alert" style={{ fontSize: '12px', color: C.red, marginTop: '8px' }}>{reminderErr}</div>}
            </div>

            {/* Text size */}
            <div {...G} style={card}>
              <div style={{ fontSize: '13px', fontWeight: 600, color: C.textMuted, marginBottom: '10px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>{t.accessibility}</div>
              <div style={{ fontSize: '13px', fontWeight: 500, color: C.textPrimary, marginBottom: '8px' }}>{t.textSize}</div>
              <div role="group" aria-label={t.textSize} style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '6px' }}>
                {(lang === 'es' ? ['Pequeño', 'Mediano', 'Grande', 'Muy grande'] : ['Small', 'Medium', 'Large', 'Extra large']).map((s, i) => (
                  <button key={s} type="button" aria-pressed={i === textSize} onClick={() => setTextSize(i)} style={{ flex: 1, minHeight: '44px', padding: '8px 4px', borderRadius: '999px', fontFamily: FONT, border: `1px solid ${i === textSize ? C.orange : C.borderStrong}`, background: i === textSize ? C.orangeLight : C.bgCard, color: i === textSize ? C.orange : C.textSec, fontWeight: i === textSize ? 700 : 500, cursor: 'pointer', fontSize: ['12px', '13px', '14px', '15px'][i] }}>
                    {s}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => setShowGuide(true)} style={{ marginTop: '12px', width: '100%', minHeight: '44px', padding: '9px 12px', borderRadius: '999px', fontFamily: FONT, border: `1px solid ${C.borderStrong}`, background: C.bgCard, color: C.textPrimary, fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
                {tx('How this works (guide)', 'Cómo funciona (guía)')}
              </button>
            </div>

            {/* Sign out */}
            <button
              onClick={async () => { await supabase.auth.signOut(); window.location.href = '/participant360/login'; }}
              data-p360-btn="" style={{ width: '100%', padding: '14px', borderRadius: '999px', fontFamily: FONT, border: `2px solid ${C.borderStrong}`, background: 'rgba(255,255,255,.7)', color: C.red, fontSize: '14px', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px' }}
            >
              <Icon name="logOut" size={16} color={C.red} />
              {t.signOut}
            </button>
          </>
        )}

      </div>
      </div>

      {/* ── Bottom tab navigation (phone layout) ──────────────── */}
      {/* Kept at normal size inside the zoomed page (icons and short labels; the phone's own zoom still enlarges it). */}
      {!wide && <div style={{ zoom: 1 / TEXT_SCALES[textSize], position: 'fixed', bottom: 0, left: 0, right: 0, margin: '0 auto', width: '100%', maxWidth: `${480 * TEXT_SCALES[textSize]}px`, padding: '0 10px calc(8px + env(safe-area-inset-bottom))', boxSizing: 'border-box', zIndex: 200 }}>
        <nav data-p360-bar="" aria-label={t.dashboard === 'Panel' ? 'Menú' : 'Menu'} style={{ display: 'flex', borderRadius: '26px', padding: '0 4px' }}>
        {([
          { id: 'dashboard', icon: 'home', label: t.dashboard },
          { id: 'activities', icon: 'clipboard', label: t.activities },
          { id: 'diary', icon: 'edit', label: t.diary },
          { id: 'messages', icon: 'mail', label: t.messages },
          { id: 'settings', icon: 'settings', label: t.settings },
        ] as { id: Tab; icon: string; label: string }[]).map(item => (
          <button
            key={item.id}
            type="button"
            aria-current={tab === item.id ? 'page' : undefined}
            onClick={() => setTab(item.id)}
            style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: '10px 4px 10px', border: 'none', background: 'transparent', cursor: 'pointer', color: tab === item.id ? C.orange : C.textMuted, gap: '3px', minHeight: '56px', position: 'relative' }}
          >
            {item.id === 'messages' && messages.some(m => m.unread) && (
              <div style={{ position: 'absolute', top: '8px', right: 'calc(50% - 14px)', width: '7px', height: '7px', borderRadius: '50%', background: C.orange }} />
            )}
            <Icon name={item.icon} size={20} color={tab === item.id ? C.brand : C.textMuted} />
            <span style={{ fontSize: '10px', fontWeight: tab === item.id ? 700 : 400, maxWidth: '100%', overflowWrap: 'break-word', textAlign: 'center' }}>{item.label}</span>
          </button>
        ))}
        </nav>
      </div>}

    </div>
    </div>
  );
}