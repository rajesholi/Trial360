'use client';
// Site360 > Participant360 > Questionnaires (Part 46, docs/part46-plan.md). The organisation's questionnaire library:
// build or import (FHIR Questionnaire), preview on a phone-sized screen, publish (Investigator / PI only), retire.
// Every write goes through /api/v1/p360/library; the database freezes published versions and writes the audit trail.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '../../../../lib/supabase';
import { apiFetch, ApiClientError } from '../../../../lib/api/client';
import { site360BackHref } from '../../../../lib/site360Study';
import {
  estimateMinutes, parseQuestionnaire, toEditItems, toQuestionnaire, type EditItem, type Lang,
} from '../../../../lib/p360/questionnaire';
import Questionnaire from '../../../participant360/_kit/Questionnaire';
import Editor from './Editor';
import {
  Badge, Button, C, FONT, Field, Modal, NextStep, Notice, P360Layout, StatusBadge, card, dateText, inputStyle, licenceDays,
} from '../_ui';

type Version = {
  id: string; instrument_id: string; version_label: string; status: string; content_hash: string | null; change_note: string | null;
  created_at: string; updated_at: string | null; published_at: string | null; publish_reason: string | null;
  retired_at: string | null; retire_reason: string | null; questionnaire?: Record<string, unknown> | null;
  view_period_days?: number; allow_read_aloud?: boolean; fixed_text_size?: boolean; show_trend?: boolean;
  adaptive?: { min_items?: number; max_items?: number; se_stop?: number; items?: Record<string, unknown> } | null;
};
type Instrument = {
  id: string; name: string; description: string | null; kind: 'scheduled' | 'event'; copyright_owner: string | null;
  licence_ref: string | null; licence_expires: string | null; languages: string[]; estimated_minutes: number | null;
  created_at: string; updated_at: string | null; instrument_versions: Version[];
};
type Library = { can_edit: boolean; can_publish: boolean; instruments: Instrument[] };
type Details = {
  name: string; description: string; kind: 'scheduled' | 'event'; copyright_owner: string; licence_ref: string;
  licence_expires: string; spanish: boolean; estimated_minutes: string;
};

const OWN = 'Own / public domain';
const blankDetails = (): Details => ({ name: '', description: '', kind: 'scheduled', copyright_owner: '', licence_ref: '', licence_expires: '', spanish: false, estimated_minutes: '' });
const detailsOf = (i: Instrument): Details => ({
  name: i.name, description: i.description ?? '', kind: i.kind, copyright_owner: i.copyright_owner ?? '', licence_ref: i.licence_ref ?? '',
  licence_expires: i.licence_expires ?? '', spanish: i.languages.includes('es'), estimated_minutes: i.estimated_minutes ? String(i.estimated_minutes) : '',
});
const detailsBody = (d: Details) => ({
  name: d.name.trim(), description: d.description.trim() || null, kind: d.kind, copyright_owner: d.copyright_owner.trim() || null,
  licence_ref: d.licence_ref.trim() || null, licence_expires: d.licence_expires || null, languages: d.spanish ? ['en', 'es'] : ['en'],
  estimated_minutes: d.estimated_minutes ? Number(d.estimated_minutes) : null,
});
const errText = (e: unknown) => (e instanceof ApiClientError ? e.message : 'Something went wrong. Please try again.');
const problemsOf = (e: unknown): string[] => {
  if (!(e instanceof ApiClientError)) return [];
  const d = e.details as { problems?: unknown } | undefined;
  return Array.isArray(d?.problems) ? d!.problems.map(String) : [];
};

function LicenceChip({ i }: { i: Instrument }) {
  const days = licenceDays(i.licence_expires);
  if (days === null) return null;
  if (days < 0) return <Badge text="Licence expired" color={C.red} bg={C.redLight} />;
  if (days <= 60) return <Badge text={`Licence ends in ${days} day${days === 1 ? '' : 's'}`} color={C.amber} bg={C.amberLight} />;
  return null;
}

