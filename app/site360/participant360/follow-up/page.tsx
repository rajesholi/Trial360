'use client';
// Site360 > Participant360 > Follow-up (Part 48, docs/part48-plan.md). Missed diary entries waiting for a follow-up
// (reason + how the participant was contacted), the "3 missed in a row" flag an Investigator or PI clears with a
// review, the "no sync in 8 days" flag, and each participant's timeline. Reads and writes go through /api/v1/p360.
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '../../../../lib/supabase';
import { apiFetch, ApiClientError } from '../../../../lib/api/client';
import { SITE360_NO_STUDY_ACCESS, pickSite360Study, site360BackHref } from '../../../../lib/site360Study';
import { Badge, Button, C, FONT, Field, Modal, NextStep, Notice, P360Layout, card, inputStyle } from '../_ui';
import Questionnaire from '../../../participant360/_kit/Questionnaire';
import type { Answer } from '../../../../lib/p360/questionnaire';

type Study = { id: string; study_id: string; protocol: string | null };
type Overview = {
  participant_id: string; participant_code: string; full_name: string | null; status: string | null; account_status: string | null;
  last_sync: string | null; closed: number; completed: number; completed_offline: number; missed: number; open_followups: number;
  streak: number; pi_flag: boolean; no_sync_flag: boolean; next_window_start: string | null;
  risk_score: number; risk_level: 'none' | 'watch' | 'at_risk'; risk_reasons: { code: string; points: number; text: string }[];
};
const RISK_RANK = { at_risk: 2, watch: 1, none: 0 } as const;
type AiSetting = { on: boolean; can_edit: boolean; terms_confirmed_at?: string | null; updated_at?: string; updated_by?: string | null };
type BriefLine = { kind: 'summary' | 'change' | 'missed' | 'alert' | 'ask'; text: string; sources: string[] };
type Brief = { id: string; model: string; prompt_version: string; lines: BriefLine[]; refs: Record<string, { kind: 'window' | 'alert'; id: string; window_start?: string; created_at?: string }>;
  dropped_lines: number; requested_by_email: string | null; created_at: string };
const BRIEF_KIND: Record<BriefLine['kind'], string> = { summary: 'Overall', change: 'Change', missed: 'Missed', alert: 'Alert', ask: 'To ask' };
type QueueRow = { activity_id: string; participant_id: string; participant_code: string; questionnaire: string; window_start: string; window_end: string; missing_at: string | null };
type RemSettings = { on: boolean; on_since: string | null; before_close_hours: number; quiet_start: string; quiet_end: string; daily_limit: number;
  approval_ref: string | null; approval_date: string | null; can_edit: boolean };
type RemStatus = { participant_id: string; last_sent_at: string | null; failing: boolean; switched_off: boolean };
type WinReminder = { activity_id: string; kind: 'ready' | 'closing'; status: string; reason: string | null; scheduled_for: string; sent_at: string | null };
type Data = { can_follow_up: boolean; can_review: boolean; studies: Study[]; participants: Overview[]; queue: QueueRow[] };
type Suggestion = { id: string; participant_id: string; participant_code: string; activity_id: string; description: string; deviation_date: string; created_at: string };
type Correction = {
  id: string; participant_id: string; participant_code: string; response_id: string; questionnaire: string; window_start: string | null;
  received_at: string; changes: Record<string, unknown>; before: Record<string, unknown> | null; reason: string; actor_type: string;
  raised_by_email: string | null; source_note: string | null; noticed_on: string; late: boolean; late_reason: string | null; review_state: string;
  created_at: string; decided_by_email: string | null; decided_at: string | null; decision_reason: string | null; raised_by_me: boolean; items: Item[] | null;
};
type EntryTarget = { activity_id: string; participant_code: string; window_start: string; window_end: string; questionnaire: string };
type Item = { link_id: string; text: string | null; options: unknown; type?: string };
type Win = {
  id: string; questionnaire: string; version: string | null; window_start: string; window_end: string; status: string;
  missing_at: string | null; cancelled_at: string | null; cancel_reason: string | null;
  response: { id?: string; received_at: string; offline: boolean; answers: Record<string, unknown>; answers_in_force?: Record<string, unknown>;
    corrections?: { id: string; state: string; changes: Record<string, unknown>; reason: string; actor_type: string; by: string | null; created_at: string;
      decided_by: string | null; decided_at: string | null; decision_reason: string | null }[];
    entry_source?: string; answered_at?: string;
    entered_by?: string | null; site_source?: string | null; site_note?: string | null } | null;
  deviation?: { id: string; status: string; review_reason: string | null; reviewed_at: string | null; by: string | null } | null;
  followup: { reason: string; contact_method: string; note: string | null; created_at: string; by: string | null } | null;
  items: Item[] | null;
};
type Timeline = {
  participant: { id: string; participant_code: string; full_name: string | null; status: string | null; enrolled_at: string | null };
  streak: number; correction_days?: number; windows: Win[]; reviews: { note: string; created_at: string; by: string | null }[];
};

const REASONS = [
  { id: 'forgot', label: 'Forgot' }, { id: 'technical', label: 'Technical problem' }, { id: 'unwell', label: 'Felt unwell' },
  { id: 'withdrew', label: 'Withdrew or wants to stop' }, { id: 'other', label: 'Other' },
];
const METHODS = [
  { id: 'phone', label: 'Phone call' }, { id: 'email', label: 'Email' }, { id: 'text', label: 'Text message' },
  { id: 'visit', label: 'At a study visit' }, { id: 'unreachable', label: 'Could not reach them' },
];
const SOURCES = [
  { id: 'paper', label: 'Paper diary' }, { id: 'phone', label: 'Phone interview' }, { id: 'visit', label: 'At a study visit' },
  { id: 'no_device', label: 'Participant has no working device' }, { id: 'other', label: 'Other' },
];
/** A Date as the value of an <input type="datetime-local"> in the browser's time zone. */
const localInput = (d: Date) => { const z = new Date(d.getTime() - d.getTimezoneOffset() * 60000); return z.toISOString().slice(0, 16); };
const labelOf = (list: { id: string; label: string }[], id: string) => list.find((x) => x.id === id)?.label ?? id;
const errText = (e: unknown) => (e instanceof ApiClientError ? e.message : 'Something went wrong. Please try again.');
const dt = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
const day = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) : '-');

/** Whole business days (Mon to Fri) from `iso` to now. */
function businessDaysSince(iso: string): number {
  const d = new Date(iso); const now = new Date(); let n = 0;
  d.setHours(0, 0, 0, 0);
  const end = new Date(now); end.setHours(0, 0, 0, 0);
  while (d < end) { d.setDate(d.getDate() + 1); const w = d.getDay(); if (w !== 0 && w !== 6) n++; }
  return n;
}

const statusLabel = (s: string | null) => {
  const k = (s ?? '').trim().toLowerCase().replace(/[\s_-]+/g, '_');
  return ({ enrolled: 'Enrolled', active: 'Active', randomized: 'Randomized', follow_up: 'Follow-up', completed: 'Completed',
    withdrawn: 'Withdrawn', screen_failed: 'Screen failed', lost_to_follow_up: 'Lost to follow-up', screening: 'Screening' } as Record<string, string>)[k] ?? (s || '-');
};

function windowState(w: Win): { label: string; color: string; bg: string } {
  const now = Date.now();
  if (w.status === 'completed' && w.response?.entry_source === 'site') return { label: 'Entered by site', color: C.blue, bg: C.blueLight };
  if (w.status === 'completed') return w.response?.offline ? { label: 'Done offline', color: C.green, bg: C.greenLight } : { label: 'Done', color: C.green, bg: C.greenLight };
  if (w.status === 'missing') return { label: 'Missed', color: C.red, bg: C.redLight };
  if (w.status === 'cancelled') return { label: 'Cancelled', color: C.inkFaint, bg: C.bgSoft };
  if (new Date(w.window_start).getTime() <= now && new Date(w.window_end).getTime() > now) return { label: 'Open now', color: C.blue, bg: C.blueLight };
  if (new Date(w.window_end).getTime() <= now) return { label: 'Closing', color: C.amber, bg: C.amberLight };
  return { label: 'Upcoming', color: C.inkFaint, bg: C.bgSoft };
}

/** An answer as a person reads it: the option's display text when the item has coded options. */
function answerText(item: Item, value: unknown): string {
  if (value === null || value === undefined || value === '') return '-';
  // Options are stored as { code, en, es } (Part 46).
  const opts = Array.isArray(item.options) ? (item.options as { code?: unknown; en?: string | null }[]) : [];
  const show = (v: unknown) => {
    const o = opts.find((x) => x && x.code === v);
    return o ? (o.en ?? String(v)) : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v);
  };
  return Array.isArray(value) ? value.map(show).join(', ') : show(value);
}

