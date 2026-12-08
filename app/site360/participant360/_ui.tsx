'use client';
// Participant360 staff screens in Site360 (Part 46): house design tokens and small parts (docs/design-system.md).
import type { CSSProperties, ReactNode } from 'react';
import SiteSidebar, { type SidebarGroup } from '../SiteSidebar';

export const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', muted: '#8A91A8',
  navy: '#1C2748', navyLight: '#25335E',
  brand: '#F1590F', orange: '#C9470A', orangeDark: '#9A3412', peach: '#FDF3EC', peachBorder: '#F6D3BC',
  bg: '#FBF8F5', bgSoft: '#F7F7FA', bgCard: '#FFFFFF',
  border: '#E3E6EE', borderStrong: '#CBD0DB', divider: '#EEF0F5',
  green: '#1F7A4A', greenLight: '#E3F4EA', red: '#B4232C', redLight: '#FDECEC',
  amber: '#93590A', amberLight: '#FFF4E0', blue: '#2349A8', blueLight: '#EAF0FD',
};
export const FONT = "'Reddit Sans', system-ui, -apple-system, 'Segoe UI', sans-serif";
export const SHADOW = '0 18px 36px -26px rgba(31,43,77,.42), 0 4px 10px -6px rgba(31,43,77,.10)';
export const BTN = 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)';

export const card = (extra: CSSProperties = {}): CSSProperties => ({
  background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: '20px', padding: '20px 22px', boxShadow: SHADOW, ...extra,
});

export const inputStyle: CSSProperties = {
  width: '100%', fontSize: '14px', padding: '10px 13px', border: `1px solid ${C.borderStrong}`, borderRadius: '12px',
  outline: 'none', fontFamily: FONT, color: C.ink, boxSizing: 'border-box', background: C.bgCard,
};

export function Badge({ text, color, bg }: { text: string; color: string; bg: string }) {
  return <span style={{ fontSize: '11.5px', fontWeight: 700, padding: '3px 10px', borderRadius: '999px', color, background: bg, whiteSpace: 'nowrap' }}>{text}</span>;
}

export const STATUS: Record<string, { label: string; color: string; bg: string }> = {
  draft: { label: 'Draft', color: C.amber, bg: C.amberLight },
  published: { label: 'Published', color: C.green, bg: C.greenLight },
  retired: { label: 'Retired', color: C.inkFaint, bg: C.bgSoft },
  discarded: { label: 'Discarded', color: C.red, bg: C.redLight },
};
export const StatusBadge = ({ status }: { status: string }) => {
  const s = STATUS[status] ?? STATUS.draft;
  return <Badge text={s.label} color={s.color} bg={s.bg} />;
};

export function Button({ children, onClick, kind = 'secondary', disabled, type = 'button', small, title }: {
  children: ReactNode; onClick?: () => void; kind?: 'primary' | 'secondary' | 'danger' | 'ghost'; disabled?: boolean;
  type?: 'button' | 'submit'; small?: boolean; title?: string;
}) {
  const base: CSSProperties = {
    padding: small ? '6px 13px' : '10px 18px', borderRadius: '999px', fontSize: small ? '12.5px' : '14px', fontWeight: 600,
    cursor: disabled ? 'not-allowed' : 'pointer', fontFamily: FONT, opacity: disabled ? 0.55 : 1, display: 'inline-flex',
    alignItems: 'center', gap: '6px', whiteSpace: 'nowrap',
  };
  const kinds: Record<string, CSSProperties> = {
    primary: { background: BTN, color: '#fff', border: 'none', boxShadow: '0 10px 22px -12px rgba(201,71,10,.8)' },
    secondary: { background: C.bgCard, color: C.ink, border: `1px solid ${C.borderStrong}` },
    danger: { background: C.bgCard, color: C.red, border: `1px solid ${C.red}` },
    ghost: { background: 'transparent', color: C.orange, border: 'none', padding: small ? '6px 6px' : '10px 8px' },
  };
  return <button type={type} onClick={onClick} disabled={disabled} title={title} style={{ ...base, ...kinds[kind] }}>{children}</button>;
}

export function Field({ label, children, hint, error }: { label: string; children: ReactNode; hint?: string; error?: string }) {
  return (
    <label style={{ display: 'block', marginBottom: '14px' }}>
      <span style={{ fontSize: '13px', fontWeight: 600, color: C.ink, display: 'block', marginBottom: '6px' }}>{label}</span>
      {children}
      {hint && !error && <span style={{ display: 'block', fontSize: '12px', color: C.muted, marginTop: '4px' }}>{hint}</span>}
      {error && <span style={{ display: 'block', fontSize: '12px', color: C.red, marginTop: '4px' }}>{error}</span>}
    </label>
  );
}

