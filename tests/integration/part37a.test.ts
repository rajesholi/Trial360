// Part 37a — standalone Sign360 (docs/part37-plan.md D180–D187): a sponsor sends a request without a study to a site
// investigator who has no Trial360 account yet, a site user from another organisation and a sponsor colleague. The
// newcomer accepts the single-use link and chooses a password; outside signers see only their own request; the
// request completes without a TMF360 hand-off.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as requests from "@/app/api/v1/sign360/requests/route";
import * as signersRoute from "@/app/api/v1/sign360/signers/route";
import * as accept from "@/app/api/v1/sign360/invitations/accept/route";
import * as me from "@/app/api/v1/sign360/me/route";
import * as one from "@/app/api/v1/sign-requests/[requestId]/route";
import * as sign from "@/app/api/v1/sign-requests/[requestId]/sign/route";
import { Fixtures, admin, anonClient, call, type TestUser } from "./fixtures";
import { cleanupSign360 } from "./sign360-cleanup";

const fx = new Fixtures();
let sponsorOrg: string, siteOrg: string;
let sender: TestUser, monitor: TestUser, siteUser: TestUser, loner: TestUser;
const newcomerEmail = `test-${fx.runId}-pi-new@example.test`;
let newcomer: { id: string; token: string; password: string };
let requestId: string;
const sha = (b: Uint8Array | Buffer) => createHash("sha256").update(b).digest("hex");

async function storedPdf(label: string) {
  const doc = await PDFDocument.create();
  doc.addPage([612, 792]).drawText(`${label} ${randomUUID()}`, { x: 50, y: 700, size: 10 });
  const bytes = await doc.save();
  const path = `${sponsorOrg}/sign360/${sha(bytes)}.pdf`;
  const { error } = await sender.db.storage.from("Documents").upload(path, bytes, { contentType: "application/pdf" });
  if (error) throw error;
  fx.trackFile("Documents", path);
  return { file_path: path, file_name: `${label}.pdf`, file_hash: sha(bytes), file_size: bytes.length, page_count: 1 };
}

/** An invitation link as the e-mail would carry it (the real token is only ever e-mailed; its hash is stored). */
async function link(userId: string, opts: { expired?: boolean } = {}) {
  const token = randomBytes(32).toString("base64url");
  const { error } = await admin().from("sign_invitations").insert([{ user_id: userId, request_id: requestId, token_hash: sha(Buffer.from(token)),
    ...(opts.expired ? { expires_at: new Date(Date.now() - 60_000).toISOString() } : {}) }]);
  if (error) throw error;
  return token;
}

beforeAll(async () => {
  sponsorOrg = await fx.org("p37-sponsor");
  siteOrg = await fx.org("p37-site", "Site");
  sender = await fx.user("p37-sender", { orgId: sponsorOrg, role: "TMF Lead" });
  monitor = await fx.user("p37-monitor", { orgId: sponsorOrg, role: "Sponsor Admin" });
  siteUser = await fx.user("p37-site", { orgId: siteOrg, role: "System Administrator" });
  loner = await fx.user("p37-loner");
  fx.trackEmail(newcomerEmail);
});

afterAll(async () => {
  await cleanupSign360(fx, [sponsorOrg, siteOrg]);
  await fx.cleanup();
});

describe("standalone Sign360: sending", () => {
  it("lists the organisation's members as possible signers without a study", async () => {
    const r = await call(signersRoute.GET, { token: sender.token });
    expect(r.status).toBe(200);
    expect(r.body.map((c: { user_id: string }) => c.user_id).sort()).toEqual([sender.id, monitor.id].sort());
  });

  it("needs a role that may send; a person outside any organisation cannot send (D182)", async () => {
    const r = await call(requests.POST, { token: loner.token, method: "POST", body: { ...(await storedPdf("x")), title: "No",
      signers: [{ user_id: sender.id, meaning: "Approved", position: 1 }], fields: [] } });
    expect(r.status).toBe(403);
  });

  it("refuses an external signer without the identity basis (D183)", async () => {
    const r = await call(requests.POST, { token: sender.token, method: "POST", body: { ...(await storedPdf("y")), title: "No basis",
      signers: [{ email: newcomerEmail, name: "Dr New Investigator", identity_basis: "", meaning: "Approved", position: 1 }], fields: [] } });
    expect(r.status).toBe(400);
  });

  it("sends without a study to a newcomer, a site user and a colleague; the newcomer gets an account and an invitation", async () => {
    const r = await call(requests.POST, { token: sender.token, method: "POST", body: { ...(await storedPdf("1572")), title: "Form FDA 1572 - site 104",
      signers: [
        { email: newcomerEmail, name: "Dr New Investigator", identity_basis: "Principal investigator of site 104 per the site selection letter", meaning: "I am the investigator named on this form", position: 1 },
        { email: siteUser.email, name: "Sam Site", identity_basis: "Study coordinator of site 104", meaning: "I have reviewed this form", position: 2 },
        { user_id: monitor.id, meaning: "Accepted for the sponsor", position: 3 },
      ], fields: [{ signer_index: 0, page: 1, x: 0.1, y: 0.8, w: 0.3, h: 0.08 }] } });
    expect(r.status).toBe(201);
    requestId = r.body.request.id;
    expect(r.body.request).toMatchObject({ study_id: null, study_code: null, status: "in_progress", source_verified: true, org_id: sponsorOrg });
    expect(r.body.signers.map((s: { kind: string; signer_name: string }) => [s.kind, s.signer_name]))
      .toEqual([["external", "Dr New Investigator"], ["external", "Sam Site"], ["member", expect.any(String)]]);
    expect(r.body.signers[0].identity_basis).toMatch(/site selection letter/);
    expect(r.body.events.map((e: { event: string }) => e.event)).toEqual(["created", "sent", "invited"]);

    const { data: id } = await admin().rpc("sign360_user_by_email", { p_email: newcomerEmail });
    const { data: account } = await admin().auth.admin.getUserById(id);
    expect(account.user?.email_confirmed_at ?? null).toBeNull();   // no password until they accept
    const { data: inv } = await admin().from("sign_invitations").select("used_at, expires_at").eq("user_id", id);
    expect(inv).toHaveLength(1);
    expect(inv![0].used_at).toBeNull();
    newcomer = { id, token: "", password: `Pw-${randomUUID()}` };
  });
});

