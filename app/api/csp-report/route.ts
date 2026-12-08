// OWASP A02: receives Content-Security-Policy violation reports (lib/csp.ts) and writes a short line
// to the server log for review. Public by necessity (browsers send reports without credentials); nothing is stored,
// bodies are capped, and the response is always 204.
const MAX_BYTES = 8_192;

type Report = Record<string, unknown>;
const pick = (r: Report) => ({
  page: String(r["document-uri"] ?? r.documentURL ?? "").slice(0, 200),
  directive: String(r["effective-directive"] ?? r.effectiveDirective ?? r["violated-directive"] ?? "").slice(0, 60),
  blocked: String(r["blocked-uri"] ?? r.blockedURL ?? "").slice(0, 200),
});

export async function POST(req: Request) {
  try {
    const text = (await req.text()).slice(0, MAX_BYTES);
    const body = JSON.parse(text) as unknown;
    // Two formats: { "csp-report": {...} } (report-uri) or [{ type, body: {...} }] (Reporting API).
    const reports: Report[] = Array.isArray(body)
      ? body.slice(0, 10).map((x) => ((x as { body?: Report }).body ?? {}))
      : [((body as { "csp-report"?: Report })["csp-report"] ?? {})];
    for (const r of reports) console.warn("CSP violation", JSON.stringify(pick(r)));
  } catch {
    /* malformed reports are ignored */
  }
  return new Response(null, { status: 204 });
}
