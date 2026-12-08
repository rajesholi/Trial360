// OWASP A03: every stylesheet or script loaded from a public CDN carries a Subresource Integrity hash, so the browser
// refuses a file whose content differs from the pinned version. Add the hash when adding or upgrading a CDN file:
//   curl -sL <url> | openssl dgst -sha384 -binary | openssl base64 -A
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const CDN = /https:\/\/(cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|unpkg\.com)\/[^"'`\s)]+\.(css|js)\b/g;

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) files(p, out);
    else if (/\.(tsx|ts|html)$/.test(name)) out.push(p);
  }
  return out;
}

describe("Subresource Integrity on CDN assets", () => {
  const all = [...files("app"), ...files("public")];

  it("finds the CDN assets in use", () => {
    expect(all.some((f) => [...readFileSync(f, "utf8").matchAll(CDN)].length > 0)).toBe(true);
  });

  it("every CDN stylesheet or script has a sha384 integrity hash next to it", () => {
    const missing: string[] = [];
    for (const f of all) {
      const text = readFileSync(f, "utf8");
      for (const m of text.matchAll(CDN)) {
        // The hash sits on the same tag, or within a few lines of the URL in a script loader.
        const near = text.slice(Math.max(0, m.index! - 300), m.index! + 300);
        if (!/sha384-[A-Za-z0-9+/=]{64}/.test(near)) missing.push(`${f}: ${m[0]}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