export function Notice({ tone = 'info', children }: { tone?: 'info' | 'error' | 'success' | 'warn'; children: ReactNode }) {
  const t = { info: [C.blue, C.blueLight], error: [C.red, C.redLight], success: [C.green, C.greenLight], warn: [C.amber, C.amberLight] }[tone];
  return <div role={tone === 'error' ? 'alert' : 'status'} style={{ fontSize: '13.5px', color: t[0], background: t[1], padding: '10px 14px', borderRadius: '12px', marginBottom: '14px', lineHeight: 1.5 }}>{children}</div>;
}

export function NextStep({ children }: { children: ReactNode }) {
  return <p style={{ fontSize: '13px', color: C.inkSoft, background: C.bgSoft, border: `1px solid ${C.divider}`, borderRadius: '12px', padding: '10px 13px', margin: '6px 0 0', lineHeight: 1.5 }}><strong style={{ color: C.ink }}>What happens next:</strong> {children}</p>;
}

export function Modal({ title, onClose, children, footer, width = 520 }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number }) {
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(31,43,77,0.45)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
      <div role="dialog" aria-modal="true" aria-label={title} style={{ background: C.bgCard, borderRadius: '20px', padding: '24px 26px', width: '100%', maxWidth: `${width}px`, maxHeight: '88vh', overflowY: 'auto', boxShadow: '0 30px 60px -30px rgba(31,43,77,.5)', fontFamily: FONT, color: C.ink }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <div style={{ fontSize: '18px', fontWeight: 700, letterSpacing: '-0.02em' }}>{title}</div>
          <button type="button" onClick={onClose} aria-label="Close" style={{ background: 'none', border: 'none', fontSize: '22px', cursor: 'pointer', color: C.muted }}>×</button>
        </div>
        {children}
        {footer && <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end', marginTop: '18px', flexWrap: 'wrap' }}>{footer}</div>}
      </div>
    </div>
  );
}

/** The Participant360 staff pages (Part 47) with the Site360 glass sidebar (owner 2026-12-05): look and fold only.
 *  Each page is its own page; the sidebar keeps the study this page was opened for (?study=<uuid>, Part 61) and asks
 *  onLeave first (Questionnaires: unsaved changes). The sidebar stays in view under the 50px top bar. */
const P360_NAV: SidebarGroup[] = [{ label: 'Participant360', items: [
  { key: 'p360followup', label: 'Follow-up', icon: 'ti-phone-call', href: '/site360/participant360/follow-up' },
  { key: 'p360alerts', label: 'Safety alerts', icon: 'ti-alert-triangle', href: '/site360/participant360/alerts' },
  { key: 'questionnaires', label: 'Questionnaires', icon: 'ti-clipboard-text', href: '/site360/participant360/questionnaires' },
  { key: 'p360schedules', label: 'Schedules', icon: 'ti-calendar-time', href: '/site360/participant360/schedules' },
  { key: 'p360reports', label: 'Reports', icon: 'ti-chart-bar', href: '/site360/participant360/reports' },
]}];
const P360_KEY = { 'follow-up': 'p360followup', alerts: 'p360alerts', questionnaires: 'questionnaires', schedules: 'p360schedules', reports: 'p360reports' } as const;

export function P360Layout({ active, onLeave, maxWidth, children }: {
  active: keyof typeof P360_KEY; onLeave?: (href: string) => boolean; maxWidth: string; children: ReactNode;
}) {
  const key = P360_KEY[active];
  return (
    <div style={{ display: 'flex', alignItems: 'flex-start' }}>
      <div style={{ position: 'sticky', top: '50px', height: 'calc(100vh - 50px)', display: 'flex', flexShrink: 0, zIndex: 5 }}>
        <SiteSidebar label="Participant360 navigation" search={false} groups={P360_NAV} active={key} badge={() => 0}
          onSelect={(item) => {
            if (item.key === key || !item.href) return;
            const study = new URLSearchParams(window.location.search).get('study');
            const href = study ? `${item.href}?study=${encodeURIComponent(study)}` : item.href;
            if (onLeave && !onLeave(href)) return;
            window.location.href = href;
          }} />
      </div>
      <main style={{ flex: 1, minWidth: 0 }}>
        <div style={{ maxWidth, margin: '0 auto', padding: '26px 20px 60px' }}>{children}</div>
      </main>
    </div>
  );
}

export const dateText =(iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '-');

/** Days until a licence expires (negative = expired), or null when there is no expiry date. */
export function licenceDays(expires: string | null | undefined): number | null {
  if (!expires) return null;
  const end = new Date(`${expires}T23:59:59`);
  return Math.floor((end.getTime() - Date.now()) / 86_400_000);
}
