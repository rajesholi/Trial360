import type { NextConfig } from "next";
import { SITE_URL, VERCEL_PRODUCTION_HOST } from "./lib/siteUrl";
import { contentSecurityPolicy } from "./lib/csp";

const nextConfig: NextConfig = {
  // pdf.js finds its worker file next to itself; bundling it into server chunks breaks that
  // (server-side text extraction, Part 12a). The browser viewer is unaffected.
  serverExternalPackages: ["pdfjs-dist"],
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "kjrimkgzjssoxsymaicg.supabase.co",
      },
    ],
  },
  // Pages opened on Vercel's production alias move to the public address, so users, sessions and sign-up links
  // live on one domain. API routes stay reachable on the alias (webhooks and crons may be pointed at it).
  async redirects() {
    return [{
      source: "/:path((?!api/).*)",
      has: [{ type: "host", value: VERCEL_PRODUCTION_HOST }],
      destination: `${SITE_URL}/:path`,
      permanent: false,
    }];
  },
  // Part 32e (D146): browser security headers on every route (HSTS comes from the host). A full script/style CSP
  // needs a separate review of inline styles and the PDF viewer.
  async headers() {
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
        // OWASP A02: the full policy (lib/csp.ts), enforced since 2026-11-11 after a report-only release and an e2e run
        // of 19 suites with one known, caught violation. Blocked items are still reported to /api/csp-report.
        { key: "Content-Security-Policy", value: contentSecurityPolicy(process.env.NEXT_PUBLIC_SUPABASE_URL, { development: process.env.NODE_ENV === "development" }) },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    }];
  },
};

export default nextConfig;