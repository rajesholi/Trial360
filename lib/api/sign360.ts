// Sign360 server logic (docs/part36-plan.md D170–D178, docs/part37-plan.md D180–D187). Requests are read as the user
// (RLS); the steps only the server may take — the source integrity check (D172), accounts and invitation links for
// external signers (D183) and the signed copy (D175, D185) — use the service role after the route checked the caller.
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { emailLayout, escapeHtml, sendEmail } from "../email";
import { buildSignedPdf, inspectPdf, type StampEvent, type StampField, type StampSigner } from "../sign360/pdf";
import type { RequestContext } from "./auth";
import { dbError } from "./db";
import { gone, invalidRequest, notFound } from "./http";
import { recordPasswordChange } from "./lockout";
import { notify } from "./notify";
import { receiveSignedCopy } from "./receive";
import { serviceClient } from "./service";

export type SignRequest = {
  id: string; org_id: string; study_id: string | null; study_code: string | null; title: string; message: string | null; artifact_num: string | null;
  study_site_id: string | null; source_path: string; source_name: string; source_hash: string; source_size: number; page_count: number;
  source_verified: boolean; status: "in_progress" | "completed" | "declined" | "voided"; final_path: string | null; final_hash: string | null;
  final_size: number | null; intake_item_id: string | null; handoff: "none" | "tmf360"; completed_at: string | null; closed_by: string | null;
  closed_at: string | null; closed_reason: string | null; created_by: string; created_at: string;
};
export type SignSigner = {
  id: string; request_id: string; user_id: string; signer_name: string; signer_email: string; meaning: string; position: number;
  kind: "member" | "external"; identity_basis: string | null;
  status: "pending" | "signed" | "declined"; signed_at: string | null; signature_hash: string | null; decline_reason: string | null;
};
export type SignField = { id: string; request_id: string; signer_id: string; page: number; x: number; y: number; w: number; h: number };
export type SignEvent = { id: string; request_id: string; sequence_no: number; event: string; actor_email: string | null; detail: string | null; created_at: string };

export const MAX_PDF_BYTES = 30 * 1024 * 1024;
const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

async function download(path: string): Promise<Uint8Array | null> {
  const { data } = await serviceClient().storage.from("Documents").download(path);
  return data ? new Uint8Array(await data.arrayBuffer()) : null;
}

const event = async (requestId: string, kind: string, detail: string, actor = "system") => {
  const { error } = await serviceClient().from("sign_events").insert([{ request_id: requestId, event: kind, actor_email: actor, detail }]);
  if (error) throw new Error(`Could not record the ${kind} event: ${error.message}`);
};

// ---------------------------------------------------------------- reading

/** A request the caller may see (RLS), with signers, fields and events; anything else is "not found". */
export async function loadRequest(ctx: RequestContext, id: string) {
  const { data: r, error } = await ctx.db.from("sign_requests").select("*").eq("id", id).maybeSingle();
  if (error) throw dbError(error);
  if (!r) throw notFound();
  const [s, f, e] = await Promise.all([
    ctx.db.from("sign_signers").select("*").eq("request_id", id).order("position").order("created_at"),
    ctx.db.from("sign_fields").select("*").eq("request_id", id).order("page"),
    ctx.db.from("sign_events").select("id, request_id, sequence_no, event, actor_email, detail, created_at").eq("request_id", id).order("sequence_no"),
  ]);
  for (const q of [s, f, e]) if (q.error) throw dbError(q.error);
  const signers = (s.data ?? []) as SignSigner[];
  return { request: r as SignRequest, signers, fields: (f.data ?? []) as SignField[], events: (e.data ?? []) as SignEvent[],
    my_turn: isMyTurn(r as SignRequest, signers, ctx.user.id), can_void: r.status === "in_progress" && r.created_by === ctx.user.id };
}

export function isMyTurn(r: Pick<SignRequest, "status" | "source_verified">, signers: Pick<SignSigner, "user_id" | "status" | "position">[], userId: string) {
  const open = signers.filter((x) => x.status === "pending");
  const turn = open.length ? Math.min(...open.map((x) => x.position)) : null;
  const me = signers.find((x) => x.user_id === userId);
  return !!me && me.status === "pending" && me.position === turn && r.status === "in_progress" && r.source_verified;
}

