// OWASP A02 (docs/trust/owasp-self-assessment.md, action 3): the full Content-Security-Policy. Sent report-only in the
// 2026-11-11 release, enforced from the next one. Browsers report anything it blocks to /api/csp-report (Vercel logs).
// Known, harmless report: "script-src eval" when a ZIP or Office file is opened in the browser. JSZip's Node polyfills
// test generator support with Function(...) inside try/catch and fall back when it is refused; JSZip is loaded only
// when needed, so ordinary page loads are clean.
//
// Hosts in use (inventory 2026-11-10):
//   cdn.jsdelivr.net          Tabler icon web font (stylesheet + font files)
//   cdnjs.cloudflare.com      Leaflet map on /trialfinder360.html (script + stylesheet)
//   *.tile.openstreetmap.org  map tiles; nominatim.openstreetmap.org place search (TrialFinder)
//   clinicaltrials.gov        public trial registry API (TrialFinder)
//   fonts.googleapis.com / fonts.gstatic.com  Google Fonts on some static pages
//   <project>.supabase.co     auth, database, storage (https + realtime wss)
// Inline styles are allowed by design (Rule 1). Next.js hydration needs inline scripts until nonces are added.

export function supabaseHost(url: string | undefined): string | null {
  if (!url) return null;
  try { return new URL(url).host; } catch { return null; }
}

/**
 * `development`: `next dev` only. React's development build needs eval (call stacks, fast refresh), as the Next.js
 * CSP guide notes; production builds never get 'unsafe-eval'.
 */
export function contentSecurityPolicy(supabaseUrl: string | undefined, opts: { development?: boolean } = {}): string {
  const sb = supabaseHost(supabaseUrl);
  const supa = sb ? [`https://${sb}`] : [];
  const supaWs = sb ? [`wss://${sb}`] : [];
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", ...(opts.development ? ["'unsafe-eval'"] : []), "https://cdnjs.cloudflare.com"],
    "style-src": ["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net", "https://cdnjs.cloudflare.com", "https://fonts.googleapis.com"],
    "font-src": ["'self'", "data:", "https://cdn.jsdelivr.net", "https://fonts.gstatic.com"],
    "img-src": ["'self'", "data:", "blob:", ...supa, "https://*.tile.openstreetmap.org"],
    "connect-src": ["'self'", ...supa, ...supaWs, "https://clinicaltrials.gov", "https://nominatim.openstreetmap.org"],
    "worker-src": ["'self'", "blob:"],
    "frame-src": ["'self'", "blob:", ...supa],
    "media-src": ["'self'", "blob:", ...supa],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'self'"],
    "report-uri": ["/api/csp-report"],
  };
  return Object.entries(directives).map(([k, v]) => `${k} ${v.join(" ")}`).join("; ");
}
