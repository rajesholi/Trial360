// Part 46: Participant360 questionnaire library (DEV only). Roles, freeze, publish rules, audit, import checks, and
// the shared answer cases run against the database (the same cases run against TypeScript in the unit test).
// Requirements (Participant360 URS, docs/participant360/validation/requirements.csv): PTP-04, PTP-06, PTP-07, PTP-08, PTP-09, PTP-15, PTP-41
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Fixtures, admin, call, type TestUser } from "./fixtures";
import { GET as list, POST as create } from "@/app/api/v1/p360/library/route";
import { GET as getOne, PATCH as patchOne } from "@/app/api/v1/p360/library/[id]/route";
import { POST as newVersion } from "@/app/api/v1/p360/library/[id]/versions/route";
import { PUT as saveDraft } from "@/app/api/v1/p360/library/versions/[versionId]/route";
import { GET as exportVersion, POST as versionAction } from "@/app/api/v1/p360/library/versions/[versionId]/[action]/route";

const sample = JSON.parse(readFileSync("lib/p360/samples/daily-symptom-diary.json", "utf8"));
const fixture = JSON.parse(readFileSync("tests/fixtures/p360-answer-cases.json", "utf8"));

const fx = new Fixtures();
let org: string;
let otherOrg: string;
let coordinator: TestUser;
let investigator: TestUser;
let outsider: TestUser;
let instrumentId: string;
let v1: string;
let v2: string;
const caseVersions: Record<string, string> = {};

const post: typeof call = (h, o) => call(h, { ...o, method: "POST" });
const details = { name: "Daily symptom diary", copyright_owner: "Own / public domain", languages: ["en", "es"], estimated_minutes: 2 };

async function versionRow(id: string) {
  const { data } = await admin().from("instrument_versions").select("*").eq("id", id).single();
  return data!;
}

beforeAll(async () => {
  org = await fx.org("p46-site", "Site");
  otherOrg = await fx.org("p46-other", "Site");
  coordinator = await fx.user("p46-coord", { orgId: org, role: "Site Coordinator" });
  investigator = await fx.user("p46-inv", { orgId: org, role: "Investigator" });
  outsider = await fx.user("p46-out", { orgId: otherOrg, role: "Site Coordinator" });
});

afterAll(async () => {
  const db = admin();
  for (const o of [org, otherOrg].filter(Boolean)) {
    const { data: ins } = await db.from("instruments").select("id").eq("org_id", o);
    const ids = (ins ?? []).map((i) => i.id);
    if (ids.length) {
      const { data: vs } = await db.from("instrument_versions").select("id").in("instrument_id", ids);
      const vids = (vs ?? []).map((v) => v.id);
      if (vids.length) {
        await db.from("instrument_items").delete().in("instrument_version_id", vids);
        await db.from("instrument_versions").delete().in("id", vids);
      }
      await db.from("instruments").delete().in("id", ids);
    }
    await db.from("p360_audit_trail").delete().eq("org_id", o);
  }
  await fx.cleanup();
});

