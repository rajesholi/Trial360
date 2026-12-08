---
paths:
  - "public/**/*.html"
---

# Public pages (details: docs/design-system.md)

DO
- Build every public page in the site design: copy the header, hero, glass cards, navy closing card and wordmark
  footer from `public/trial360.html` (also `public/index.html`, `public/landing.html`). Reddit Sans from `/fonts/fonts.css`.
- Site palette only (navy `#1F2B4D`, orange `#C9470A`, brand `#F1590F` for decoration, peach `#FDF3EC`).
- Works at 390px wide (nothing wider than the screen); respects `prefers-reduced-motion`.
- Show the owner on localhost before pushing.

DO NOT
- Em dashes in visible text or titles (use ` | ` in `<title>`, `·` between values, or a comma/colon/full stop).
- "TMF Reference Model" or its version on any public page.
- Change the platform page orbit (orb) unless the owner asks.
- Claims the product cannot back up (check `docs/trust/`).
