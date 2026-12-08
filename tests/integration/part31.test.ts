// Part 31: Study Story (D122–D129). Runs against the dev project only.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as story from "@/app/api/v1/studies/[studyId]/story/route";
import * as link from "@/app/api/v1/studies/[studyId]/story/link/route";
import * as unlink from "@/app/api/v1/studies/[studyId]/story/unlink/route";
import * as expect_ from "@/app/api/v1/studies/[studyId]/story/expect/route";
import * as history from "@/app/api/v1/studies/[studyId]/story/history/route";
import { Fixtures, admin, apiRequest, call, type TestUser } from "./fixtures";
import type { Story, StoryEvent } from "@/lib/api/story";

const fx = new Fixtures();
let org: string;
let lead: TestUser, cra: TestUser, outsider: TestUser;
let study: { id: string; code: string };
let country: string, s101: string, s102: string;
const docIds: string[] = [];

async function doc(fields: Record<string, unknown>) {
  const { data, error } = await admin().from("documents").insert([{
    org_id: org, user_id: lead.id, study_id: study.code, status: "Approved", file_path: `x/${fx.runId}/${docIds.length}.pdf`,
    study_country_id: country, ...fields,
  }]).select("id").single();
  if (error) throw error;
  docIds.push(data.id);
  return data.id as string;
}
const get = async (u: TestUser) => call(story.GET, { token: u.token, params: { studyId: study.id } });
const ev = (s: Story, site: string, step: string) =>
  s.countries.flatMap((c) => c.sites).find((x) => x.id === site)!.events.find((e) => e.step === step) as StoryEvent;
const linkBody = (step: string, artifact_num: string, site: string | null, document_id: string, reason = "Confirmed from the TMF") =>
  ({ step, artifact_num, study_country_id: country, study_site_id: site, document_id, reason });

beforeAll(async () => {
  org = await fx.org("sty");
  lead = await fx.user("sty-lead", { orgId: org, role: "TMF Lead" });
  cra = await fx.user("sty-cra", { orgId: org, role: "CRA" });
  outsider = await fx.user("sty-out", { orgId: await fx.org("sty-b"), role: "System Administrator" });
  study = await fx.study(org, "STY");
  await fx.member(org, study.code, cra, "CRA");
  const { error } = await lead.db.rpc("seed_study_tmf_config", { p_study_code: study.code });
  if (error) throw error;
  const a = admin();
  const { data: party } = await a.from("parties").insert([{ org_id: org, party_type: "site", name: `Site ${fx.runId}` }]).select("id").single();
  country = (await a.from("study_countries").insert([{ org_id: org, study_id: study.id, country_code: "US" }]).select("id").single()).data!.id;
  const { data: ss, error: sErr } = await a.from("study_sites").insert([
    { org_id: org, study_id: study.id, study_country_id: country, site_number: "101", site_party_id: party!.id, display_name: "Boston" },
    { org_id: org, study_id: study.id, study_country_id: country, site_number: "102", site_party_id: party!.id, display_name: "Denver" },
  ]).select("id, site_number");
  if (sErr) throw sErr;
  s101 = ss!.find((s) => s.site_number === "101")!.id;
  s102 = ss!.find((s) => s.site_number === "102")!.id;
});
afterAll(async () => {
  await admin().from("placeholders").delete().eq("org_id", org);
  await admin().from("milestones").delete().eq("org_id", org);
  if (docIds.length) await admin().from("documents").delete().in("id", docIds);
  await fx.cleanup();
});

describe("reading the story", () => {
  it("needs a session and hides other organisations' studies", async () => {
    expect((await call(story.GET, { params: { studyId: study.id } })).status).toBe(401);
    expect((await get(outsider)).status).toBe(404);
  });

  it("lists the country's sites with the eight steps, regulatory approval shared by the country", async () => {
    const r = await get(lead);
    expect(r.status).toBe(200);
    const s = r.body as Story;
    expect(s.steps.map((x) => x.code)).toEqual(["FEASIBILITY", "SELECTION", "CONTRACT", "REGULATORY", "ETHICS", "INITIATION", "ACTIVATION", "FIRST_PATIENT"]);
    expect(s.countries[0].sites.map((x) => x.site_number)).toEqual(["101", "102"]);
    expect(ev(s, s101, "REGULATORY").key).toBe(ev(s, s102, "REGULATORY").key);
    expect(ev(s, s101, "ETHICS")).toMatchObject({ status: "Expected", level: "site" });
    expect(ev(s, s101, "ETHICS").requirements[0].artifact_num).toBe("04.01.02");
  });

  it("a filed document nobody claims yet is suggested, not linked (D126)", async () => {
    const irb = await doc({ artifact_num: "04.01.02", artifact_name: "IRB or IEC Decision", custom_file_name: "IRB approval 101", study_site_id: s101, effective_date: "2026-03-20" });
    const e = ev((await get(lead)).body, s101, "ETHICS");
    expect(e.requirements[0].document).toBeNull();
    expect(e.requirements[0].suggestions.map((d) => d.id)).toEqual([irb]);
    expect(ev((await get(lead)).body, s102, "ETHICS").requirements[0].suggestions).toEqual([]);
  });
});

