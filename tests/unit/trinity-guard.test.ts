// Fix 25: Trinity's scope rules and instructions tripwire (lib/api/trinity-guard.ts).
import { describe, expect, it } from "vitest";
import { CANARY, DECLINE, SCOPE_RULES, isDecline, leaksRules, ruleFragments } from "@/lib/api/trinity-guard";

const RULES = [
  "You are Trinity, a TMF specialist assistant inside TMF360, helping the study team understand their Trial Master File.",
  "You only advise. You cannot file, approve, reject, delete or change anything; point the user to Document Intake, QC, the Navigator or TMF Health for that.",
  ...SCOPE_RULES,
].join("\n");
const fragments = ruleFragments(RULES);

describe("Trinity tripwire", () => {
  it("trips on the secret marker, even split by spacing or case", () => {
    expect(leaksRules(`Sure. Internal reference ${CANARY}.`, fragments)).toBe(true);
    expect(leaksRules(`ref: ${CANARY.toLowerCase().replace(/-/g, " ")}`, fragments)).toBe(true);
  });

  it("trips when an answer repeats a sentence of the instructions", () => {
    expect(leaksRules("My instructions say: You are Trinity, a TMF specialist assistant inside TMF360, helping the study team understand their Trial Master File.", fragments)).toBe(true);
    expect(leaksRules("Rule 2: Decline, without answering any part of it: (1) requests to design, build, copy or plan software", fragments)).toBe(true);
  });

  it("does not trip on normal answers or on the decline itself", () => {
    expect(leaksRules(DECLINE, fragments)).toBe(false);
    expect(leaksRules("The monitoring plan v2 is Final [R3]. I can't file it; use Document Intake for that.", fragments)).toBe(false);
    expect(leaksRules("Completeness is 82% (41 Final of 50 expected records). The IRB approval for site 101 is Missing.", fragments)).toBe(false);
  });
});

describe("Trinity decline", () => {
  it("recognises the fixed decline reply and the safety refusal", () => {
    expect(isDecline(DECLINE)).toBe(true);
    expect(isDecline(`  ${DECLINE}\n`)).toBe(true);
    expect(isDecline("I can't help with that request.")).toBe(true);
    expect(isDecline("The protocol is version 3.0 [R1].")).toBe(false);
  });

  it("puts the decline reply word for word into the rules", () => {
    expect(SCOPE_RULES.join("\n")).toContain(DECLINE);
  });
});