describe("questionnaire library: create, import and edit", () => {
  it("a Site Coordinator creates a questionnaire from the sample diary", async () => {
    const r = await post(create, { token: coordinator.token, body: { ...details, source: "sample" } });
    expect(r.status).toBe(201);
    instrumentId = r.body.instrument_id;
    v1 = r.body.version_id;
    const v = await versionRow(v1);
    expect(v.status).toBe("draft");
    expect(v.questionnaire.item).toHaveLength(4);
    const { data: items } = await admin().from("instrument_items").select("link_id, item_type, group_link_id").eq("instrument_version_id", v1).order("item_order");
    expect(items!.map((i) => i.link_id)).toEqual(["any_symptoms", "symptoms", "worst_pain", "nausea", "sleep_hours", "notes"]);
    expect(items!.find((i) => i.link_id === "nausea")!.group_link_id).toBe("symptoms");
  });

  it("the library lists it for the organisation, with the user's rights", async () => {
    const r = await call(list, { token: coordinator.token });
    expect(r.status).toBe(200);
    expect(r.body.can_edit).toBe(true);
    expect(r.body.can_publish).toBe(false);
    expect(r.body.instruments.map((i: { id: string }) => i.id)).toContain(instrumentId);
    const inv = await call(list, { token: investigator.token });
    expect(inv.body.can_publish).toBe(true);
  });

  it("another organisation can't see it", async () => {
    const r = await call(list, { token: outsider.token });
    expect(r.body.instruments.map((i: { id: string }) => i.id)).not.toContain(instrumentId);
    const one = await call(getOne, { token: outsider.token, params: { id: instrumentId } });
    expect(one.status).toBe(404);
  });

  it("an import with unsupported features is refused with every problem listed, and nothing is created", async () => {
    const before = await admin().from("instruments").select("id", { count: "exact", head: true }).eq("org_id", org);
    const r = await post(create, { token: coordinator.token, body: { ...details, name: "Bad import", source: "import", questionnaire: {
      resourceType: "Questionnaire",
      item: [
        { linkId: "a", type: "attachment", text: "Photo" },
        { linkId: "b", type: "choice", text: "Pick", answerValueSet: "http://loinc.org/vs/x" },
      ] } } });
    expect(r.status).toBe(400);
    const problems: string[] = r.body.error.details.problems;
    expect(problems.some((p) => p.includes('type "attachment" is not supported'))).toBe(true);
    expect(problems.some((p) => p.includes('uses "answerValueSet"'))).toBe(true);
    const after = await admin().from("instruments").select("id", { count: "exact", head: true }).eq("org_id", org);
    expect(after.count).toBe(before.count);
  });

  it("the database refuses an unsupported questionnaire sent straight to it", async () => {
    const r = await coordinator.db.rpc("p360_save_draft", { p_version: v1, p_questionnaire: {
      resourceType: "Questionnaire", item: [{ linkId: "a", type: "attachment", text: "x" }] } });
    expect(r.error?.message).toBe("bad_questionnaire");
  });

  it("browsers can no longer write the library tables directly", async () => {
    const ins = await coordinator.db.from("instruments").insert([{ org_id: org, name: "direct" }]);
    expect(ins.error).not.toBeNull();
    const upd = await coordinator.db.from("instrument_versions").update({ status: "published" }).eq("id", v1).select("id");
    expect(upd.data ?? []).toEqual([]);
    expect((await versionRow(v1)).status).toBe("draft");
  });

  it("saving a draft rebuilds the questions and records the content hash in the audit trail", async () => {
    const q = { ...sample, item: [...sample.item, { linkId: "extra", type: "boolean", required: false, text: "Did you take your study medicine?",
      _text: { extension: [{ url: "http://hl7.org/fhir/StructureDefinition/translation", extension: [{ url: "lang", valueCode: "es" }, { url: "content", valueString: "¿Tomó su medicamento del estudio?" }] }] } }] };
    const r = await call(saveDraft, { token: coordinator.token, method: "PUT", params: { versionId: v1 }, body: { questionnaire: q } });
    expect(r.status).toBe(200);
    expect(r.body.items).toBe(7);
    const { data: audit } = await admin().from("p360_audit_trail").select("action, detail").eq("org_id", org).eq("action", "Questionnaire draft saved");
    expect(audit!.some((a) => a.detail.content_hash === r.body.content_hash)).toBe(true);
  });
});