export default function FollowUpPage() {
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState('');
  const [studyId, setStudyId] = useState('');
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [followRow, setFollowRow] = useState<QueueRow | null>(null);
  const [reason, setReason] = useState('');
  const [method, setMethod] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [modalErr, setModalErr] = useState('');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [timeline, setTimeline] = useState<Timeline | null>(null);
  const [timelineErr, setTimelineErr] = useState('');
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewNote, setReviewNote] = useState('');
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [decide, setDecide] = useState<{ s: Suggestion; decision: 'confirm' | 'dismiss' } | null>(null);
  const [decideReason, setDecideReason] = useState('');
  const [entry, setEntry] = useState<EntryTarget | null>(null);
  const [entryQ, setEntryQ] = useState<unknown>(null);
  const [entryWhen, setEntryWhen] = useState('');
  const [entrySource, setEntrySource] = useState('');
  const [entryNote, setEntryNote] = useState('');
  const [corrections, setCorrections] = useState<Correction[]>([]);
  const [remSettings, setRemSettings] = useState<RemSettings | null>(null);
  const [remStatus, setRemStatus] = useState<Record<string, RemStatus>>({});
  const [winRems, setWinRems] = useState<WinReminder[]>([]);
  const [remEdit, setRemEdit] = useState<{ on: boolean; before: string; qs: string; qe: string; limit: string; ref: string; date: string } | null>(null);
  const [canDecide, setCanDecide] = useState(false);
  const [corrDecide, setCorrDecide] = useState<{ c: Correction; decision: 'approve' | 'reject' } | null>(null);
  const [corrReason, setCorrReason] = useState('');
  const [corrFor, setCorrFor] = useState<{ w: Win; late: boolean } | null>(null);
  const [cf, setCf] = useState({ link_id: '', value: '', reason: '', source: '', noticed: '', late: '' });
  const [ai, setAi] = useState<AiSetting | null>(null);
  const [aiEdit, setAiEdit] = useState<{ on: boolean; terms: boolean; reason: string } | null>(null);
  const [briefs, setBriefs] = useState<Brief[]>([]);
  const [briefBusy, setBriefBusy] = useState(false);
  const [briefErr, setBriefErr] = useState('');
  const [catScores, setCatScores] = useState<Record<string, { t_score: number; se: number; items_asked: string[] }>>({});

  const load = useCallback(async (study?: string) => {
    try {
      const first = await apiFetch<Data>(study ? `/p360/followups?study=${study}` : '/p360/followups');
      let chosen = study ?? '';
      if (!chosen) {
        const pick = pickSite360Study(first.studies);
        if (pick.denied) { setData(first); setLoadError(SITE360_NO_STUDY_ACCESS); return; }
        chosen = pick.study?.id ?? '';
      }
      const d = chosen && !study ? await apiFetch<Data>(`/p360/followups?study=${chosen}`) : first;
      const sug = chosen ? await apiFetch<{ deviations: Suggestion[] }>(`/p360/followups/deviations?study=${chosen}`) : { deviations: [] };
      const cor = chosen ? await apiFetch<{ corrections: Correction[]; can_decide: boolean }>(`/p360/corrections?study=${chosen}`) : { corrections: [], can_decide: false };
      const rem = chosen ? await apiFetch<{ settings: RemSettings; status: RemStatus[] }>(`/p360/reminders?study=${chosen}`) : null;
      setAi(await apiFetch<AiSetting>('/p360/ai-settings').catch(() => null));
      setRemSettings(rem?.settings ?? null); setRemStatus(Object.fromEntries((rem?.status ?? []).map((r) => [r.participant_id, r])));
      setData(d); setSuggestions(sug.deviations); setCorrections(cor.corrections); setCanDecide(cor.can_decide); setStudyId(chosen); setLoadError('');
    } catch (e) { setLoadError(errText(e)); }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { window.location.href = '/site360/login'; return; }
      await load();
      // Part 65a: the participant page opens Diary follow-up on one participant (?participant=<uuid>).
      const want = new URLSearchParams(window.location.search).get('participant');
      if (want && /^[0-9a-f-]{36}$/i.test(want)) await openDetail(want);
    });
  }, [load]);

  const openDetail = async (id: string) => {
    setDetailId(id); setTimeline(null); setTimelineErr(''); setWinRems([]); setBriefs([]); setBriefErr('');
    void apiFetch<{ briefs: Brief[] }>(`/p360/briefs?participant=${id}`).then((b) => setBriefs(b.briefs)).catch(() => setBriefs([]));
    setCatScores({});
    void apiFetch<{ scores: { response_id: string; t_score: number; se: number; items_asked: string[] }[] }>(`/p360/cat-scores?participant=${id}`)
      .then((r) => setCatScores(Object.fromEntries(r.scores.map((x) => [x.response_id, x])))).catch(() => setCatScores({}));
    try {
      const [tl, rm] = await Promise.all([apiFetch<Timeline>(`/p360/followups/participants/${id}`),
        apiFetch<{ reminders: WinReminder[] }>(`/p360/reminders?participant=${id}`).catch(() => ({ reminders: [] as WinReminder[] }))]);
      setTimeline(tl); setWinRems(rm.reminders);
    } catch (e) { setTimelineErr(errText(e)); }
  };

  const noteNeeded = reason === 'other' || method === 'unreachable';
  const followValid = !!reason && !!method && (!noteNeeded || note.trim().length >= 3);

  const saveFollowUp = async () => {
    if (!followRow || !followValid) return;
    setBusy(true); setModalErr('');
    try {
      await apiFetch('/p360/followups', { method: 'POST', body: JSON.stringify({ activity_id: followRow.activity_id, reason, contact_method: method, note: note.trim() || undefined }) });
      const done = `Follow-up recorded for ${followRow.participant_code}.`;
      setFollowRow(null);
      await load(studyId);
      if (detailId) await openDetail(detailId);
      setNotice({ tone: 'success', text: done });
    } catch (e) { setModalErr(errText(e)); }
    setBusy(false);
  };

  const saveReview = async () => {
    if (!detailId || reviewNote.trim().length < 3) return;
    setBusy(true); setModalErr('');
    try {
      await apiFetch(`/p360/followups/participants/${detailId}`, { method: 'POST', body: JSON.stringify({ note: reviewNote.trim() }) });
      setReviewOpen(false); setReviewNote('');
      await load(studyId);
      await openDetail(detailId);
      setNotice({ tone: 'success', text: 'PI review recorded. The flag is cleared until the next missed entry.' });
    } catch (e) { setModalErr(errText(e)); }
    setBusy(false);
  };

  const startEntry = async (t: EntryTarget) => {
    setEntry(t); setEntryQ(null); setEntrySource(''); setEntryNote(''); setModalErr('');
    const end = new Date(Math.min(new Date(t.window_end).getTime(), Date.now()));
    setEntryWhen(localInput(new Date(Math.max(new Date(t.window_start).getTime(), end.getTime() - 60000))));
    try { const r = await apiFetch<{ questionnaire: unknown }>(`/p360/followups/site-entry?activity=${t.activity_id}`); setEntryQ(r.questionnaire); }
    catch (e) { setModalErr(errText(e)); }
  };
  const entryWhenProblem = (() => {
    if (!entry) return '';
    const t = entryWhen ? new Date(entryWhen).getTime() : NaN;
    if (Number.isNaN(t)) return 'Enter the date and time the participant answered.';
    if (t < new Date(entry.window_start).getTime() - 60000 || t > Math.min(new Date(entry.window_end).getTime(), Date.now())) return 'This must be inside the window, and not in the future.';
    return '';
  })();
  const entryReady = !!entrySource && !entryWhenProblem && (entrySource !== 'other' || entryNote.trim().length >= 3);
  const saveEntry = async (answers: Record<string, Answer>) => {
    if (!entry) return;
    if (!entryReady) { setModalErr('Choose how the participant answered and when, above the questions.'); return; }
    setBusy(true); setModalErr('');
    try {
      // The input has minutes only; keep the instant inside the window if it was rounded down past the opening time.
      const at = Math.max(new Date(entryWhen).getTime(), new Date(entry.window_start).getTime());
      await apiFetch('/p360/followups/site-entry', { method: 'POST', body: JSON.stringify({ activity_id: entry.activity_id, answers,
        answered_at: new Date(at).toISOString(), source: entrySource, note: entryNote.trim() || undefined }) });
      const done = `Answers entered for ${entry.participant_code}.`;
      setEntry(null);
      await load(studyId);
      if (detailId) await openDetail(detailId);
      setNotice({ tone: 'success', text: done });
    } catch (e) { setModalErr(errText(e)); }
    setBusy(false);
  };
  const saveDecision = async () => {
    if (!decide) return;
    if (decide.decision === 'dismiss' && decideReason.trim().length < 3) return;
    setBusy(true); setModalErr('');
    try {
      await apiFetch('/p360/followups/deviations', { method: 'POST', body: JSON.stringify({ deviation_id: decide.s.id, decision: decide.decision, reason: decideReason.trim() || undefined }) });
      const done = decide.decision === 'confirm' ? `Deviation confirmed for ${decide.s.participant_code}. It now counts in Site360.` : `Suggestion dismissed for ${decide.s.participant_code}.`;
      setDecide(null);
      await load(studyId);
      setNotice({ tone: 'success', text: done });
    } catch (e) { setModalErr(errText(e)); }
    setBusy(false);
  };

  const remProblem = (() => {
    if (!remEdit) return '';
    const b = Number(remEdit.before), l = Number(remEdit.limit);
    if (!Number.isInteger(b) || b < 0 || b > 24) return 'The closing reminder must be 0 to 24 hours before the window closes.';
    if (!Number.isInteger(l) || l < 1 || l > 10) return 'The daily limit must be 1 to 10.';
    if (!/^\d{2}:\d{2}$/.test(remEdit.qs) || !/^\d{2}:\d{2}$/.test(remEdit.qe)) return 'Enter quiet hours as HH:MM.';
    if (remEdit.on && (remEdit.ref.trim().length < 3 || !remEdit.date)) return 'Add the ethics or IRB approval reference and date to switch reminders on.';
    return '';
  })();
  const makeBrief = async () => {
    if (!detailId) return;
    setBriefBusy(true); setBriefErr('');
    try {
      const r = await apiFetch<{ brief: Brief }>('/p360/briefs', { method: 'POST', body: JSON.stringify({ participant_id: detailId }) });
      setBriefs((b) => [r.brief, ...b]);
    } catch (e) { setBriefErr(errText(e)); }
    setBriefBusy(false);
  };
  const showSource = (ref: Brief['refs'][string]) => {
    const el = ref.kind === 'window' ? document.querySelector<HTMLElement>(`[data-testid="window-${ref.id}"]`) : null;
    if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.focus(); }
  };
  const aiValid = !!aiEdit && aiEdit.reason.trim().length >= 3 && (!aiEdit.on || aiEdit.terms);
  const saveAi = async () => {
    if (!aiEdit || !aiValid) return;
    setBusy(true); setModalErr('');
    try {
      const r = await apiFetch<AiSetting>('/p360/ai-settings', { method: 'PUT', body: JSON.stringify({ on: aiEdit.on, terms_confirmed: aiEdit.terms, reason: aiEdit.reason.trim() }) });
      setAi(r); setAiEdit(null);
      setNotice({ tone: 'success', text: `AI pre-visit briefs switched ${r.on ? 'on' : 'off'}.` });
    } catch (e) { setModalErr(errText(e)); }
    setBusy(false);
  };

  const startRemEdit = () => {
    if (!remSettings) return;
    setRemEdit({ on: remSettings.on, before: String(remSettings.before_close_hours), qs: remSettings.quiet_start, qe: remSettings.quiet_end,
      limit: String(remSettings.daily_limit), ref: remSettings.approval_ref ?? '', date: remSettings.approval_date ?? '' });
    setModalErr('');
  };
  const saveRemSettings = async () => {
    if (!remEdit || remProblem) return;
    setBusy(true); setModalErr('');
    try {
      await apiFetch('/p360/reminders', { method: 'PUT', body: JSON.stringify({ study_id: studyId, on: remEdit.on, before_close_hours: Number(remEdit.before),
        quiet_start: remEdit.qs, quiet_end: remEdit.qe, daily_limit: Number(remEdit.limit), approval_ref: remEdit.ref.trim() || undefined, approval_date: remEdit.date || undefined }) });
      const done = remEdit.on ? 'Reminder settings saved. Reminders are on for this study.' : 'Reminder settings saved. Reminders are off for this study.';
      setRemEdit(null);
      await load(studyId);
      setNotice({ tone: 'success', text: done });
    } catch (e) { setModalErr(errText(e)); }
    setBusy(false);
  };

  const todayIso = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const startCorrection = (w: Win, correctionDays: number) => {
    const late = !!w.response && Date.now() > new Date(w.response.received_at).getTime() + correctionDays * 86_400_000;
    setCorrFor({ w, late }); setCf({ link_id: '', value: '', reason: '', source: '', noticed: todayIso(), late: '' }); setModalErr('');
  };
  const corrItem = corrFor?.w.items?.find((i) => i.link_id === cf.link_id);
  const corrValue = (): { ok: boolean; v?: unknown } => {
    if (!corrItem || cf.value === '') return { ok: false };
    if (corrItem.type === 'integer' || corrItem.type === 'decimal') { const n = Number(cf.value); return Number.isFinite(n) ? { ok: true, v: n } : { ok: false }; }
    if (corrItem.type === 'boolean') return { ok: true, v: cf.value === 'true' };
    return { ok: true, v: cf.value };
  };
  const corrValid = corrValue().ok && cf.reason.trim().length >= 3 && cf.source.trim().length >= 10 && !!cf.noticed && (!corrFor?.late || cf.late.trim().length >= 3);
  const saveCorrection = async () => {
    if (!corrFor?.w.response?.id || !corrValid) return;
    setBusy(true); setModalErr('');
    try {
      await apiFetch('/p360/corrections', { method: 'POST', body: JSON.stringify({ response_id: corrFor.w.response.id, changes: { [cf.link_id]: corrValue().v },
        reason: cf.reason.trim(), noticed_on: cf.noticed, source_note: cf.source.trim(), late_reason: cf.late.trim() || undefined }) });
      setCorrFor(null);
      await load(studyId);
      if (detailId) await openDetail(detailId);
      setNotice({ tone: 'success', text: 'Correction requested. An Investigator or PI who did not raise it decides.' });
    } catch (e) { setModalErr(errText(e)); }
    setBusy(false);
  };
  const saveCorrDecision = async () => {
    if (!corrDecide) return;
    if (corrDecide.decision === 'reject' && corrReason.trim().length < 3) return;
    setBusy(true); setModalErr('');
    try {
      await apiFetch('/p360/corrections', { method: 'PUT', body: JSON.stringify({ correction_id: corrDecide.c.id, decision: corrDecide.decision, reason: corrReason.trim() || undefined }) });
      const done = corrDecide.decision === 'approve' ? `Correction approved for ${corrDecide.c.participant_code}. The original answer is kept next to it.` : `Correction rejected for ${corrDecide.c.participant_code}.`;
      setCorrDecide(null);
      await load(studyId);
      if (detailId) await openDetail(detailId);
      setNotice({ tone: 'success', text: done });
    } catch (e) { setModalErr(errText(e)); }
    setBusy(false);
  };

  const startFollowUp = (q: QueueRow) => { setFollowRow(q); setReason(''); setMethod(''); setNote(''); setModalErr(''); };

  const shell = (children: React.ReactNode) => (
    <div style={{ minHeight: '100vh', background: C.bg, fontFamily: FONT, color: C.ink }}>
      <link rel="stylesheet" href="/fonts/fonts.css" />
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@2.47.0/tabler-icons.min.css" integrity="sha384-PwEnNZvp50/uDLtKrd1s2D4Xe/y+fCVtEigigjik/PgHlDXUF1uJ32m7guk/XWYV" crossOrigin="anonymous" />
      <header style={{ height: '50px', borderBottom: '1px solid #E9EBF1', background: 'linear-gradient(90deg,#FFF7F1 0%,#FFFFFF 40%)', display: 'flex', alignItems: 'center', gap: '10px', padding: '0 20px', position: 'sticky', top: 0, zIndex: 10 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/home/logo-mark.png" alt="" width={28} height={28} />
        <span style={{ fontSize: '18px', fontWeight: 760, letterSpacing: '-0.02em' }}>Site<span style={{ color: C.brand }}>360</span></span>
        <span style={{ fontSize: '11.5px', color: C.inkFaint }}>Participant360 · Follow-up</span>
        <span style={{ flex: 1 }} />
        <a href={site360BackHref(studyId)} style={{ fontSize: '12px', padding: '6px 13px', borderRadius: '999px', border: '1px solid #DDE0E8', background: C.bgCard, color: C.ink, fontWeight: 600, textDecoration: 'none' }}>
          <i aria-hidden="true" className="ti ti-arrow-left" style={{ fontSize: '13px', marginRight: '4px' }} />{studyId ? 'Back to study' : 'Back to Site360'}
        </a>
      </header>
      <P360Layout active="follow-up" maxWidth="1180px">
        {children}
      </P360Layout>
      {renderFollowUpModal()}
      {renderDetail()}
      {renderEntryModal()}
      {renderDecisionModal()}
      {renderCorrectionModal()}
      {renderCorrDecisionModal()}
      {renderReminderModal()}
      {renderAiModal()}
    </div>
  );

  function renderFollowUpModal() {
    if (!followRow) return null;
    return (
      <Modal title="Record follow-up" onClose={() => setFollowRow(null)} footer={<>
        <Button onClick={() => setFollowRow(null)}>Cancel</Button>
        <Button kind="primary" disabled={!followValid || busy} onClick={() => void saveFollowUp()}>{busy ? 'Saving...' : 'Save follow-up'}</Button>
      </>}>
        <p style={{ fontSize: '14px', color: C.inkSoft, margin: '0 0 14px', lineHeight: 1.5 }}>
          <strong style={{ color: C.ink }}>{followRow.participant_code}</strong> missed <strong style={{ color: C.ink }}>{followRow.questionnaire}</strong>, open {dt(followRow.window_start)} to {dt(followRow.window_end)}.
        </p>
        <Field label="Why was it missed?">
          <select aria-label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} style={inputStyle}>
            <option value="">Choose a reason</option>
            {REASONS.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
          </select>
        </Field>
        <Field label="How did you contact them?">
          <select aria-label="Contact method" value={method} onChange={(e) => setMethod(e.target.value)} style={inputStyle}>
            <option value="">Choose how</option>
            {METHODS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </Field>
        <Field label={noteNeeded ? 'Note (required)' : 'Note (optional)'} hint={`${note.length}/2000`}
          error={noteNeeded && note.length > 0 && note.trim().length < 3 ? 'Add at least 3 characters.' : undefined}>
          <textarea aria-label="Note" value={note} maxLength={2000} rows={3} onChange={(e) => setNote(e.target.value)} style={{ ...inputStyle, resize: 'vertical' }}
            placeholder={method === 'unreachable' ? 'For example: called twice, left voicemail, will try at next visit' : 'For example: phone battery died, entered next day'} />
        </Field>
        {modalErr && <Notice tone="error">{modalErr}</Notice>}
        <NextStep>the entry stays recorded as missed (that is the true record). Your reason, contact and note are saved with your name and the time, in the Participant360 audit trail, and the entry leaves the queue. This can&rsquo;t be edited later.</NextStep>
      </Modal>
    );
  }

  function renderEntryModal() {
    if (!entry) return null;
    return (
      <Modal title="Enter answers for the participant" onClose={() => setEntry(null)} width={620}>
        <p style={{ fontSize: '14px', color: C.inkSoft, margin: '0 0 14px', lineHeight: 1.5 }}>
          <strong style={{ color: C.ink }}>{entry.participant_code}</strong> · {entry.questionnaire}, open {dt(entry.window_start)} to {dt(entry.window_end)}.
        </p>
        <Field label="How did the participant give these answers?">
          <select aria-label="Source" value={entrySource} onChange={(e) => setEntrySource(e.target.value)} style={inputStyle}>
            <option value="">Choose</option>
            {SOURCES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
          </select>
        </Field>
        <Field label="When did the participant answer?" hint="Your computer's time zone. Must be inside the window." error={entryWhenProblem || undefined}>
          <input aria-label="Answered at" type="datetime-local" value={entryWhen} onChange={(e) => setEntryWhen(e.target.value)} style={inputStyle} />
        </Field>
        <Field label={entrySource === 'other' ? 'Note (required)' : 'Note (optional)'} hint={`${entryNote.length}/2000`}>
          <textarea aria-label="Entry note" value={entryNote} maxLength={2000} rows={2} onChange={(e) => setEntryNote(e.target.value)} style={{ ...inputStyle, resize: 'vertical' }} placeholder="For example: paper diary page 3, brought to visit 4" />
        </Field>
        <NextStep>the answers are saved as <strong>entered by site</strong>, with your name, the time you typed them and the time the participant answered, in the Participant360 audit trail. The entry counts as done and leaves the follow-up queue. It can&rsquo;t be changed later.</NextStep>
        {modalErr && <div style={{ marginTop: '12px' }}><Notice tone="error">{modalErr}</Notice></div>}
        <div style={{ marginTop: '14px', border: `1px solid ${C.border}`, borderRadius: '16px', overflow: 'hidden', background: C.bg, display: 'flex', flexDirection: 'column', minHeight: '360px' }}>
          {entryQ ? <Questionnaire questionnaire={entryQ} lang="en" submitting={busy} sendLabel="Save entry" onSubmit={(a) => void saveEntry(a)} />
            : !modalErr && <div style={{ padding: '20px', color: C.muted, fontSize: '14px' }}>Loading questionnaire...</div>}
        </div>
      </Modal>
    );
  }

  function renderDecisionModal() {
    if (!decide) return null;
    const confirm = decide.decision === 'confirm';
    return (
      <Modal title={confirm ? 'Confirm protocol deviation' : 'Dismiss suggested deviation'} onClose={() => setDecide(null)} footer={<>
        <Button onClick={() => setDecide(null)}>Cancel</Button>
        <Button kind={confirm ? 'primary' : 'danger'} disabled={busy || (!confirm && decideReason.trim().length < 3)} onClick={() => void saveDecision()}>{busy ? 'Saving...' : confirm ? 'Confirm deviation' : 'Dismiss'}</Button>
      </>}>
        <p style={{ fontSize: '14px', color: C.inkSoft, margin: '0 0 12px', lineHeight: 1.5 }}><strong style={{ color: C.ink }}>{decide.s.participant_code}</strong>: {decide.s.description}</p>
        <Field label={confirm ? 'Note (optional)' : 'Reason (required)'} hint={`${decideReason.length}/1000`}>
          <textarea aria-label="Decision reason" value={decideReason} maxLength={1000} rows={3} onChange={(e) => setDecideReason(e.target.value)} style={{ ...inputStyle, resize: 'vertical' }}
            placeholder={confirm ? 'For example: primary endpoint diary missed, report to sponsor' : 'For example: window fell on a protocol-allowed rest day'} />
        </Field>
        {modalErr && <Notice tone="error">{modalErr}</Notice>}
        <NextStep>{confirm ? 'it becomes an open protocol deviation in Site360 and counts in the site’s deviation total.' : 'it is closed as dismissed and never counts as a deviation.'} Your name, the time and your note are recorded.</NextStep>
      </Modal>
    );
  }

  function renderAiModal() {
    if (!aiEdit) return null;
    return (
      <Modal title="AI pre-visit briefs" width={560} onClose={() => setAiEdit(null)} footer={<>
        <Button onClick={() => setAiEdit(null)}>Cancel</Button>
        <Button kind="primary" disabled={!aiValid || busy} onClick={() => void saveAi()}>{busy ? 'Saving...' : aiEdit.on ? 'Switch on' : 'Switch off'}</Button>
      </>}>
        <p style={{ fontSize: '14px', color: C.inkSoft, margin: '0 0 12px', lineHeight: 1.55 }}>
          A coordinator can ask for a one-page summary of a participant&rsquo;s last 4 weeks before a visit or call. Only the participant code and coded answers are sent to the AI (Anthropic Claude): never names, emails, phone numbers, free-text answers, staff notes or real dates. The AI only reads; it can&rsquo;t change any answer, and every brief is kept with exactly what was sent.
        </p>
        <Field label="AI pre-visit briefs">
          <select aria-label="AI pre-visit briefs" value={aiEdit.on ? 'on' : 'off'} onChange={(e) => setAiEdit({ ...aiEdit, on: e.target.value === 'on' })} style={inputStyle}>
            <option value="off">Off</option><option value="on">On</option>
          </select>
        </Field>
        {aiEdit.on && (
          <label style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', fontSize: '13.5px', color: C.ink, margin: '4px 0 12px', lineHeight: 1.5 }}>
            <input type="checkbox" aria-label="AI terms confirmed" checked={aiEdit.terms} onChange={(e) => setAiEdit({ ...aiEdit, terms: e.target.checked })} style={{ marginTop: '3px' }} />
            <span>I confirm the AI provider terms needed for our participants are in place (for real participants: zero data retention or HIPAA terms with Anthropic). Until then, use demo data only.</span>
          </label>
        )}
        <Field label="Reason (required)"><input aria-label="Reason" value={aiEdit.reason} maxLength={500} onChange={(e) => setAiEdit({ ...aiEdit, reason: e.target.value })} style={inputStyle} /></Field>
        {modalErr && <Notice tone="error">{modalErr}</Notice>}
        <NextStep>{aiEdit.on ? 'coordinators and investigators see a "Pre-visit brief" button on each participant. ' : 'no new briefs can be made; past briefs stay readable. '}Your name, the time and the reason go to the audit trail.</NextStep>
      </Modal>
    );
  }

  function renderReminderModal() {
    if (!remEdit) return null;
    const set = (k: 'on' | 'before' | 'qs' | 'qe' | 'limit' | 'ref' | 'date', v: string | boolean) => setRemEdit({ ...remEdit, [k]: v });
    return (
      <Modal title="Reminder settings" width={560} onClose={() => setRemEdit(null)} footer={<>
        <Button onClick={() => setRemEdit(null)}>Cancel</Button>
        <Button kind="primary" disabled={!!remProblem || busy} onClick={() => void saveRemSettings()}>{busy ? 'Saving...' : 'Save settings'}</Button>
      </>}>
        <p style={{ fontSize: '14px', color: C.inkSoft, margin: '0 0 12px' }}>Participants get an email when an entry is ready and, if they haven&rsquo;t done it, before it closes. The email names no study, questionnaire or condition.</p>
        <Field label="Email reminders">
          <select aria-label="Email reminders" value={remEdit.on ? 'on' : 'off'} onChange={(e) => set('on', e.target.value === 'on')} style={inputStyle}>
            <option value="off">Off</option><option value="on">On</option>
          </select>
        </Field>
        <Field label="Ethics or IRB approval reference" hint="The approval of the reminder wording. Needed to switch reminders on.">
          <input aria-label="Approval reference" value={remEdit.ref} maxLength={200} onChange={(e) => set('ref', e.target.value)} style={inputStyle} placeholder="For example: IRB-2026-114, amendment 2" />
        </Field>
        <Field label="Approval date"><input aria-label="Approval date" type="date" value={remEdit.date} max={todayIso()} onChange={(e) => set('date', e.target.value)} style={inputStyle} /></Field>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <Field label="Closing reminder (hours before)" hint="0 for none."><input aria-label="Hours before close" inputMode="numeric" value={remEdit.before} onChange={(e) => set('before', e.target.value)} style={inputStyle} /></Field>
          <Field label="Daily limit per participant"><input aria-label="Daily limit" inputMode="numeric" value={remEdit.limit} onChange={(e) => set('limit', e.target.value)} style={inputStyle} /></Field>
          <Field label="Quiet hours start" hint="Participant's own time."><input aria-label="Quiet hours start" type="time" value={remEdit.qs} onChange={(e) => set('qs', e.target.value)} style={inputStyle} /></Field>
          <Field label="Quiet hours end" hint="Same start and end: no quiet hours."><input aria-label="Quiet hours end" type="time" value={remEdit.qe} onChange={(e) => set('qe', e.target.value)} style={inputStyle} /></Field>
        </div>
        {remProblem && <Notice tone="warn">{remProblem}</Notice>}
        {modalErr && <Notice tone="error">{modalErr}</Notice>}
        <NextStep>{remEdit.on ? 'reminders start with the next window that opens. Participants can switch them off in their portal. ' : 'no more reminders are queued for this study. '}Your name, the time and the settings go to the audit trail.</NextStep>
      </Modal>
    );
  }

  function renderCorrectionModal() {
    if (!corrFor) return null;
    const w = corrFor.w;
    const inForce = w.response?.answers_in_force ?? w.response?.answers ?? {};
    const items = (w.items ?? []).filter((it) => it.link_id in inForce && it.type !== 'display');
    return (
      <Modal title="Request a correction" width={580} onClose={() => setCorrFor(null)} footer={<>
        <Button onClick={() => setCorrFor(null)}>Cancel</Button>
        <Button kind="primary" disabled={!corrValid || busy} onClick={() => void saveCorrection()}>{busy ? 'Saving...' : 'Request correction'}</Button>
      </>}>
        <p style={{ fontSize: '14px', color: C.inkSoft, margin: '0 0 12px' }}>{w.questionnaire} · {dt(w.window_start)}. Answers are never overwritten: an Investigator or PI who didn&rsquo;t raise this decides, and the original stays visible.</p>
        {corrFor.late && <Notice tone="warn">This entry is past the study&rsquo;s time limit for corrections. Say why it wasn&rsquo;t raised sooner.</Notice>}
        <Field label="Question">
          <select aria-label="Correction question" value={cf.link_id} onChange={(e) => setCf({ ...cf, link_id: e.target.value, value: '' })} style={inputStyle}>
            <option value="">Choose</option>
            {items.map((it) => <option key={it.link_id} value={it.link_id}>{it.text ?? it.link_id} (now: {answerText(it, inForce[it.link_id])})</option>)}
          </select>
        </Field>
        {corrItem && (
          <Field label="Correct answer">
            {corrItem.type === 'boolean' ? (
              <select aria-label="Correct answer" value={cf.value} onChange={(e) => setCf({ ...cf, value: e.target.value })} style={inputStyle}><option value="">Choose</option><option value="true">Yes</option><option value="false">No</option></select>
            ) : corrItem.type === 'choice' ? (
              <select aria-label="Correct answer" value={cf.value} onChange={(e) => setCf({ ...cf, value: e.target.value })} style={inputStyle}>
                <option value="">Choose</option>
                {(Array.isArray(corrItem.options) ? (corrItem.options as { code: string; en?: string | null }[]) : []).map((o) => <option key={o.code} value={o.code}>{o.en ?? o.code}</option>)}
              </select>
            ) : <input aria-label="Correct answer" value={cf.value} onChange={(e) => setCf({ ...cf, value: e.target.value })} style={inputStyle} />}
          </Field>
        )}
        <Field label="What was wrong"><input aria-label="Correction reason" value={cf.reason} maxLength={2000} onChange={(e) => setCf({ ...cf, reason: e.target.value })} style={inputStyle} placeholder="For example: participant tapped 8 instead of 3" /></Field>
        <Field label="Source (required)" hint="When you spoke with the participant, how, and what they said." error={cf.source.length > 0 && cf.source.trim().length < 10 ? 'Add at least 10 characters.' : undefined}>
          <textarea aria-label="Correction source" value={cf.source} maxLength={2000} rows={3} onChange={(e) => setCf({ ...cf, source: e.target.value })} style={{ ...inputStyle, resize: 'vertical' }} placeholder="For example: phone call 26 Nov 09:40, participant said the pain was 3, not 8" />
        </Field>
        <Field label="Date the participant noticed the mistake"><input aria-label="Noticed on" type="date" value={cf.noticed} max={todayIso()} onChange={(e) => setCf({ ...cf, noticed: e.target.value })} style={inputStyle} /></Field>
        {corrFor.late && <Field label="Why it wasn't raised sooner"><input aria-label="Late reason" value={cf.late} maxLength={2000} onChange={(e) => setCf({ ...cf, late: e.target.value })} style={inputStyle} /></Field>}
        {modalErr && <Notice tone="error">{modalErr}</Notice>}
        <NextStep>the request waits for an Investigator or PI. Nothing changes until it is approved; then the corrected answer shows next to the original, with who, when and why, and safety rules are checked again.</NextStep>
      </Modal>
    );
  }

  function renderCorrDecisionModal() {
    if (!corrDecide) return null;
    const approve = corrDecide.decision === 'approve';
    const c = corrDecide.c;
    return (
      <Modal title={approve ? 'Approve correction' : 'Reject correction'} width={560} onClose={() => setCorrDecide(null)} footer={<>
        <Button onClick={() => setCorrDecide(null)}>Cancel</Button>
        <Button kind={approve ? 'primary' : 'danger'} disabled={busy || (!approve && corrReason.trim().length < 3)} onClick={() => void saveCorrDecision()}>{busy ? 'Saving...' : approve ? 'Approve' : 'Reject'}</Button>
      </>}>
        <div style={{ fontSize: '14px', color: C.inkSoft, lineHeight: 1.6, marginBottom: '12px' }}>
          <div><strong style={{ color: C.ink }}>{c.participant_code}</strong> · {c.questionnaire}</div>
          {Object.keys(c.changes).map((k) => { const it = c.items?.find((i) => i.link_id === k); return (
            <div key={k}>{it?.text ?? k}: <strong style={{ color: C.ink }}>{answerText(it ?? { link_id: k, text: null, options: null }, c.before?.[k])}</strong> to <strong style={{ color: C.ink }}>{answerText(it ?? { link_id: k, text: null, options: null }, c.changes[k])}</strong></div>); })}
          <div>Reason: {c.reason}</div>
          {c.source_note && <div>Source: {c.source_note}</div>}
        </div>
        <Field label={approve ? 'Note (optional)' : 'Reason (required)'}>
          <textarea aria-label="Correction decision reason" value={corrReason} maxLength={2000} rows={3} onChange={(e) => setCorrReason(e.target.value)} style={{ ...inputStyle, resize: 'vertical' }} />
        </Field>
        {modalErr && <Notice tone="error">{modalErr}</Notice>}
        <NextStep>{approve ? 'the corrected answer is used from now on and shown next to the original, which is kept. Safety rules are checked again.' : 'the original answer stays in force. The request is kept with your reason.'} Your name and the time go to the audit trail.</NextStep>
      </Modal>
    );
  }

  function renderDetail() {
    if (!detailId) return null;
    const row = data?.participants.find((p) => p.participant_id === detailId);
    const takingPart = ['enrolled', 'active', 'randomized', 'follow_up'].includes((timeline?.participant.status ?? '').trim().toLowerCase().replace(/[\s_-]+/g, '_'));
    return (
      <div role="dialog" aria-modal="true" aria-label="Participant timeline" style={{ position: 'fixed', inset: 0, background: 'rgba(31,43,77,0.35)', zIndex: 900, display: 'flex', justifyContent: 'flex-end' }}>
        <div style={{ width: '100%', maxWidth: '620px', height: '100%', overflowY: 'auto', background: C.bg, boxShadow: '-20px 0 50px -30px rgba(31,43,77,.5)', padding: '22px 24px', fontFamily: FONT }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '12px' }}>
            <h2 style={{ fontSize: '20px', fontWeight: 740, margin: 0, letterSpacing: '-0.02em' }}>{timeline?.participant.participant_code ?? row?.participant_code ?? 'Participant'}</h2>
            {timeline && <Badge text={statusLabel(timeline.participant.status)} color={C.blue} bg={C.blueLight} />}
            <span style={{ flex: 1 }} />
            <button type="button" onClick={() => { setDetailId(null); setReviewOpen(false); }} aria-label="Close" style={{ background: 'none', border: 'none', fontSize: '24px', cursor: 'pointer', color: C.muted }}>×</button>
          </div>
          {timelineErr && <Notice tone="error">{timelineErr}</Notice>}
          {!timeline && !timelineErr && <div style={{ color: C.muted, fontSize: '14px' }}>Loading timeline...</div>}
          {timeline && (
            <>
              <div style={{ fontSize: '13.5px', color: C.inkSoft, marginBottom: '12px', lineHeight: 1.6 }}>
                {timeline.participant.full_name && <div>{timeline.participant.full_name}</div>}
                <div>Enrolled {timeline.participant.enrolled_at ? new Date(timeline.participant.enrolled_at).toLocaleDateString() : '-'} · Last sync {dt(row?.last_sync)}</div>
              </div>
              {row && row.risk_level !== 'none' && (
                <div data-testid="risk-reasons" style={card({ borderColor: row.risk_level === 'at_risk' ? C.red : C.amber, marginBottom: '14px', padding: '14px 16px' })}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontWeight: 700 }}><RiskBadge level={row.risk_level} /> Score {row.risk_score}</div>
                  <ul style={{ margin: '8px 0 0', paddingLeft: '20px', fontSize: '13.5px', color: C.inkSoft, lineHeight: 1.6 }}>
                    {row.risk_reasons.map((r) => <li key={r.code}>{r.text} ({r.points} {r.points === 1 ? 'point' : 'points'})</li>)}
                  </ul>
                  <details style={{ marginTop: '8px', fontSize: '12.5px', color: C.inkFaint }}>
                    <summary style={{ cursor: 'pointer' }}>How this is worked out</summary>
                    <div style={{ marginTop: '6px', lineHeight: 1.6 }}>
                      Points from the last 28 days: missed 2 in a row (2) or 3 or more (3); completed under 70% of entries in 14 days (2); entries done later in the window than the week before (1); no sync in 8 days (2); 2 or more safety alerts in 14 days (1); 2 or more correction requests in 28 days (1). 2 to 3 points is Watch, 4 or more is At risk. This is advice for the site team only; it changes nothing and the participant does not see it.
                    </div>
                  </details>
                </div>
              )}
              {(ai?.on || briefs.length > 0) && (
                <div data-testid="previsit-brief" style={card({ marginBottom: '14px', padding: '14px 16px' })}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <div style={{ fontWeight: 700, flex: 1 }}><i aria-hidden="true" className="ti ti-sparkles" style={{ marginRight: '6px', color: C.blue }} />Pre-visit brief</div>
                    {ai?.on && <Button small kind="primary" disabled={briefBusy} onClick={() => void makeBrief()}>{briefBusy ? 'Writing brief...' : briefs.length ? 'New brief' : 'Make brief'}</Button>}
                  </div>
                  {briefErr && <Notice tone="error">{briefErr}</Notice>}
                  {briefs[0] ? (
                    <>
                      <ul style={{ listStyle: 'none', margin: '10px 0 0', padding: 0 }}>
                        {briefs[0].lines.map((l, i) => (
                          <li key={i} style={{ fontSize: '13.5px', color: C.ink, lineHeight: 1.55, padding: '6px 0', borderTop: i ? `1px solid ${C.divider}` : 'none' }}>
                            <span style={{ fontSize: '11px', fontWeight: 700, color: l.kind === 'alert' ? C.red : l.kind === 'ask' ? C.blue : C.inkFaint, textTransform: 'uppercase', letterSpacing: '.05em', marginRight: '8px' }}>{BRIEF_KIND[l.kind]}</span>
                            {l.text}
                            <span style={{ marginLeft: '6px' }}>
                              {l.sources.map((src) => {
                                const ref = briefs[0].refs[src];
                                const when = ref?.window_start ?? ref?.created_at;
                                return ref ? (
                                  <button key={src} type="button" onClick={() => showSource(ref)} title={ref.kind === 'window' ? 'Show this entry in the timeline' : 'Safety alert'}
                                    style={{ marginLeft: '4px', fontSize: '11.5px', padding: '1px 7px', borderRadius: '999px', border: `1px solid ${C.border}`, background: C.bgSoft, color: C.inkSoft, cursor: ref.kind === 'window' ? 'pointer' : 'default', fontFamily: FONT }}>
                                    {ref.kind === 'window' ? 'Entry' : 'Alert'} {when ? new Date(when).toLocaleDateString() : src}
                                  </button>
                                ) : null;
                              })}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <div style={{ fontSize: '12px', color: C.muted, marginTop: '8px' }}>
                        AI suggestion for the site team, not a medical opinion. Made {new Date(briefs[0].created_at).toLocaleString()}{briefs[0].requested_by_email ? ` for ${briefs[0].requested_by_email}` : ''} · {briefs[0].model}{briefs[0].dropped_lines ? ` · ${briefs[0].dropped_lines} line${briefs[0].dropped_lines === 1 ? '' : 's'} without a source left out` : ''}
                      </div>
                    </>
                  ) : (
                    <div style={{ fontSize: '13px', color: C.inkSoft, marginTop: '8px' }}>A one-page summary of the last 4 weeks, every line linked to the entry it came from. Nothing is sent to the AI until you click Make brief.</div>
                  )}
                </div>
              )}
              {row?.pi_flag && (
                <div style={card({ borderColor: C.peachBorder, background: C.peach, marginBottom: '14px', padding: '14px 16px' })}>
                  <div style={{ fontWeight: 700, color: C.orangeDark }}><i aria-hidden="true" className="ti ti-flag" style={{ marginRight: '6px' }} />{timeline.streak} missed in a row: PI review needed</div>
                  {data?.can_review ? (
                    !reviewOpen ? <div style={{ marginTop: '10px' }}><Button small kind="primary" onClick={() => { setReviewOpen(true); setReviewNote(''); setModalErr(''); }}>Record PI review</Button></div> : (
                      <div style={{ marginTop: '10px' }}>
                        <Field label="Review note (required)" hint={`${reviewNote.length}/2000`}>
                          <textarea aria-label="Review note" value={reviewNote} maxLength={2000} rows={3} onChange={(e) => setReviewNote(e.target.value)} style={{ ...inputStyle, resize: 'vertical' }} placeholder="For example: spoke with participant, diary burden discussed, continue" />
                        </Field>
                        {modalErr && <Notice tone="error">{modalErr}</Notice>}
                        <NextStep>the flag clears and the review is saved with your name and the time in the audit trail. Three more missed entries in a row raise it again.</NextStep>
                        <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
                          <Button small onClick={() => setReviewOpen(false)}>Cancel</Button>
                          <Button small kind="primary" disabled={reviewNote.trim().length < 3 || busy} onClick={() => void saveReview()}>{busy ? 'Saving...' : 'Save review'}</Button>
                        </div>
                      </div>
                    )
                  ) : <div style={{ fontSize: '13px', color: C.inkSoft, marginTop: '6px' }}>An Investigator or PI records the review.</div>}
                </div>
              )}
              {timeline.reviews.length > 0 && (
                <section style={card({ marginBottom: '14px', padding: '14px 16px' })}>
                  <div style={{ fontSize: '12px', fontWeight: 700, color: C.inkFaint, textTransform: 'uppercase', letterSpacing: '.05em', marginBottom: '6px' }}>PI reviews</div>
                  {timeline.reviews.map((r, i) => (
                    <div key={i} style={{ fontSize: '13.5px', color: C.inkSoft, padding: '6px 0', borderTop: i ? `1px solid ${C.divider}` : 'none' }}>
                      <div>{r.note}</div><div style={{ fontSize: '12px', color: C.muted }}>{r.by ?? 'Staff'} · {dt(r.created_at)}</div>
                    </div>
                  ))}
                </section>
              )}
              {timeline.windows.length === 0 ? (
                <div style={{ ...card(), textAlign: 'center', color: C.inkSoft, fontSize: '14px' }}>No diary windows yet. They are created when the participant is enrolled and the study has an active schedule.</div>
              ) : timeline.windows.map((w) => {
                const s = windowState(w);
                const q = data?.queue.find((x) => x.activity_id === w.id);
                return (
                  <section key={w.id} tabIndex={-1} data-testid={`window-${w.id}`} style={card({ marginBottom: '10px', padding: '14px 16px' })}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontWeight: 700, fontSize: '14px' }}>{day(w.window_start)}</span>
                      <span style={{ fontSize: '13px', color: C.inkFaint }}>{w.questionnaire}{w.version ? ` · v${w.version}` : ''}</span>
                      <span style={{ flex: 1 }} />
                      <Badge text={s.label} color={s.color} bg={s.bg} />
                    </div>
                    <div style={{ fontSize: '12.5px', color: C.muted, marginTop: '3px' }}>Open {dt(w.window_start)} to {dt(w.window_end)}</div>
                    {w.response && (
                      <div style={{ marginTop: '8px' }}>
                        <div style={{ fontSize: '12.5px', color: C.inkFaint }}>
                          {w.response.entry_source === 'site'
                            ? <>Answered {dt(w.response.answered_at)} ({labelOf(SOURCES, w.response.site_source ?? '')}), entered by {w.response.entered_by ?? 'site staff'} on {dt(w.response.received_at)}{w.response.site_note ? `: ${w.response.site_note}` : ''}</>
                            : <>Received {dt(w.response.received_at)}{w.response.offline ? ' (entered offline)' : ''}</>}
                        </div>
                        {w.response.id && catScores[w.response.id] && (
                          <div data-testid="cat-score" style={{ fontSize: '13px', fontWeight: 650, color: C.blue, margin: '4px 0' }}>
                            Adaptive score: T {Number(catScores[w.response.id].t_score).toFixed(1)} (standard error {Number(catScores[w.response.id].se).toFixed(2)}, {catScores[w.response.id].items_asked.length} questions asked)
                          </div>
                        )}
                        {(w.items ?? []).filter((it) => it.link_id in (w.response?.answers_in_force ?? w.response?.answers ?? {})).map((it) => {
                          const now = (w.response?.answers_in_force ?? w.response?.answers ?? {})[it.link_id];
                          const was = w.response?.answers[it.link_id];
                          const changed = JSON.stringify(now) !== JSON.stringify(was);
                          return (
                            <div key={it.link_id} style={{ display: 'flex', gap: '10px', fontSize: '13.5px', padding: '4px 0', borderTop: `1px solid ${C.divider}` }}>
                              <span style={{ flex: 1, color: C.inkSoft }}>{it.text ?? it.link_id}</span>
                              <strong style={{ color: C.ink }}>{answerText(it, now)}</strong>
                              {changed && <span style={{ fontSize: '12px', color: C.muted }}>(corrected, was {answerText(it, was)})</span>}
                            </div>
                          );
                        })}
                        {(w.response?.corrections ?? []).map((c) => (
                          <div key={c.id} style={{ fontSize: '12.5px', color: c.state === 'pending' ? C.amber : C.inkFaint, marginTop: '4px' }}>
                            Correction {c.state === 'pending' ? 'waiting for a decision' : c.state} · raised by {c.actor_type === 'participant' ? 'the participant' : (c.by ?? 'staff')} {dt(c.created_at)}: {c.reason}
                            {c.decided_at && <> · {c.state} by {c.decided_by} {dt(c.decided_at)}{c.decision_reason ? `: ${c.decision_reason}` : ''}</>}
                          </div>
                        ))}
                        {data?.can_follow_up && w.response.id && !(w.response.corrections ?? []).some((c) => c.state === 'pending') && (
                          <div style={{ marginTop: '6px' }}><Button small onClick={() => startCorrection(w, timeline.correction_days ?? 7)}>Request correction</Button></div>
                        )}
                      </div>
                    )}
                    {winRems.filter((r) => r.activity_id === w.id).map((r) => (
                      <div key={`${r.kind}-${r.scheduled_for}`} style={{ fontSize: '12.5px', color: r.status === 'failed' ? C.red : C.inkFaint, marginTop: '4px' }}>
                        <i aria-hidden="true" className="ti ti-mail" style={{ marginRight: '4px' }} />
                        {r.kind === 'ready' ? 'Ready reminder' : 'Closing reminder'}: {r.status === 'sent' ? `sent ${dt(r.sent_at)}` : r.status === 'skipped' ? `not sent (${r.reason ?? 'skipped'})` : r.status === 'failed' ? `failed (${r.reason ?? 'email could not be sent'})` : `due ${dt(r.scheduled_for)}`}
                      </div>
                    ))}
                    {w.followup && (
                      <div style={{ marginTop: '8px', fontSize: '13px', color: C.inkSoft, background: C.bgSoft, borderRadius: '10px', padding: '8px 10px' }}>
                        Follow-up: <strong style={{ color: C.ink }}>{labelOf(REASONS, w.followup.reason)}</strong> · {labelOf(METHODS, w.followup.contact_method)}{w.followup.note ? `: ${w.followup.note}` : ''}
                        <div style={{ fontSize: '12px', color: C.muted }}>{w.followup.by ?? 'Staff'} · {dt(w.followup.created_at)}</div>
                      </div>
                    )}
                    {w.status === 'cancelled' && w.cancel_reason && <div style={{ fontSize: '12.5px', color: C.muted, marginTop: '6px' }}>{w.cancel_reason}</div>}
                    {w.deviation && (
                      <div style={{ marginTop: '8px', fontSize: '12.5px', color: w.deviation.status === 'Open' ? C.red : C.inkFaint }}>
                        Protocol deviation: <strong>{w.deviation.status === 'Open' ? 'confirmed' : w.deviation.status.toLowerCase()}</strong>{w.deviation.review_reason ? ` · ${w.deviation.review_reason}` : ''}
                      </div>
                    )}
                    {data?.can_follow_up && takingPart && (q || s.label === 'Open now' || w.status === 'missing') && (
                      <div style={{ marginTop: '8px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                        {q && <Button small onClick={() => startFollowUp(q)}>Record follow-up</Button>}
                        <Button small onClick={() => void startEntry({ activity_id: w.id, participant_code: timeline.participant.participant_code, window_start: w.window_start, window_end: w.window_end, questionnaire: w.questionnaire })}>Enter answers</Button>
                      </div>
                    )}
                  </section>
                );
              })}
            </>
          )}
        </div>
      </div>
    );
  }

  if (loadError) return shell(<Notice tone="error">{loadError}</Notice>);
  if (!data) return shell(<div style={{ color: C.muted, fontSize: '14px' }}>Loading follow-up...</div>);

  const ps = [...data.participants].sort((a, b) =>
    RISK_RANK[b.risk_level] - RISK_RANK[a.risk_level] || b.risk_score - a.risk_score
    || Number(b.pi_flag) - Number(a.pi_flag) || Number(b.no_sync_flag) - Number(a.no_sync_flag) || b.open_followups - a.open_followups
    || a.participant_code.localeCompare(b.participant_code));
  const closed = data.participants.reduce((n, p) => n + p.closed, 0);
  const done = data.participants.reduce((n, p) => n + p.completed, 0);
  const stats = [
    { label: 'Missed entries to follow up', value: String(data.queue.length), icon: 'ti-phone-call', tone: data.queue.length ? C.red : C.green, bg: data.queue.length ? C.redLight : C.greenLight },
    { label: 'At risk (Watch)', value: `${data.participants.filter((p) => p.risk_level === 'at_risk').length} (${data.participants.filter((p) => p.risk_level === 'watch').length})`, icon: 'ti-alert-triangle', tone: C.red, bg: C.redLight, sub: 'From missed entries, timing, sync, alerts and corrections' },
    { label: 'Flagged for PI review', value: String(data.participants.filter((p) => p.pi_flag).length), icon: 'ti-flag', tone: C.orange, bg: C.peach },
    { label: 'No sync in 8 days', value: String(data.participants.filter((p) => p.no_sync_flag).length), icon: 'ti-wifi-off', tone: C.amber, bg: C.amberLight },
    { label: 'Entries completed', value: closed ? `${Math.round((done / closed) * 100)}%` : '-', icon: 'ti-circle-check', tone: C.green, bg: C.greenLight, sub: closed ? `${done} of ${closed} closed windows` : 'No windows have closed yet' },
  ];
  const th = (h: string) => <th key={h} style={{ textAlign: 'left', padding: '12px 14px', fontSize: '11px', fontWeight: 700, color: C.inkFaint, textTransform: 'uppercase', letterSpacing: '.05em' }}>{h}</th>;
  const td: React.CSSProperties = { padding: '12px 14px', fontSize: '13px', color: C.inkSoft, borderTop: `1px solid ${C.divider}` };

  return shell(
    <>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '14px', marginBottom: '18px', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: '260px' }}>
          <div style={{ fontSize: '12px', fontWeight: 700, color: C.orange, textTransform: 'uppercase', letterSpacing: '.07em' }}>Participant360</div>
          <h1 style={{ fontSize: '28px', fontWeight: 740, letterSpacing: '-0.02em', margin: '4px 0 6px' }}>Diaries</h1>
          <p style={{ fontSize: '14.5px', color: C.inkSoft, margin: 0, maxWidth: '680px' }}>Missed diary entries to follow up, participants who need the PI, and phones that may have stopped syncing. Click a participant to see every entry.</p>
        </div>
        {data.studies.length > 0 && (
          <div style={{ fontSize: '13px', fontWeight: 600 }}>
            <span style={{ display: 'block', marginBottom: '4px' }}>Study</span>
            <span aria-label="Study" style={{ display: 'inline-block', padding: '8px 14px', borderRadius: '999px', background: '#FDF3EC', color: '#C9470A', fontWeight: 700, border: '1px solid rgba(241,89,15,.25)' }}>{(() => { const cur = data.studies.find((x) => x.id === studyId); return cur ? `${cur.study_id}${cur.protocol ? ` · ${cur.protocol}` : ''}` : ''; })()}</span>
          </div>
        )}
      </div>
      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
      {data.studies.length === 0 ? <Notice tone="info">This site has no studies yet. Add the study in Site360 first.</Notice> : (
        <>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px', marginBottom: '18px' }}>
            {stats.map((s) => (
              <div key={s.label} data-testid={`stat-${s.label}`} style={card({ padding: '16px 18px' })}>
                <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: s.bg, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  <i aria-hidden="true" className={`ti ${s.icon}`} style={{ fontSize: '20px', color: s.tone }} />
                </div>
                <div style={{ fontSize: '32px', fontWeight: 760, marginTop: '8px', lineHeight: 1.1 }}>{s.value}</div>
                <div style={{ fontSize: '13px', color: C.inkFaint }}>{s.label}</div>
                {s.sub && <div style={{ fontSize: '12px', color: C.muted, marginTop: '2px' }}>{s.sub}</div>}
              </div>
            ))}
          </div>

          <h2 style={{ fontSize: '18px', fontWeight: 720, margin: '0 0 10px' }}>Missed entries to follow up</h2>
          {data.queue.length === 0 ? (
            <div style={{ ...card({ marginBottom: '22px' }), textAlign: 'center', padding: '28px 20px' }}>
              <i aria-hidden="true" className="ti ti-circle-check" style={{ fontSize: '34px', color: C.green }} />
              <div style={{ fontSize: '16px', fontWeight: 700, marginTop: '6px' }}>Nothing to follow up</div>
              <p style={{ fontSize: '13.5px', color: C.inkSoft, margin: '4px auto 0', maxWidth: '440px' }}>When a diary window closes without an answer, it appears here until someone records why.</p>
            </div>
          ) : (
            <div style={card({ padding: 0, overflow: 'hidden', marginBottom: '22px' })}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead><tr style={{ background: C.bgSoft }}>{['Participant', 'Questionnaire', 'Window', 'Waiting', ''].map(th)}</tr></thead>
                <tbody>
                  {data.queue.map((q) => {
                    const age = businessDaysSince(q.window_end);
                    return (
                      <tr key={q.activity_id} data-testid={`queue-${q.activity_id}`}>
                        <td style={td}><button type="button" onClick={() => void openDetail(q.participant_id)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', color: C.orange, fontWeight: 700, fontFamily: 'monospace', fontSize: '13px' }}>{q.participant_code}</button></td>
                        <td style={td}>{q.questionnaire}</td>
                        <td style={td}>{dt(q.window_start)} to {new Date(q.window_end).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</td>
                        <td style={td}>{age > 2 ? <Badge text={`${age} business days`} color={C.red} bg={C.redLight} /> : <span>{age === 0 ? 'Today' : `${age} business day${age === 1 ? '' : 's'}`}</span>}</td>
                        <td style={{ ...td, textAlign: 'right' }}>{data.can_follow_up ? <div style={{ display: 'inline-flex', gap: '6px' }}><Button small onClick={() => void startEntry({ activity_id: q.activity_id, participant_code: q.participant_code, window_start: q.window_start, window_end: q.window_end, questionnaire: q.questionnaire })}>Enter answers</Button><Button small kind="primary" onClick={() => startFollowUp(q)}>Record follow-up</Button></div> : <span style={{ fontSize: '12px', color: C.muted }}>Coordinators, Investigators and PIs record follow-ups.</span>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {corrections.length > 0 && (
            <>
              <h2 style={{ fontSize: '18px', fontWeight: 720, margin: '0 0 4px' }}>Corrections</h2>
              <p style={{ fontSize: '13.5px', color: C.inkSoft, margin: '0 0 10px' }}>Requests to correct an answer. An Investigator or PI who didn&rsquo;t raise the request decides; the original answer is always kept.</p>
              <div style={card({ padding: 0, overflowX: 'auto', marginBottom: '22px' })}>
                <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '820px' }}>
                  <thead><tr style={{ background: C.bgSoft }}>{['Participant', 'Answer', 'Raised by', 'Status', ''].map(th)}</tr></thead>
                  <tbody>
                    {corrections.slice(0, 30).map((c) => (
                      <tr key={c.id} data-testid={`correction-${c.id}`}>
                        <td style={td}><span style={{ color: C.orange, fontWeight: 700, fontFamily: 'monospace' }}>{c.participant_code}</span><div style={{ fontSize: '12px', color: C.muted }}>{c.questionnaire} · {dt(c.received_at)}</div></td>
                        <td style={td}>{Object.keys(c.changes).map((k) => { const it = c.items?.find((i) => i.link_id === k) ?? { link_id: k, text: null, options: null }; return (
                          <div key={k}>{it.text ?? k}: <strong style={{ color: C.ink }}>{answerText(it, c.before?.[k])}</strong> to <strong style={{ color: C.ink }}>{answerText(it, c.changes[k])}</strong></div>); })}
                          <div style={{ fontSize: '12px', color: C.muted }}>{c.reason}{c.late ? ' · late' : ''}</div></td>
                        <td style={td}>{c.actor_type === 'participant' ? 'Participant' : (c.raised_by_email ?? 'Staff')}<div style={{ fontSize: '12px', color: C.muted }}>{dt(c.created_at)}</div></td>
                        <td style={td}>{c.review_state === 'pending' ? <Badge text="Waiting" color={C.amber} bg={C.amberLight} /> : c.review_state === 'approved' ? <Badge text="Approved" color={C.green} bg={C.greenLight} /> : <Badge text="Rejected" color={C.inkFaint} bg={C.bgSoft} />}</td>
                        <td style={{ ...td, textAlign: 'right' }}>{c.review_state === 'pending' && (canDecide && !c.raised_by_me ? (
                          <div style={{ display: 'inline-flex', gap: '6px' }}>
                            <Button small kind="danger" onClick={() => { setCorrDecide({ c, decision: 'reject' }); setCorrReason(''); setModalErr(''); }}>Reject</Button>
                            <Button small kind="primary" onClick={() => { setCorrDecide({ c, decision: 'approve' }); setCorrReason(''); setModalErr(''); }}>Approve</Button>
                          </div>) : <span style={{ fontSize: '12px', color: C.muted }}>{c.raised_by_me ? 'Another Investigator or PI decides.' : 'An Investigator or PI decides.'}</span>)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {suggestions.length > 0 && (
            <>
              <h2 style={{ fontSize: '18px', fontWeight: 720, margin: '0 0 4px' }}>Suggested protocol deviations</h2>
              <p style={{ fontSize: '13.5px', color: C.inkSoft, margin: '0 0 10px' }}>Missed entries of schedules marked &ldquo;a missed entry is a protocol deviation&rdquo;. They don&rsquo;t count as deviations until someone confirms them.</p>
              <div style={card({ padding: 0, overflow: 'hidden', marginBottom: '22px' })}>
                <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                  <thead><tr style={{ background: C.bgSoft }}>{['Participant', 'Date', 'What happened', ''].map(th)}</tr></thead>
                  <tbody>
                    {suggestions.map((sg) => (
                      <tr key={sg.id} data-testid={`suggestion-${sg.id}`}>
                        <td style={td}><span style={{ color: C.orange, fontWeight: 700, fontFamily: 'monospace' }}>{sg.participant_code}</span></td>
                        <td style={td}>{new Date(`${sg.deviation_date}T12:00:00`).toLocaleDateString()}</td>
                        <td style={td}>{sg.description}</td>
                        <td style={{ ...td, textAlign: 'right' }}>{data.can_follow_up ? (
                          <div style={{ display: 'inline-flex', gap: '6px' }}>
                            <Button small kind="danger" onClick={() => { setDecide({ s: sg, decision: 'dismiss' }); setDecideReason(''); setModalErr(''); }}>Dismiss</Button>
                            <Button small kind="primary" onClick={() => { setDecide({ s: sg, decision: 'confirm' }); setDecideReason(''); setModalErr(''); }}>Confirm</Button>
                          </div>) : <span style={{ fontSize: '12px', color: C.muted }}>Coordinators, Investigators and PIs decide.</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}

          {remSettings && (
            <div data-testid="reminder-settings" style={card({ marginBottom: '22px', padding: '16px 18px', display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' })}>
              <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: remSettings.on ? C.greenLight : C.bgSoft, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <i aria-hidden="true" className="ti ti-bell" style={{ fontSize: '20px', color: remSettings.on ? C.green : C.inkFaint }} />
              </div>
              <div style={{ flex: 1, minWidth: '240px' }}>
                <div style={{ fontSize: '15px', fontWeight: 700 }}>Email reminders: {remSettings.on ? 'On' : 'Off'}</div>
                <div style={{ fontSize: '13px', color: C.inkSoft }}>
                  {remSettings.on
                    ? `When an entry opens${remSettings.before_close_hours ? ` and ${remSettings.before_close_hours} h before it closes` : ''} · quiet ${remSettings.quiet_start} to ${remSettings.quiet_end} · up to ${remSettings.daily_limit} a day · approval ${remSettings.approval_ref ?? ''}`
                    : 'Participants get no reminder emails for this study. An Investigator or PI can switch them on once the wording is approved.'}
                </div>
              </div>
              {remSettings.can_edit ? <Button small onClick={startRemEdit}>Change settings</Button> : <span style={{ fontSize: '12px', color: C.muted }}>An Investigator or PI changes these.</span>}
            </div>
          )}

          {ai && (
            <div data-testid="ai-settings" style={card({ marginBottom: '22px', padding: '16px 18px', display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap' })}>
              <div style={{ width: '40px', height: '40px', borderRadius: '12px', background: ai.on ? C.blueLight : C.bgSoft, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <i aria-hidden="true" className="ti ti-sparkles" style={{ fontSize: '20px', color: ai.on ? C.blue : C.inkFaint }} />
              </div>
              <div style={{ flex: 1, minWidth: '240px' }}>
                <div style={{ fontSize: '15px', fontWeight: 700 }}>AI pre-visit briefs: {ai.on ? 'On' : 'Off'}</div>
                <div style={{ fontSize: '13px', color: C.inkSoft }}>{ai.on ? `Switched on ${ai.updated_at ? new Date(ai.updated_at).toLocaleDateString() : ''}${ai.updated_by ? ` by ${ai.updated_by}` : ''}. Codes and coded answers only are sent.` : 'Off for your site. An Investigator or PI can switch it on.'}</div>
              </div>
              {ai.can_edit ? <Button small onClick={() => { setAiEdit({ on: !ai.on, terms: false, reason: '' }); setModalErr(''); }}>{ai.on ? 'Switch off' : 'Switch on'}</Button> : <span style={{ fontSize: '12px', color: C.muted }}>An Investigator or PI changes this.</span>}
            </div>
          )}

          <h2 style={{ fontSize: '18px', fontWeight: 720, margin: '0 0 10px' }}>Participants</h2>
          {ps.length === 0 ? (
            <div style={{ ...card(), textAlign: 'center', padding: '28px 20px' }}>
              <i aria-hidden="true" className="ti ti-users" style={{ fontSize: '34px', color: C.brand }} />
              <div style={{ fontSize: '16px', fontWeight: 700, marginTop: '6px' }}>No participants in Participant360 yet</div>
              <p style={{ fontSize: '13.5px', color: C.inkSoft, margin: '4px auto 0', maxWidth: '460px' }}>Enrol a participant in Site360 (Participants, then Change status) and invite them. They appear here once they have an account or diary windows.</p>
            </div>
          ) : (
            <div style={card({ padding: 0, overflowX: 'auto' })}>
              <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: '860px' }}>
                <thead><tr style={{ background: C.bgSoft }}>{['Participant', 'Risk', 'Status', 'Account', 'Last sync', 'Last reminder', 'Completed', 'Missed', 'Flags'].map(th)}</tr></thead>
                <tbody>
                  {ps.map((p) => (
                    <tr key={p.participant_id} data-testid={`participant-${p.participant_code}`} onClick={() => void openDetail(p.participant_id)} style={{ cursor: 'pointer' }}>
                      <td style={td}><span style={{ color: C.orange, fontWeight: 700, fontFamily: 'monospace' }}>{p.participant_code}</span>{p.full_name && <div style={{ fontSize: '12px', color: C.muted }}>{p.full_name}</div>}</td>
                      <td style={td}><RiskBadge level={p.risk_level} /></td>
                      <td style={td}>{statusLabel(p.status)}</td>
                      <td style={td}>{p.account_status === 'active' ? 'Active' : p.account_status === 'invited' ? 'Invited' : p.account_status === 'disabled' ? 'Disabled' : 'Not invited'}</td>
                      <td style={td}>{dt(p.last_sync)}</td>
                      <td style={td}>{remStatus[p.participant_id]?.last_sent_at ? dt(remStatus[p.participant_id].last_sent_at) : '-'}</td>
                      <td style={td}>{p.closed ? `${p.completed} of ${p.closed}` : '-'}{p.completed_offline ? <div style={{ fontSize: '12px', color: C.muted }}>{p.completed_offline} offline</div> : null}</td>
                      <td style={td}>{p.missed}{p.open_followups ? <div style={{ fontSize: '12px', color: C.red }}>{p.open_followups} to follow up</div> : null}</td>
                      <td style={td}>
                        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                          {p.pi_flag && <Badge text={`${p.streak} in a row: PI review`} color={C.orangeDark} bg={C.peach} />}
                          {p.no_sync_flag && <Badge text="No sync 8+ days" color={C.amber} bg={C.amberLight} />}
                          {remStatus[p.participant_id]?.failing && <Badge text="Reminders failing" color={C.red} bg={C.redLight} />}
                          {remStatus[p.participant_id]?.switched_off && <Badge text="Reminders off" color={C.inkFaint} bg={C.bgSoft} />}
                          {!p.pi_flag && !p.no_sync_flag && !remStatus[p.participant_id]?.failing && !remStatus[p.participant_id]?.switched_off && <span style={{ color: C.muted }}>-</span>}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </>,
  );
}

function RiskBadge({ level }: { level: Overview['risk_level'] }) {
  if (level === 'at_risk') return <Badge text="At risk" color={C.red} bg={C.redLight} />;
  if (level === 'watch') return <Badge text="Watch" color={C.amber} bg={C.amberLight} />;
  return <span style={{ color: C.muted }}>-</span>;
}
