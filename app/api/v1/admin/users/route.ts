import { allRows, orgNames, requireAdminConsole, utc } from "@/lib/api/admin";
import { handle } from "@/lib/api/http";

type RoleRow = { user_id: string; email: string | null; full_name: string | null; role: string | null; org_id: string | null; is_active: boolean | null; created_at: string };

// Platform admins only (Part 43 A): every user role across organisations, with the org name and last sign-in.
export const GET = handle(async (req: Request) => {
  const { db } = await requireAdminConsole(req);
  const [roles, names] = await Promise.all([
    allRows<RoleRow>((f, t) => db.from("user_roles").select("user_id,email,full_name,role,org_id,is_active,created_at")
      .order("created_at", { ascending: false }).order("id").range(f, t)),
    orgNames(db),
  ]);
  const lastSignIn = new Map<string, string | null>();
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw new Error(error.message);
    for (const u of data.users) lastSignIn.set(u.id, u.last_sign_in_at ?? null);
    if (data.users.length < 1000) break;
  }
  return Response.json({
    users: roles.map((u) => ({
      ...u,
      created_at: utc(u.created_at),
      org_name: u.org_id ? names.get(u.org_id) ?? null : null,
      last_sign_in_at: lastSignIn.get(u.user_id) ?? null,
    })),
  });
});