/** Requests the caller sees, with their signers: those they must sign, those they sent, or everything visible. */
export async function listRequests(ctx: RequestContext, opts: { studyId?: string | null; box?: "inbox" | "sent" | "all" }) {
  let q = ctx.db.from("sign_requests").select("*").order("created_at", { ascending: false }).limit(300);
  if (opts.studyId) q = q.eq("study_id", opts.studyId);
  if (opts.box === "sent") q = q.eq("created_by", ctx.user.id);
  const { data: rows, error } = await q;
  if (error) throw dbError(error);
  const requests = (rows ?? []) as SignRequest[];
  const { data: s, error: sErr } = requests.length
    ? await ctx.db.from("sign_signers").select("*").in("request_id", requests.map((r) => r.id)).order("position")
    : { data: [], error: null };
  if (sErr) throw dbError(sErr);
  const signers = (s ?? []) as SignSigner[];
  const out = requests.map((r) => {
    const mine = signers.filter((x) => x.request_id === r.id);
    return { ...r, signers: mine, my_turn: isMyTurn(r, mine, ctx.user.id) };
  });
  return opts.box === "inbox" ? out.filter((r) => r.signers.some((x) => x.user_id === ctx.user.id)) : out;
}

// ---------------------------------------------------------------- creating

const member = z.object({
  user_id: z.string().uuid(),
  meaning: z.string().trim().min(3, "Give the meaning of each signature").max(200),
  position: z.number().int().min(1).max(20),
}).strict();
const external = z.object({
  email: z.string().trim().toLowerCase().email("Give a valid e-mail address").max(254),
  name: z.string().trim().min(2, "Give the signer's full name").max(200),
  identity_basis: z.string().trim().min(3, "Say how you know this is the right person").max(500),
  meaning: z.string().trim().min(3, "Give the meaning of each signature").max(200),
  position: z.number().int().min(1).max(20),
}).strict();

export const createSchema = z.object({
  title: z.string().trim().min(2).max(300),
  message: z.string().trim().max(4000).optional(),
  study_id: z.string().uuid().nullish(),
  artifact_num: z.string().regex(/^\d\d\.\d\d\.\d\d$/, "Use the artifact number, e.g. 05.02.03").nullish(),
  study_site_id: z.string().uuid().nullish(),
  file_path: z.string().min(10).max(500),
  file_name: z.string().trim().min(1).max(300).regex(/\.pdf$/i, "Only PDF files can be signed"),
  file_hash: z.string().regex(/^[0-9a-f]{64}$/),
  file_size: z.number().int().positive().max(MAX_PDF_BYTES, "The PDF is larger than 30 MB"),
  page_count: z.number().int().min(1).max(2000),
  signers: z.array(z.union([member, external])).min(1, "Add at least one signer").max(20),
  fields: z.array(z.object({
    signer_index: z.number().int().min(0).max(19),
    page: z.number().int().min(1),
    x: z.number().min(0).lt(1), y: z.number().min(0).lt(1), w: z.number().gt(0).max(1), h: z.number().gt(0).max(1),
  }).strict()).max(200),
}).strict();
export type CreateBody = z.infer<typeof createSchema>;

/** D183: makes sure every external signer's address has an account (created unconfirmed, without a password). */
async function ensureAccounts(signers: CreateBody["signers"]) {
  const svc = serviceClient();
  for (const s of signers) {
    if (!("email" in s)) continue;
    const { data: existing, error } = await svc.rpc("sign360_user_by_email", { p_email: s.email });
    if (error) throw new Error(`Account lookup failed: ${error.message}`);
    if (existing) continue;
    const { error: cErr } = await svc.auth.admin.createUser({ email: s.email, email_confirm: false,
      user_metadata: { full_name: s.name, sign360_invited: true } });
    if (cErr && !/already/i.test(cErr.message)) throw new Error(`Could not prepare an account for ${s.email}: ${cErr.message}`);
  }
}

export async function createRequest(ctx: RequestContext, b: CreateBody, origin: string) {
  if (new Set(b.signers.map((s) => ("email" in s ? s.email : s.user_id))).size !== b.signers.length) throw invalidRequest("Each person can sign a request only once");
  if (b.signers.some((s) => "email" in s && s.email === (ctx.user.email ?? "").toLowerCase())) throw invalidRequest("Add yourself as a member of your organisation, not as an external signer");
  await ensureAccounts(b.signers);
  const { data: id, error } = await ctx.db.rpc("sign360_create_request", {
    p_study: b.study_id ?? null, p_title: b.title, p_message: b.message ?? null, p_artifact_num: b.artifact_num ?? null, p_site: b.study_site_id ?? null,
    p_source_path: b.file_path, p_source_name: b.file_name, p_source_hash: b.file_hash, p_source_size: b.file_size, p_page_count: b.page_count,
    p_signers: b.signers, p_fields: b.fields,
  });
  if (error) throw dbError(error);
  await verifyAndSend(id as string, origin);
  return loadRequest(ctx, id as string);
}

