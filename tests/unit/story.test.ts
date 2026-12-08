// Part 31 (D124, D126, D127): story status, suggestions and sequence checks.
import { describe, expect, it } from "vitest";
import { buildStory, docLabel, isoDay, type DocRow, type StoryInput } from "@/lib/api/story";

const TODAY = "2026-10-12";
const C1 = "c0000000-0000-0000-0000-000000000001";
const S1 = "s0000000-0000-0000-0000-000000000001";

const steps: StoryInput["steps"] = [
  { code: "CONTRACT", label: "Site Contract", level: "site", milestone_type: "SITE_CONTRACT", sort_order: 30, depends_on: [] },
  { code: "REGULATORY", label: "Regulatory Approval", level: "country", milestone_type: "COUNTRY_APPROVAL", sort_order: 40, depends_on: [] },
  { code: "ETHICS", label: "Ethics Approval", level: "site", milestone_type: "SITE_ETHICS_APPROVAL", sort_order: 50, depends_on: [] },
  { code: "INITIATION", label: "Site Initiation Visit", level: "site", milestone_type: "SITE_INITIATION_VISIT", sort_order: 60, depends_on: ["CONTRACT", "REGULATORY", "ETHICS"] },
];
const stepArtifacts: StoryInput["stepArtifacts"] = [
  { step_code: "CONTRACT", artifact_uid: "095", label: "Clinical Trial Agreement", is_required: true, sort_order: 1 },
  { step_code: "CONTRACT", artifact_uid: "097", label: "Other Financial Agreement", is_required: false, sort_order: 2 },
  { step_code: "REGULATORY", artifact_uid: "053", label: "Regulatory Authority Decision", is_required: true, sort_order: 1 },
  { step_code: "ETHICS", artifact_uid: "066", label: "IRB or IEC Decision", is_required: true, sort_order: 1 },
  { step_code: "INITIATION", artifact_uid: "102", label: "Trial Initiation Monitoring Report", is_required: true, sort_order: 1 },
];
const nums = { "095": "05.02.12", "097": "05.02.14", "053": "03.01.02", "066": "04.01.02", "102": "05.03.01" };

let n = 0;
const doc = (artifact_num: string, o: Partial<DocRow> = {}): DocRow => ({
  id: `d${++n}`, document_number: `TMF-${n}`, custom_file_name: null, file_name: `${artifact_num}.pdf`, artifact_name: null, artifact_num,
  status: "Approved", file_path: "x", effective_date: "2026-03-01", expiry_date: null, study_country_id: C1, study_site_id: S1, ...o,
});

function input(docs: DocRow[], linked: Record<string, string>, milestones: StoryInput["milestones"] = []): StoryInput {
  return {
    study: { id: "st", study_id: "T1" }, steps, stepArtifacts, artifactNums: nums,
    enabledArtifacts: new Set(Object.values(nums)),
    countries: [{ id: C1, country_code: "US", name: "United States" }],
    sites: [{ id: S1, study_country_id: C1, site_number: "101", display_name: "Boston", status: "ongoing" }],
    milestones,
    placeholders: Object.entries(linked).map(([num, docId], i) => {
      const d = docs.find((x) => x.id === docId)!;
      return { id: `p${i}`, artifact_num: num, level: num === "03.01.02" ? "country" : "site", study_country_id: C1,
        study_site_id: num === "03.01.02" ? null : S1, status: "fulfilled", document_id: d.id, created_at: "2026-01-01" };
    }),
    documents: docs,
  };
}
const ev = (s: ReturnType<typeof buildStory>, step: string) => s.countries[0].sites[0].events.find((e) => e.step === step)!;

describe("docLabel / isoDay", () => {
  it("maps statuses", () => {
    expect(docLabel("Approved", true)).toBe("Final");
    expect(docLabel("Under Review", true)).toBe("In QC");
    expect(docLabel("Draft", true)).toBe("Draft");
    expect(docLabel("Draft", false)).toBe("No file");
  });
  it("reads ISO dates only", () => {
    expect(isoDay("2026-03-05")).toBe("2026-03-05");
    expect(isoDay("05/03/2026")).toBeNull();
    expect(isoDay(null)).toBeNull();
  });
});