describe("linking (D125)", () => {
  it("a read-only role cannot link; an editor links with a reason and the event completes", async () => {
    const irb = docIds[0];
    expect((await call(link.POST, { token: cra.token, method: "POST", params: { studyId: study.id }, body: linkBody("ETHICS", "04.01.02", s101, irb) })).status).toBe(403);
    const r = await call(link.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body: linkBody("ETHICS", "04.01.02", s101, irb) });
    expect(r.status).toBe(200);
    const e = ev((await get(cra)).body, s101, "ETHICS");
    expect(e).toMatchObject({ status: "Completed", completed_on: "2026-03-20" });
    expect(e.requirements[0].document?.id).toBe(irb);
    const p = (await admin().from("placeholders").select("level, study_site_id, status, change_reason").eq("id", r.body.placeholder_id).single()).data;
    expect(p).toMatchObject({ level: "site", study_site_id: s101, status: "fulfilled", change_reason: "Confirmed from the TMF" });
  });

  it("refuses a document of another artifact, and a link without a reason", async () => {
    const cv = await doc({ artifact_num: "05.02.04", artifact_name: "PI CV", study_site_id: s101 });
    const wrong = await call(link.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body: linkBody("CONTRACT", "05.02.12", s101, cv) });
    expect(wrong.status).toBe(400);
    const notInStep = await call(link.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body: linkBody("CONTRACT", "05.02.04", s101, cv) });
    expect(notInStep.status).toBe(400);
    const noReason = await call(link.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body: { ...linkBody("ETHICS", "04.01.02", s101, docIds[0]), reason: "" } });
    expect(noReason.status).toBe(400);
  });

  it("expect creates the site's placeholder once, so a later filing fulfils it (D128)", async () => {
    const body = { step: "INITIATION", artifact_num: "05.03.01", study_country_id: country, study_site_id: s102 };
    const a = await call(expect_.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body });
    const b = await call(expect_.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body });
    expect(a.status).toBe(201);
    expect(b.body.placeholder_id).toBe(a.body.placeholder_id);
    const report = await doc({ artifact_num: "05.03.01", artifact_name: "Trial Initiation Monitoring Report", study_site_id: s102, status: "Draft" });
    const e = ev((await get(lead)).body, s102, "INITIATION");
    expect(e.requirements[0]).toMatchObject({ placeholder_id: a.body.placeholder_id });
    expect(e.requirements[0].document).toMatchObject({ id: report, label: "Draft" });
    expect(e.status).toBe("In Progress");
  });
});

describe("sequence checks (D127)", () => {
  it("flags an initiation report dated before the ethics decision", async () => {
    const siv = await doc({ artifact_num: "05.03.01", artifact_name: "Trial Initiation Monitoring Report", custom_file_name: "SIV report 101", study_site_id: s101, effective_date: "2026-03-15" });
    await call(link.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body: linkBody("INITIATION", "05.03.01", s101, siv) });
    const e = ev((await get(lead)).body, s101, "INITIATION");
    expect(e.sequence).toContain("SIV report 101 (15 Mar 2026) is dated before IRB approval 101 (20 Mar 2026) for Ethics Approval.");
  });
});

describe("unlinking and site restrictions", () => {
  it("unlink needs a reason and returns the requirement to open", async () => {
    const e = ev((await get(lead)).body, s101, "ETHICS");
    const pid = e.requirements[0].placeholder_id!;
    expect((await call(unlink.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body: { placeholder_id: pid, reason: "" } })).status).toBe(400);
    expect((await call(unlink.POST, { token: cra.token, method: "POST", params: { studyId: study.id }, body: { placeholder_id: pid, reason: "Linked in error" } })).status).toBe(403);
    const r = await call(unlink.POST, { token: lead.token, method: "POST", params: { studyId: study.id }, body: { placeholder_id: pid, reason: "Linked in error" } });
    expect(r.status).toBe(200);
    const after = ev((await get(lead)).body, s101, "ETHICS");
    expect(after.requirements[0].document).toBeNull();
    expect(after.status).not.toBe("Completed");

    const res = await history.GET(apiRequest(`/api/v1/studies/${study.id}/story/history?placeholders=${pid}`, { token: lead.token }), { params: Promise.resolve({ studyId: study.id }) });
    expect(res.status).toBe(200);
    const h = { body: await res.json() };
    expect(h.body.data.map((x: { what: string; reason: string | null }) => `${x.what}:${x.reason}`)).toEqual(
      expect.arrayContaining(["Linked:Confirmed from the TMF", "Unlinked:Linked in error"]));
  });

  it("a user restricted to site 101 sees only site 101 (Part 25)", async () => {
    const { error } = await admin().from("study_members").update({ site_ids: [s101] }).eq("user_id", cra.id).eq("study_id", study.code);
    if (error) throw error;
    const s = (await get(cra)).body as Story;
    expect(s.countries[0].sites.map((x) => x.site_number)).toEqual(["101"]);
  });
});
