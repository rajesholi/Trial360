// ISF health rules (app/site360/isf/health.ts): business days, timeliness, expiry, zone issues and score, amendment checklist.
import { describe, expect, it } from "vitest";
import {
  AMENDMENT_SUBARTIFACT, amendmentChecklist, businessDays, expiryLevel, isfHealth, placeholderState, timeliness, zoneHealth,
} from "../../app/site360/isf/health";
import type { IndexData, IsfRecord, Item, Zone } from "../../app/site360/isf/types";

const TODAY = "2026-10-28"; // a Wednesday

function item(code: string, over: Partial<Item> = {}): Item {
  const artifact = code.split("-")[0];
  return {
    id: code, subartifact_code: code, artifact_code: artifact, section_code: artifact.slice(0, 9), zone_code: artifact.slice(0, 6), name: code, tmf_artifact: null,
    inclusion: "Core", applicability: "Applicable", expected_count: 1, na_rationale: null, na_proposed_by: null, na_proposed_by_email: null, na_proposed_at: null,
    na_approved_by_email: null, na_approved_at: null, reassess_due: false, reassess_reason: null, updated_at: "", updated_by_email: null, ...over,
  };
}
let n = 0;
function rec(itemCode: string | null, over: Partial<IsfRecord> = {}): IsfRecord {
  n++;
  return {
    id: `r${n}`, org_id: "o", site_id: "s", study_id: "st", title: `Record ${n}`, status: "Approved", zone: itemCode?.slice(0, 6) ?? null, section: null,
    artifact_num: itemCode?.split("-")[0] ?? null, artifact_name: null, index_item_id: itemCode, subartifact_code: itemCode, record_label: null, paper_location: null,
    received_date: null, effective_date: null, expiry_date: null, version: "1", version_no: 1, file_path: "p", file_name: "f.pdf", file_size: 1, file_hash: "h",
    filed_name: "f", comments: null, uploaded_by: "u1", uploaded_by_email: "a@site.test", created_at: "2026-10-20T15:00:00Z", updated_at: null,
    submitted_at: null, submitted_by_email: null, approved_at: null, approved_by_email: null, archived_at: null, archived_by: null, archive_reason: null,
    pre_archive_status: null, ...over,
  };
}
const zone = (code: string, items: Item[]): Zone => ({
  code, name: code, counts: {} as never,
  sections: [{ code: `${code}.01`, name: "S", counts: {} as never, artifacts: [{ code: `${code}.01.01`, name: "A", tmf_artifact: null, counts: {} as never, items }] }],
});

describe("business days", () => {
  it("counts Mon-Fri after the received day", () => {
    expect(businessDays("2026-10-26", "2026-10-26")).toBe(0); // same Monday
    expect(businessDays("2026-10-23", "2026-10-26")).toBe(1); // Fri -> Mon
    expect(businessDays("2026-10-26", "2026-11-02")).toBe(5); // Mon -> next Mon
    expect(businessDays("2026-10-26", "2026-11-03")).toBe(6);
    expect(businessDays("2026-10-30", "2026-10-25")).toBe(0); // filed before received
  });
});

describe("placeholders", () => {
  it("counts live records against the expected count", () => {
    const i = item("ISF_07.05.02-01", { expected_count: 3 });
    expect(placeholderState(i, [rec(i.id), rec(i.id, { status: "Archived" })])).toMatchObject({ kind: "partial", label: "1 of 3 filed", done: false });
    expect(placeholderState(i, [rec(i.id), rec(i.id), rec(i.id)])).toMatchObject({ kind: "filed", done: true });
    expect(placeholderState(item("X-01", { applicability: "Not Applicable" }), [])).toMatchObject({ kind: "na", done: true });
  });
});

describe("expiry", () => {
  it("grades expired, within 30 and within 60 days; ignores archived", () => {
    expect(expiryLevel(rec("a", { expiry_date: "2026-10-27" }), TODAY)).toBe("expired");
    expect(expiryLevel(rec("a", { expiry_date: "2026-11-27" }), TODAY)).toBe("soon");
    expect(expiryLevel(rec("a", { expiry_date: "2026-12-20" }), TODAY)).toBe("warn");
    expect(expiryLevel(rec("a", { expiry_date: "2027-06-01" }), TODAY)).toBeNull();
    expect(expiryLevel(rec("a", { expiry_date: "2026-01-01", status: "Archived" }), TODAY)).toBeNull();
  });
});

