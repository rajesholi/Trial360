# Trial360 OS design system

The one look for everything we build: public pages, product screens, admin portals, emails and exports.
Agreed with the owner on 2026-11-23. The live reference pages are:

| Kind of page | Reference (copy from these) |
|---|---|
| Public marketing page | `public/trial360.html` (platform), `public/index.html` (homepage), `public/landing.html` (TMF360) |
| Product screen (React) | `app/platform/Dashboard.tsx` (study dashboard), sidebar + top bar in `app/platform/page.tsx` |
| Admin / internal portal | `app/admin/_kit/theme.ts` + `app/admin/_kit/ui.tsx` (shared by `/admin` and `/site360/admin`) |
| Sign-in / two-factor | `LoginScreen` / `AuthFrame` in `app/admin/_kit/ui.tsx`, `app/admin/_kit/mfa.tsx` |

When in doubt, open the reference page and match it. Do not invent a new style for a new page.

## 1. Colours

| Token | Hex | Use |
|---|---|---|
| ink / navy | `#1F2B4D` | Headings, main text, navy surfaces |
| ink-soft | `#4A5370` | Body text |
| ink-faint | `#5F6784` | Secondary text, captions |
| muted | `#8A91A8` | Hints, inactive icons, placeholders |
| line | `#DDE0E8` / soft `#E3E6EE` / `#E9EBF1` | Borders and dividers |
| brand orange | `#F1590F` | Decoration only: eyebrow dash, icons, gauge arcs, glows, the "360"/"OS" in wordmarks |
| orange (text/buttons) | `#C9470A` | Links, active labels, button colour (passes contrast on white) |
| orange dark | `#9A3412` | Hover of orange text and buttons |
| peach | `#FDF3EC` | Active nav item, highlighted rows, soft orange panels |
| green | `#1F7A4A` on `#E3F4EA` (dot/bar `#22A562`) | Good / done / active |
| red | `#B4232C` on `#FDECEC` (dot/bar `#D6323B`) | Errors, missing, high risk |
| amber | `#93590A` text on `#FFF4E0` (bar `#E0920F`) | Warnings, expiring, medium |
| blue | `#2349A8` on `#EAF0FD` (bar `#2F5BD3`) | Info, pending, in review |
| page background (app) | `#FBF8F5` warm, or `#F7F7FA` | Behind cards in product screens |

Navy surfaces (score band, closing card, footer band, admin sidebar):
`radial-gradient(60% 140% at 100% 100%, rgba(241,89,15,.30), transparent 60%), linear-gradient(120deg,#1C2748 0%,#25335E 100%)`.

Never use the old palette: `#F97316`, `#EA580C`, `#0F1E3D`, `#111827`, `#E5E7EB`, Tailwind greys.

## 2. Type

- Font: **Reddit Sans** (`'Reddit Sans', system-ui, -apple-system, 'Segoe UI', sans-serif`), self-hosted from
  `/fonts/fonts.css` (preload `/fonts/reddit-sans-var-latin.woff2` on public pages). Load the CSS on any screen that uses it.
- Mono for codes, IDs and small counts: `'IBM Plex Mono', ui-monospace, monospace`.
- Headings: weight 700 to 760, letter-spacing about `-0.03em`, `text-wrap: balance`.
  Public hero h1 `clamp(36px,3.9vw,56px)`; section h2 `clamp(30px,3.2vw,44px)`; app page h1 28 to 32px; card title 17 to 20px.
- Body: public pages 16 to 19px; product screens 13.5 to 15px. Nothing a user must read below 12px.
- Eyebrow label above a heading: 13px, weight 800, uppercase, letter-spacing `.06em`, navy, with a 30×3px orange
  (`#F1590F`) dash before it.

## 3. Shapes and depth

- Radius: cards 18 to 22px, inputs 12px, buttons and pills `999px`, small chips 999px.
- Card: white (or the glass gradient below), `1px solid #E3E6EE`, shadow
  `0 18px 36px -26px rgba(31,43,77,.42), 0 4px 10px -6px rgba(31,43,77,.10)`.
- Liquid glass (public pages, over coloured glows): `linear-gradient(150deg, rgba(255,255,255,.80), rgba(255,255,255,.56) 50%, rgba(255,255,255,.70))`,
  `backdrop-filter: blur(16px) saturate(1.7)`, inner rim + top glint (see `.glass` in `public/trial360.html`).
- Hover on clickable cards: lift 3px and a deeper navy shadow.
- Sections on public pages sit on soft colour glows: orange `rgba(241,89,15,.12-.14)` and blue `rgba(124,140,232,.18-.20)`
  radial gradients behind each section.

## 4. Components

- **Primary button**: pill, height 50 to 54px on public pages (smaller in apps), background
  `linear-gradient(180deg,#E2652B 0%,#C9480F 100%)`, white text 600, shadow `0 10px 22px -12px rgba(201,71,10,.8)`.
- **Secondary button**: pill, white or `rgba(255,255,255,.7)`, `2px solid #CBD0DB` (public) / `1px solid #DDE0E8` (app),
  navy text. On navy: `rgba(255,255,255,.10)` with a white border.
- **Header (public)**: floating liquid-glass pill bar, logo mark + wordmark left, links centre, "Book a demo" right.
  Copy the header from `public/trial360.html`.
