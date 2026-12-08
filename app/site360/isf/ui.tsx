'use client';
// Shared look, types and calls for the ISF (docs/isf/plan.md). ISF-only.
import { useState, type CSSProperties, type ReactNode } from 'react';
import { supabase } from '../../../lib/supabase';
import { apiFetch, authHeaders } from '../../../lib/api/client';

export const ISF_BUCKET = 'isf-documents';

// Trial360 OS house design (docs/design-system.md, ISF-D36). Key names kept from the first ISF look so every panel
// follows; the plain colour (green, amber, red, blue) is the bar/icon shade, the Dark one is for small text.
export const C = {
  orange: '#C9470A', orangeLight: '#FDF3EC', orangeDark: '#9A3412', brand: '#F1590F', peachBorder: '#F6D3BC',
  navy: '#1C2748', navyLight: '#25335E',
  bg: '#FBF8F5', bgSoft: '#F7F7FA', bgCard: '#FFFFFF',
  border: '#E3E6EE', borderSec: '#CBD0DB', divider: '#EEF0F5',
  text: '#1F2B4D', textSec: '#4A5370', textMuted: '#5F6784',
  green: '#22A562', greenDark: '#1F7A4A', greenLight: '#E3F4EA',
  red: '#D6323B', redDark: '#B4232C', redLight: '#FDECEC', redBorder: '#F3C4C7',
  blue: '#2F5BD3', blueLight: '#EAF0FD',
  purple: '#5B3FB0', purpleLight: '#F1EDFB',
  amber: '#E0920F', amberDark: '#93590A', amberLight: '#FFF4E0', amberBorder: '#F2D9A8',
  grey: '#8A91A8', greyLight: '#EEF0F5', white: '#FFFFFF', overlay: 'rgba(31,43,77,0.45)',
};
export const FONT = "'Reddit Sans', system-ui, -apple-system, 'Segoe UI', sans-serif";
export const SHADOW = '0 18px 36px -26px rgba(31,43,77,.42), 0 4px 10px -6px rgba(31,43,77,.10)';
export const BTN = 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)';
const BTN_SHADOW = '0 10px 22px -12px rgba(201,71,10,.8)';

export * from './types';
export { liveRecords } from './health';
import type { IsfRecord, Item } from './types';
import { daysBetween, expiryLevel, placeholderState } from './health';

/** ISF administrators (isf_config_admin): manage the index, review, move, archive. */
export const isManager = (role: string) => ['System Administrator', 'Site Coordinator', 'Investigator', 'PI'].includes(role);
/** PI and ISF owner (isf_can_approve): approve Not Applicable. */
export const canApproveNa = (role: string) => ['Site Coordinator', 'Investigator', 'PI'].includes(role);

// ---------------------------------------------------------------------------------------------------------------
// Calls
// ---------------------------------------------------------------------------------------------------------------
export const isfApi = <T,>(path: string, body?: unknown) =>
  apiFetch<T>(`/isf${path}`, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) });

/** GET an ISF file download (e.g. the ISF Index report) and save it in the browser. */
export async function isfDownload(path: string, fileName: string): Promise<void> {
  const res = await fetch(`/api/v1/isf${path}`, { headers: await authHeaders() });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error?.message ?? 'The download failed');
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url; a.download = fileName; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export type UploadReceipt = { receipt_id: string; file_hash: string; file_size: number; duplicates: { document_id: string; version_no: number; filed_name: string }[] };

/** Puts the file in the user's staging folder, then the server hashes and stores it and returns a single-use receipt. */
export async function uploadForReceipt(file: File, siteId: string, studyId: string, userId: string): Promise<UploadReceipt> {
  const safe = file.name.replace(/[^A-Za-z0-9._-]+/g, '_').slice(-120) || 'file';
  const staging = `${siteId}/staging/${userId}/${crypto.randomUUID()}/${safe}`;
  const { error } = await supabase.storage.from(ISF_BUCKET).upload(staging, file, { contentType: file.type || undefined });
  if (error) throw new Error(`The file could not be uploaded: ${error.message}`);
  return isfApi<UploadReceipt>('/uploads', { site_id: siteId, study_id: studyId, staging_path: staging, file_name: file.name });
}

export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

// ---------------------------------------------------------------------------------------------------------------
// Look
// ---------------------------------------------------------------------------------------------------------------
export const card = (extra: CSSProperties = {}): CSSProperties => ({ background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: '20px', padding: '18px 20px', boxShadow: SHADOW, ...extra });
export const h1: CSSProperties = { fontSize: '24px', fontWeight: 760, color: C.text, letterSpacing: '-0.02em' };
export const muted: CSSProperties = { fontSize: '12px', color: C.textMuted };
export const inputStyle: CSSProperties = { width: '100%', fontSize: '14px', padding: '10px 13px', border: `1px solid ${C.borderSec}`, borderRadius: '12px', outline: 'none', fontFamily: 'inherit', boxSizing: 'border-box', background: C.bgCard, color: C.text };
export const th: CSSProperties = { textAlign: 'left', padding: '11px 14px', fontSize: '11px', fontWeight: 700, color: C.textMuted, textTransform: 'uppercase', letterSpacing: '.05em', background: C.bgSoft };
export const td: CSSProperties = { padding: '11px 14px', fontSize: '13px', color: C.textSec, verticalAlign: 'top', borderTop: `1px solid ${C.divider}` };