/**
 * D172: re-hashes the stored PDF and checks it opens, has the stated pages and no field on a rotated page. Only then is
 * the request sent and the first signers told. A failed check voids the request with the reason.
 */
export async function verifyAndSend(requestId: string, origin: string) {
  const svc = serviceClient();
  const { data: r } = await svc.from("sign_requests").select("*").eq("id", requestId).single();
  const req = r as SignRequest;
  const fail = async (why: string) => {
    await svc.from("sign_requests").update({ status: "voided", closed_at: new Date().toISOString(), closed_reason: why }).eq("id", req.id);
    await event(req.id, "voided", why);
    throw invalidRequest(why);
  };
  const bytes = await download(req.source_path);
  if (!bytes) return fail("The PDF was not found in storage. Upload it again.");
  if (bytes.length > MAX_PDF_BYTES) return fail("The PDF is larger than 30 MB.");
  if (sha256(bytes) !== req.source_hash) return fail("The stored PDF does not match its checksum. Upload it again.");
  let info;
  try {
    info = await inspectPdf(bytes);
  } catch {
    return fail("The file is not a readable PDF, or it is password-protected.");
  }
  if (info.pageCount !== req.page_count) return fail(`The PDF has ${info.pageCount} pages, not ${req.page_count}.`);
  const { data: fields } = await svc.from("sign_fields").select("page").eq("request_id", req.id);
  const rotated = (fields ?? []).find((f) => info.rotatedPages.includes(f.page));
  if (rotated) return fail(`Page ${rotated.page} is rotated; place signatures on an upright page.`);

  const { error } = await svc.from("sign_requests").update({ source_verified: true }).eq("id", req.id);
  if (error) throw error;
  await event(req.id, "sent", `Integrity check passed (sha256 ${req.source_hash}); sent for signature`);
  await notifyTurn(req.id, origin);
}

// ---------------------------------------------------------------- notices

const p = (html: string) => `<p style="color:#374151;font-size:14px">${html}</p>`;

/** Tells the signers whose turn it is. An external signer without a password gets a single-use invitation link (D183). */
export async function notifyTurn(requestId: string, origin: string) {
  const svc = serviceClient();
  const [{ data: r }, { data: signers }] = await Promise.all([
    svc.from("sign_requests").select("*").eq("id", requestId).single(),
    svc.from("sign_signers").select("*").eq("request_id", requestId),
  ]);
  const req = r as SignRequest | null;
  if (!req || req.status !== "in_progress") return;
  const { data: sender } = await svc.from("user_roles").select("full_name, email").eq("user_id", req.created_by).eq("org_id", req.org_id).limit(1).maybeSingle();
  const open = ((signers ?? []) as SignSigner[]).filter((s) => s.status === "pending");
  if (!open.length) return;
  const turn = Math.min(...open.map((s) => s.position));
  const now = open.filter((s) => s.position === turn);
  const { data: org } = await svc.from("organizations").select("name").eq("id", req.org_id).maybeSingle();
  const from = `${(sender?.full_name || "").trim() || sender?.email || "Someone"}${org?.name ? ` (${org.name})` : ""}`;

  const members = now.filter((s) => s.kind === "member");
  if (req.study_id && members.length) {
    await notify(members.map((s) => ({ org_id: req.org_id, user_id: s.user_id, kind: "signature_request" as const, title: `Please sign: ${req.title}`.slice(0, 300),
      body: `Your signature means: ${s.meaning}.`, study_id: req.study_id, panel: "signatures" })));
  }
  for (const s of now) {
    let link = `${origin}/sign360/r/${req.id}`;
    let how = "Sign in to Sign360 with your Trial360 account. You will be asked for your password when you sign.";
    if (s.kind === "external") {
      const { data: account } = await svc.auth.admin.getUserById(s.user_id);
      if (account?.user && !account.user.email_confirmed_at) {
        const token = randomBytes(32).toString("base64url");
        const { error } = await svc.from("sign_invitations").insert([{ user_id: s.user_id, request_id: req.id, token_hash: sha256(Buffer.from(token)) }]);
        if (error) throw new Error(`Could not create the invitation: ${error.message}`);
        await event(req.id, "invited", `Invitation link e-mailed to ${s.signer_email} (single use, 7 days)`);
        link = `${origin}/sign360/invite#t=${token}`;
        how = "Open the link, choose your password, then review and sign. The link works once and expires in 7 days. You will be asked for your password again when you sign.";
      }
    }
    await sendEmail(s.signer_email, `Signature requested: ${req.title}`, emailLayout("Signature requested",
      p(`Hello ${escapeHtml(s.signer_name)},`) +
      p(`${escapeHtml(from)} asks you to sign <strong>${escapeHtml(req.title)}</strong>. Your signature will mean: <em>${escapeHtml(s.meaning)}</em>.`) +
      (req.message ? `<p style="color:#374151;font-size:14px;border-left:3px solid #e5e7eb;padding-left:10px">${escapeHtml(req.message)}</p>` : "") +
      p(`<a href="${escapeHtml(link)}" style="color:#ea580c;font-weight:600">Review and sign</a>`) + p(escapeHtml(how)) +
      `<p style="color:#6b7280;font-size:12px">Sign360 by Trial360 OS. Electronic signatures under 21 CFR Part 11 controls.</p>`)).catch(() => undefined);
  }
}

