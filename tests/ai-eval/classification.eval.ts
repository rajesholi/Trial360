// AI classification accuracy study harness (docs/validation/ai-accuracy-protocol.md, SOP-009, DD-071).
// Runs ONLY with AI_EVAL=1 because it calls the AI service and spends API credits:
//   AI_EVAL=1 AI_EVAL_CORPUS=<folder with the documents> npx vitest run --project ai-eval
// Uses the production prompt, schema and post-processing (classificationCall, sortSuggestions, runModel).
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { AI_MODEL, PROMPT_VERSION, classificationCall, runModel, sortSuggestions } from "@/lib/api/ai";
import { csvLine, csvRecords } from "@/lib/csv";
import { score, type Outcome } from "./metrics";

const root = path.resolve(import.meta.dirname, "../..");
const dir = path.join(root, "docs/validation/ai-eval");
const corpus = path.resolve(process.env.AI_EVAL_CORPUS ?? path.join(root, "../tmf360-ai-corpus"));
const REPEATS = 3;

describe.skipIf(process.env.AI_EVAL !== "1")("AI classification accuracy study", () => {
  it("classifies the held-out set and writes results and report", async () => {
    const envLocal = path.join(root, ".env.local");
    if (!process.env.ANTHROPIC_API_KEY && fs.existsSync(envLocal)) process.loadEnvFile(envLocal);
    expect(process.env.ANTHROPIC_API_KEY, "ANTHROPIC_API_KEY is required").toBeTruthy();

    const candidates = csvRecords(fs.readFileSync(path.join(dir, "candidates.csv"), "utf8")).records
      .map((r) => ({ artifact_num: r.artifact_num, artifact_name: r.artifact_name }));
    const known = new Map(candidates.map((c) => [c.artifact_num, c]));
    const manifest = csvRecords(fs.readFileSync(path.join(dir, "manifest.csv"), "utf8")).records;
    expect(manifest.length, "empty manifest").toBeGreaterThan(0);

    // Data-set integrity: every file present with its recorded hash, every label a known artifact.
    const bad: string[] = [];
    for (const m of manifest) {
      const file = path.join(corpus, m.file);
      if (!fs.existsSync(file)) { bad.push(`${m.file}: missing`); continue; }
      if (createHash("sha256").update(fs.readFileSync(file)).digest("hex") !== m.sha256) bad.push(`${m.file}: hash differs`);
      for (const l of m.labels.split(";")) if (!known.has(l)) bad.push(`${m.file}: label ${l} not in candidates`);
    }
    expect(bad, "data set does not match the manifest").toEqual([]);

    const started = new Date().toISOString();
    const versions = new Set<string>();
    const classifyOnce = async (file: string) => {
      try {
        const pdf = new Uint8Array(fs.readFileSync(path.join(corpus, file)));
        const { output, model } = await runModel(classificationCall(pdf, candidates));
        versions.add(model);
        const outsideTaxonomy = output.suggestions.some((s) => !known.has(s.artifact_num));
        // Scored on what the person is shown: hidden guesses under the cut-off are not suggestions (Fix 6).
        const { outcome, suggestions: top } = sortSuggestions(output, known);
        return { predicted: top.map((s) => s.artifact_num), confidences: top.map((s) => s.confidence),
          error: outsideTaxonomy ? "outside taxonomy" : outcome === "not_trial_record" ? "judged not a trial record" : outcome === "no_clear_match" ? "no clear match" : null };
      } catch (e) {
        return { predicted: [], confidences: [], error: (e as Error).message.slice(0, 200) };
      }
    };

    // Three documents at a time; results keep manifest order.
    const results: (Outcome & { confidences: number[] })[] = new Array(manifest.length);
    let next = 0;
    await Promise.all(Array.from({ length: 3 }, async () => {
      while (next < manifest.length) {
        const i = next++, m = manifest[i];
        const r = await classifyOnce(m.file);
        results[i] = { file: m.file, labels: m.labels.split(";"), variant: m.variant || "standard", origin: m.origin, predicted: r.predicted,
          confidence: r.confidences[0] ?? null, error: r.error, confidences: r.confidences };
        console.log(`${i + 1}/${manifest.length} ${m.file}: ${r.predicted[0] ?? r.error}`);
      }
    }));

    const repeat = new Map<string, string[]>();
    for (const [i, m] of manifest.entries()) {
      if (m.repeat !== "y") continue;
      const runs = [results[i].predicted[0] ?? ""];
      for (let k = 1; k < REPEATS; k++) runs.push((await classifyOnce(m.file)).predicted[0] ?? "");
      repeat.set(m.file, runs);
    }

    const s = score(results, repeat);
    const real = score(results.filter((r) => r.origin !== "synthetic"));   // owner decision 2026-10-16: also report without synthetic documents
    const day = started.slice(0, 10);
    fs.writeFileSync(path.join(dir, `results-${day}.csv`), [
      csvLine(["file", "labels", "variant", "suggestion_1", "confidence_1", "suggestion_2", "confidence_2", "suggestion_3", "confidence_3", "hit_at_1", "hit_at_3", "error"]),
      ...results.map((r) => csvLine([r.file, r.labels.join(";"), r.variant,
        r.predicted[0], r.confidences[0], r.predicted[1], r.confidences[1], r.predicted[2], r.confidences[2],
        r.predicted.slice(0, 1).some((p) => r.labels.includes(p)) ? 1 : 0, r.predicted.slice(0, 3).some((p) => r.labels.includes(p)) ? 1 : 0, r.error])),
    ].join("\n") + "\n");

    const p = (x: number) => `${(x * 100).toFixed(1)} %`;
    const yes = (b: boolean) => (b ? "Met" : "**Not met**");
    fs.writeFileSync(path.join(dir, `report-${day}.md`), [
      `# AI classification accuracy study — report ${day}`, "",
      "| | |", "|---|---|",
      `| Result | **${s.pass ? "PASS" : "FAIL"}** against the criteria in ai-accuracy-protocol.md §4 |`,
      `| Started (UTC) | ${started} |`,
      `| Model | ${AI_MODEL} (returned: ${[...versions].join(", ") || "none"}) |`,
      `| Prompt | ${PROMPT_VERSION.classification} |`,
      `| Documents | ${s.n} standard + ${results.length - s.n} variants; ${candidates.length} candidate artifact types |`, "",
      "## Criteria", "", "| Measure | Result | Criterion | |", "|---|---|---|---|",
      `| Top-3 accuracy | ${p(s.top3.p)} (95 % CI ${p(s.top3.low)}–${p(s.top3.high)}) | ≥ 90 %, lower bound ≥ 85 % | ${yes(s.criteria.top3)} |`,
      `| Top-1 accuracy | ${p(s.top1.p)} (95 % CI ${p(s.top1.low)}–${p(s.top1.high)}) | ≥ 80 % | ${yes(s.criteria.top1)} |`,
      `| Types with ≥ 5 documents below 60 % top-3 | ${s.artifacts.filter((a) => a.n >= 5 && a.top3 < 60).map((a) => a.artifact).join(", ") || "none"} | none | ${yes(s.criteria.perArtifact)} |`,
      `| Answers outside the taxonomy | ${results.filter((r) => r.error === "outside taxonomy").length} | 0 | ${yes(s.criteria.outside)} |`,
      `| Top-1 / top-3 excluding synthetic documents (n = ${real.n}) | ${p(real.top1.p)} / ${p(real.top3.p)} | reported only | — |`,
      `| Repeatability (top-1 agreement, ${repeat.size} documents × ${REPEATS}) | ${s.repeatability ?? "—"} % | ≥ 90 % | ${yes(s.criteria.repeatability)} |`, "",
      "## Per artifact type", "", "| Artifact | n | Top-1 % | Top-3 % |", "|---|---|---|---|",
      ...s.artifacts.map((a) => `| ${a.artifact} ${known.get(a.artifact)?.artifact_name ?? ""} | ${a.n} | ${a.top1} | ${a.top3} |`), "",
      "## Variants (reported, not part of the pass decision)", "", "| Variant | n | Top-1 % | Top-3 % |", "|---|---|---|---|",
      ...s.variants.map((v) => `| ${v.variant} | ${v.n} | ${v.top1} | ${v.top3} |`), "",
      "## Calibration (top-1 accuracy by the model's confidence)", "", "| Confidence | n | Top-1 % |", "|---|---|---|",
      ...s.bands.map((b) => `| ${b.band} | ${b.n} | ${b.top1 ?? "—"} |`), "",
      "## Most frequent confusions (label → first suggestion)", "",
      ...(s.confusion.length ? s.confusion.slice(0, 15).map(([k, n]) => `- ${k}: ${n}`) : ["None."]), "",
      "## Errors", "", ...(s.errors.length ? s.errors.map((e) => `- ${e.file}: ${e.error}`) : ["None."]), "",
      "## Review of misses", "", "To be completed by the reviewer: for each miss, label error or model error (protocol §5 step 4).", "",
      "Executed by: ____________________  Reviewed by (QA): ____________________  Date: __________", "",
    ].join("\n"));
  }, 6 * 3600 * 1000);
});