describe("timeliness", () => {
  it("measures received -> filed in business days, by person", () => {
    const t = timeliness([
      rec("a", { received_date: "2026-10-19", created_at: "2026-10-20T15:00:00Z" }), // 1 day
      rec("a", { received_date: "2026-10-05", created_at: "2026-10-20T15:00:00Z", uploaded_by_email: "b@site.test" }), // 11 days
      rec("a", { received_date: null }),
      rec("a", { received_date: "2026-10-01", status: "Archived" }),
    ]);
    expect(t).toMatchObject({ measured: 2, onTime: 1, late: 1, notMeasured: 1, pct: 50 });
    expect(t.byPerson.find((p) => p.who === "b@site.test")!.t).toMatchObject({ late: 1, pct: 0 });
    expect(t.lateRecords[0].days).toBe(11);
  });
});

describe("zone health", () => {
  it("starts from Core completeness and takes points off for problems, with reasons", () => {
    const a = item("ISF_07.01.01-01"), b = item("ISF_07.01.01-02"), c = item("ISF_07.01.01-03", { expected_count: 2 }), d = item("ISF_07.01.01-04", { inclusion: "Recommended" });
    const na = item("ISF_07.01.01-05", { applicability: "Not Applicable", reassess_due: true });
    const records = [rec(a.id, { expiry_date: "2026-10-01" }), rec(c.id)];
    const h = zoneHealth(zone("ISF_07", [a, b, c, d, na]), records, TODAY);
    // Core applicable: a, b, c -> only a is complete.
    expect(h).toMatchObject({ coreApplicable: 3, coreDone: 1, completeness: 33 });
    // Penalties: expired 10 + short_count 3 + reassess 3.
    expect(h.score).toBe(33 - 16);
    expect(h.issues.map((i) => i.kind)).toEqual(["missing_core", "expired", "short_count", "reassess"]);
    expect(h.issues[0]).toMatchObject({ severity: "high", label: "1 Core placeholder with nothing filed" });
    expect(h.issues[0].items).toEqual([b]);
  });

  it("is 100 for a zone with nothing applicable, and flags records outside the index", () => {
    const data: IndexData = { index: null, zones: [zone("ISF_14", [item("ISF_14.01.01-01", { applicability: "Provided by Sponsor" })])] };
    const h = isfHealth(data, [rec(null, { status: "Draft" })], TODAY);
    expect(h).toMatchObject({ score: 100, completeness: 100 });
    expect(h.extra[0]).toMatchObject({ kind: "not_in_index", label: "1 record not placed in the ISF Index" });
  });
});

describe("amendment checklist", () => {
  it("ticks follow-ups filed on or after the amendment and the reassessment", () => {
    const amendment = rec(AMENDMENT_SUBARTIFACT, { received_date: "2026-10-10", title: "Amendment 2" });
    const records = [
      amendment,
      rec("ISF_05.02.01-02", { received_date: "2026-10-20" }), // IRB decision after: counts
      rec("ISF_05.03.01-04", { received_date: "2026-09-01" }), // IRB submission before: doesn't count
      rec("ISF_07.03.11-01", { received_date: "2026-10-12" }),
    ];
    const [c] = amendmentChecklist(records, []);
    const done = Object.fromEntries(c.steps.map((s) => [s.step.key, !!s.done]));
    expect(done).toEqual({ summary: false, irb_submission: false, irb_decision: true, signature_page: true, training: false, consent: false });
    // Open: summary, submission, training (consent is optional) + reassessment.
    expect(c.open).toBe(4);
    expect(amendmentChecklist(records, ["2026-10-11"])[0]).toMatchObject({ reassessed: true, open: 3 });
    expect(amendmentChecklist(records, ["2026-10-09"])[0].reassessed).toBe(false);
  });
});