describe("event status (D124)", () => {
  it("is Completed when every required document is Final; the optional one does not block", () => {
    const cta = doc("05.02.12", { effective_date: "2026-02-20" });
    const s = buildStory(input([cta], { "05.02.12": cta.id }), TODAY);
    expect(ev(s, "CONTRACT").status).toBe("Completed");
    expect(ev(s, "CONTRACT").completed_on).toBe("2026-02-20");
  });
  it("is Delayed once the expected date passes, In Progress before that, Expected with nothing linked", () => {
    const report = doc("05.03.01", { status: "Under Review" });
    const ms = [{ id: "m1", row_version: 1, scope_type: "site", scope_id: S1, milestone_type: "SITE_INITIATION_VISIT", planned_date: "2026-11-01" }];
    expect(ev(buildStory(input([report], { "05.03.01": report.id }, ms), TODAY), "INITIATION").status).toBe("In Progress");
    ms[0].planned_date = "2026-10-01";
    const late = ev(buildStory(input([report], { "05.03.01": report.id }, ms), TODAY), "INITIATION");
    expect(late.status).toBe("Delayed");
    expect(late.issues[0]).toMatch(/Expected 01 Oct 2026, 11 days ago/);
    expect(ev(buildStory(input([], {}), TODAY), "ETHICS").status).toBe("Expected");
  });
  it("shows the country's regulatory approval on each site", () => {
    const ra = doc("03.01.02", { study_site_id: null });
    const s = buildStory(input([ra], { "03.01.02": ra.id }), TODAY);
    expect(ev(s, "REGULATORY").status).toBe("Completed");
    expect(s.countries[0].regulatory[0].key).toBe(ev(s, "REGULATORY").key);
  });
  it("is Not used when the study switched the artifact off", () => {
    const i = input([], {});
    i.enabledArtifacts.delete("04.01.02");
    expect(ev(buildStory(i, TODAY), "ETHICS").status).toBe("Not used");
  });
});

describe("suggested links (D126)", () => {
  it("suggests an unclaimed document of the right artifact at the right site, never one at another site", () => {
    const mine = doc("04.01.02");
    const other = doc("04.01.02", { study_site_id: "elsewhere" });
    const e = ev(buildStory(input([mine, other], {}), TODAY), "ETHICS");
    expect(e.requirements[0].suggestions.map((d) => d.id)).toEqual([mine.id]);
  });
});

describe("sequence checks (D127)", () => {
  const base = () => {
    const cta = doc("05.02.12", { effective_date: "2026-02-01" });
    const ra = doc("03.01.02", { study_site_id: null, effective_date: "2026-02-10" });
    const irb = doc("04.01.02", { effective_date: "2026-03-20", custom_file_name: "IRB approval" });
    return { cta, ra, irb };
  };
  it("flags a visit report dated before the ethics decision", () => {
    const { cta, ra, irb } = base();
    const siv = doc("05.03.01", { effective_date: "2026-03-15", custom_file_name: "SIV report" });
    const e = ev(buildStory(input([cta, ra, irb, siv], { "05.02.12": cta.id, "03.01.02": ra.id, "04.01.02": irb.id, "05.03.01": siv.id }), TODAY), "INITIATION");
    expect(e.sequence).toEqual(["SIV report (15 Mar 2026) is dated before IRB approval (20 Mar 2026) for Ethics Approval."]);
  });
  it("flags a prerequisite that expired before the event, and a prerequisite with no Final document", () => {
    const { cta, ra } = base();
    const irb = doc("04.01.02", { effective_date: "2025-01-01", expiry_date: "2026-01-01", custom_file_name: "IRB approval" });
    const siv = doc("05.03.01", { effective_date: "2026-03-25", custom_file_name: "SIV report" });
    const e = ev(buildStory(input([cta, ra, irb, siv], { "05.02.12": cta.id, "03.01.02": ra.id, "04.01.02": irb.id, "05.03.01": siv.id }), TODAY), "INITIATION");
    expect(e.sequence).toEqual(["IRB approval for Ethics Approval expired on 01 Jan 2026, before Site Initiation Visit (25 Mar 2026)."]);
    // A missing prerequisite is something to attend to, not a conflict between dates.
    const noIrb = ev(buildStory(input([cta, ra, siv], { "05.02.12": cta.id, "03.01.02": ra.id, "05.03.01": siv.id }), TODAY), "INITIATION");
    expect(noIrb.sequence).toEqual([]);
    expect(noIrb.issues).toContain("Site Initiation Visit has started (25 Mar 2026) but Ethics Approval has no Final document yet.");
  });
  it("is clean when the order is right, and counts undated documents instead of guessing", () => {
    const { cta, ra, irb } = base();
    const siv = doc("05.03.01", { effective_date: "2026-04-01" });
    const ok = buildStory(input([cta, ra, irb, siv], { "05.02.12": cta.id, "03.01.02": ra.id, "04.01.02": irb.id, "05.03.01": siv.id }), TODAY);
    expect(ev(ok, "INITIATION").sequence).toEqual([]);
    expect(ok.totals.sequence).toBe(0);
    const undated = doc("05.03.01", { effective_date: null });
    const u = ev(buildStory(input([cta, ra, irb, undated], { "05.02.12": cta.id, "03.01.02": ra.id, "04.01.02": irb.id, "05.03.01": undated.id }), TODAY), "INITIATION");
    expect(u.sequence).toEqual([]);
    expect(u.undated).toBe(1);
  });
});