describe("questionnaire library: publish, freeze, versions", () => {
  it("a Site Coordinator can't publish", async () => {
    const r = await post(versionAction, { token: coordinator.token, params: { versionId: v1, action: "publish" }, body: { reason: "ready" } });
    expect(r.status).toBe(403);
  });

  it("publishing needs a reason", async () => {
    const r = await post(versionAction, { token: investigator.token, params: { versionId: v1, action: "publish" }, body: { reason: " " } });
    expect(r.status).toBe(400);
  });

  it("publishing needs the copyright owner and Spanish text when Spanish is on", async () => {
    const c = await post(create, { token: coordinator.token, body: { name: "No owner", languages: ["en", "es"], source: "import", questionnaire: {
      resourceType: "Questionnaire", item: [{ linkId: "q1", type: "boolean", required: true, text: "OK?" }] } } });
    expect(c.status).toBe(201);
    const noOwner = await post(versionAction, { token: investigator.token, params: { versionId: c.body.version_id, action: "publish" }, body: { reason: "x" } });
    expect(noOwner.body.error.message).toMatch(/copyright owner/);
    await call(patchOne, { token: coordinator.token, method: "PATCH", params: { id: c.body.instrument_id },
      body: { name: "No owner", copyright_owner: "Own / public domain", languages: ["en", "es"] } });
    const noEs = await post(versionAction, { token: investigator.token, params: { versionId: c.body.version_id, action: "publish" }, body: { reason: "x" } });
    expect(noEs.body.error.message).toMatch(/Spanish/);
  });

  it("an Investigator publishes; the version is frozen with its reason in the audit trail", async () => {
    const r = await post(versionAction, { token: investigator.token, params: { versionId: v1, action: "publish" }, body: { reason: "Reviewed against the protocol" } });
    expect(r.status).toBe(200);
    const v = await versionRow(v1);
    expect(v.status).toBe("published");
    expect(v.questionnaire.status).toBe("active");
    expect(v.questionnaire.version).toBe("1");
    expect(v.publish_reason).toBe("Reviewed against the protocol");
    const { data: audit } = await admin().from("p360_audit_trail").select("action, detail, actor_id").eq("org_id", org).eq("action", "Questionnaire published");
    expect(audit![0].detail.reason).toBe("Reviewed against the protocol");
    expect(audit![0].actor_id).toBe(investigator.id);
  });

  it("a published version can't be changed: not through the API and not directly in the database", async () => {
    const r = await call(saveDraft, { token: coordinator.token, method: "PUT", params: { versionId: v1 }, body: { questionnaire: sample } });
    expect(r.status).toBe(409);
    const direct = await admin().from("instrument_versions").update({ questionnaire: sample }).eq("id", v1);
    expect(direct.error?.message).toBe("version_frozen");
    const item = await admin().from("instrument_items").update({ label_en: "changed" }).eq("instrument_version_id", v1).eq("link_id", "notes");
    expect(item.error?.message).toBe("version_frozen");
    const add = await admin().from("instrument_items").insert([{ instrument_version_id: v1, item_order: 99, item_type: "text", label_en: "new", link_id: "new" }]);
    expect(add.error?.message).toBe("version_frozen");
  });

  it("a new version starts as a copy of the published one; only one draft at a time", async () => {
    const r = await post(newVersion, { token: coordinator.token, params: { id: instrumentId }, body: { change_note: "Add a question" } });
    expect(r.status).toBe(201);
    v2 = r.body.version_id;
    const v = await versionRow(v2);
    expect(v.version_label).toBe("2");
    expect(v.status).toBe("draft");
    expect(v.questionnaire.item.map((i: { linkId: string }) => i.linkId)).toEqual(sample.item.map((i: { linkId: string }) => i.linkId).concat("extra"));
    expect(v.questionnaire.version).toBeUndefined();
    const again = await post(newVersion, { token: coordinator.token, params: { id: instrumentId }, body: {} });
    expect(again.status).toBe(409);
  });

  it("a draft is discarded (kept, hidden) and the published version is retired by an Investigator", async () => {
    const d = await post(versionAction, { token: coordinator.token, params: { versionId: v2, action: "discard" }, body: { reason: "Not needed" } });
    expect(d.status).toBe(200);
    expect((await versionRow(v2)).status).toBe("discarded");
    const one = await call(getOne, { token: coordinator.token, params: { id: instrumentId } });
    expect(one.body.instrument_versions.map((v: { id: string }) => v.id)).toEqual([v1]);
    const noRetire = await post(versionAction, { token: coordinator.token, params: { versionId: v1, action: "retire" }, body: { reason: "x" } });
    expect(noRetire.status).toBe(403);
    const ret = await post(versionAction, { token: investigator.token, params: { versionId: v1, action: "retire" }, body: { reason: "Replaced by the sponsor's diary" } });
    expect(ret.status).toBe(200);
    const v = await versionRow(v1);
    expect(v.status).toBe("retired");
    expect(v.retire_reason).toBe("Replaced by the sponsor's diary");
  });

  it("exports the version as a FHIR Questionnaire file", async () => {
    const r = await call(exportVersion, { token: coordinator.token, params: { versionId: v1, action: "export" } });
    expect(r.status).toBe(200);
    expect(r.body.resourceType).toBe("Questionnaire");
    expect(r.body.status).toBe("active");
  });

  it("the organisation's audit chain is intact", async () => {
    const { data, error } = await admin().rpc("verify_p360_audit_chain", { p_org_id: org });
    expect(error).toBeNull();
    expect(data!.length).toBeGreaterThan(5);
    expect(data!.every((r: { is_valid: boolean }) => r.is_valid)).toBe(true);
  });
});

describe("answer rules: the database agrees with lib/p360/questionnaire.ts", () => {
  beforeAll(async () => {
    const ins = await admin().from("instruments").insert([{ org_id: org, name: "answer cases" }]).select("id").single();
    for (const [name, q] of Object.entries({ sample, logic: fixture.questionnaires.logic })) {
      const v = await admin().from("instrument_versions").insert([{ instrument_id: ins.data!.id, version_label: name, status: "draft" }]).select("id").single();
      const applied = await admin().rpc("p360_apply_questionnaire", { p_version: v.data!.id, p_q: q });
      if (applied.error) throw applied.error;
      // Publish so the next draft (unique per instrument) can be made.
      await admin().from("instrument_versions").update({ status: "published" }).eq("id", v.data!.id);
      caseVersions[name] = v.data!.id;
    }
  });

  for (const c of fixture.cases as { q: string; name: string; payload: unknown; expect: string | null }[]) {
    it(`${c.q}: ${c.name}`, async () => {
      const { error } = await admin().rpc("p360_check_answers", { p_version: caseVersions[c.q], p_payload: c.payload });
      expect(error?.message ?? null).toBe(c.expect);
    });
  }
});
