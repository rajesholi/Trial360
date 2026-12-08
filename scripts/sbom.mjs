// OWASP A03 / SOC 2 CC7.1: CycloneDX SBOM of the production dependencies, one per release.
// Usage: node scripts/sbom.mjs [version-label]  ->  docs/validation/sbom/sbom-<label>.cdx.json
// Uses npm's built-in `npm sbom` (no extra dependency). Attach the file to the release record.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";

const label = (process.argv[2] || new Date().toISOString().slice(0, 10)).replace(/[^\w.-]/g, "_");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const json = execFileSync(npm, ["sbom", "--sbom-format", "cyclonedx", "--omit", "dev", "--package-lock-only"],
  { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, shell: process.platform === "win32" });
const sbom = JSON.parse(json);
mkdirSync("docs/validation/sbom", { recursive: true });
const out = `docs/validation/sbom/sbom-${label}.cdx.json`;
const text = JSON.stringify(sbom, null, 2) + "\n";
writeFileSync(out, text);
const sha = createHash("sha256").update(text).digest("hex");
console.log(`${out}: ${sbom.components?.length ?? 0} components, sha256 ${sha}`);
