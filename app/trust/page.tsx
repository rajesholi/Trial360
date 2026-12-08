"use client";
// Part 32d (D137): public trust page. States only what is true today (docs/trust/, question bank); details are in the
// evidence pack, shared under NDA on request.
import { useState } from "react";

const C = {
  orange: "#F97316", orangeLight: "#FFF7ED", navy: "#0F1E3D", bg: "#F8FAFC", bgCard: "#FFFFFF", border: "#E5EDF6",
  text: "#111827", textSec: "#374151", textMuted: "#6B7280", green: "#10B981", greenLight: "#ECFDF5",
  amber: "#B45309", amberLight: "#FFFBEB", red: "#991B1B", white: "#FFFFFF",
};
// External uptime monitor's public page (docs/enterprise/uptime-monitoring.md); until it is set, the health check.
const STATUS_PAGE = process.env.NEXT_PUBLIC_STATUS_PAGE_URL || "";

const CONTROLS: [string, string][] = [
  ["Audit trail", "Written by the database for every change, with user, server time, old and new values and reason. Append-only and hash-chained; verified at every release."],
  ["Electronic signatures", "Password re-check for every signature; user ID and password at the first signature of a session; meaning, signer and server time bound to the exact file version and its hash."],
  ["Access control", "Personal accounts, row-level security on every table, access per study, site and TMF section, blinded records, two-factor sign-in, account lockout after failed passwords."],
  ["Data integrity", "Every file stored once with a SHA-256 hash, never overwritten; new versions are new records; scheduled integrity re-checks."],
  ["Records retention", "Retention policies and legal holds per study; records are never purged by the system; signed archive packages."],
  ["Inspection", "Time-limited, read-only inspector sessions with an access code, download controls and a full activity log."],
  ["Releases", "Every release passes automated unit, integration and end-to-end tests and an installation check on production; customers see each release's validation impact."],
];

const STATUS: [string, string, "ok" | "partial" | "no"][] = [
  ["eTMF Exchange Mechanism (EMS) v1.0.2", "Export and import validated against the current official schema; transfers keep metadata, versions and audit events", "ok"],
  ["21 CFR Part 11 / EU Annex 11", "Clause-by-clause matrices available under NDA", "ok"],
  ["Validation package", "Validation plan, IQ/OQ/PQ protocol, automated IQ and OQ, traceability of every requirement; customer PQ in a pilot", "partial"],
  ["SOC 2 / ISO 27001", "Not yet held. Our hosting providers hold SOC 2 Type II reports", "no"],
  ["Independent penetration test", "Not yet performed", "no"],
  ["Data residency", "Hosted in the USA; dedicated EU deployment on the roadmap", "partial"],
];

const SUBPROCESSORS: [string, string, string][] = [
  ["Supabase", "Database, authentication, file storage", "USA (us-east-1)"],
  ["Vercel", "Application hosting", "USA (iad1)"],
  ["Resend", "Transactional e-mail (no document content)", "Provider-managed"],
  ["Anthropic", "AI assistance, only for capabilities an organisation switches on", "Provider-managed"],
  ["GitHub", "Source code (no customer data)", "Provider-managed"],
];