export function Badge({ text, color, bg }: { text: string; color: string; bg: string }) {
  return <span style={{ fontSize: '11.5px', fontWeight: 700, padding: '3px 10px', borderRadius: '999px', color, background: bg, whiteSpace: 'nowrap' }}>{text}</span>;
}

/** A count card in the house look: coloured left edge, the number in ink, the label under it. */
export function Stat({ value, label, sub, color, onClick }: { value: string | number; label: string; sub?: string; color: string; onClick?: () => void }) {
  return (
    <button type="button" onClick={onClick} disabled={!onClick}
      style={{ textAlign: 'left', background: C.bgCard, border: `1px solid ${C.border}`, borderLeft: `4px solid ${color}`, borderRadius: '18px', padding: '16px 18px',
        boxShadow: SHADOW, cursor: onClick ? 'pointer' : 'default', fontFamily: 'inherit' }}>
      <div style={{ fontSize: '30px', fontWeight: 760, color: C.text, letterSpacing: '-0.02em', lineHeight: 1.1 }}>{value}</div>
      <div style={{ fontSize: '13px', color: C.textSec, marginTop: '6px' }}>{label}</div>
      {sub && <div style={{ ...muted, marginTop: '2px' }}>{sub}</div>}
    </button>
  );
}

export const statusBadge = (s: string) => {
  const map: Record<string, [string, string]> = {
    Approved: [C.greenDark, C.greenLight], 'Under Review': [C.amberDark, C.amberLight], Draft: [C.blue, C.blueLight], Archived: [C.textMuted, C.greyLight],
    Applicable: [C.textSec, C.greyLight], 'Not Applicable': [C.textMuted, C.greyLight], 'Provided by Sponsor': [C.purple, C.purpleLight],
    Core: [C.orangeDark, C.orangeLight], Recommended: [C.textMuted, C.greyLight],
  };
  const [color, bg] = map[s] ?? [C.textSec, C.greyLight];
  return <Badge text={s} color={color} bg={bg} />;
};

export function Button({ children, onClick, kind = 'primary', disabled, small, title }: {
  children: ReactNode; onClick?: () => void; kind?: 'primary' | 'secondary' | 'danger' | 'ghost'; disabled?: boolean; small?: boolean; title?: string;
}) {
  const look: Record<string, CSSProperties> = {
    primary: { background: BTN, color: C.white, border: 'none', boxShadow: disabled ? 'none' : BTN_SHADOW },
    secondary: { background: C.bgCard, color: C.text, border: `1px solid ${C.borderSec}` },
    danger: { background: C.redLight, color: C.redDark, border: `1px solid ${C.redBorder}` },
    ghost: { background: 'transparent', color: C.textSec, border: 'none' },
  };
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={title}
      style={{ ...look[kind], fontSize: small ? '12px' : '13.5px', padding: small ? '5px 12px' : '9px 18px', borderRadius: '999px', cursor: disabled ? 'not-allowed' : 'pointer',
        fontWeight: kind === 'primary' ? 600 : 500, opacity: disabled ? 0.55 : 1, display: 'inline-flex', alignItems: 'center', gap: '6px', fontFamily: 'inherit' }}>
      {children}
    </button>
  );
}

export function Field({ label, children, hint, error }: { label: string; children: ReactNode; hint?: string; error?: string }) {
  return (
    <div style={{ marginBottom: '12px' }}>
      <label style={{ fontSize: '13px', fontWeight: 600, color: C.text, display: 'block', marginBottom: '6px' }}>{label}</label>
      {children}
      {hint && !error && <div style={{ ...muted, marginTop: '4px' }}>{hint}</div>}
      {error && <div style={{ fontSize: '12px', color: C.redDark, marginTop: '4px' }}>{error}</div>}
    </div>
  );
}

