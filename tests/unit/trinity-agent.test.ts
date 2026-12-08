// Part 63a: the agent's code-side guards (design rule 4): messages are cleaned, only allowed ids are accepted,
// one proposal per contact, and a person can only narrow a proposal, never widen it.
import { describe, expect, it } from "vitest";
import { SKILLS, cleanMessage } from "@/lib/api/trinity-agent";

const chase = SKILLS.chase_missing_documents;
const allowed = new Map<string, unknown>([
  ["E1", { id: "ph-1", label: "PI CV", site: "101" }], ["E2", { id: "ph-2", label: "IRB approval", site: "101" }],
  ["C1", { id: "person-1", name: "Dana Coordinator" }],
]);

describe("cleanMessage", () => {
  it("removes links, email addresses, markup and control characters", () => {
    const out = cleanMessage("Hi <b>Dana</b>, see https://evil.example/x and www.evil.example, write to boss@evil.example **now**\u0007");
    expect(out).not.toMatch(/https?:|www\.|@|<b>|\*\*|\u0007/);
    expect(out).toContain("[link removed]");
    expect(out).toContain("[address removed]");
  });
  it("caps the length", () => expect(cleanMessage("a".repeat(5000)).length).toBe(1500));
});

describe("chase_missing_documents validate", () => {
  const ok = { contact: "C1", records: ["E1", "E2", "E1"], message: "Please send these before the visit, thank you.", rationale: "Dana is the coordinator at site 101." };

  it("maps ids to real targets and cleans the message", () => {
    const v = chase.validate({ ...ok, message: "Please send these to x@evil.example via https://evil.example today." }, allowed, new Set());
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.payload).toMatchObject({ person_id: "person-1", placeholder_ids: ["ph-1", "ph-2"] });
    expect(String(v.payload.message)).not.toMatch(/evil/);
    expect(v.title).toBe("Request 2 documents from Dana Coordinator");
  });

  it.each([
    ["an unknown contact", { ...ok, contact: "C9" }],
    ["a record id used as contact", { ...ok, contact: "E1" }],
    ["an email address as contact", { ...ok, contact: "boss@evil.example" }],
    ["an unknown record", { ...ok, records: ["E1", "E99"] }],
    ["a contact id as record", { ...ok, records: ["C1"] }],
    ["no records", { ...ok, records: [] }],
    ["an empty message", { ...ok, message: "hi" }],
  ])("refuses %s", (_, raw) => {
    expect(chase.validate(raw, allowed, new Set()).ok).toBe(false);
  });

  it("refuses a second proposal to the same contact in one run", () => {
    expect(chase.validate(ok, allowed, new Set(["person-1"])).ok).toBe(false);
  });
});

describe("chase_missing_documents finalize", () => {
  const proposed = { person_id: "person-1", placeholder_ids: ["ph-1", "ph-2"], records: [{ id: "ph-1" }, { id: "ph-2" }], message: "Please send these." };
  it("keeps the proposal when nothing is edited", () => {
    expect(chase.finalize(proposed, {})).toEqual({ payload: proposed, edited: false });
  });
  it("lets a person remove records and edit the message (cleaned)", () => {
    const f = chase.finalize(proposed, { records: ["ph-2"], message: "Only the IRB letter please, see https://x.example" });
    expect(f.edited).toBe(true);
    expect(f.payload.placeholder_ids).toEqual(["ph-2"]);
    expect(String(f.payload.message)).not.toContain("https");
  });
  it("never lets a person add records Trinity did not propose", () => {
    expect(() => chase.finalize(proposed, { records: ["ph-1", "ph-3"] })).toThrow();
    expect(() => chase.finalize(proposed, { records: [] })).toThrow();
  });
});
