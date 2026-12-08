import { allRows, orgNames, requireAdminConsole } from "@/lib/api/admin";
import { handle, invalidRequest } from "@/lib/api/http";
import { TRIGGERS, summariseQuality } from "@/lib/api/trinityQuality";

// Platform admins only: Trinity quality measures for one calendar month (UTC), per client organisation, for the
// quarterly review in SOP-009 §4.3. Counts only; no question, answer or record text is returned.
export const GET = handle(async (req: Request) => {
  const { db } = await requireAdminConsole(req);
  const m = new URL(req.url).searchParams.get("month") ?? new Date().toISOString().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) throw invalidRequest("month must be YYYY-MM");
  const from = new Date(`${m}-01T00:00:00Z`);
  const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
  const [f, t] = [from.toISOString(), to.toISOString()];

  const [usage, feedback, chats, names] = await Promise.all([
    allRows<{ org_id: string; kind: string; model: string | null }>((a, b) => db.from("trinity_usage").select("org_id,kind,model")
      .gte("created_at", f).lt("created_at", t).order("id").range(a, b)),
    allRows<{ org_id: string; rating: string }>((a, b) => db.from("trinity_feedback").select("org_id,rating")
      .gte("created_at", f).lt("created_at", t).order("id").range(a, b)),
    allRows<{ org_id: string; messages: unknown }>((a, b) => db.from("trinity_chats").select("org_id,messages")
      .gte("created_at", f).lt("created_at", t).order("id").range(a, b)),
    orgNames(db),
  ]);
  const orgs = summariseQuality({ usage, feedback, chats }).map((q) => ({ ...q, org_name: names.get(q.org_id) ?? null }));
  return Response.json({ month: m, triggers: TRIGGERS, orgs });
});
