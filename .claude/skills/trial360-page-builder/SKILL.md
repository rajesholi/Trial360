---
name: trial360-page-builder
description: Trial360 OS design system and UI conventions (the look of the platform page, homepage and TMF360 page) — colour tokens, Reddit Sans type, glass cards, pill buttons, navItem, modal, badge, card, field/input, table, sidebar/top bar, public page header/footer, plus the UX rules. Load before building or restyling any page, panel, component, email or export.
---

# Trial360 OS — Page Builder Skill

Load this before building any page, panel, or component. **Full spec: `docs/design-system.md`.** Every new page,
public or in the product, uses this one design (owner decision 2026-11-23). Copy from the reference pages:

- Public page: `public/trial360.html` (header, hero, glass cards, navy closing card, wordmark footer), `public/landing.html`.
- Product screen: `app/platform/Dashboard.tsx`; sidebar and top bar in `app/platform/page.tsx`.
- Admin / internal: `app/admin/_kit/theme.ts` and `app/admin/_kit/ui.tsx` (reuse the kit, don't copy it).

## Colour Tokens — Always Use These
```typescript
const C = {
  ink: '#1F2B4D', inkSoft: '#4A5370', inkFaint: '#5F6784', muted: '#8A91A8',
  navy: '#1C2748', navyLight: '#25335E',
  brand: '#F1590F',            // decoration only: dashes, icons, gauges, glows, "360"/"OS"
  orange: '#C9470A', orangeDark: '#9A3412', peach: '#FDF3EC', peachBorder: '#F6D3BC',
  bg: '#FBF8F5', bgSoft: '#F7F7FA', bgCard: '#FFFFFF',
  border: '#E3E6EE', borderStrong: '#CBD0DB', divider: '#EEF0F5',
  green: '#1F7A4A', greenBar: '#22A562', greenLight: '#E3F4EA',
  red: '#B4232C', redBar: '#D6323B', redLight: '#FDECEC',
  amber: '#93590A', amberBar: '#E0920F', amberLight: '#FFF4E0',
  blue: '#2349A8', blueBar: '#2F5BD3', blueLight: '#EAF0FD',
};
const FONT = "'Reddit Sans', system-ui, -apple-system, 'Segoe UI', sans-serif";
const SHADOW = '0 18px 36px -26px rgba(31,43,77,.42), 0 4px 10px -6px rgba(31,43,77,.10)';
const BTN = 'linear-gradient(180deg,#E2652B 0%,#C9480F 100%)';
const NAVY_BG = 'radial-gradient(60% 140% at 100% 100%, rgba(241,89,15,.30), transparent 60%), linear-gradient(120deg,#1C2748 0%,#25335E 100%)';
```
Load the font on the screen: `<link rel="stylesheet" href="/fonts/fonts.css" />`. Never use the old palette
(`#F97316`, `#EA580C`, `#0F1E3D`, `#111827`, `#E5E7EB`).

## navItem Function (glass app sidebar; full version in app/site360/SiteSidebar.tsx)
```typescript
// TONE: one house-palette colour per page id (see design-system.md, glass sidebar).
const navItem = (id: string, label: string, icon: string, badge?: number) => {
  const on = panel === id;
  return (
    <button key={id} onClick={() => setPanel(id as Panel)} aria-current={on ? 'page' : undefined}
      style={{ display:'flex', alignItems:'center', gap:'10px', padding:'9px 12px', borderRadius:'999px', border:'none',
        cursor:'pointer', width:'100%', textAlign:'left' as const, fontSize:'14px', fontFamily:FONT,
        background: on ? C.peach : 'transparent', color: on ? C.orange : C.inkSoft, fontWeight: on ? 700 : 500,
        boxShadow: on ? 'inset 0 0 0 1px rgba(241,89,15,.28)' : 'none' }}>
      <i className={`ti ${icon}`} style={{ fontSize:'18px', color: TONE[id] ?? C.muted }} />
      <span style={{ flex:1 }}>{label}</span>
      {badge ? <span style={{ fontSize:'11px', padding:'1px 8px', borderRadius:'999px', background:C.brand, color:'#fff', fontWeight:700 }}>{badge}</span> : null}
    </button>
  );
};
```
Section label above a group: 11px, weight 700, uppercase, letter-spacing .07em, colour `#7A819B`.

## Modal Pattern
```typescript
const modal = (title:string, onClose:()=>void, children:React.ReactNode, onSave:()=>void, saving=false) => (
  <div style={{ position:'fixed', inset:0, background:'rgba(31,43,77,0.45)', zIndex:1000,
    display:'flex', alignItems:'center', justifyContent:'center', padding:'20px' }}>
    <div style={{ background:C.bgCard, borderRadius:'20px', padding:'26px', width:'100%', maxWidth:'520px',
      maxHeight:'85vh', overflowY:'auto', boxShadow:'0 30px 60px -30px rgba(31,43,77,.5)', fontFamily:FONT }}>
      <div style={{ display:'flex', justifyContent:'space-between', marginBottom:'18px' }}>
        <div style={{ fontSize:'18px', fontWeight:700, color:C.ink, letterSpacing:'-0.02em' }}>{title}</div>
        <button onClick={onClose} aria-label="Close" style={{ background:'none', border:'none', fontSize:'22px', cursor:'pointer', color:C.muted }}>×</button>
      </div>
      {children}
      <div style={{ display:'flex', gap:'10px', marginTop:'20px' }}>
        <button onClick={onClose} style={{ flex:1, padding:'11px', border:`1px solid ${C.borderStrong}`, borderRadius:'999px',
          background:C.bgCard, cursor:'pointer', fontSize:'14px', fontWeight:600, color:C.ink, fontFamily:FONT }}>Cancel</button>
        <button onClick={onSave} disabled={saving} style={{ flex:2, padding:'11px', background:BTN, color:'#fff', border:'none',
          borderRadius:'999px', cursor:'pointer', fontSize:'14px', fontWeight:600, fontFamily:FONT, opacity:saving?0.7:1,
          boxShadow:'0 10px 22px -12px rgba(201,71,10,.8)' }}>{saving ? 'Saving...' : 'Save'}</button>
      </div>
    </div>
  </div>
);
```
Put the "What happens next:" line inside `children`, above the buttons.

## Badge / Status Pill Pattern
```typescript
const badge = (text:string, color:string, bg:string) => (
  <span style={{ fontSize:'11.5px', fontWeight:700, padding:'3px 10px', borderRadius:'999px', color, background:bg,
    whiteSpace:'nowrap' as const }}>{text}</span>
);
// e.g. badge('Final', C.green, C.greenLight), badge('Missing', C.red, C.redLight), badge('Expiring', C.amber, C.amberLight)
```

## Card Pattern
```typescript
const card = (extra:React.CSSProperties={}): React.CSSProperties => ({
  background:C.bgCard, border:`1px solid ${C.border}`, borderRadius:'20px', padding:'20px 22px', boxShadow:SHADOW, ...extra,
});
```
Stat card: 40px tinted icon tile (radius 12), number 32 to 36px weight 760 in `C.ink`, label 13px `C.inkFaint` below.
Navy feature band (scores, closing call to action): `background: NAVY_BG`, radius 22, white text, gauges/accents in `C.brand`.

## Field + Input Pattern
```typescript
const field = (label:string, el:React.ReactNode) => (
  <div style={{ marginBottom:'14px' }}>
    <label style={{ fontSize:'13px', fontWeight:600, color:C.ink, display:'block', marginBottom:'6px' }}>{label}</label>
    {el}
  </div>
);
const input = (value:string, onChange:(v:string)=>void, placeholder='', type='text') => (
  <input type={type} value={value} onChange={e=>onChange(e.target.value)} placeholder={placeholder}
    style={{ width:'100%', fontSize:'14px', padding:'11px 14px', border:`1px solid ${C.borderStrong}`, borderRadius:'12px',
      outline:'none', fontFamily:FONT, color:C.ink, boxSizing:'border-box' as const }} />
);
```

## Table Pattern
```typescript
const tableHead = (cols:string[]) => (
  <thead><tr style={{ borderBottom:`1px solid ${C.border}`, background:C.bgSoft }}>
    {cols.map(h => <th key={h} style={{ textAlign:'left', padding:'12px 14px', fontSize:'11px', fontWeight:700,
      color:C.inkFaint, textTransform:'uppercase', letterSpacing:'.05em' }}>{h}</th>)}
  </tr></thead>
);
// cells: padding 12px 14px, fontSize 13px, colour C.inkSoft; rows divided by 1px C.divider; empty value shows '-'
```

## Sidebar Structure (product apps): the glass sidebar (owner 2026-12-05)
Full spec: `docs/design-system.md` section 4, "App sidebar: glass sidebar". Copy, do not reinvent:
`app/site360/SiteSidebar.tsx` (Site360, all features) or the sidebar in `app/platform/page.tsx` (TMF360, look + fold only).
- Floating clear-glass panel (radius 26, white gradient .62/.38/.52, blur 22 saturate 1.7, white rim) over two soft
  glows (orange top-left, blue lower). 232 to 248px open, folds to a 76px icon strip with a round white edge button;
  folded = 34px tinted icon tiles + glass tooltip on hover, state remembered in `localStorage`.
- Pill links (999px); every page has its own house-palette icon colour (related pages share one); active = peach pill
  + orange text; hover/active via a `<style>` rule on a `data-*` attribute. Sub-pages on tree lines, foldable parent.
- Counts: red pill for safety, outlined pill otherwise. Section labels 11px uppercase bold `#7A819B`. Scrollbar hidden.
- Site360 also has: site header, Ctrl+K page search, user card (Support ticket, Sign out). Do not add those to TMF360
  unless the owner asks. Admin portals keep the navy sidebar from `app/admin/_kit/ui.tsx`.

## Top Bar Structure (product apps)
- Height 56px, frosted glass with a faint peach start (see `app/platform/page.tsx` header).
- Left: logo mark `/images/home/logo-mark.png` (32px) + product wordmark (21px, "360" in `C.brand`) + subtitle 12.5px.
- Right: 34px pill buttons (13.5px navy text, `1.5px solid #DDE0E8`), active = peach + orange, 6px gaps.
- Must fit one line at 1366px and 1440px. Shrink, never drop: below 1500px hide the subtitle, below 1440px secondary
  buttons icon only (name as `aria-label` + `title`), long email truncates with the full value on hover.
- Site360's top bar has no email or Sign out (they are in the sidebar user card); TMF360 keeps them.

## Public Page Structure
Copy `public/trial360.html`: floating glass header, warm hero (`#FFF7F1` with orange/blue glows), eyebrow with orange
dash, headings in Reddit Sans 700 to 760, glass cards over glows, navy glass closing card, four-column footer, navy
wordmark band. Works at 390px wide. Respect `prefers-reduced-motion`.

## Writing on Screen
- No em dashes (—) users can see: `·` between values, ` | ` in tab titles, `-` for no value, else comma/colon/full stop.
- No "TMF Reference Model" (or its version) on public pages.
- Plain, true claims only.

## UX Patterns — Always Apply (from Montrium teardown)
- "What happens next" text before every consequential action
- Inline validation — red messages under required fields, submit disabled until valid
- Unsaved-changes guard on forms — Cancel / Discard / Save prompt
- Friendly empty states — illustration + hint for next action
- Live counters — completeness recalculates instantly
- Drill-through — from counts to filtered lists
- Character counters on long text fields (64,000 char limit)
- Async job feedback — toast notifications for background operations

## New Page Checklist
- [ ] 'use client'; at top
- [ ] Import supabase from correct relative path (or call /api/v1 via apiFetch for new TMF360 work)
- [ ] Define C colour tokens from this skill (new palette) and load `/fonts/fonts.css`
- [ ] Define Panel type
- [ ] All state variables declared with TypeScript types
- [ ] loadData function with error handling
- [ ] Loading state shown
- [ ] Empty state for every panel with no data
- [ ] No Tailwind className anywhere (Tabler icon classes `ti ti-*` are fine)
- [ ] No hardcoded hex values in JSX
- [ ] No window.confirm() or window.alert() — use styled modals
- [ ] "What happens next" statements on all consequential actions
- [ ] No visible em dashes; works at 390px; shown to the owner on localhost before pushing
