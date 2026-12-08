// Part 39: readiness checklists per inspection type (HLT-07). Templates per organisation, checks copied into a study,
// answered Yes / No / N/A, completed read-only; access by run_quality_checks; no deletes; server-stamped.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as checklists from "@/app/api/v1/readiness-checklists/route";
import * as checklist from "@/app/api/v1/readiness-checklists/[checklistId]/route";
import * as standard from "@/app/api/v1/readiness-checklists/standard/route";
import * as studyChecks from "@/app/api/v1/studies/[studyId]/readiness-checks/route";
import * as check from "@/app/api/v1/readiness-checks/[checkId]/route";
import * as complete from "@/app/api/v1/readiness-checks/[checkId]/complete/route";
import { Fixtures, admin, call, type TestUser } from "./fixtures";

const fx = new Fixtures();
let org: string, otherOrg: string;
let lead: TestUser, cra: TestUser, outsider: TestUser;
let study: { id: string; code: string };

beforeAll(async () => {
  org = await fx.org("p39");
  otherOrg = await fx.org("p39-other");
  lead = await fx.user("p39-lead", { orgId: org, role: "TMF Lead" });
  cra = await fx.user("p39-cra", { orgId: org, role: "CRA" });
  outsider = await fx.user("p39-out", { orgId: otherOrg, role: "TMF Lead" });
  study = await fx.study(org, "p39");
  await fx.member(org, study.code, lead, "TMF Lead");
  await fx.member(org, study.code, cra, "CRA");
});

afterAll(async () => {
  const a = admin();
  for (const t of ["readiness_check_answers", "readiness_checks", "readiness_checklist_items", "readiness_checklists"]) {
    await a.from(t).delete().in("org_id", [org, otherOrg]);
  }
  await fx.cleanup();
});

describe("readiness checklist templates", () => {
  let listId: string;
  let version: number;

  it("a quality lead installs the standard set once; repeating adds nothing", async () => {
    const r = await call(standard.POST, { token: lead.token, method: "POST", body: { reason: "Set up readiness checks" } });
    expect(r.status).toBe(200);
    expect(r.body.added).toBe(4);
    expect(r.body.data.map((l: { inspection_type: string }) => l.inspection_type).sort())
      .toEqual(["internal_audit", "regulatory_inspection", "site_inspection", "sponsor_audit"]);
    const again = await call(standard.POST, { token: lead.token, method: "POST", body: { reason: "Set up readiness checks" } });
    expect(again.body.added).toBe(0);
  });

  it("a CRA reads templates but cannot add or change them", async () => {
    const r = await call(checklists.GET, { token: cra.token });
    expect(r.body.data.length).toBe(4);
    const add = await call(checklists.POST, { token: cra.token, method: "POST",
      body: { name: "Mine", inspection_type: "other", items: [{ text: "x" }], reason: "test" } });
    expect(add.status).toBe(403);
  });

  it("another organisation sees none of them", async () => {
    const r = await call(checklists.GET, { token: outsider.token });
    expect(r.body.data).toEqual([]);
  });

  it("a lead adds a template and edits its items; changes are audited with the reason", async () => {
    const r = await call(checklists.POST, { token: lead.token, method: "POST", body: {
      name: "Pre-audit quick check", inspection_type: "sponsor_audit",
      items: [{ text: "Protocol filed", zone: "02" }, { text: "Monitoring reports filed", zone: "05" }], reason: "New template" } });
    expect(r.status).toBe(201);
    expect(r.body.items.map((i: { text: string }) => i.text)).toEqual(["Protocol filed", "Monitoring reports filed"]);
    listId = r.body.id;
    version = r.body.row_version;

    const [first, second] = r.body.items;
    const edit = await call(checklist.PATCH, { token: lead.token, method: "PATCH", params: { checklistId: listId }, body: {
      row_version: version, reason: "Reorder and add consent",
      items: [{ id: second.id, text: second.text, zone: "05" }, { id: first.id, text: "Protocol and amendments filed", zone: "02" }, { text: "Consent versions filed", zone: "04" }] } });
    expect(edit.status).toBe(200);
    expect(edit.body.items.map((i: { text: string }) => i.text)).toEqual(["Monitoring reports filed", "Protocol and amendments filed", "Consent versions filed"]);
    version = edit.body.row_version;

    const { data: audit } = await admin().from("audit_trail").select("action, signature_reason")
      .eq("org_id", org).like("field_changed", "readiness_checklist_items:%").eq("signature_reason", "Reorder and add consent");
    expect((audit ?? []).length).toBeGreaterThanOrEqual(2);
  });

  it("a stale version is refused", async () => {
    const r = await call(checklist.PATCH, { token: lead.token, method: "PATCH", params: { checklistId: listId },
      body: { row_version: version - 1, reason: "Old copy", name: "Renamed" } });
    expect(r.status).toBe(409);
  });

  it("templates and items cannot be deleted", async () => {
    await lead.db.from("readiness_checklists").delete().eq("id", listId);
    const { data } = await admin().from("readiness_checklists").select("id").eq("id", listId);
    expect(data?.length).toBe(1);
  });
});

