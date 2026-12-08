import { z } from "zod";
import { emailLayout, escapeHtml, sendEmail } from "@/lib/email";
import { hasPermission, type Role } from "@/lib/permissions";
import { requirePlatformAdmin, requireUser } from "@/lib/api/auth";
import { dbError } from "@/lib/api/db";
import { conflict, handle, parseBody } from "@/lib/api/http";
import { notify } from "@/lib/api/notify";
import { serviceClient } from "@/lib/api/service";

const IMPACT_LABEL = { none: "None", low: "Low", retest: "Re-test" } as const;

const schema = z.object({
  version: z.string().trim().regex(/^[0-9a-f]{7,40}$/, "Use the git commit of the release"),
  title: z.string().trim().min(3).max(200),
  summary: z.string().trim().min(3).max(4000),
  impact: z.enum(["none", "low", "retest"]),
  requirement_ids: z.array(z.string().regex(/^[A-Z]{2,4}-\d{2}$/)).max(200).default([]),
  affected_controls: z.string().trim().max(500).optional(),
  customer_action: z.string().trim().max(2000).optional(),
  iq_result: z.string().trim().regex(/^PASS \d+\/\d+$/, "Record the IQ result, e.g. PASS 146/146"),
}).strict();

// Part 32d (D136): release notes with validation impact (docs/trust/release-management.md). Every signed-in user reads.
export const GET = handle(async (req: Request) => {
  const ctx = await requireUser(req);
  const { data, error } = await ctx.db.from("system_releases")
    .select("id, version, released_at, title, summary, impact, requirement_ids, affected_controls, customer_action, iq_result")
    .order("released_at", { ascending: false }).limit(100);
  if (error) throw dbError(error);
  return Response.json({ releases: data ?? [] });
});

// A platform operator records a release after the IQ check on production. Releases with impact low or re-test notify
// every organisation's administrators in the product and by e-mail.
export const POST = handle(async (req: Request) => {
  const { user } = await requirePlatformAdmin(req);
  const b = await parseBody(req, schema);
  const svc = serviceClient();
  const { data: rel, error } = await svc.from("system_releases").insert([{ ...b, created_by: user.id }]).select("id, released_at").single();
  if (error) {
    if (/duplicate/i.test(error.message)) throw conflict("This release is already recorded");
    throw dbError(error);
  }

  let notified = 0;
  if (b.impact !== "none") {
    const { data: roles } = await svc.from("user_roles").select("user_id, org_id, email, role").eq("is_active", true);
    const admins = (roles ?? []).filter((r) => hasPermission(r.role as Role, "manage_roles"));
    const title = `Release ${b.version.slice(0, 7)}: validation impact ${IMPACT_LABEL[b.impact]}`;
    const body = `${b.title}. ${b.customer_action ?? (b.impact === "retest" ? "Re-run the affected PQ / UAT scenarios before relying on the change." : "Review the release note.")}`;
    await notify(admins.map((a) => ({ org_id: a.org_id as string, user_id: a.user_id as string, kind: "release" as const, title, body: body.slice(0, 2000), panel: "releases" })));
    const emails = [...new Set(admins.map((a) => a.email as string).filter(Boolean))];
    await Promise.all(emails.map((to) => sendEmail(to, `TMF360 ${title}`, emailLayout("A TMF360 release needs your review",
      `<p style="color:#374151;font-size:14px"><b>${escapeHtml(b.title)}</b></p>
       <p style="color:#374151;font-size:14px">${escapeHtml(b.summary)}</p>
       <p style="color:#374151;font-size:14px">Validation impact: <b>${IMPACT_LABEL[b.impact]}</b>${b.requirement_ids.length ? ` · Requirements: ${escapeHtml(b.requirement_ids.join(", "))}` : ""}</p>
       <p style="color:#374151;font-size:14px">${escapeHtml(body)}</p>
       <p style="color:#6B7280;font-size:12px">Details: TMF360 → Releases & validation impact.</p>`))));
    notified = admins.length;
  }
  return Response.json({ id: rel.id, released_at: rel.released_at, notified }, { status: 201 });
});