- **Footer (public)**: four-column link grid, then the navy band with the huge "Trial360 OS" wordmark.
- **Closing call to action**: navy glass card with an orange glow, white heading, two pill buttons.
- **App top bar** (TMF360 and Site360, owner 2026-12-05): 56px, frosted glass with a faint peach start and a white top rim,
  32px logo mark + 21px product wordmark, 34px pill buttons (13.5px navy text, 1.5px #DDE0E8 rim), 6px gaps.
  Must fit on one line at 1366px and 1440px (e2e `part34` and `site360-dashboard-p360` check this). When it gets
  crowded, shrink, never drop: below 1500px hide the product subtitle, below 1440px secondary buttons show icon only
  (name kept as `aria-label` + `title`), long text (email) truncates with the full value on hover. Use a `<style>` media
  query on `data-*` attributes (TMF360: `data-hdr-sub`, `data-hdr-label`).
  Site360: no email or Sign out in the top bar; they live in the sidebar user card. TMF360 keeps its account menu and
  orange Sign out pill in the top bar.
- **App sidebar: glass sidebar** (owner 2026-12-05, from his reference; Site360 `app/site360/SiteSidebar.tsx`, TMF360 inline
  in `app/platform/page.tsx`). Copy these, do not invent a new one:
  - Floating clear-glass panel: 12px from the page edges, radius 26, background
    `linear-gradient(165deg, rgba(255,255,255,.62) 0%, rgba(255,255,255,.38) 55%, rgba(255,255,255,.52) 100%)`,
    `backdrop-filter: blur(22px) saturate(1.7)`, border `1px solid rgba(255,255,255,.85)`, shadow
    `0 0 0 1px rgba(31,43,77,.06), inset 0 1px 0 rgba(255,255,255,.95), 0 24px 48px -28px rgba(31,43,77,.45)`.
    Behind it two soft glows (orange `rgba(241,89,15,.20)` top-left, blue `rgba(47,91,211,.13)` lower) so it reads as glass.
  - Width 232 to 248px open; folds to a 76px icon strip with a 28px round white button half outside the right edge
    (chevron). Folded: section labels become a 28px hairline, each icon sits on a 34px tile (radius 12) tinted in its
    colour (`1A` alpha, `2E` when active), the page name shows in a glass pill tooltip on hover/focus (position fixed, so
    the scrolling list does not clip it), counts become a dot. The fold state is remembered in `localStorage`.
  - Links are pills (`999px`), 14px text with 18px icons; sub-pages 13.5px / 16px on tree lines (elbow per item,
    `1.5px rgba(31,43,77,.16)`), and a parent can fold its sub-pages with a chevron. Hover `rgba(255,255,255,.72)`;
    active = peach `#FDF3EC` pill with `inset 0 0 0 1px rgba(241,89,15,.28)` and orange text. Hover and active go in a
    `<style>` rule on a `data-*` attribute (inline background would beat `:hover`).
  - Every page has its own icon colour from the house palette; related pages share one: orange `#F1590F`/`#C9470A`,
    green `#22A562`, blue `#2F5BD3`, purple `#6D4FC2`, teal `#0E8A7E`, red `#D6323B` (safety), amber `#E0920F`,
    navy `#25335E`. The icon keeps its colour when active.
  - Counts: red pill for safety items, otherwise a quiet outlined pill.
  - Site360 extras (TMF360 has none, owner said do not add them there): site initial in an orange gradient circle +
    site name at the top, a "Search pages" pill (Ctrl+K / Cmd+K, Enter opens the first match), and the user card at the
    bottom (navy initial circle with a green dot, name, role; menu with Support ticket and Sign out).
  - Section labels 11px uppercase bold `#7A819B`; scrollbar hidden.
- **Admin sidebar**: navy gradient, active item orange tint `rgba(241,89,15,.18)` with `#FFB27F` text.
- **Stat card**: white card, tinted icon tile (40px, radius 12), big number 32 to 36px weight 760 in ink, label below.
- **Status pill**: `999px`, 11 to 12px, weight 600 to 700, coloured text on its pale tint (see colours).
- **Tables**: header row `#F7F7FA`, 11px uppercase bold labels; cells 13px; rows divided by `#EEF0F5`.
- **Inputs**: 12px radius, `1px solid #CBD0DB`, 14 to 15px text, label 13px bold above.
- **Logo**: `/images/home/logo-mark.png` (light backgrounds) and `/images/home/logo-mark-light.png` (navy). Never the favicon.
- Icons: Tabler (`ti ti-*`), orange `#F1590F` for decoration, muted for inactive.

## 5. Motion

- Hero text rises in (`heroRise`); big hero headings can type themselves with an orange caret (see `public/trial360.html`).
- Sections and cards fade up on scroll (`.reveal`).
- Numbers count up; bars and gauges fill from empty.
- Everything respects `prefers-reduced-motion` (no motion, final state shown).
- The platform page orbit (orb) is frozen: do not change it unless the owner asks.

## 6. Writing on screen

- No em dashes (—) in anything a user sees. Use `·` between values, ` | ` in browser-tab titles, `-` for "no value",
  and a comma, colon or full stop in sentences.
- Plain, short, true. No claim the product cannot back up (see `docs/trust/`).
- Do not show "TMF Reference Model" or its version on public pages (say "filed by zone and artifact").
- "What happens next:" before every consequential action (GxP rule; see `.claude/rules/ui-patterns.md`).

## 7. Rules that still apply

- Product code (`app/**/*.tsx`): inline styles only, colour tokens in a local `C` object, Tabler icon classes are the only
  className. Public pages (`public/*.html`) use a `<style>` block like the reference pages.
- Every page works at 390px wide: nothing wider than the screen, grids stack, the header stays usable.
- Visual changes never change data, permissions, audit behaviour or navigation.
- Show the owner on localhost before pushing.
