// Part 41b (RM-01 phases 2 and 4): tables that name a record type by number also carry the stable internal id, filled
// and kept in step by the database (the study's pinned version where the row has a study); a direct write of a wrong id
// is replaced by the resolved one.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, type TestUser } from "./fixtures";

const fx = new Fixtures();
let org: string;
let lead: TestUser;
let study: { id: string; code: string };
let active: string;
const idOf = async (num: string) => (await admin().from("taxonomy_artifacts").select("id").eq("version_id", active).eq("artifact_num", num).single()).data!.id as string;

beforeAll(async () => {
  org = await fx.org("p41b");
  lead = await fx.user("p41b-lead", { orgId: org, role: "TMF Lead" });
  study = await fx.study(org, "p41b");
  active = (await admin().from("studies").select("taxonomy_version_id").eq("id", study.id).single()).data!.taxonomy_version_id;
});

afterAll(async () => {
  await admin().from("findings").delete().eq("org_id", org);
  await admin().from("artifact_field_rules").delete().eq("org_id", org);
  await fx.cleanup();
});

describe("stable record-type ids (RM-01)", () => {
  it("study rows get the id of their study's version on insert", async () => {
    const { data, error } = await admin().from("findings").insert([{ org_id: org, study_id: study.id, rule_code: "RUL-EXPIRED-DOC", rule_version: 1, artifact_num: "02.01.02",
      fingerprint: `p41b-${fx.runId}`, explanation: "test", criticality: 1, severity_weight: 1, overdue_factor: 1, scope_factor: 1, priority: 1, status: "open" }]).select("taxonomy_artifact_id").single();
    if (error) throw error;
    expect(data.taxonomy_artifact_id).toBe(await idOf("02.01.02"));
  });

  it("organisation rows get the active reference model's id, and follow a change of number", async () => {
    const ins = await lead.db.from("artifact_field_rules").insert([{ artifact_num: "05.02.07", required_fields: ["effective_date"], change_reason: "test" }]).select("id, taxonomy_artifact_id").single();
    if (ins.error) throw ins.error;
    expect(ins.data.taxonomy_artifact_id).toBe(await idOf("05.02.07"));
    const upd = await lead.db.from("artifact_field_rules").update({ artifact_num: "05.02.08", change_reason: "test" }).eq("id", ins.data.id).select("taxonomy_artifact_id").single();
    expect(upd.data?.taxonomy_artifact_id).toBe(await idOf("05.02.08"));
  });

  it("a direct write of a wrong id is replaced, so number and id never disagree", async () => {
    const { data: row } = await lead.db.from("artifact_field_rules").select("id, artifact_num").eq("org_id", org).single();
    const wrong = await idOf("02.01.02");
    const upd = await lead.db.from("artifact_field_rules").update({ taxonomy_artifact_id: wrong, change_reason: "tamper" }).eq("id", row!.id).select("taxonomy_artifact_id").single();
    expect(upd.data?.taxonomy_artifact_id).toBe(await idOf(row!.artifact_num));
  });

  it("existing rows were backfilled", async () => {
    for (const t of ["placeholders", "intake_items", "findings", "file_plan_steps", "plan_template_items", "artifact_field_rules", "org_document_types"]) {
      const { count } = await admin().from(t).select("id", { count: "exact", head: true }).not("artifact_num", "is", null).is("taxonomy_artifact_id", null);
      expect(count, t).toBe(0);
    }
  });
});
