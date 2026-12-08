import { z } from "zod";
import { requireUser } from "@/lib/api/auth";
import { idParam } from "@/lib/api/db";
import { handle, invalidRequest, notFound, parseBody } from "@/lib/api/http";
import { newSecrets } from "@/lib/api/inspect";
import { sendEmail } from "@/lib/email";
import { isfDbError, isfReauthenticate } from "../../../_lib/isf";
import { linkEmail, linkState } from "../../../_lib/inspect";

// ISF Phase 6c (docs/isf/phase6c-plan.md): the inspection links of one ISF. Read as the user (RLS); created only through
// isf_create_inspection, which checks the PI / ISF owner, the scope and (for restricted sections) the PI's signature.
export const GET = handle(async (req: Request, { params }: { params: Promise<{ indexId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).indexId);
  const [sessions, open] = await Promise.all([
    ctx.db.from("isf_inspection_sessions").select("*").eq("index_id", id).order("created_at", { ascending: false }).limit(200),
    ctx.db.from("isf_inspection_requests").select("session_id").eq("index_id", id).eq("status", "open"),
  ]);
  if (sessions.error) throw isfDbError(sessions.error);
  if (open.error) throw isfDbError(open.error);
  const openBy = new Map<string, number>();
  for (const r of open.data ?? []) openBy.set(r.session_id, (openBy.get(r.session_id) ?? 0) + 1);
  return Response.json({ data: (sessions.data ?? []).map((s) => ({ ...s, state: linkState(s), open_requests: openBy.get(s.id) ?? 0 })) });
});

const code = z.string().regex(/^ISF_\d{2}(\.\d{2})?$/, "Use a zone (ISF_05) or section (ISF_05.02) code");
const schema = z.object({
  visitor_name: z.string().trim().min(2, "Give the visitor's name").max(200),
  visitor_email: z.string().trim().email("Enter a valid email address").max(320).optional().or(z.literal("")),
  visitor_org: z.string().trim().min(2, "Give the visitor's organisation").max(200),
  visitor_type: z.enum(["Monitor", "Auditor", "Regulatory inspector"]),
  purpose: z.string().trim().min(3, "Say what the review is for").max(2000),
  starts_at: z.string().datetime({ offset: true }).optional(),
  ends_at: z.string().datetime({ offset: true }),
  scope_codes: z.array(code).max(100).default([]),
  include_under_review: z.boolean().default(false),
  include_versions: z.boolean().default(false),
  include_audit: z.boolean().default(false),
  include_restricted: z.array(z.string().regex(/^ISF_\d{2}\.\d{2}$/)).max(20).default([]),
  restricted_reason: z.string().trim().max(2000).optional(),
  password: z.string().min(1).max(200).optional(),
  download_mode: z.enum(["view_only", "watermark", "original"]).default("view_only"),
  email_link: z.boolean().default(false),
}).strict();

// Creates a link and returns the secret link and the access code ONCE: only their hashes are kept. When asked, emails
// the link (never the code) to the visitor; the site gives the code by another channel (ISF-D34).
export const POST = handle(async (req: Request, { params }: { params: Promise<{ indexId: string }> }) => {
  const ctx = await requireUser(req);
  const id = idParam((await params).indexId);
  const b = await parseBody(req, schema);
  const starts = b.starts_at ? Date.parse(b.starts_at) : Date.now();
  if (Date.parse(b.ends_at) <= Math.max(starts, Date.now())) throw invalidRequest("The end must be after the start and in the future");
  if (Date.parse(b.ends_at) - Math.max(starts, Date.now()) > 90 * 86400000) throw invalidRequest("A link can last at most 90 days");
  if (b.email_link && !b.visitor_email) throw invalidRequest("Enter the visitor's email address to email the link");

  const { data: index, error } = await ctx.db.from("isf_indexes")
    .select("id, org_id, site_id, study_id, studies(study_id), sites(site_name)").eq("id", id).maybeSingle();
  if (error) throw isfDbError(error);
  if (!index) throw notFound();

  let proof: string | null = null;
  if (b.include_restricted.length) {
    if (!b.password) throw invalidRequest("Enter your password to sign the release of restricted sections");
    proof = await isfReauthenticate(ctx, b.password, "isf_inspection_restricted", { orgId: index.org_id, siteId: index.site_id, studyId: index.study_id });
  }

  const secrets = newSecrets();
  const { password: _pw, email_link: _mail, ...fields } = b;
  void _pw; void _mail;
  const { data: sessionId, error: cErr } = await ctx.db.rpc("isf_create_inspection", {
    p_index_id: id, p: { ...fields, visitor_email: b.visitor_email || null }, p_token_hash: secrets.tokenHash, p_code_hash: secrets.codeHash, p_proof: proof,
  });
  if (cErr) throw isfDbError(cErr);

  // The token travels in the URL fragment, which browsers never send to servers or write to logs.
  const link = `${new URL(req.url).origin}/site360/isf/inspect#t=${secrets.token}`;
  let emailed = false;
  if (b.email_link && b.visitor_email) {
    const study = index.studies as unknown as { study_id: string } | null;
    const site = index.sites as unknown as { site_name: string } | null;
    const { data: me } = await ctx.db.from("user_roles").select("full_name").eq("user_id", ctx.user.id).eq("org_id", index.org_id).maybeSingle();
    const mail = linkEmail({
      visitorName: b.visitor_name, siteName: site?.site_name ?? "the site", studyCode: study?.study_id ?? "", type: b.visitor_type,
      senderName: me?.full_name || ctx.user.email || "The site", link, endsAt: b.ends_at,
    });
    emailed = await sendEmail(b.visitor_email, mail.subject, mail.html);
    if (emailed) {
      const { error: mErr } = await ctx.db.rpc("isf_inspection_link_emailed", { p_session: sessionId });
      if (mErr) throw isfDbError(mErr);
    }
  }
  return Response.json({ id: sessionId, link, access_code: secrets.code, emailed }, { status: 201 });
});
