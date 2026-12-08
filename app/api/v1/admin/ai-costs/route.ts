import { allRows, orgNames, requireAdminConsole, rows } from "@/lib/api/admin";
import { handle, invalidRequest } from "@/lib/api/http";
import { DEFAULT_MONTHLY_LIMIT_USD } from "@/lib/api/trinity";

// Platform admins only: AI cost for one calendar month (UTC), per client organisation (Trinity in the app) and for
// the homepage chat, plus each organisation's monthly limit and the recent limit changes. INTERNAL to the Trial360
// team (owner decision 2026-12-03): no client page or API ever returns these figures.
type UsageRow = { org_id: string; kind: string; input_tokens: number; output_tokens: number; cache_read_tokens: number; cost_usd: number | string };
type SiteRow = { input_tokens: number | null; output_tokens: number | null; cache_read_tokens: number | null; cost_usd: number | string | null };

const round = (n: number) => Math.round(n * 100) / 100;

export const GET = handle(async (req: Request) => {
  const { db } = await requireAdminConsole(req);
  const m = new URL(req.url).searchParams.get("month") ?? new Date().toISOString().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) throw invalidRequest("month must be YYYY-MM");
  const from = new Date(`${m}-01T00:00:00Z`);
  const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
  const [f, t] = [from.toISOString(), to.toISOString()];

  const [usage, site, budgets, names, changes] = await Promise.all([
    allRows<UsageRow>((a, b) => db.from("trinity_usage").select("org_id,kind,input_tokens,output_tokens,cache_read_tokens,cost_usd")
      .gte("created_at", f).lt("created_at", t).order("id").range(a, b)),
    allRows<SiteRow>((a, b) => db.from("site_chat_messages").select("input_tokens,output_tokens,cache_read_tokens,cost_usd")
      .eq("role", "assistant").gte("created_at", f).lt("created_at", t).order("id").range(a, b)),
    rows<{ org_id: string; monthly_limit_usd: number | string }>(await db.from("trinity_budgets").select("org_id,monthly_limit_usd")),
    orgNames(db),
    rows<{ id: string; org_id: string; old_limit_usd: number | string | null; new_limit_usd: number | string; reason: string; changed_by_email: string; created_at: string }>(
      await db.from("trinity_budget_changes").select("id,org_id,old_limit_usd,new_limit_usd,reason,changed_by_email,created_at").order("created_at", { ascending: false }).limit(50)),
  ]);
  // Fix 25: questions Trinity declined (outside the study's TMF) and answers stopped by the instructions tripwire.
  const guard = rows<{ id: string; org_id: string; user_email: string | null; kind: string; question: string; created_at: string }>(
    await db.from("trinity_guard_events").select("id,org_id,user_email,kind,question,created_at")
      .gte("created_at", f).lt("created_at", t).order("created_at", { ascending: false }).limit(200));

  const limits = new Map(budgets.map((b) => [b.org_id, Number(b.monthly_limit_usd)]));
  const byOrg = new Map<string, { calls: number; chat: number; inspection: number; input_tokens: number; output_tokens: number; cache_read_tokens: number; spent: number }>();
  for (const u of usage) {
    const o = byOrg.get(u.org_id) ?? { calls: 0, chat: 0, inspection: 0, input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, spent: 0 };
    o.calls++; if (u.kind === "chat") o.chat++; else if (u.kind === "inspection") o.inspection++;
    o.input_tokens += u.input_tokens; o.output_tokens += u.output_tokens; o.cache_read_tokens += u.cache_read_tokens; o.spent += Number(u.cost_usd);
    byOrg.set(u.org_id, o);
  }
  // Every organisation with a limit or with usage this month.
  const ids = new Set([...byOrg.keys(), ...limits.keys()]);
  const orgs = [...ids].map((id) => {
    const o = byOrg.get(id);
    const limit = limits.get(id) ?? DEFAULT_MONTHLY_LIMIT_USD;
    return {
      org_id: id, name: names.get(id) ?? "(unknown organisation)", limit_usd: limit, limit_set: limits.has(id),
      spent_usd: round(o?.spent ?? 0), used_pct: limit > 0 ? Math.round(((o?.spent ?? 0) / limit) * 100) : null,
      calls: o?.calls ?? 0, chat_answers: o?.chat ?? 0, inspection_runs: o?.inspection ?? 0,
      input_tokens: o?.input_tokens ?? 0, output_tokens: o?.output_tokens ?? 0, cache_read_tokens: o?.cache_read_tokens ?? 0,
      cost_per_call_usd: o?.calls ? Math.round((o.spent / o.calls) * 10000) / 10000 : null,
    };
  }).sort((a, b) => b.spent_usd - a.spent_usd || a.name.localeCompare(b.name));

  const logged = site.filter((s) => s.cost_usd != null);
  const homeCost = logged.reduce((s, r) => s + Number(r.cost_usd), 0);
  const homepage = {
    answers: site.length, answers_with_cost: logged.length, cost_usd: round(homeCost),
    input_tokens: logged.reduce((s, r) => s + (r.input_tokens ?? 0), 0), output_tokens: logged.reduce((s, r) => s + (r.output_tokens ?? 0), 0),
    cache_read_tokens: logged.reduce((s, r) => s + (r.cache_read_tokens ?? 0), 0),
    cost_per_answer_usd: logged.length ? Math.round((homeCost / logged.length) * 10000) / 10000 : null,
  };
  const appCost = orgs.reduce((s, o) => s + o.spent_usd, 0);

  return Response.json({
    month: m, default_limit_usd: DEFAULT_MONTHLY_LIMIT_USD,
    total_usd: round(appCost + homepage.cost_usd), app_usd: round(appCost), orgs, homepage,
    changes: changes.map((c) => ({ ...c, org_name: names.get(c.org_id) ?? "", old_limit_usd: c.old_limit_usd == null ? null : Number(c.old_limit_usd), new_limit_usd: Number(c.new_limit_usd) })),
    guard_events: guard.map((g) => ({ ...g, org_name: names.get(g.org_id) ?? "" })),
  },{ headers: { "Cache-Control": "no-store" } });
});
