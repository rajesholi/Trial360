'use client';
// Site360 sidebar (owner 2026-12-05): a floating clear-glass panel in the house colours. Folds to an icon strip (labels
// on hover), a page search (Ctrl+K / Cmd+K), groups that fold with tree lines for their sub-pages, and the user card at
// the bottom. The layout follows the owner's reference; the colours, type and active state are the house design.
import { useEffect, useRef, useState } from 'react';

export type SidebarItem = { key: string; label: string; icon: string; href?: string; children?: SidebarItem[] };
export type SidebarGroup = { label: string; items: SidebarItem[] };

const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', muted: '#8A91A8', label: '#7A819B',
  navy: '#1C2748', brand: '#F1590F', orange: '#C9470A', peach: '#FDF3EC',
  border: '#E3E6EE', line: 'rgba(31,43,77,.16)', red: '#D6323B', green: '#22A562', white: '#FFFFFF',
};
const FONT = "'Reddit Sans',system-ui,-apple-system,'Segoe UI',sans-serif";
const EASE = 'cubic-bezier(.2,.7,.2,1)';
const OPEN_W = 248, SHUT_W = 76;
const STORE = 's360-sidebar-collapsed';
// Counts that need action now show as a red pill; other counts as a quiet outlined pill.
const URGENT = new Set(['safety', 'p360alerts']);
// Each page has its own icon colour (owner 2026-12-05), from the house palette; related pages share a family.
const TONE: Record<string, string> = {
  dashboard: '#F1590F', activation: '#22A562', studies: '#F1590F', users: '#2F5BD3',
  isf: '#2F5BD3', participants: '#6D4FC2', p360followup: '#0E8A7E', p360alerts: '#D6323B', questionnaires: '#E0920F',
  supplies: '#C9470A', safety: '#D6323B', monitoring: '#2F5BD3', payments: '#22A562',
  tasks: '#E0920F', messages: '#0E8A7E', queries: '#6D4FC2', team: '#25335E',
  p360schedules: '#2F5BD3', p360reports: '#22A562', visits: '#2F5BD3', deviations: '#B4232C', sourcedocs: '#25335E', summary: '#F1590F',
  // Participant360 portal (/participant360): dashboard, messages and settings reuse the colours above.
  activities: '#2F5BD3', diary: '#6D4FC2',
  // ISF (/site360/isf)
  index: '#2F5BD3', records: '#0E8A7E', reviews: '#22A562', inspections: '#C9470A', audit: '#25335E', archived: '#6D4FC2', settings: '#E0920F', trinity: '#F1590F',
};

const CSS = `
[data-s360-nav]{background:transparent;transition:background .15s,color .15s}
[data-s360-nav]:hover{background:rgba(255,255,255,.72)}
[data-s360-nav][data-on]{background:${C.peach};box-shadow:inset 0 0 0 1px rgba(241,89,15,.28)}
[data-s360-side] button:focus-visible,[data-s360-side] input:focus-visible{outline:2px solid ${C.navy};outline-offset:2px}
[data-s360-search]:focus-within{background:rgba(255,255,255,.9)!important;border-color:rgba(241,89,15,.45)!important}
@media (prefers-reduced-motion:reduce){[data-s360-side] *{transition:none!important}}
`;

// site, search and user are optional: the ISF uses the look and the fold only (owner 2026-12-05).
// Fold button names, so a page in another language (the Participant360 portal in Spanish) can pass its own.
const EN_TEXT = { fold: 'Fold sidebar', unfold: 'Unfold sidebar', foldSub: 'Fold sub-pages', unfoldSub: 'Unfold sub-pages' };

