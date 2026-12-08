// TrialFinder condition pages: header, footer and colours, matching public/trialfinder360.html.
// Colours are the TrialFinder ones that pass WCAG AA contrast (darker than the blog's older palette).
import Link from "next/link";
import { F } from "../blog/theme";

export { F };

export const C = {
  ink: "#1F2124", inkSoft: "#5A5D61", inkFaint: "#666963", paper: "#F6F5F1", panel: "#FFFFFF", line: "#DAD8D1", lineSoft: "#E7E5DF",
  orange: "#C2410C", orangeDark: "#9A3412", blue: "#1E3A5C", blueSoft: "#3C5A7D", green: "#276B45", greenPale: "#E5F0E9", amberPale: "#F6ECDD",
};

export const wrap: React.CSSProperties = { maxWidth: 1160, margin: "0 auto", padding: "0 24px" };
const navLink: React.CSSProperties = { color: C.inkSoft, textDecoration: "none", fontSize: 14.5, lineHeight: "24px", display: "inline-block" };

export function TrialsChrome({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ minHeight: "100vh", background: C.paper, color: C.ink, fontFamily: F.sans, lineHeight: 1.6, WebkitFontSmoothing: "antialiased", display: "flex", flexDirection: "column" }}>
      <header style={{ position: "sticky", top: 0, zIndex: 10, background: C.paper, borderBottom: `1px solid ${C.line}` }}>
        <nav aria-label="Main" style={{ ...wrap, display: "flex", alignItems: "center", gap: 24, padding: "14px 24px", flexWrap: "wrap" }}>
          <a href="/trialfinder360.html" style={{ display: "flex", alignItems: "center", gap: 10, textDecoration: "none", color: C.ink }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/favicon.ico" alt="" width={28} height={28} style={{ objectFit: "contain" }} />
            <span style={{ fontWeight: 600, fontSize: 17, letterSpacing: "-0.01em" }}>Trial<span style={{ color: C.orange }}>Finder</span></span>
          </a>
          <div style={{ display: "flex", gap: 22, flexWrap: "wrap", marginLeft: "auto" }}>
            <a href="/trialfinder360.html" style={navLink}>Search trials</a>
            <Link href="/trials" style={{ ...navLink, color: C.ink }}>Browse conditions</Link>
          </div>
        </nav>
      </header>
      <main id="main" style={{ flex: 1 }}>{children}</main>
      <footer style={{ borderTop: `1px solid ${C.line}`, padding: "32px 0" }}>
        <div style={{ ...wrap, display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap", fontSize: 13.5, color: C.inkSoft }}>
          <p style={{ margin: 0, maxWidth: 680 }}>
            For information only. This isn&apos;t medical advice, and the study team decides who can take part. Study data comes from{" "}
            <a href="https://clinicaltrials.gov" target="_blank" rel="noreferrer" style={{ color: C.blue, textDecoration: "underline", textUnderlineOffset: 3, display: "inline-block", lineHeight: "24px" }}>ClinicalTrials.gov</a>, the U.S. National Library of Medicine registry.
          </p>
          <span>&copy; 2026 Trial360 OS</span>
        </div>
      </footer>
    </div>
  );
}
