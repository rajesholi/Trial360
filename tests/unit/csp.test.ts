import { describe, expect, it } from "vitest";
import { contentSecurityPolicy, supabaseHost } from "../../lib/csp";

describe("content security policy", () => {
  const csp = contentSecurityPolicy("https://abc.supabase.co");
  const directive = (name: string) => csp.split("; ").find((d) => d.startsWith(`${name} `)) ?? "";

  it("allows the Supabase project over https and wss", () => {
    expect(directive("connect-src")).toContain("https://abc.supabase.co");
    expect(directive("connect-src")).toContain("wss://abc.supabase.co");
  });

  it("blocks plugins, foreign base URLs, form targets and framing", () => {
    expect(directive("object-src")).toBe("object-src 'none'");
    expect(directive("base-uri")).toBe("base-uri 'self'");
    expect(directive("form-action")).toBe("form-action 'self'");
    expect(directive("frame-ancestors")).toBe("frame-ancestors 'self'");
  });

  it("allows eval only for the development server (React dev build)", () => {
    const dev = contentSecurityPolicy("https://abc.supabase.co", { development: true });
    expect(dev.split("; ").find((d) => d.startsWith("script-src "))).toContain("'unsafe-eval'");
    expect(contentSecurityPolicy("https://abc.supabase.co", { development: false })).not.toContain("unsafe-eval");
  });

  it("never allows eval or arbitrary hosts in production", () => {
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toMatch(/(^|\s)\*(\s|;|$)/);
    expect(csp).not.toContain("http://");
  });

  it("reports to the app's own endpoint", () => {
    expect(directive("report-uri")).toBe("report-uri /api/csp-report");
  });

  it("works without a Supabase URL", () => {
    expect(supabaseHost(undefined)).toBeNull();
    expect(supabaseHost("not a url")).toBeNull();
    expect(contentSecurityPolicy(undefined)).toContain("default-src 'self'");
  });
});