export default function TrustPage() {
  const [f, setF] = useState({ name: "", email: "", company: "", job_title: "", message: "", website: "" });
  const [state, setState] = useState<"idle" | "sending" | "sent">("idle");
  const [error, setError] = useState("");
  const ready = f.name.trim().length >= 2 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.email.trim()) && f.company.trim().length >= 2 && state === "idle";

  async function send() {
    setState("sending"); setError("");
    const res = await fetch("/api/trust-request", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ...f, job_title: f.job_title || undefined, message: f.message || undefined, website: f.website || undefined }) });
    const body = await res.json().catch(() => null);
    if (res.ok) setState("sent"); else { setError(body?.error?.message ?? "Could not send the request"); setState("idle"); }
  }

  const section = { background: C.bgCard, border: `0.5px solid ${C.border}`, borderRadius: "12px", padding: "20px 22px", marginBottom: "16px" };
  const h2 = { fontSize: "16px", fontWeight: 700, color: C.text, margin: "0 0 10px" };
  const input = { width: "100%", fontSize: "13px", padding: "8px 10px", border: `0.5px solid ${C.border}`, borderRadius: "8px", boxSizing: "border-box" as const, fontFamily: "inherit" };
  const pill = (s: "ok" | "partial" | "no") => ({ fontSize: "10px", fontWeight: 700, padding: "3px 9px", borderRadius: "20px", whiteSpace: "nowrap" as const,
    color: s === "ok" ? C.green : s === "partial" ? C.amber : C.red, background: s === "ok" ? C.greenLight : s === "partial" ? C.amberLight : C.orangeLight });

  return (
    <div style={{ minHeight: "100vh", background: C.bg, fontFamily: "-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif" }}>
      <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@tabler/icons-webfont@2.47.0/tabler-icons.min.css" integrity="sha384-PwEnNZvp50/uDLtKrd1s2D4Xe/y+fCVtEigigjik/PgHlDXUF1uJ32m7guk/XWYV" crossOrigin="anonymous" />
      <div style={{ background: C.navy, color: C.white, padding: "36px 20px" }}>
        <div style={{ maxWidth: "900px", margin: "0 auto" }}>
          <div style={{ fontSize: "13px", opacity: 0.8 }}>Trial360 OS · TMF360</div>
          <h1 style={{ fontSize: "28px", margin: "6px 0 8px" }}>Trust &amp; compliance</h1>
          <p style={{ fontSize: "14px", opacity: 0.85, margin: 0, maxWidth: "640px" }}>
            How TMF360 protects Trial Master File records, what is in place today and what is still in progress. We would
            rather tell you about a gap than have you find it.
          </p>
        </div>
      </div>
      <div style={{ maxWidth: "900px", margin: "0 auto", padding: "24px 20px" }}>
        <div style={section}>
          <h2 style={h2}>Where we stand today</h2>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
            <tbody>
              {STATUS.map(([what, detail, s]) => (
                <tr key={what} style={{ borderBottom: `0.5px solid ${C.border}` }}>
                  <td style={{ padding: "9px 6px", fontWeight: 600, color: C.text, width: "34%" }}>{what}</td>
                  <td style={{ padding: "9px 6px", color: C.textSec }}>{detail}</td>
                  <td style={{ padding: "9px 6px", textAlign: "right" }}><span style={pill(s)}>{s === "ok" ? "In place" : s === "partial" ? "In progress" : "Not yet"}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={section}>
          <h2 style={h2}>Controls in the product</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: "12px" }}>
            {CONTROLS.map(([t, d]) => (
              <div key={t} style={{ border: `0.5px solid ${C.border}`, borderRadius: "10px", padding: "12px 14px" }}>
                <div style={{ fontSize: "13px", fontWeight: 700, color: C.text, marginBottom: "4px" }}><i className="ti ti-shield-check" style={{ color: C.orange }} /> {t}</div>
                <div style={{ fontSize: "12px", color: C.textSec, lineHeight: 1.5 }}>{d}</div>
              </div>
            ))}
          </div>
        </div>

        <div style={section}>
          <h2 style={h2}>Hosting and subprocessors</h2>
          <p style={{ fontSize: "12px", color: C.textMuted, margin: "0 0 8px" }}>All connections use TLS (TLS 1.3 negotiated) with HSTS. Data is encrypted at rest by the hosting provider.</p>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
            <thead><tr style={{ textAlign: "left", color: C.textMuted, fontSize: "11px" }}><th style={{ padding: "6px" }}>Provider</th><th style={{ padding: "6px" }}>Purpose</th><th style={{ padding: "6px" }}>Location</th></tr></thead>
            <tbody>{SUBPROCESSORS.map(([p, u, l]) => (
              <tr key={p} style={{ borderTop: `0.5px solid ${C.border}` }}><td style={{ padding: "8px 6px", fontWeight: 600 }}>{p}</td><td style={{ padding: "8px 6px", color: C.textSec }}>{u}</td><td style={{ padding: "8px 6px", color: C.textSec }}>{l}</td></tr>
            ))}</tbody>
          </table>
        </div>

        <div style={section}>
          <h2 style={h2}>Request the evidence pack</h2>
          <p style={{ fontSize: "13px", color: C.textSec, margin: "0 0 12px" }}>
            Part 11 and Annex 11 matrices, standards alignment, validation plan and reports, traceability matrix, security
            architecture, release and exit procedures. Shared after a mutual NDA.
          </p>
          {state === "sent" ? (
            <div role="status" style={{ fontSize: "13px", color: C.green, background: C.greenLight, borderRadius: "8px", padding: "10px 12px" }}>Thank you. We will reply by e-mail with the NDA.</div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "10px" }}>
              <label style={{ fontSize: "11px", fontWeight: 600, color: C.textSec }}>Name *<input aria-label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} style={input} /></label>
              <label style={{ fontSize: "11px", fontWeight: 600, color: C.textSec }}>Work e-mail *<input aria-label="Work e-mail" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} style={input} /></label>
              <label style={{ fontSize: "11px", fontWeight: 600, color: C.textSec }}>Company *<input aria-label="Company" value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} style={input} /></label>
              <label style={{ fontSize: "11px", fontWeight: 600, color: C.textSec }}>Job title<input aria-label="Job title" value={f.job_title} onChange={(e) => setF({ ...f, job_title: e.target.value })} style={input} /></label>
              <label style={{ fontSize: "11px", fontWeight: 600, color: C.textSec, gridColumn: "1 / -1" }}>What do you need?<textarea aria-label="Message" value={f.message} maxLength={2000} onChange={(e) => setF({ ...f, message: e.target.value })} style={{ ...input, minHeight: "70px" }} /></label>
              <input aria-hidden="true" tabIndex={-1} autoComplete="off" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} style={{ position: "absolute", left: "-9999px" }} />
              {error && <div role="alert" style={{ gridColumn: "1 / -1", fontSize: "12px", color: C.red }}>{error}</div>}
              <div style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", gap: "10px" }}>
                <button onClick={send} disabled={!ready} style={{ padding: "10px 18px", background: C.orange, color: C.white, border: "none", borderRadius: "8px", fontSize: "13px", fontWeight: 600, cursor: ready ? "pointer" : "default", opacity: ready ? 1 : 0.5 }}>
                  {state === "sending" ? "Sending…" : "Request evidence pack"}
                </button>
                <span style={{ fontSize: "11px", color: C.textMuted }}>What happens next: we e-mail you an NDA; once signed, the pack follows.</span>
              </div>
            </div>
          )}
        </div>
        <p style={{ fontSize: "11px", color: C.textMuted, textAlign: "center" }}>Service status: {STATUS_PAGE
          ? <a href={STATUS_PAGE} style={{ color: C.orange }}>status page with uptime history</a>
          : <a href="/api/status" style={{ color: C.orange }}>live health check</a>}</p>
      </div>
    </div>
  );
}