export default function QuestionnaireLibraryPage() {
  const [lib, setLib] = useState<Library | null>(null);
  const [loadError, setLoadError] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<Instrument | null>(null);
  const [items, setItems] = useState<EditItem[]>([]);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string; problems?: string[] } | null>(null);
  const [modal, setModal] = useState<null | 'create' | 'details' | 'publish' | 'retire' | 'discard' | 'preview' | 'leave'>(null);
  const [form, setForm] = useState<Details>(blankDetails());
  const [source, setSource] = useState<'blank' | 'sample' | 'import'>('blank');
  const [importJson, setImportJson] = useState<unknown>(null);
  const [importName, setImportName] = useState('');
  const [reason, setReason] = useState('');
  const [target, setTarget] = useState<Version | null>(null);
  const [previewLang, setPreviewLang] = useState<Lang>('en');
  const [previewQ, setPreviewQ] = useState<unknown>(null);
  const [previewKey, setPreviewKey] = useState(0);
  const [leaveTo, setLeaveTo] = useState<string | null | undefined>(undefined);
  const [modalErr, setModalErr] = useState<{ text: string; problems: string[] } | null>(null);

  const loadList = useCallback(async () => {
    try { setLib(await apiFetch<Library>('/p360/library')); setLoadError(''); }
    catch (e) { setLoadError(errText(e)); }
  }, []);

  useEffect(() => {
    (async () => {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) { window.location.href = '/site360/login'; return; }
      await loadList();
    })();
  }, [loadList]);

  const loadDetail = useCallback(async (id: string) => {
    try {
      const d = await apiFetch<Instrument>(`/p360/library/${id}`);
      setDetail(d);
      const draft = d.instrument_versions.find((v) => v.status === 'draft');
      setItems(draft?.questionnaire ? toEditItems(draft.questionnaire) : []);
      setDirty(false);
    } catch (e) { setNotice({ tone: 'error', text: errText(e) }); }
  }, []);

  useEffect(() => { void Promise.resolve().then(() => (openId ? loadDetail(openId) : setDetail(null))); }, [openId, loadDetail]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const draft = detail?.instrument_versions.find((v) => v.status === 'draft') ?? null;
  const spanish = !!detail?.languages.includes('es');
  const baseQ = useMemo(() => {
    const q = { ...(draft?.questionnaire ?? {}) } as Record<string, unknown>;
    delete q.item;
    return { ...q, title: detail?.name ?? q.title };
  }, [draft, detail]);
  const currentQ = useMemo(() => toQuestionnaire(baseQ, items), [baseQ, items]);
  const check = useMemo(() => parseQuestionnaire(currentQ), [currentQ]);
  const editProblems = check.ok ? [] : check.problems;
  const missingSpanish = spanish && check.ok ? check.items.filter((i) => i.type !== 'group' && !i.es).length : 0;

  const go = (id: string | null) => {
    if (dirty) { setLeaveTo(id); setModal('leave'); return; }
    setNotice(null); setOpenId(id); if (!id) void loadList();
  };
  const close = () => { setModal(null); setModalErr(null); setReason(''); setTarget(null); };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setModalErr(null);
    try { await fn(); } catch (e) { setModalErr({ text: errText(e), problems: problemsOf(e) }); }
    setBusy(false);
  };

  const saveDraft = async () => {
    if (!draft) return;
    setBusy(true); setNotice(null);
    try {
      await apiFetch(`/p360/library/versions/${draft.id}`, { method: 'PUT', body: JSON.stringify({ questionnaire: currentQ }) });
      setDirty(false);
      await loadDetail(detail!.id);
      setNotice({ tone: 'success', text: `Draft version ${draft.version_label} saved.` });
    } catch (e) { setNotice({ tone: 'error', text: errText(e), problems: problemsOf(e) }); }
    setBusy(false);
  };

  const exportVersion = async (v: Version) => {
    try {
      const q = await apiFetch<unknown>(`/p360/library/versions/${v.id}/export`);
      const blob = new Blob([JSON.stringify(q, null, 2)], { type: 'application/fhir+json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `${(detail?.name ?? 'questionnaire').replace(/[^A-Za-z0-9]+/g, '-').toLowerCase()}-v${v.version_label}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) { setNotice({ tone: 'error', text: errText(e) }); }
  };

  const openPreview = (q: unknown) => { setPreviewQ(q); setPreviewKey((k) => k + 1); setPreviewLang('en'); setModal('preview'); };

  const readImport = async (file: File | undefined) => {
    setModalErr(null); setImportJson(null); setImportName('');
    if (!file) return;
    if (file.size > 1_000_000) { setModalErr({ text: 'The file is larger than 1 MB.', problems: [] }); return; }
    try {
      const json = JSON.parse(await file.text());
      const r = parseQuestionnaire(json);
      if (!r.ok) { setModalErr({ text: 'This file can’t be imported. Nothing has been saved.', problems: r.problems }); return; }
      setImportJson(json); setImportName(file.name);
      const title = typeof json.title === 'string' ? json.title : typeof json.name === 'string' ? json.name : '';
      const hasEs = r.items.some((i) => i.es);
      setForm((f) => ({ ...f, name: f.name || title, spanish: f.spanish || hasEs, estimated_minutes: f.estimated_minutes || String(estimateMinutes(r.items)) }));
    } catch { setModalErr({ text: 'This file is not valid JSON.', problems: [] }); }
  };

  // ── Shell ──
  const shell = (children: React.ReactNode) => (
    <div style={{ minHeight: '100vh', background: C.bg, fontFamily: FONT, color: C.ink }}>
      <link rel="stylesheet" href="/fonts/fonts.css" />
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@2.47.0/tabler-icons.min.css" integrity="sha384-PwEnNZvp50/uDLtKrd1s2D4Xe/y+fCVtEigigjik/PgHlDXUF1uJ32m7guk/XWYV" crossOrigin="anonymous" />
      <header style={{ height: '50px', borderBottom: '1px solid #E9EBF1', background: 'linear-gradient(90deg,#FFF7F1 0%,#FFFFFF 40%)', display: 'flex', alignItems: 'center', gap: '10px', padding: '0 20px', position: 'sticky', top: 0, zIndex: 10 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/home/logo-mark.png" alt="" width={28} height={28} />
        <span style={{ fontSize: '18px', fontWeight: 760, letterSpacing: '-0.02em' }}>Site<span style={{ color: C.brand }}>360</span></span>
        <span style={{ fontSize: '11.5px', color: C.inkFaint }}>Participant360 · Questionnaires</span>
        <span style={{ flex: 1 }} />
        <button type="button" onClick={() => { if (dirty) { setLeaveTo('__site360'); setModal('leave'); } else window.location.href = site360BackHref(); }} style={{ fontSize: '12px', padding: '6px 13px', borderRadius: '999px', border: '1px solid #DDE0E8', background: C.bgCard, color: C.ink, cursor: 'pointer', fontFamily: FONT, fontWeight: 600 }}>
          <i className="ti ti-arrow-left" style={{ fontSize: '13px', marginRight: '4px' }} />Back to Site360
        </button>
      </header>
      <P360Layout active="questionnaires" maxWidth="1120px" onLeave={(href) => { if (!dirty) return true; setLeaveTo(href); setModal('leave'); return false; }}>
        {children}
      </P360Layout>
      {renderModal()}
    </div>
  );

  // ── Modals ──
  function renderModal() {
    if (!modal) return null;
    const errBox = modalErr && (
      <Notice tone="error">{modalErr.text}{modalErr.problems.length > 0 && <ul style={{ margin: '6px 0 0', paddingLeft: '18px' }}>{modalErr.problems.map((p) => <li key={p}>{p}</li>)}</ul>}</Notice>
    );
    const detailsFields = (
      <>
        <Field label="Name"><input aria-label="Name" value={form.name} maxLength={200} onChange={(e) => setForm({ ...form, name: e.target.value })} style={inputStyle} /></Field>
        <Field label="Description (optional)"><input aria-label="Description" value={form.description} maxLength={2000} onChange={(e) => setForm({ ...form, description: e.target.value })} style={inputStyle} /></Field>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
          <Field label="Copyright owner" hint={`Needed to publish. For your own questions choose "${OWN}".`}>
            <input aria-label="Copyright owner" list="p360-owner" value={form.copyright_owner} maxLength={300} onChange={(e) => setForm({ ...form, copyright_owner: e.target.value })} style={inputStyle} />
            <datalist id="p360-owner"><option value={OWN} /></datalist>
          </Field>
          <Field label="Licence reference (optional)"><input aria-label="Licence reference" value={form.licence_ref} maxLength={300} onChange={(e) => setForm({ ...form, licence_ref: e.target.value })} style={inputStyle} /></Field>
          <Field label="Licence ends (optional)"><input aria-label="Licence ends" type="date" value={form.licence_expires} onChange={(e) => setForm({ ...form, licence_expires: e.target.value })} style={inputStyle} /></Field>
          <Field label="Minutes to complete (estimate)"><input aria-label="Minutes to complete" inputMode="numeric" value={form.estimated_minutes} onChange={(e) => setForm({ ...form, estimated_minutes: e.target.value.replace(/\D/g, '').slice(0, 3) })} style={inputStyle} /></Field>
          <Field label="Used as">
            <select aria-label="Used as" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as Details['kind'] })} style={inputStyle}>
              <option value="scheduled">Scheduled (diary or visit questionnaire)</option><option value="event">When something happens (event report)</option>
            </select>
          </Field>
          <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13.5px', paddingTop: '22px' }}>
            <input type="checkbox" checked={form.spanish} onChange={(e) => setForm({ ...form, spanish: e.target.checked })} /> Also in Spanish
          </label>
        </div>
      </>
    );
    const minutesOk = !form.estimated_minutes || (Number(form.estimated_minutes) >= 1 && Number(form.estimated_minutes) <= 240);
    const detailsOk = form.name.trim().length > 0 && minutesOk;

    if (modal === 'create') {
      const ready = detailsOk && (source !== 'import' || !!importJson);
      return (
        <Modal title="New questionnaire" onClose={close} width={640} footer={<>
          <Button onClick={close}>Cancel</Button>
          <Button kind="primary" disabled={!ready || busy} onClick={() => run(async () => {
            const r = await apiFetch<{ instrument_id: string }>('/p360/library', { method: 'POST', body: JSON.stringify({ ...detailsBody(form), source, ...(source === 'import' ? { questionnaire: importJson } : {}) }) });
            close(); await loadList(); setOpenId(r.instrument_id);
          })}>{busy ? 'Creating...' : 'Create draft'}</Button>
        </>}>
          {errBox}
          <div role="radiogroup" aria-label="Start from" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '8px', marginBottom: '16px' }}>
            {([['blank', 'ti-file', 'Blank', 'Start with no questions'], ['sample', 'ti-notebook', 'Sample diary', 'Daily symptom diary, English and Spanish'], ['import', 'ti-file-import', 'Import FHIR file', 'From the NLM form builder or another system']] as const).map(([k, icon, title, sub]) => (
              <button key={k} type="button" role="radio" aria-checked={source === k} onClick={() => { setSource(k); setModalErr(null); if (k === 'sample') setForm((f) => ({ ...f, name: f.name || 'Daily symptom diary', copyright_owner: f.copyright_owner || OWN, spanish: true, estimated_minutes: f.estimated_minutes || '2' })); }}
                style={{ textAlign: 'left', padding: '12px', borderRadius: '14px', border: `2px solid ${source === k ? C.brand : C.border}`, background: source === k ? C.peach : C.bgCard, cursor: 'pointer', fontFamily: FONT }}>
                <i className={`ti ${icon}`} style={{ fontSize: '20px', color: C.brand }} />
                <div style={{ fontSize: '14px', fontWeight: 700, color: C.ink, marginTop: '4px' }}>{title}</div>
                <div style={{ fontSize: '12px', color: C.inkFaint }}>{sub}</div>
              </button>
            ))}
          </div>
          {source === 'import' && (
            <Field label="FHIR Questionnaire file (.json)" hint="Make one at lhcforms.nlm.nih.gov/formbuilder and use Export > FHIR R4 Questionnaire. Anything we don't support is listed, never dropped.">
              <input aria-label="FHIR Questionnaire file" type="file" accept=".json,application/json,application/fhir+json" onChange={(e) => void readImport(e.target.files?.[0])} style={{ fontSize: '13px' }} />
              {importName && <span style={{ display: 'block', fontSize: '12.5px', color: C.green, marginTop: '6px' }}><i className="ti ti-check" /> {importName} can be imported.</span>}
            </Field>
          )}
          {detailsFields}
          <NextStep>a draft (version 1) is created in your organisation&rsquo;s library and recorded in the audit trail. Participants see nothing until an Investigator or PI publishes it and it is added to a study schedule.</NextStep>
        </Modal>
      );
    }
    if (modal === 'details' && detail) {
      return (
        <Modal title="Questionnaire details" onClose={close} width={640} footer={<>
          <Button onClick={close}>Cancel</Button>
          <Button kind="primary" disabled={!detailsOk || busy} onClick={() => run(async () => {
            await apiFetch(`/p360/library/${detail.id}`, { method: 'PATCH', body: JSON.stringify(detailsBody(form)) });
            close(); await loadDetail(detail.id); setNotice({ tone: 'success', text: 'Details saved.' });
          })}>{busy ? 'Saving...' : 'Save details'}</Button>
        </>}>
          {errBox}
          {detailsFields}
          <NextStep>the details change for every version (they are not part of the frozen questions). The before and after values go to the audit trail.</NextStep>
        </Modal>
      );
    }
    if ((modal === 'publish' || modal === 'retire' || modal === 'discard') && target && detail) {
      const cfg = {
        publish: { title: `Publish version ${target.version_label}`, button: 'Publish', kind: 'primary' as const,
          next: `version ${target.version_label} of "${detail.name}" is frozen: nobody can change its questions again. It can then be added to a study schedule. Changes later need a new version. Your name, the time and this reason go to the audit trail.` },
        retire: { title: `Retire version ${target.version_label}`, button: 'Retire', kind: 'danger' as const,
          next: `version ${target.version_label} can no longer be given to new participants. Answers already given stay linked to it and stay readable. Your name, the time and this reason go to the audit trail.` },
        discard: { title: `Discard draft version ${target.version_label}`, button: 'Discard draft', kind: 'danger' as const,
          next: `the draft is closed and hidden from the library; it is kept, not deleted, for the audit trail.${detail.instrument_versions.length === 1 ? ' This questionnaire has no other version, so it leaves the library.' : ''}` },
      }[modal];
      return (
        <Modal title={cfg.title} onClose={close} footer={<>
          <Button onClick={close}>Cancel</Button>
          <Button kind={cfg.kind} disabled={!reason.trim() || busy} onClick={() => run(async () => {
            await apiFetch(`/p360/library/versions/${target.id}/${modal}`, { method: 'POST', body: JSON.stringify({ reason: reason.trim() }) });
            const left = modal === 'discard' && detail.instrument_versions.length === 1;
            close();
            if (left) { setOpenId(null); await loadList(); return; }
            await loadDetail(detail.id);
            setNotice({ tone: 'success', text: modal === 'publish' ? `Version ${target.version_label} published.` : modal === 'retire' ? `Version ${target.version_label} retired.` : 'Draft discarded.' });
          })}>{busy ? 'Working...' : cfg.button}</Button>
        </>}>
          {errBox}
          <Field label="Reason" error={reason.length > 0 && !reason.trim() ? 'Give a reason.' : undefined}>
            <textarea aria-label="Reason" rows={3} maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} style={{ ...inputStyle, resize: 'vertical' }}
              placeholder={modal === 'publish' ? 'For example: reviewed against the protocol, ready for the study' : ''} />
          </Field>
          <NextStep>{cfg.next}</NextStep>
        </Modal>
      );
    }
    if (modal === 'preview') {
      return (
        <Modal title="Preview on a phone" onClose={close} width={470} footer={<Button onClick={close}>Close preview</Button>}>
          <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
            {(['en', 'es'] as const).map((l) => (
              <Button key={l} small kind={previewLang === l ? 'primary' : 'secondary'} onClick={() => { setPreviewLang(l); setPreviewKey((k) => k + 1); }}>{l === 'en' ? 'English' : 'Español'}</Button>
            ))}
          </div>
          <div style={{ width: '390px', maxWidth: '100%', height: '640px', margin: '0 auto', border: `8px solid ${C.navy}`, borderRadius: '30px', overflow: 'auto', background: C.bg }}>
            <Questionnaire key={previewKey} questionnaire={previewQ} lang={previewLang} preview onSubmit={() => setNotice({ tone: 'success', text: 'Preview finished. Nothing was saved.' })} />
          </div>
        </Modal>
      );
    }
    if (modal === 'leave') {
      const proceed = () => {
        setDirty(false); close();
        if (leaveTo === '__site360') { window.location.href = site360BackHref(); return; }
        if (leaveTo?.startsWith('/')) { window.location.href = leaveTo; return; }
        setOpenId(leaveTo ?? null); if (!leaveTo) void loadList();
      };
      return (
        <Modal title="Unsaved changes" onClose={close} footer={<>
          <Button onClick={close}>Cancel</Button>
          <Button kind="danger" onClick={proceed}>Discard changes</Button>
          <Button kind="primary" disabled={editProblems.length > 0 || busy} onClick={async () => { await saveDraft(); proceed(); }}>Save and leave</Button>
        </>}>
          <p style={{ fontSize: '14px', color: C.inkSoft, margin: 0 }}>The draft has changes that are not saved yet.</p>
        </Modal>
      );
    }
    return null;
  }

  // ── Views ──
  if (loadError) return shell(<Notice tone="error">{loadError}</Notice>);
  if (!lib) return shell(<div style={{ color: C.muted, fontSize: '14px' }}>Loading questionnaires...</div>);
  if (!lib.can_edit) {
    return shell(<Notice tone="info">The questionnaire library is for Site Coordinators, Investigators and PIs. Ask your site administrator if you need access.</Notice>);
  }

  if (!openId || !detail) {
    return shell(
      <>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: '14px', marginBottom: '18px', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: '260px' }}>
            <div style={{ fontSize: '12px', fontWeight: 700, color: C.orange, textTransform: 'uppercase', letterSpacing: '.07em' }}>Participant360</div>
            <h1 style={{ fontSize: '28px', fontWeight: 740, letterSpacing: '-0.02em', margin: '4px 0 6px' }}>Questionnaires</h1>
            <p style={{ fontSize: '14.5px', color: C.inkSoft, margin: 0, maxWidth: '640px' }}>Build, preview and publish the diaries and questionnaires participants answer. Published versions are frozen; changes make a new version. Stored in the FHIR Questionnaire standard.</p>
          </div>
          <Button kind="primary" onClick={() => { setForm(blankDetails()); setSource('blank'); setImportJson(null); setImportName(''); setModalErr(null); setModal('create'); }}><i className="ti ti-plus" />New questionnaire</Button>
        </div>
        {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
        {lib.instruments.length === 0 ? (
          <div style={{ ...card(), textAlign: 'center', padding: '44px 20px' }}>
            <i className="ti ti-clipboard-text" style={{ fontSize: '40px', color: C.brand }} />
            <div style={{ fontSize: '18px', fontWeight: 700, marginTop: '8px' }}>No questionnaires yet</div>
            <p style={{ fontSize: '14px', color: C.inkSoft, maxWidth: '460px', margin: '6px auto 0' }}>Start from the sample daily symptom diary, build your own, or import a FHIR Questionnaire file.</p>
          </div>
        ) : (
          <div style={{ ...card({ padding: 0 }), overflow: 'hidden' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead><tr style={{ borderBottom: `1px solid ${C.border}`, background: C.bgSoft }}>
                {['Questionnaire', 'Latest version', 'Published', 'Languages', 'Copyright owner', 'Updated'].map((h) => (
                  <th key={h} style={{ textAlign: 'left', padding: '12px 14px', fontSize: '11px', fontWeight: 700, color: C.inkFaint, textTransform: 'uppercase', letterSpacing: '.05em' }}>{h}</th>
                ))}
              </tr></thead>
              <tbody>
                {lib.instruments.map((i) => {
                  const vs = i.instrument_versions.filter((v) => v.status !== 'discarded').sort((a, b) => Number(b.version_label) - Number(a.version_label));
                  const latest = vs[0];
                  const published = vs.filter((v) => v.status === 'published').map((v) => v.version_label);
                  return (
                    <tr key={i.id} onClick={() => go(i.id)} style={{ borderTop: `1px solid ${C.divider}`, cursor: 'pointer' }}>
                      <td style={{ padding: '12px 14px' }}>
                        <div style={{ fontWeight: 700, color: C.ink, fontSize: '14px' }}>{i.name}</div>
                        <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}><LicenceChip i={i} />{!i.copyright_owner && <Badge text="Copyright owner missing" color={C.amber} bg={C.amberLight} />}</div>
                      </td>
                      <td style={{ padding: '12px 14px', color: C.inkSoft }}>{latest ? <span style={{ display: 'inline-flex', gap: '8px', alignItems: 'center' }}>v{latest.version_label} <StatusBadge status={latest.status} /></span> : '-'}</td>
                      <td style={{ padding: '12px 14px', color: C.inkSoft }}>{published.length ? published.map((p) => `v${p}`).join(', ') : '-'}</td>
                      <td style={{ padding: '12px 14px', color: C.inkSoft }}>{i.languages.map((l) => (l === 'es' ? 'Spanish' : 'English')).join(', ')}</td>
                      <td style={{ padding: '12px 14px', color: C.inkSoft }}>{i.copyright_owner ?? '-'}</td>
                      <td style={{ padding: '12px 14px', color: C.inkSoft }}>{dateText(i.updated_at ?? i.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </>,
    );
  }

  // Detail
  const versions = detail.instrument_versions;
  const latestPublished = versions.find((v) => v.status === 'published');
  return shell(
    <>
      <Button kind="ghost" onClick={() => go(null)}><i className="ti ti-arrow-left" />All questionnaires</Button>
      <div style={{ display: 'flex', alignItems: 'flex-start', gap: '14px', margin: '8px 0 16px', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: '260px' }}>
          <h1 style={{ fontSize: '26px', fontWeight: 740, letterSpacing: '-0.02em', margin: '0 0 6px' }}>{detail.name}</h1>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', fontSize: '13px', color: C.inkSoft, alignItems: 'center' }}>
            <span>Copyright: {detail.copyright_owner ?? <strong style={{ color: C.amber }}>missing</strong>}</span>
            {detail.licence_ref && <span>· Licence {detail.licence_ref}</span>}
            {detail.licence_expires && <span>· ends {dateText(detail.licence_expires)}</span>}
            <span>· {detail.languages.map((l) => (l === 'es' ? 'Spanish' : 'English')).join(', ')}</span>
            {detail.estimated_minutes && <span>· about {detail.estimated_minutes} min</span>}
            <LicenceChip i={detail} />
          </div>
        </div>
        <Button onClick={() => { setForm(detailsOf(detail)); setModalErr(null); setModal('details'); }}><i className="ti ti-pencil" />Edit details</Button>
      </div>
      {notice && <Notice tone={notice.tone}>{notice.text}{notice.problems && notice.problems.length > 0 && <ul style={{ margin: '6px 0 0', paddingLeft: '18px' }}>{notice.problems.map((p) => <li key={p}>{p}</li>)}</ul>}</Notice>}

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '18px', alignItems: 'flex-start' }}>
        <section style={card({ flex: '1 1 560px', minWidth: 0 })}>
          {draft ? (
            <>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', marginBottom: '6px' }}>
                <h2 style={{ fontSize: '18px', fontWeight: 720, margin: 0 }}>Version {draft.version_label}</h2>
                <StatusBadge status="draft" />
                {dirty && <Badge text="Unsaved changes" color={C.blue} bg={C.blueLight} />}
                <span style={{ flex: 1 }} />
                <Button small onClick={() => openPreview(currentQ)} disabled={!check.ok}><i className="ti ti-device-mobile" />Preview</Button>
                <Button small kind="primary" onClick={() => void saveDraft()} disabled={!dirty || editProblems.length > 0 || busy}>{busy ? 'Saving...' : 'Save draft'}</Button>
              </div>
              <p style={{ fontSize: '13px', color: C.inkFaint, margin: '0 0 8px' }}>
                {check.ok ? `${check.items.filter((i) => i.type !== 'group' && i.type !== 'display').length} questions · about ${estimateMinutes(check.items)} min` : 'Fix the problems below to save.'}
              </p>
              {editProblems.length > 0 && <Notice tone="warn"><strong>To fix before saving:</strong><ul style={{ margin: '6px 0 0', paddingLeft: '18px' }}>{editProblems.map((p) => <li key={p}>{p}</li>)}</ul></Notice>}
              {missingSpanish > 0 && <Notice tone="info">{missingSpanish} question{missingSpanish === 1 ? ' has' : 's have'} no Spanish text yet. Spanish is needed before publishing.</Notice>}
              <Editor items={items} spanish={spanish} readOnly={false} onChange={(next) => { setItems(next); setDirty(true); }} />
              <ParticipantSettings key={draft.id} version={draft} editable onSaved={async (text) => { await loadDetail(detail!.id); setNotice({ tone: 'success', text }); }} onError={(text) => setNotice({ tone: 'error', text })} />
              <AdaptiveSettings key={`a-${draft.id}`} version={draft} dirty={dirty} onSaved={async (text) => { await loadDetail(detail!.id); setNotice({ tone: 'success', text }); }} />
              <div style={{ display: 'flex', gap: '10px', marginTop: '18px', paddingTop: '14px', borderTop: `1px solid ${C.divider}`, flexWrap: 'wrap', alignItems: 'center' }}>
                <Button kind="danger" small onClick={() => { setTarget(draft); setReason(''); setModalErr(null); setModal('discard'); }}>Discard draft</Button>
                <span style={{ flex: 1 }} />
                {lib.can_publish ? (
                  <Button kind="primary" disabled={dirty || !check.ok || busy} title={dirty ? 'Save the draft first' : undefined} onClick={() => { setTarget(draft); setReason(''); setModalErr(null); setModal('publish'); }}><i className="ti ti-lock" />Publish version {draft.version_label}</Button>
                ) : (
                  <span style={{ fontSize: '13px', color: C.inkFaint }}>An Investigator or PI publishes this version.</span>
                )}
              </div>
            </>
          ) : (
            <div style={{ textAlign: 'center', padding: '26px 10px' }}>
              <i className="ti ti-lock" style={{ fontSize: '30px', color: C.green }} />
              <div style={{ fontSize: '16px', fontWeight: 700, marginTop: '6px' }}>No draft open</div>
              <p style={{ fontSize: '14px', color: C.inkSoft, margin: '6px auto 14px', maxWidth: '440px' }}>Published versions can&rsquo;t change. To change the questions, start a new version: it begins as a copy of the latest published one.</p>
              <Button kind="primary" disabled={busy} onClick={async () => {
                setBusy(true);
                try { await apiFetch(`/p360/library/${detail.id}/versions`, { method: 'POST', body: '{}' }); await loadDetail(detail.id); setNotice({ tone: 'success', text: 'New draft version started.' }); }
                catch (e) { setNotice({ tone: 'error', text: errText(e) }); }
                setBusy(false);
              }}><i className="ti ti-copy" />Start new version</Button>
            </div>
          )}
        </section>

        <aside style={card({ padding: '16px 18px', flex: '1 1 260px', maxWidth: '100%' })}>
          <h2 style={{ fontSize: '15px', fontWeight: 720, margin: '0 0 10px' }}>Versions</h2>
          {versions.map((v) => (
            <div key={v.id} data-testid={`version-${v.version_label}`} style={{ padding: '10px 0', borderTop: `1px solid ${C.divider}` }}>
              <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
                <strong style={{ fontSize: '14px' }}>v{v.version_label}</strong><StatusBadge status={v.status} />
              </div>
              <div style={{ fontSize: '12px', color: C.inkFaint, marginTop: '4px', lineHeight: 1.5 }}>
                {v.status === 'published' && <>Published {dateText(v.published_at)}{v.publish_reason ? `: ${v.publish_reason}` : ''}</>}
                {v.status === 'retired' && <>Retired {dateText(v.retired_at)}{v.retire_reason ? `: ${v.retire_reason}` : ''}</>}
                {v.status === 'draft' && <>Started {dateText(v.created_at)}{v.change_note ? ` · ${v.change_note}` : ''}</>}
              </div>
              {v.status !== 'draft' && (
                <div style={{ display: 'flex', gap: '4px', marginTop: '6px', flexWrap: 'wrap' }}>
                  <Button small kind="ghost" disabled={!v.questionnaire} onClick={() => openPreview(v.questionnaire)}><i className="ti ti-device-mobile" />Preview</Button>
                  <Button small kind="ghost" disabled={!v.questionnaire} onClick={() => void exportVersion(v)}><i className="ti ti-download" />FHIR file</Button>
                  {lib.can_publish && v.status === 'published' && <Button small kind="ghost" onClick={() => { setTarget(v); setReason(''); setModalErr(null); setModal('retire'); }}><i className="ti ti-archive" />Retire</Button>}
                </div>
              )}
              {v.status === 'draft' && <Button small kind="ghost" onClick={() => void exportVersion(v)}><i className="ti ti-download" />FHIR file (draft)</Button>}
              {v.status !== 'draft' && <div style={{ fontSize: '12px', color: C.inkFaint, marginTop: '6px', lineHeight: 1.5 }}>{settingsText(v)}</div>}
            </div>
          ))}
          {!latestPublished && <p style={{ fontSize: '12.5px', color: C.muted, margin: '8px 0 0' }}>Nothing published yet.</p>}
        </aside>
      </div>
    </>,
  );
}

/** Part 57/59: one line describing a version's participant settings. */
function settingsText(v: Version): string {
  const days = v.view_period_days ?? 7;
  return [days ? `Past answers shown ${days} day${days === 1 ? '' : 's'}` : 'Past answers not shown',
    v.allow_read_aloud === false ? 'no read aloud' : 'read aloud',
    v.fixed_text_size ? 'fixed text size' : 'text size follows participant',
    v.show_trend ? 'trend shown' : 'no trend',
    ...(v.adaptive ? [`adaptive (${v.adaptive.min_items ?? 4} to ${v.adaptive.max_items ?? 12} questions)`] : [])].join(' · ');
}

/** Participant settings of a draft version (frozen on publish): view period, read aloud, text size, trend. */
function ParticipantSettings({ version, editable, onSaved, onError }: {
  version: Version; editable: boolean; onSaved: (text: string) => Promise<void>; onError: (text: string) => void;
}) {
  const [days, setDays] = useState(String(version.view_period_days ?? 7));
  const [readAloud, setReadAloud] = useState(version.allow_read_aloud !== false);
  const [fixed, setFixed] = useState(!!version.fixed_text_size);
  const [trend, setTrend] = useState(!!version.show_trend);
  const [busy, setBusy] = useState(false);
  const n = Number(days);
  const valid = days.trim() !== '' && Number.isInteger(n) && n >= 0 && n <= 90;
  const changed = n !== (version.view_period_days ?? 7) || readAloud !== (version.allow_read_aloud !== false) || fixed !== !!version.fixed_text_size || trend !== !!version.show_trend;
  const save = async () => {
    if (!valid) return;
    setBusy(true);
    try {
      await apiFetch(`/p360/library/versions/${version.id}/settings`, { method: 'PUT', body: JSON.stringify({ view_period_days: n, allow_read_aloud: readAloud, fixed_text_size: fixed, show_trend: trend }) });
      await onSaved(`Participant settings of version ${version.version_label} saved.`);
    } catch (e) { onError(errText(e)); }
    setBusy(false);
  };
  const box = (label: string, hint: string, checked: boolean, set: (v: boolean) => void) => (
    <label style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', fontSize: '13.5px', color: C.ink, padding: '6px 0', lineHeight: 1.45 }}>
      <input type="checkbox" checked={checked} disabled={!editable} onChange={(e) => set(e.target.checked)} style={{ marginTop: '3px' }} />
      <span><strong style={{ fontWeight: 650 }}>{label}</strong><span style={{ display: 'block', color: C.inkFaint, fontSize: '12.5px' }}>{hint}</span></span>
    </label>
  );
  return (
    <div data-testid="participant-settings" style={{ marginTop: '18px', paddingTop: '14px', borderTop: `1px solid ${C.divider}` }}>
      <h3 style={{ fontSize: '15px', fontWeight: 720, margin: '0 0 8px' }}>Participant settings</h3>
      <Field label="Participants can see their past answers for (days)" hint="0 hides past answers (use 0 when seeing them could change how people answer). Up to 90. Participants can report a mistake only on answers they can see.">
        <input aria-label="View period days" inputMode="numeric" value={days} disabled={!editable} onChange={(e) => setDays(e.target.value)} style={{ ...inputStyle, maxWidth: '120px' }} />
      </Field>
      {!valid && <Notice tone="warn">Enter a whole number from 0 to 90.</Notice>}
      {box('Allow read aloud', 'A "Read aloud" button reads the exact question and answer wording with the device voice.', readAloud, setReadAloud)}
      {box('Keep text size fixed', 'The questions ignore the participant’s text size setting, so every answer is given on the same layout.', fixed, setFixed)}
      {box('Show participants their trend', 'A small chart of their number answers in "My answers". Leave off when seeing trends could change answers.', trend, setTrend)}
      {editable && (
        <div style={{ marginTop: '8px' }}>
          <NextStep>these settings are saved on this draft, frozen when it is published, and copied to the next version. The change goes to the audit trail.</NextStep>
          <Button small kind="primary" disabled={!valid || !changed || busy} onClick={() => void save()}>{busy ? 'Saving...' : 'Save participant settings'}</Button>
        </div>
      )}
    </div>
  );
}

/** Part 60 (D32): adaptive (CAT) parameters of a draft: loaded from a JSON file, checked by the server, removable. */
function AdaptiveSettings({ version, dirty, onSaved }: { version: Version; dirty: boolean; onSaved: (text: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ text: string; problems?: string[] } | null>(null);
  const a = version.adaptive;
  const put = async (adaptive: unknown, done: string) => {
    setBusy(true); setErr(null);
    try {
      await apiFetch(`/p360/library/versions/${version.id}/adaptive`, { method: 'PUT', body: JSON.stringify({ adaptive }) });
      await onSaved(done);
    } catch (e) { setErr({ text: errText(e), problems: problemsOf(e) }); }
    setBusy(false);
  };
  const load = async (file: File | undefined) => {
    if (!file) return;
    let json: unknown;
    try { json = JSON.parse(await file.text()); } catch { setErr({ text: 'This file is not valid JSON.' }); return; }
    await put(json, `Adaptive parameters loaded on version ${version.version_label}.`);
  };
  return (
    <div data-testid="adaptive-settings" style={{ marginTop: '18px', paddingTop: '14px', borderTop: `1px solid ${C.divider}` }}>
      <h3 style={{ fontSize: '15px', fontWeight: 720, margin: '0 0 6px' }}>Adaptive questionnaire (optional)</h3>
      <p style={{ fontSize: '13px', color: C.inkFaint, margin: '0 0 10px', lineHeight: 1.5 }}>
        For item banks with IRT parameters (graded response model): each participant gets only the questions that tell the most about them, so fewer questions are needed. Every question must be an optional choice question; the parameters file gives a (discrimination) and b (thresholds) per question, and min_items, max_items and se_stop. Check the bank&rsquo;s licence before loading it (for PROMIS banks, the HealthMeasures terms).
      </p>
      {a ? (
        <div style={{ fontSize: '13.5px', color: C.ink, marginBottom: '10px' }}>
          <strong>Adaptive:</strong> {Object.keys(a.items ?? {}).length} questions in the bank · asks {a.min_items ?? 4} to {a.max_items ?? 12} · stops at standard error {a.se_stop ?? 0.3}
        </div>
      ) : <div style={{ fontSize: '13.5px', color: C.inkSoft, marginBottom: '10px' }}>Not adaptive: every participant gets every question.</div>}
      {err && <Notice tone="error">{err.text}{err.problems && err.problems.length > 0 && <ul style={{ margin: '6px 0 0', paddingLeft: '18px' }}>{err.problems.map((p) => <li key={p}>{p}</li>)}</ul>}</Notice>}
      {dirty ? <span style={{ fontSize: '12.5px', color: C.inkFaint }}>Save the draft first.</span> : (
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '7px 14px', borderRadius: '999px', border: `1px solid ${C.borderStrong}`, fontSize: '13px', fontWeight: 600, cursor: busy ? 'not-allowed' : 'pointer', background: C.bgCard }}>
            <i className="ti ti-upload" aria-hidden="true" />{a ? 'Replace parameters file' : 'Load parameters file (.json)'}
            <input type="file" accept="application/json,.json" disabled={busy} onChange={(e) => { void load(e.target.files?.[0]); e.target.value = ''; }} style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} />
          </label>
          {a && <Button small kind="ghost" disabled={busy} onClick={() => void put(null, `Version ${version.version_label} is no longer adaptive.`)}>Remove</Button>}
        </div>
      )}
    </div>
  );
}
