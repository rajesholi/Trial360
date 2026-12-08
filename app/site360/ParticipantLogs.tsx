'use client';
// Part 65c (docs/part65-plan.md): the screening log and the enrolment log (identification code list) on the
// Participants page. Shown to site staff only; the database checks the role again and audits every print and export.
// Filing a printed log in the ISF is done by a person through normal ISF filing.
import { useState } from 'react';
import { apiFetch, ApiClientError, authHeaders } from '../../lib/api/client';

const FONT = "'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif";
const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', brand: '#F1590F',
  bgCard: '#FFFFFF', border: '#E3E6EE', divider: '#EEF0F5', red: '#B4232C', redLight: '#FDECEC',
};
const SHADOW = '0 18px 36px -26px rgba(31,43,77,.42), 0 4px 10px -6px rgba(31,43,77,.10)';
const secondaryBtn: React.CSSProperties = { fontSize: '12.5px', fontWeight: 600, fontFamily: FONT, padding: '6px 12px', background: C.bgCard, color: C.ink, border: '1px solid #DDE0E8', borderRadius: '999px', cursor: 'pointer', whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: '6px' };
const PRINT_CSS = 'body{font-family:"Reddit Sans",system-ui,sans-serif;color:#1F2B4D;margin:24px}h1{font-size:20px;margin:0 0 4px}p{color:#5F6784;font-size:12px;margin:0 0 6px}'
  + 'table{width:100%;border-collapse:collapse;font-size:12px;margin-top:12px}th,td{border:1px solid #CBD0DB;padding:6px 8px;text-align:left;vertical-align:top}th{background:#F7F7FA}';

type Log = 'screening' | 'enrolment';
const TITLE: Record<Log, string> = { screening: 'Screening log', enrolment: 'Enrolment log (identification code list)' };
const ABOUT: Record<Log, string> = {
  screening: 'Everyone screened: screening start, consent date, outcome and the reason for a screen failure.',
  enrolment: 'Everyone enrolled: code, name, consent date and enrolment date. Links each code to a name.',
};
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export default function ParticipantLogs({ siteId, studyId, studyCode, siteName }: { siteId: string; studyId: string; studyCode: string; siteName: string }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const q = (log: Log, format: 'print' | 'csv') => `/site360/participant-logs?site_id=${encodeURIComponent(siteId)}&study_id=${encodeURIComponent(studyId)}&log=${log}&format=${format}`;

  async function print(log: Log) {
    setError('');
    // Open the window first (in the click), so pop-up blockers allow it.
    const w = window.open('', '_blank');
    if (!w) { setError('Your browser blocked the print window. Allow pop-ups for this site and try again.'); return; }
    setBusy(`${log}-print`);
    try {
      const data = await apiFetch<{ columns: string[]; rows: Record<string, unknown>[]; sha256: string }>(q(log, 'print'));
      const head = data.columns.map((c) => `<th>${esc(c)}</th>`).join('');
      const body = data.rows.length ? data.rows.map((r) => `<tr>${data.columns.map((c) => `<td>${esc(r[c])}</td>`).join('')}</tr>`).join('')
        : `<tr><td colspan="${data.columns.length}">No participants yet.</td></tr>`;
      w.document.write(`<!DOCTYPE html><html><head><title>${esc(TITLE[log])} ${esc(studyCode)}</title><link rel="stylesheet" href="/fonts/fonts.css"><style>${PRINT_CSS}</style></head>`
        + `<body><h1>${esc(TITLE[log])} · ${esc(studyCode)}</h1><p>${esc(siteName)} · printed ${esc(new Date().toLocaleString())} · ${data.rows.length} participant(s)</p>`
        + `<p>Confidential: contains participant names. Keep with the Investigator Site File; do not send to the sponsor.</p>`
        + `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table><p style="margin-top:12px">SHA-256 of the data: ${esc(data.sha256)}</p></body></html>`);
      w.document.close();
      w.focus();
      w.print();
    } catch (e) {
      w.close();
      setError(e instanceof ApiClientError ? e.message : 'The log could not be prepared. Please try again.');
    }
    setBusy('');
  }

  async function csv(log: Log) {
    setError(''); setBusy(`${log}-csv`);
    try {
      const res = await fetch(`/api/v1${q(log, 'csv')}`, { headers: await authHeaders() });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error?.message ?? 'The download failed');
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? `${log}_log.csv`;
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url; a.download = name; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The download failed');
    }
    setBusy('');
  }

  return (
    <div style={{ background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: '20px', boxShadow: SHADOW, padding: '16px 20px', fontFamily: FONT, color: C.ink }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '15px', fontWeight: 700 }}><i className="ti ti-list-details" style={{ fontSize: '18px', color: C.brand }} />Participant logs</div>
      <div style={{ fontSize: '12.5px', color: C.inkFaint, marginTop: '4px' }}>For site staff only. They contain names, so sponsor and monitor roles can&apos;t open them. Each print or download is recorded in the audit trail. File a signed copy in the ISF as usual.</div>
      {(['screening', 'enrolment'] as Log[]).map((log) => (
        <div key={log} style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', padding: '10px 0 0', marginTop: '10px', borderTop: `1px solid ${C.divider}` }}>
          <div style={{ flex: 1, minWidth: '240px' }}>
            <div style={{ fontSize: '13.5px', fontWeight: 650 }}>{TITLE[log]}</div>
            <div style={{ fontSize: '12.5px', color: C.inkSoft }}>{ABOUT[log]}</div>
          </div>
          <button onClick={() => void print(log)} disabled={!!busy} aria-label={`Print ${TITLE[log]}`} style={{ ...secondaryBtn, opacity: busy ? 0.6 : 1 }}><i className="ti ti-printer" style={{ fontSize: '14px' }} />{busy === `${log}-print` ? 'Preparing...' : 'Print'}</button>
          <button onClick={() => void csv(log)} disabled={!!busy} aria-label={`Download ${TITLE[log]} as CSV`} style={{ ...secondaryBtn, opacity: busy ? 0.6 : 1 }}><i className="ti ti-download" style={{ fontSize: '14px' }} />{busy === `${log}-csv` ? 'Preparing...' : 'CSV'}</button>
        </div>
      ))}
      {error && <div role="alert" style={{ marginTop: '10px', padding: '9px 12px', borderRadius: '12px', background: C.redLight, color: C.red, fontSize: '13px' }}>{error}</div>}
    </div>
  );
}