describe("standalone Sign360: the invitation link (D183)", () => {
  it("refuses an expired link and a short password", async () => {
    const expired = await link(newcomer.id, { expired: true });
    expect((await call(accept.POST, { method: "POST", body: { token: expired, password: newcomer.password } })).status).toBe(410);
    const t = await link(newcomer.id);
    expect((await call(accept.POST, { method: "POST", body: { token: t, password: "short" } })).status).toBe(400);
    expect((await call(accept.POST, { method: "POST", body: { token: "x".repeat(43), password: newcomer.password } })).status).toBe(404);
  });

  it("sets the password once; the link and every older link stop working", async () => {
    const t = await link(newcomer.id);
    const r = await call(accept.POST, { method: "POST", body: { token: t, password: newcomer.password } });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ email: newcomerEmail, request_id: requestId });
    expect((await call(accept.POST, { method: "POST", body: { token: t, password: newcomer.password } })).status).toBe(410);
    const { data: open } = await admin().from("sign_invitations").select("id").eq("user_id", newcomer.id).is("used_at", null);
    expect(open).toEqual([]);

    const db = anonClient();
    const { data, error } = await db.auth.signInWithPassword({ email: newcomerEmail, password: newcomer.password });
    expect(error).toBeNull();
    newcomer.token = data.session!.access_token;
    await fx.confirmSigning(newcomer.id, newcomer.token);
  });
});

describe("standalone Sign360: outside signers (D184)", () => {
  it("an outside signer has no organisation and may not send", async () => {
    const r = await call(me.GET, { token: newcomer.token });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ email: newcomerEmail, org_id: null, can_send: false });
  });

  it("sees only the requests they are asked to sign", async () => {
    const other = await call(requests.POST, { token: sender.token, method: "POST", body: { ...(await storedPdf("internal")), title: "Internal memo",
      signers: [{ user_id: monitor.id, meaning: "Approved", position: 1 }], fields: [] } });
    expect(other.status).toBe(201);
    for (const t of [newcomer.token, siteUser.token]) {
      const inbox = await call(requests.GET, { token: t });
      expect(inbox.body.map((x: { id: string }) => x.id)).toEqual([requestId]);
      const all = await call(requests.GET, { token: `${t}` });
      expect(all.body.every((x: { id: string }) => x.id === requestId)).toBe(true);
      expect((await call(one.GET, { token: t, params: { requestId: other.body.request.id } })).status).toBe(404);
    }
    const { data } = await anonClient().from("sign_requests").select("id");
    expect(data ?? []).toEqual([]);
  });

  it("signs in order across organisations and completes without a TMF360 hand-off (D185)", async () => {
    expect((await call(sign.POST, { token: siteUser.token, method: "POST", params: { requestId }, body: { password: siteUser.password } })).status).toBe(400);
    const a = await call(sign.POST, { token: newcomer.token, method: "POST", params: { requestId }, body: { password: newcomer.password } });
    expect(a.status).toBe(200);
    expect(a.body.remaining).toBe(2);
    const b = await call(sign.POST, { token: siteUser.token, method: "POST", params: { requestId }, body: { password: siteUser.password } });
    expect(b.body.remaining).toBe(1);
    const c = await call(sign.POST, { token: monitor.token, method: "POST", params: { requestId }, body: { password: monitor.password } });
    expect(c.status).toBe(200);
    expect(c.body).toMatchObject({ remaining: 0, completed: true, completion_error: null });
    const r = c.body.request.request;
    expect(r).toMatchObject({ status: "completed", handoff: "none", intake_item_id: null });
    expect(r.final_path).toBe(`${sponsorOrg}/sign360/signed/${r.final_hash}.pdf`);
    expect(c.body.request.events.map((e: { event: string }) => e.event))
      .toEqual(["created", "sent", "invited", "accepted", "signed", "signed", "signed", "completed"]);
    const { data: chain } = await monitor.db.rpc("verify_sign360_events", { p_request: requestId });
    expect(chain.every((x: { is_valid: boolean }) => x.is_valid)).toBe(true);
    const { data: items } = await admin().from("intake_items").select("id").eq("org_id", sponsorOrg);
    expect(items).toEqual([]);
  });
});