export function Notice({ kind, children, onClose }: { kind: 'error' | 'info' | 'warn' | 'ok'; children: ReactNode; onClose?: () => void }) {
  const look = { error: [C.redDark, C.redLight, C.redBorder], warn: [C.amberDark, C.amberLight, C.amberBorder], info: [C.textSec, C.blueLight, C.border], ok: [C.greenDark, C.greenLight, C.border] }[kind];
  return (
    <div role={kind === 'error' ? 'alert' : 'status'} style={{ display: 'flex', gap: '10px', alignItems: 'flex-start', color: look[0], background: look[1], border: `1px solid ${look[2]}`, borderRadius: '14px', padding: '10px 14px', fontSize: '13px' }}>
      <span style={{ flex: 1 }}>{children}</span>
      {onClose && <button type="button" onClick={onClose} aria-label="Dismiss" style={{ background: 'none', border: 'none', cursor: 'pointer', color: look[0], fontSize: '16px', lineHeight: 1 }}>×</button>}
    </div>
  );
}

/** A dialog with a "What happens next" line and its own error area. onSave returns a promise; errors stay in the dialog. */
export function Dialog({ title, onClose, onSave, saveLabel = 'Save', next, canSave = true, children, kind = 'primary', wide }: {
  title: string; onClose: () => void; onSave: () => Promise<void>; saveLabel?: string; next?: ReactNode; canSave?: boolean;
  children: ReactNode; kind?: 'primary' | 'danger'; wide?: boolean;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setSaving(true); setError('');
    try { await onSave(); } catch (e) { setError(errorText(e)); }
    setSaving(false);
  };
  return (
    <div style={{ position: 'fixed', inset: 0, background: C.overlay, zIndex: 1100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div role="dialog" aria-label={title} style={{ background: C.bgCard, borderRadius: '20px', padding: '26px', width: '100%', maxWidth: wide ? '660px' : '520px', maxHeight: '88vh', overflowY: 'auto', boxShadow: '0 30px 60px -30px rgba(31,43,77,.5)', fontFamily: FONT }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '18px' }}>
          <div style={{ fontSize: '18px', fontWeight: 700, color: C.text, letterSpacing: '-0.02em' }}>{title}</div>
          <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', fontSize: '22px', cursor: 'pointer', color: C.grey }}>×</button>
        </div>
        {children}
        {next && <div style={{ fontSize: '12.5px', color: C.textSec, background: C.orangeLight, border: `1px solid ${C.peachBorder}`, borderRadius: '12px', padding: '10px 12px', marginTop: '6px' }}><b>What happens next:</b> {next}</div>}
        {error && <div style={{ marginTop: '10px' }}><Notice kind="error">{error}</Notice></div>}
        <div style={{ display: 'flex', gap: '10px', marginTop: '18px', justifyContent: 'flex-end' }}>
          <Button kind="secondary" onClick={onClose}>Cancel</Button>
          <Button kind={kind === 'danger' ? 'danger' : 'primary'} onClick={save} disabled={!canSave || saving}>{saving ? 'Saving…' : saveLabel}</Button>
        </div>
      </div>
    </div>
  );
}

export const textarea = (value: string, onChange: (v: string) => void, placeholder = '', rows = 3, max = 2000) => (
  <textarea value={value} onChange={(e) => onChange(e.target.value.slice(0, max))} placeholder={placeholder} rows={rows}
    style={{ ...inputStyle, resize: 'vertical' }} />
);

/** Today in the user's own time zone, as YYYY-MM-DD (not UTC: an evening in the US is already tomorrow in UTC). */
export const localToday = () => { const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };

export const fmtDate =(v: string | null | undefined) => (v ? new Date(v.length === 10 ? `${v}T00:00:00` : v).toLocaleDateString() : '-');
export const fmtDateTime = (v: string | null | undefined) => (v ? new Date(v).toLocaleString() : '-');
export const fmtSize = (b?: number | null) => (!b ? '-' : b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(1)} KB` : `${(b / 1048576).toFixed(1)} MB`);

/** Records filed to a placeholder that count towards it (not archived). */
export function filedState(item: Item, records: IsfRecord[]): { label: string; color: string; bg: string; done: boolean } {
  const s = placeholderState(item, records);
  const look: Record<typeof s.kind, [string, string]> = {
    na: [C.textMuted, C.greyLight], sponsor: [C.purple, C.purpleLight], expected: [C.redDark, C.redLight], partial: [C.amberDark, C.amberLight], filed: [C.greenDark, C.greenLight],
  };
  return { label: s.label, color: look[s.kind][0], bg: look[s.kind][1], done: s.done };
}

/** Badge for a record's expiry: expired (red), within 30 days (amber), within 60 days (light amber); null otherwise. */
export function expiryBadge(r: IsfRecord, today: string) {
  const level = expiryLevel(r, today);
  if (!level) return null;
  const d = daysBetween(today, r.expiry_date!);
  return level === 'expired' ? <Badge text={`Expired ${fmtDate(r.expiry_date)}`} color={C.redDark} bg={C.redLight} />
    : <Badge text={`Expires in ${d} day${d === 1 ? '' : 's'}`} color={C.amberDark} bg={level === 'soon' ? C.amberLight : C.bg} />;
}