async function notifyAll(req: SignRequest, title: string, body: string, origin: string | null) {
  const svc = serviceClient();
  const { data: signers } = await svc.from("sign_signers").select("user_id, signer_email, signer_name, kind").eq("request_id", req.id);
  const people = (signers ?? []) as Pick<SignSigner, "user_id" | "signer_email" | "signer_name" | "kind">[];
  if (req.study_id) {
    const members = [...new Set([req.created_by, ...people.filter((s) => s.kind === "member").map((s) => s.user_id)])];
    await notify(members.map((u) => ({ org_id: req.org_id, user_id: u, kind: "signature_update" as const, title: title.slice(0, 300), body, study_id: req.study_id, panel: "signatures" })));
  }
  // E-mail reaches everyone, including external signers, who have no in-app notices.
  const { data: sender } = await svc.from("user_roles").select("email").eq("user_id", req.created_by).limit(1).maybeSingle();
  const to = [...new Set([sender?.email, ...people.map((s) => s.signer_email)].filter(Boolean))] as string[];
  const link = origin ? p(`<a href="${escapeHtml(`${origin}/sign360/r/${req.id}`)}" style="color:#ea580c;font-weight:600">Open in Sign360</a>`) : "";
  for (const addr of to) await sendEmail(addr, title, emailLayout(title, p(escapeHtml(body)) + link)).catch(() => undefined);
}

/** Declined or voided: everyone involved is told. */
export async function notifyClosed(requestId: string, origin: string) {
  const { data: r } = await serviceClient().from("sign_requests").select("*").eq("id", requestId).single();
  if (!r) return;
  const req = r as SignRequest;
  await notifyAll(req, `${req.status === "declined" ? "Declined" : "Voided"}: ${req.title}`, `Reason: ${req.closed_reason ?? ""}`, origin);
}

// ---------------------------------------------------------------- completing

/**
 * D175, D185: when every signer has signed — stamps the source, appends the certificate of completion, keeps the signed
 * copy in Sign360 and, for a request linked to a study, hands it to TMF360. Safe to call again: it does nothing unless
 * the request is fully signed and still open.
 */