describe("readiness checks in a study", () => {
  let checkId: string;
  let listId: string;

  it("a lead starts a check; the items are copied from the template", async () => {
    const lists = (await call(checklists.GET, { token: lead.token })).body.data;
    const site = lists.find((l: { inspection_type: string }) => l.inspection_type === "site_inspection");
    listId = site.id;
    const r = await call(studyChecks.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body: { checklist_id: listId, title: "Site 101 inspection" } });
    expect(r.status).toBe(201);
    expect(r.body.title).toBe("Site 101 inspection");
    expect(r.body.status).toBe("open");
    expect(r.body.answers.length).toBe(site.items.length);
    checkId = r.body.id;
  });

  it("changing the template later does not change the check", async () => {
    const lists = (await call(checklists.GET, { token: lead.token })).body.data;
    const site = lists.find((l: { id: string }) => l.id === listId);
    await call(checklist.PATCH, { token: lead.token, method: "PATCH", params: { checklistId: listId }, body: {
      row_version: site.row_version, reason: "Trim", items: [{ id: site.items[0].id, text: "Changed text" }] } });
    const c = await call(check.GET, { token: lead.token, params: { checkId } });
    expect(c.body.answers.length).toBe(site.items.length);
    expect(c.body.answers[0].text).toBe(site.items[0].text);
  });

  it("a CRA can read the check but not start, answer or complete one", async () => {
    expect((await call(check.GET, { token: cra.token, params: { checkId } })).status).toBe(200);
    expect((await call(studyChecks.POST, { token: cra.token, method: "POST", params: { studyId: study.id }, body: { checklist_id: listId } })).status).toBe(403);
    expect((await call(complete.POST, { token: cra.token, method: "POST", params: { checkId }, body: { reason: "done" } })).status).toBe(403);
  });

  it("another organisation cannot see the check", async () => {
    expect((await call(check.GET, { token: outsider.token, params: { checkId } })).status).toBe(404);
    expect((await call(studyChecks.GET, { token: outsider.token, params: { studyId: study.id } })).status).toBe(404);
  });

  it("a No needs a note; answers are stamped by the server", async () => {
    const c = (await call(check.GET, { token: lead.token, params: { checkId } })).body;
    const no = await call(check.PATCH, { token: lead.token, method: "PATCH", params: { checkId },
      body: { answers: [{ id: c.answers[0].id, row_version: c.answers[0].row_version, answer: "no" }] } });
    expect(no.status).toBe(400);

    const ok = await call(check.PATCH, { token: lead.token, method: "PATCH", params: { checkId },
      body: { answers: [{ id: c.answers[0].id, row_version: c.answers[0].row_version, answer: "no", note: "SIV report missing" }] } });
    expect(ok.status).toBe(200);
    expect(ok.body.answers[0].answered_by).toBe(lead.id);
    expect(Math.abs(Date.parse(ok.body.answers[0].answered_at) - Date.now())).toBeLessThan(120_000);
  });

  it("the item text copied into a check cannot be changed", async () => {
    const c = (await call(check.GET, { token: lead.token, params: { checkId } })).body;
    const r = await lead.db.from("readiness_check_answers").update({ text: "Rewritten" }).eq("id", c.answers[1].id);
    expect(r.error).not.toBeNull();
  });

  it("a check completes only when every item is answered, then it is read-only", async () => {
    const early = await call(complete.POST, { token: lead.token, method: "POST", params: { checkId }, body: { reason: "Review done" } });
    expect(early.status).toBe(400);

    const c = (await call(check.GET, { token: lead.token, params: { checkId } })).body;
    const rest = c.answers.slice(1).map((a: { id: string; row_version: number }, n: number) =>
      ({ id: a.id, row_version: a.row_version, answer: n % 2 ? "na" : "yes" }));
    expect((await call(check.PATCH, { token: lead.token, method: "PATCH", params: { checkId }, body: { answers: rest } })).status).toBe(200);

    const done = await call(complete.POST, { token: lead.token, method: "POST", params: { checkId }, body: { reason: "Review done" } });
    expect(done.status).toBe(200);
    expect(done.body.status).toBe("completed");
    expect(done.body.completed_by).toBe(lead.id);
    expect(done.body.result.no).toBe(1);
    expect(done.body.result.total).toBe(c.answers.length);

    const after = (await call(check.GET, { token: lead.token, params: { checkId } })).body;
    const change = await call(check.PATCH, { token: lead.token, method: "PATCH", params: { checkId },
      body: { answers: [{ id: after.answers[0].id, row_version: after.answers[0].row_version, answer: "yes" }] } });
    expect(change.status).toBe(400);
    const direct = await lead.db.from("readiness_check_answers").update({ answer: "yes" }).eq("id", after.answers[0].id);
    expect(direct.error).not.toBeNull();
  });

  it("checks cannot be added or changed directly, only through the functions", async () => {
    const ins = await lead.db.from("readiness_checks").insert([{ study_id: study.id, checklist_id: listId, title: "x", inspection_type: "other" }]);
    expect(ins.error).not.toBeNull();
  });

  it("the study list shows progress", async () => {
    const r = await call(studyChecks.GET, { token: cra.token, params: { studyId: study.id } });
    expect(r.body.data[0]).toMatchObject({ id: checkId, status: "completed" });
    expect(r.body.data[0].answered).toBe(r.body.data[0].total);
  });
});
