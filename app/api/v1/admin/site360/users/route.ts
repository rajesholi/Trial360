import { allRowsIn, mapLimit, requireAdminConsole, siteOrgs, utc } from "@/lib/api/admin";
import { handle } from "@/lib/api/http";

type RoleRow = { user_id: string; email: string | null; full_name: string | null; role: string | null; org_id: string; is_active: boolean | null; created_at: string };

// Platform admins only (Part 43 F): every user of a Site360 site organisation, with the site and last sign-in.
export const GET = handle(async (req: Request) => {
  const { db } = await requireAdminConsole(req);
  const { ids, label } = await siteOrgs(db);
  // Fix 28: ids in chunks (a long id list made the request fail), newest first again after merging the chunks.
  const roles = (await allRowsIn<RoleRow>(ids, (c, f, t) => db.from("user_roles").select("user_id,email,full_name,role,org_id,is_active,created_at")
    .in("org_id", c).order("created_at", { ascending: false }).order("id").range(f, t))).sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
  const lastSignIn = new Map<string, string | null>();
  // At most 10 auth lookups at once, so a long list doesn't hit the auth service's rate limit.
  await mapLimit([...new Set(roles.map((r) => r.user_id))], 10, async (id) => {
    const { data } = await db.auth.admin.getUserById(id);
    lastSignIn.set(id, data.user?.last_sign_in_at ?? null);
  });
  return Response.json({
    users: roles.map((u) => ({ ...u, created_at: utc(u.created_at), org_name: label(u.org_id), last_sign_in_at: lastSignIn.get(u.user_id) ?? null })),
  });
});