export async function finalize(requestId: string, origin: string | null = null): Promise<{ completed: boolean }> {
  const svc = serviceClient();
  const { data: r } = await svc.from("sign_requests").select("*").eq("id", requestId).single();
  const req = r as SignRequest | null;
  if (!req || req.status !== "in_progress") return { completed: false };
  const [{ data: sg }, { data: fl }, { data: ev }, { data: sender }] = await Promise.all([
    svc.from("sign_signers").select("*").eq("request_id", req.id).order("position").order("signed_at"),
    svc.from("sign_fields").select("*").eq("request_id", req.id),
    svc.from("sign_events").select("event, actor_email, detail, created_at").eq("request_id", req.id).order("sequence_no"),
    svc.from("user_roles").select("full_name, email").eq("user_id", req.created_by).eq("org_id", req.org_id).limit(1).maybeSingle(),
  ]);
  const signers = (sg ?? []) as SignSigner[];
  if (!signers.length || signers.some((s) => s.status !== "signed")) return { completed: false };

  const source = await download(req.source_path);
  if (!source || sha256(source) !== req.source_hash) throw new Error(`Sign360 ${req.id}: the source PDF is missing or changed; not completing`);

  const stampSigners: StampSigner[] = signers.map((s) => ({ id: s.id, name: s.signer_name, email: s.signer_email, meaning: s.meaning,
    signedAt: s.signed_at!, signatureHash: s.signature_hash! }));
  const fields: StampField[] = ((fl ?? []) as SignField[]).map((f) => ({ signerId: f.signer_id, page: f.page, x: Number(f.x), y: Number(f.y), w: Number(f.w), h: Number(f.h) }));
  const events: StampEvent[] = (ev ?? []).map((e) => ({ at: e.created_at, event: e.event, actor: e.actor_email, detail: e.detail }));
  const bytes = await buildSignedPdf(source, { id: req.id, title: req.title, studyCode: req.study_code ?? "-", sourceName: req.source_name,
    sourceHash: req.source_hash, sender: (sender?.full_name || "").trim() || sender?.email || "the sender", createdAt: req.created_at,
    completedAt: new Date().toISOString() }, stampSigners, fields, events);

  // Sign360 keeps its own copy, by hash, never deleted.
  const hash = sha256(bytes);
  const path = `${req.org_id}/sign360/signed/${hash}.pdf`;
  const up = await svc.storage.from("Documents").upload(path, bytes, { contentType: "application/pdf", upsert: false });
  if (up.error && !/exists/i.test(up.error.message)) throw new Error(`Could not store the signed copy: ${up.error.message}`);
  const stored = await download(path);
  if (!stored || sha256(stored) !== hash) throw new Error(`Sign360 ${req.id}: the stored signed copy does not match its hash`);

  const intake = req.study_id && req.study_code ? await receiveSignedCopy({
    orgId: req.org_id, studyId: req.study_id, studyCode: req.study_code, bytes, fileName: `${req.source_name.replace(/\.pdf$/i, "")} - signed.pdf`,
    title: req.title, artifactNum: req.artifact_num, studySiteId: req.study_site_id, signers: signers.map((s) => s.signer_name).join("; "),
    requestId: req.id, sourceHash: req.source_hash,
  }) : null;

  const { error: cErr } = await svc.rpc("sign360_complete", { p_request: req.id, p_final_path: path, p_final_hash: hash, p_final_size: bytes.length, p_intake: intake });
  if (cErr) throw new Error(`Could not complete the request: ${cErr.message}`);
  await notifyAll(req, `Completed: ${req.title}`,
    intake ? "Every signer has signed. The signed copy is in Sign360 and in TMF360 Document Intake for filing." : "Every signer has signed. The signed copy is in Sign360.", origin);
  return { completed: true };
}

// ---------------------------------------------------------------- invitations

/** D183: an external signer opens their single-use link and chooses a password; the address is then confirmed. */
export async function acceptInvitation(token: string, password: string): Promise<{ email: string; request_id: string }> {
  const svc = serviceClient();
  const hash = sha256(Buffer.from(token));
  const { data: inv } = await svc.from("sign_invitations").select("*").eq("token_hash", hash).maybeSingle();
  if (!inv) throw notFound("This link is not valid. Ask the sender to send the request again.");
  if (inv.used_at) throw gone("This link has already been used. Sign in to Sign360 with your password.");
  if (new Date(inv.expires_at) < new Date()) throw gone("This link has expired. Ask the sender to send the request again.");
  // Claim first, so the link cannot be used twice at the same time.
  const { data: claimed } = await svc.from("sign_invitations").update({ used_at: new Date().toISOString() }).eq("id", inv.id).is("used_at", null).select("id").maybeSingle();
  if (!claimed) throw gone("This link has already been used. Sign in to Sign360 with your password.");

  const { data: account } = await svc.auth.admin.getUserById(inv.user_id);
  if (!account?.user) throw notFound("This link is not valid. Ask the sender to send the request again.");
  if (account.user.email_confirmed_at) throw gone("Your account already has a password. Sign in to Sign360 with it.");
  const { error } = await svc.auth.admin.updateUserById(inv.user_id, { password, email_confirm: true,
    user_metadata: { ...account.user.user_metadata, sign360_invited: false } });
  if (error) {
    await svc.from("sign_invitations").update({ used_at: null }).eq("id", inv.id);
    throw invalidRequest(/password/i.test(error.message) ? error.message : "The password could not be set. Try again.");
  }
  await recordPasswordChange(inv.user_id, "invitation");
  // Older links for the same person are no longer needed.
  await svc.from("sign_invitations").update({ used_at: new Date().toISOString() }).eq("user_id", inv.user_id).is("used_at", null);
  await event(inv.request_id, "accepted", `${account.user.email} confirmed their e-mail address with the invitation link and chose a password`);
  return { email: account.user.email!, request_id: inv.request_id };
}
