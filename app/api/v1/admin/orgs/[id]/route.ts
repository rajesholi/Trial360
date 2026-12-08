import { allRows, requireAdminConsole, utc } from "@/lib/api/admin";
import { idParam } from "@/lib/api/db";
import { handle, notFound } from "@/lib/api/http";

type Step = { key: string; label: string; at: string | null; detail?: string | null };

// Platform admins only (Part 43 C): one client organisation in full: profile, users with last sign-in, studies with
// document counts and storage, tickets, and the onboarding timeline (demo → link → account → org → study → document →
// first invite). Logged in admin_access_log with this organisation as the target.
export const GET = handle(async (req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const orgId = idParam((await params).id);
  const { db } = await requireAdminConsole(req, orgId);

  const { data: org, error: orgErr } = await db.from("organizations")
    .select("id,name,type,code,country,timezone,product_type,regulatory_regions,trial_phases,therapeutic_areas,retention_period,team_size,created_by,created_at")
    .eq("id", orgId).maybeSingle();
  if (orgErr) throw new Error(orgErr.message);
  if (!org) throw notFound("Organisation not found");
  org.created_at = utc(org.created_at);

  const [roles, studies, docs, tickets, invites] = await Promise.all([
    allRows<{ user_id: string; email: string | null; full_name: string | null; role: string | null; is_active: boolean | null; created_at: string }>(
      (f, t) => db.from("user_roles").select("user_id,email,full_name,role,is_active,created_at").eq("org_id", orgId).order("created_at").order("id").range(f, t)),
    allRows<{ id: string; study_id: string; protocol: string | null; phase: string | null; status: string | null; created_at: string }>(
      (f, t) => db.from("studies").select("id,study_id,protocol,phase,status,created_at").eq("org_id", orgId).order("created_at").order("id").range(f, t)),
    allRows<{ study_id: string | null; file_size: number | null; created_at: string }>(
      (f, t) => db.from("documents").select("study_id,file_size,created_at").eq("org_id", orgId).is("deleted_at", null).order("created_at").order("id").range(f, t)),
    allRows<{ id: string; title: string | null; status: string | null; priority: string | null; created_by_email: string | null; created_at: string }>(
      (f, t) => db.from("support_tickets").select("id,title,status,priority,created_by_email,created_at").eq("org_id", orgId).order("created_at", { ascending: false }).order("id").range(f, t)),
    allRows<{ email: string | null; status: string | null; created_at: string; accepted_at: string | null }>(
      (f, t) => db.from("user_invitations").select("email,status,created_at,accepted_at").eq("org_id", orgId).order("created_at").range(f, t)),
  ]);

  // studies and documents also keep UTC without a zone.
  for (const s of studies) s.created_at = utc(s.created_at);
  for (const d of docs) d.created_at = utc(d.created_at);

  // Last sign-in per user (a handful per organisation).
  const accounts = new Map<string, { created_at: string; last_sign_in_at: string | null }>();
  const ids = [...new Set([...roles.map((r) => r.user_id), ...(org.created_by ? [org.created_by] : [])])];
  await Promise.all(ids.map(async (id) => {
    const { data } = await db.auth.admin.getUserById(id);
    if (data.user) accounts.set(id, { created_at: data.user.created_at, last_sign_in_at: data.user.last_sign_in_at ?? null });
  }));

  // Documents per study (documents carry the study code).
  const perStudy = new Map<string, { count: number; bytes: number; last: string | null }>();
  let bytes = 0;
  for (const d of docs) {
    bytes += d.file_size ?? 0;
    const k = d.study_id ?? "";
    const s = perStudy.get(k) ?? { count: 0, bytes: 0, last: null };
    s.count++; s.bytes += d.file_size ?? 0; s.last = d.created_at;
    perStudy.set(k, s);
  }

  // Onboarding: the link the founder signed up with, and the demo it came from (recorded, or matched by email).
  const founder = org.created_by ? roles.find((r) => r.user_id === org.created_by) ?? null : null;
  const { data: link } = org.created_by
    ? await db.from("signup_tokens").select("id,email,org_name,created_at,created_by,used_at,demo_request_id").eq("used_by", org.created_by)
      .order("used_at", { ascending: false }).limit(1).maybeSingle()
    : { data: null };
  let demo: { id: string; full_name: string | null; email: string | null; created_at: string; status: string | null } | null = null;
  let demoMatch: "recorded" | "email" | null = null;
  if (link?.demo_request_id) {
    const { data } = await db.from("demo_requests").select("id,full_name,email,created_at,status").eq("id", link.demo_request_id).maybeSingle();
    if (data) { demo = data; demoMatch = "recorded"; }
  }
  const email = (link?.email || founder?.email || "").trim();
  if (!demo && email) {
    const { data } = await db.from("demo_requests").select("id,full_name,email,created_at,status").ilike("email", email)
      .order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (data) { demo = data; demoMatch = "email"; }
  }

  const founderAccount = org.created_by ? accounts.get(org.created_by) : undefined;
  const steps: Step[] = [
    { key: "demo", label: "Demo requested", at: demo?.created_at ?? null, detail: demo ? `${demo.full_name ?? demo.email}${demoMatch === "email" ? " (matched by email)" : ""}` : null },
    { key: "link", label: "Sign-up link sent", at: link?.created_at ?? null, detail: link ? `to ${link.email || "(no email)"} by ${link.created_by ?? "-"}` : null },
    { key: "account", label: "Account created", at: founderAccount?.created_at ?? link?.used_at ?? null, detail: founder?.email ?? null },
    { key: "org", label: "Organisation set up", at: org.created_at, detail: org.name },
    { key: "study", label: "First study", at: studies[0]?.created_at ?? null, detail: studies[0]?.study_id ?? null },
    { key: "document", label: "First document", at: docs[0]?.created_at ?? null, detail: null },
    { key: "invite", label: "First user invited", at: invites[0]?.created_at ?? null, detail: invites[0]?.email ?? null },
  ];

  return Response.json({
    org,
    onboarding: steps,
    users: roles.map((r) => ({ ...r, created_at: utc(r.created_at), last_sign_in_at: accounts.get(r.user_id)?.last_sign_in_at ?? null, is_founder: r.user_id === org.created_by })),
    studies: studies.map((s) => {
      const d = perStudy.get(s.study_id);
      return { ...s, document_count: d?.count ?? 0, storage_bytes: d?.bytes ?? 0, last_upload_at: d?.last ?? null };
    }),
    tickets,
    invitations: invites,
    totals: { documents: docs.length, storage_bytes: bytes, open_tickets: tickets.filter((t) => t.status !== "Resolved").length },
  });
});
