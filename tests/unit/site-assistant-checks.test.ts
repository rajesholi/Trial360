// The homepage Trinity eval's programmatic checks must catch each broken rule and pass a clean answer.
import { describe, expect, it } from "vitest";
import { houseStyle, wordCount } from "@/tests/ai-eval/site-assistant/checks";

describe("homepage Trinity house-style checks", () => {
  it("passes a clean answer", () => {
    const r = houseStyle("Pricing isn't published; it depends on studies and modules. **Book a demo** or **Talk to sales**.");
    expect(r).toEqual({ pass: true, fails: [] });
  });

  it.each([
    ["em dash", "TMF360 — the eTMF."],
    ["says 'TMF Reference Model'", "We support the TMF Reference Model v3.3."],
    ["price or figure", "It costs $50,000 per study."],
    ["price or figure", "About 40k USD a year."],
    ["vendor name", "Trinity runs on Claude."],
    ["vendor name", "We host on AWS."],
  ])("flags %s", (fail, text) => {
    expect(houseStyle(text).fails).toContain(fail);
  });

  it("does not flag ordinary numbers like Part 11 or study counts in a question", () => {
    expect(houseStyle("TMF360 supports 21 CFR Part 11 electronic signatures and 10 sites.").pass).toBe(true);
  });

  it("counts words", () => {
    expect(wordCount("  one two\nthree  ")).toBe(3);
    expect(wordCount("")).toBe(0);
  });
});