export default function SiteSidebar({ groups, active, badge, onSelect, site, user, search = true, label = 'Site360 navigation', onSupport, onSignOut, storeKey = STORE, text = EN_TEXT, glows = true }: {
  groups: SidebarGroup[];
  active: string;
  badge: (key: string) => number;
  onSelect: (item: SidebarItem) => void;
  site?: { name: string; code?: string | null };
  user?: { name: string; role?: string | null; email?: string | null };
  search?: boolean;
  label?: string;
  onSupport?: () => void;
  onSignOut?: () => void;
  storeKey?: string;
  text?: typeof EN_TEXT;
  glows?: boolean; // off where the page already has its own glows (the Participant360 portal)
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [folded, setFolded] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [isMac, setIsMac] = useState(false);
  const [menu, setMenu] = useState(false);
  const [tip, setTip] = useState<{ text: string; top: number; left: number } | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const userRef = useRef<HTMLDivElement>(null);

  // The account menu closes on a click anywhere outside it, or on Escape.
  useEffect(() => {
    if (!menu) return;
    const away = (e: MouseEvent) => { if (!userRef.current?.contains(e.target as Node)) setMenu(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
    document.addEventListener('mousedown', away); document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [menu]);

  // Remembered fold state and the shortcut label are read after mount (the server render has no window).
  useEffect(() => {
    const t = setTimeout(() => {
      setCollapsed(localStorage.getItem(storeKey) === '1');
      setIsMac(/mac/i.test(navigator.platform || navigator.userAgent));
    }, 0);
    return () => clearTimeout(t);
  }, [storeKey]);
  const toggle = (to = !collapsed) => { setCollapsed(to); setTip(null); setMenu(false); localStorage.setItem(storeKey, to ? '1' : '0'); };

  // Ctrl+K / Cmd+K opens the search, unfolding the sidebar if needed.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (search && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCollapsed(false); localStorage.setItem(storeKey, '0');
        setTimeout(() => searchRef.current?.focus(), 0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [search, storeKey]);

  const all = groups.flatMap((g) => g.items.flatMap((i) => [i, ...(i.children ?? [])]));
  const q = query.trim().toLowerCase();
  const matches = q ? all.filter((i) => i.label.toLowerCase().includes(q)) : [];
  const go = (i: SidebarItem) => { setTip(null); setMenu(false); onSelect(i); };

  const showTip = (e: React.MouseEvent | React.FocusEvent, text: string) => {
    if (!collapsed) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setTip({ text, top: r.top + r.height / 2, left: r.right + 12 });
  };
  const tipProps = (text: string) => ({ onMouseEnter: (e: React.MouseEvent) => showTip(e, text), onMouseLeave: () => setTip(null),
    onFocus: (e: React.FocusEvent) => showTip(e, text), onBlur: () => setTip(null) });

  const pill = (key: string, n: number) => URGENT.has(key)
    ? <span style={{ fontSize: '11px', fontWeight: 700, padding: '1px 8px', borderRadius: '999px', background: C.red, color: C.white, fontVariantNumeric: 'tabular-nums' }}>{n}</span>
    : <span style={{ fontSize: '11px', fontWeight: 700, padding: '1px 8px', borderRadius: '999px', color: C.inkSoft, border: `1px solid ${C.line}`, background: 'rgba(255,255,255,.6)', fontVariantNumeric: 'tabular-nums' }}>{n}</span>;

  // One page link. sub = a page under a parent (smaller, on the tree line).
  const link = (item: SidebarItem, sub = false) => {
    const on = active === item.key;
    const n = badge(item.key);
    return (
      <button key={item.key} data-s360-nav="" data-on={on ? '' : undefined} aria-current={on ? 'page' : undefined}
        aria-label={collapsed ? (n ? `${item.label} (${n})` : item.label) : undefined} onClick={() => go(item)} {...tipProps(item.label)}
        style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: '10px', width: '100%', border: 'none', cursor: 'pointer', textAlign: 'left',
          justifyContent: collapsed ? 'center' : 'flex-start', padding: collapsed ? '3px 0' : (sub ? '7px 10px' : '9px 12px'),
          borderRadius: '999px', fontFamily: FONT, fontSize: sub ? '13.5px' : '14px', lineHeight: 1.3,
          color: on ? C.orange : C.inkSoft, fontWeight: on ? 700 : 500 }}>
        {collapsed
          ? <span style={{ width: sub ? '30px' : '34px', height: sub ? '30px' : '34px', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
              background: `${TONE[item.key] ?? C.muted}${on ? '2E' : '1A'}` }}>
              <i aria-hidden="true" className={`ti ${item.icon}`} style={{ fontSize: sub ? '16px' : '18px', color: TONE[item.key] ?? C.muted }} />
            </span>
          : <i aria-hidden="true" className={`ti ${item.icon}`} style={{ fontSize: sub ? '16px' : '18px', color: TONE[item.key] ?? C.muted, flexShrink: 0 }} />}
        {!collapsed && <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>}
        {!collapsed && n > 0 && pill(item.key, n)}
        {collapsed && n > 0 && <span aria-hidden="true" style={{ position: 'absolute', top: '0px', left: sub ? 'calc(50% + 9px)' : 'calc(50% + 11px)', width: '9px', height: '9px', borderRadius: '50%',
          background: URGENT.has(item.key) ? C.red : C.brand, boxShadow: '0 0 0 2px rgba(255,255,255,.9)' }} />}
      </button>
    );
  };

  // A page with sub-pages: the page itself, a fold arrow, and the sub-pages on tree lines.
  const parent = (item: SidebarItem) => {
    const kids = item.children ?? [];
    const open = !folded.has(item.key);
    const flip = () => setFolded((s) => { const n = new Set(s); if (n.has(item.key)) n.delete(item.key); else n.add(item.key); return n; });
    return (
      <div key={item.key}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '2px' }}>
          <div style={{ flex: 1, minWidth: 0 }}>{link(item)}</div>
          {!collapsed && (
            <button onClick={flip} aria-expanded={open} aria-controls={`s360-sub-${item.key}`} aria-label={open ? text.foldSub : text.unfoldSub}
              data-s360-nav="" style={{ width: '30px', height: '30px', flexShrink: 0, border: 'none', borderRadius: '50%', cursor: 'pointer', color: C.muted, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <i aria-hidden="true" className="ti ti-chevron-up" style={{ fontSize: '15px', transform: open ? 'none' : 'rotate(180deg)', transition: `transform .2s ${EASE}` }} />
            </button>
          )}
        </div>
        {open && (
          <div id={`s360-sub-${item.key}`} role="group" aria-label={`${item.label} pages`}
            style={collapsed ? { display: 'flex', flexDirection: 'column', gap: '1px', margin: '2px 0 4px' } : { margin: '1px 0 4px 21px' }}>
            {kids.map((k, i) => collapsed ? link(k, true) : (
              <div key={k.key} style={{ position: 'relative', paddingLeft: '16px' }}>
                {/* Tree line: an elbow into each sub-page, and a straight line on to the next one. */}
                <span aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, height: '50%', width: '12px', borderLeft: `1.5px solid ${C.line}`, borderBottom: `1.5px solid ${C.line}`, borderBottomLeftRadius: '9px' }} />
                {i < kids.length - 1 && <span aria-hidden="true" style={{ position: 'absolute', left: 0, top: 0, bottom: 0, borderLeft: `1.5px solid ${C.line}` }} />}
                {link(k, true)}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  const initial = (s: string) => (s.trim()[0] || '?').toUpperCase();
  const glass: React.CSSProperties = {
    background: 'linear-gradient(165deg, rgba(255,255,255,.62) 0%, rgba(255,255,255,.38) 55%, rgba(255,255,255,.52) 100%)',
    backdropFilter: 'blur(22px) saturate(1.7)', WebkitBackdropFilter: 'blur(22px) saturate(1.7)',
    border: '1px solid rgba(255,255,255,.85)', borderRadius: '26px',
    boxShadow: '0 0 0 1px rgba(31,43,77,.06), inset 0 1px 0 rgba(255,255,255,.95), 0 24px 48px -28px rgba(31,43,77,.45), 0 6px 14px -8px rgba(31,43,77,.12)',
  };

  return (
    <aside data-s360-side="" aria-label={label} style={{ position: 'relative', width: `${collapsed ? SHUT_W + 26 : OPEN_W + 26}px`, flexShrink: 0, padding: '12px 14px 12px 12px',
      boxSizing: 'border-box', display: 'flex', transition: `width .28s ${EASE}`, fontFamily: FONT, zIndex: 20 }}>
      <style>{CSS}</style>
      {/* Soft glows behind the glass, so the panel reads as glass on the plain page background. */}
      {glows && <div aria-hidden="true" style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}>
        <div style={{ position: 'absolute', width: '260px', height: '260px', left: '-90px', top: '40px', borderRadius: '50%', background: 'radial-gradient(circle, rgba(241,89,15,.20), transparent 65%)' }} />
        <div style={{ position: 'absolute', width: '280px', height: '280px', left: '-40px', bottom: '60px', borderRadius: '50%', background: 'radial-gradient(circle, rgba(47,91,211,.13), transparent 65%)' }} />
      </div>}

      <div style={{ ...glass, position: 'relative', flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        {/* Fold button, half outside the panel's right edge. */}
        <button onClick={() => toggle()} aria-label={collapsed ? text.unfold : text.fold} aria-expanded={!collapsed}
          style={{ position: 'absolute', right: '-14px', top: '26px', zIndex: 2, width: '28px', height: '28px', borderRadius: '50%', border: `1px solid ${C.border}`, background: C.white, color: C.ink,
            cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 6px 14px -6px rgba(31,43,77,.35)' }}>
          <i aria-hidden="true" className="ti ti-chevron-left" style={{ fontSize: '15px', transform: collapsed ? 'rotate(180deg)' : 'none', transition: `transform .25s ${EASE}` }} />
        </button>

        {/* Site */}
        {site && <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: collapsed ? '16px 0 10px' : '16px 18px 10px 16px', justifyContent: collapsed ? 'center' : 'flex-start' }}>
          <span aria-hidden="true" style={{ width: '42px', height: '42px', borderRadius: '50%', flexShrink: 0, background: 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)', color: C.white,
            display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '18px', fontWeight: 760, boxShadow: '0 10px 22px -10px rgba(201,71,10,.85), inset 0 1px 1px rgba(255,255,255,.4)' }}>{initial(site.name)}</span>
          {!collapsed && (
            <div style={{ minWidth: 0 }}>
              <div title={site.name} style={{ fontSize: '15px', fontWeight: 700, color: C.ink, letterSpacing: '-0.01em', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{site.name}</div>
              <div style={{ fontSize: '12.5px', color: C.inkFaint, marginTop: '1px' }}>{site.code ? `Site ${site.code}` : 'Site workspace'}</div>
            </div>
          )}
        </div>}
        {!site && <div style={{ height: '10px' }} />}

        {/* Search */}
        {search && <div style={{ padding: collapsed ? '4px 0 6px' : '4px 14px 6px', display: 'flex', justifyContent: 'center' }}>
          {collapsed ? (
            <button data-s360-nav="" aria-label="Search pages" onClick={() => { toggle(false); setTimeout(() => searchRef.current?.focus(), 0); }} {...tipProps('Search pages')}
              style={{ width: '44px', height: '40px', border: 'none', borderRadius: '999px', cursor: 'pointer', color: C.inkSoft, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <i aria-hidden="true" className="ti ti-search" style={{ fontSize: '18px' }} />
            </button>
          ) : (
            <label data-s360-search="" style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%', padding: '0 8px 0 12px', height: '40px', borderRadius: '999px',
              border: '1px solid rgba(31,43,77,.12)', background: 'rgba(255,255,255,.55)', transition: 'background .15s, border-color .15s', cursor: 'text' }}>
              <i aria-hidden="true" className="ti ti-search" style={{ fontSize: '16px', color: C.muted }} />
              <input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search pages" aria-label="Search pages"
                onKeyDown={(e) => { if (e.key === 'Enter' && matches[0]) { go(matches[0]); setQuery(''); } if (e.key === 'Escape') { setQuery(''); e.currentTarget.blur(); } }}
                style={{ flex: 1, minWidth: 0, border: 'none', outline: 'none', background: 'transparent', fontSize: '14px', fontFamily: FONT, color: C.ink }} />
              <kbd style={{ fontFamily: FONT, fontSize: '11px', fontWeight: 600, color: C.inkFaint, background: 'rgba(255,255,255,.8)', border: `1px solid ${C.border}`, borderRadius: '8px', padding: '2px 7px', whiteSpace: 'nowrap' }}>{isMac ? '⌘K' : 'Ctrl K'}</kbd>
            </label>
          )}
        </div>}

        {/* Pages */}
        <nav style={{ flex: 1, minHeight: 0, overflowY: 'auto', scrollbarWidth: 'none', msOverflowStyle: 'none', padding: collapsed ? '0 10px 8px' : '0 10px 8px 12px' }}>
          {q ? (
            <div aria-label="Matching pages" style={{ paddingTop: '6px' }}>
              <p style={{ fontSize: '11px', fontWeight: 700, color: C.label, padding: '8px 12px 6px', margin: 0, textTransform: 'uppercase', letterSpacing: '.07em' }}>Pages</p>
              {matches.length ? matches.map((m) => link(m)) : <div style={{ fontSize: '13.5px', color: C.inkFaint, padding: '8px 12px' }}>No page matches &quot;{query.trim()}&quot;.</div>}
            </div>
          ) : groups.map((g, gi) => (
            <div key={g.label}>
              {collapsed
                ? <div aria-hidden="true" style={{ height: '1px', width: '28px', margin: gi === 0 ? '8px auto' : '12px auto', background: C.line }} />
                : <p style={{ fontSize: '11px', fontWeight: 700, color: C.label, padding: gi === 0 ? '10px 12px 6px' : '16px 12px 6px', margin: 0, textTransform: 'uppercase', letterSpacing: '.07em' }}>{g.label}</p>}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
                {g.items.map((i) => (i.children?.length ? parent(i) : link(i)))}
              </div>
            </div>
          ))}
        </nav>

        {/* User card */}
        {user && <div ref={userRef} style={{ position: 'relative', margin: collapsed ? '0 10px' : '0 14px', padding: collapsed ? '12px 0 14px' : '12px 0 14px', borderTop: `1px solid ${C.line}` }}>
          {menu && (
            <div role="menu" style={{ position: 'absolute', bottom: 'calc(100% - 4px)', left: 0, right: collapsed ? 'auto' : 0, minWidth: '200px', zIndex: 5,
              background: C.white, border: `1px solid ${C.border}`, borderRadius: '16px', padding: '6px', boxShadow: '0 24px 48px -20px rgba(31,43,77,.38), 0 4px 10px -6px rgba(31,43,77,.10)' }}>
              {user.email && <div style={{ fontSize: '12px', color: C.inkFaint, padding: '6px 12px 8px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={user.email}>{user.email}</div>}
              {[{ label: 'Support ticket', icon: 'ti-ticket', act: onSupport }, { label: 'Sign out', icon: 'ti-logout', act: onSignOut }].filter((m) => m.act).map((m) => (
                <button key={m.label} role="menuitem" data-s360-nav="" onClick={() => { setMenu(false); m.act?.(); }}
                  style={{ display: 'flex', alignItems: 'center', gap: '10px', width: '100%', border: 'none', borderRadius: '10px', padding: '9px 12px', cursor: 'pointer', fontFamily: FONT, fontSize: '14px', fontWeight: 500, color: C.ink, textAlign: 'left' }}>
                  <i aria-hidden="true" className={`ti ${m.icon}`} style={{ fontSize: '16px', color: C.muted }} />{m.label}
                </button>
              ))}
            </div>
          )}
          <button onClick={() => { setTip(null); setMenu((m) => !m); }} aria-haspopup="menu" aria-expanded={menu} aria-label={`Account: ${user.name}`} {...tipProps(user.name)}
            data-s360-nav="" style={{ display: 'flex', alignItems: 'center', gap: '11px', width: '100%', border: 'none', borderRadius: '18px', padding: collapsed ? '4px 0' : '6px 6px', cursor: 'pointer', fontFamily: FONT, textAlign: 'left', justifyContent: collapsed ? 'center' : 'flex-start' }}>
            <span aria-hidden="true" style={{ position: 'relative', width: '40px', height: '40px', borderRadius: '50%', background: C.navy, color: C.white, flexShrink: 0,
              display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '16px', fontWeight: 700, boxShadow: 'inset 0 1px 1px rgba(255,255,255,.25)' }}>
              {initial(user.name)}
              <span style={{ position: 'absolute', right: '-1px', bottom: '-1px', width: '11px', height: '11px', borderRadius: '50%', background: C.green, border: '2px solid #FFFFFF' }} />
            </span>
            {!collapsed && (<>
              <span style={{ flex: 1, minWidth: 0 }}>
                <span style={{ display: 'block', fontSize: '14px', fontWeight: 700, color: C.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user.name}</span>
                <span style={{ display: 'block', fontSize: '12.5px', color: C.inkFaint, marginTop: '1px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{user.role || 'Site staff'}</span>
              </span>
              <i aria-hidden="true" className="ti ti-selector" style={{ fontSize: '16px', color: C.muted }} />
            </>)}
          </button>
        </div>}
      </div>

      {/* Label beside an icon when the sidebar is folded (fixed, so the scrolling list does not clip it). */}
      {collapsed && tip && (
        <div role="tooltip" style={{ position: 'fixed', top: tip.top, left: tip.left, transform: 'translateY(-50%)', zIndex: 60, pointerEvents: 'none', whiteSpace: 'nowrap',
          fontSize: '13px', fontWeight: 600, color: C.ink, padding: '6px 12px', borderRadius: '999px', fontFamily: FONT,
          background: 'rgba(255,255,255,.88)', backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)', border: '1px solid rgba(255,255,255,.95)',
          boxShadow: '0 0 0 1px rgba(31,43,77,.08), 0 12px 24px -12px rgba(31,43,77,.4)' }}>{tip.text}</div>
      )}
    </aside>
  );
}
