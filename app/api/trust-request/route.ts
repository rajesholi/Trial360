import { createHash } from "node:crypto";
import { z } from "zod";
import { emailLayout, escapeHtml, sendEmail } from "@/lib/email";
import { handle, invalidRequest, parseBody } from "@/lib/api/http";
import { ApiError } from "@/lib/api/http";
import { serviceClient } from "@/lib/api/service";

const schema = z.object({
  name: z.string().trim().min(2).max(200),
  email: z.string().trim().email().max(320),
  company: z.string().trim().min(2).max(200),
  job_title: z.string().trim().max(200).optional(),
  message: z.string().trim().max(2000).optional(),
  website: z.string().max(0).optional(),   // honeypot: people leave it empty
}).strict();

const PER_HOUR = 3;

// Part 32d (D137): public request for the NDA evidence pack from /trust. Rate-limited per network; platform operators
// are e-mailed. Stored in trust_requests (not a demo request).
export const POST = handle(async (req: Request) => {
  const b = await parseBody(req, schema).catch(() => { throw invalidRequest("Check the form: name, work e-mail and company are required"); });
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const ipHash = createHash("sha256").update(`trust-request:${ip}`).digest("hex");
  const svc = serviceClient();
  const { count } = await svc.from("trust_requests").select("id", { count: "exact", head: true })
    .eq("ip_hash", ipHash).gte("created_at", new Date(Date.now() - 3_600_000).toISOString());
  if ((count ?? 0) >= PER_HOUR) throw new ApiError("rate_limited", "Too many requests from this network. Try again in an hour.");

  const { error } = await svc.from("trust_requests").insert([{ name: b.name, email: b.email, company: b.company,
    job_title: b.job_title || null, message: b.message || null, ip_hash: ipHash }]);
  if (error) throw new Error(`Request could not be saved: ${error.message}`);

  const { data: operators } = await svc.from("admin_users").select("email").eq("is_active", true);
  await Promise.all((operators ?? []).map((o) => sendEmail(o.email as string, `Evidence pack request: ${b.company}`, emailLayout("New evidence pack request",
    `<p style="color:#374151;font-size:14px"><b>${escapeHtml(b.name)}</b>${b.job_title ? `, ${escapeHtml(b.job_title)}` : ""} at <b>${escapeHtml(b.company)}</b> (${escapeHtml(b.email)})</p>
     ${b.message ? `<p style="color:#374151;font-size:14px">${escapeHtml(b.message)}</p>` : ""}
     <p style="color:#6B7280;font-size:12px">Send the NDA first, then the pack built with scripts/trust-pack.mjs.</p>`))));
  return Response.json({ ok: true });
});
