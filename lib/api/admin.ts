// Platform-admin console (/admin), Part 43.
//
// The console is cross-tenant by definition, so these routes read with the service client. That is a deliberate,
// narrow exception to "never read user data through the service client" (docs/part43-plan.md, decision 1):
//   - the caller must be an active platform admin (is_platform_admin(), checked with their own session first);
//   - each route returns only the columns the console shows;
//   - every call is recorded in admin_access_log (append-only, server time) BEFORE any data is read.
// A failed log write fails the request, so there is never an unlogged read.
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { requirePlatformAdmin } from "./auth";
import { notFound } from "./http";
import { serviceClient } from "./service";

/** db = service client (cross-organisation); userDb = the admin's own session (RLS and triggers see the admin). */
export type AdminContext = { user: User; db: SupabaseClient; userDb: SupabaseClient };

export async function requireAdminConsole(req: Request, targetOrgId: string | null = null): Promise<AdminContext> {
  const { user, db: userDb } = await requirePlatformAdmin(req);
  const db = serviceClient();
  const url = new URL(req.url);
  const { error } = await db.from("admin_access_log").insert([{
    admin_user_id: user.id,
    admin_email: user.email ?? user.id,
    route: `${req.method} ${url.pathname.replace(/^\/api\/v1/, "")}${url.search}`.slice(0, 500),
    target_org_id: targetOrgId,
  }]);
  // target_org_id references organizations: an unknown organisation cannot be logged, and there is nothing to read.
  if (error?.code === "23503" && targetOrgId) throw notFound("Organisation not found");
  if (error) throw new Error(`Admin access log write failed: ${error.message}`);
  return { user, db, userDb };
}

/**
 * Part 43 B (decision 2): an admin action on a client's data is recorded in THAT client's audit chain, as the admin
 * (user_id/user_email), so the client's own audit export shows when support changed something. The database sets the
 * time and the hash chain. Call it after the change; a failed audit write fails the request.
 */
export async function writeAdminAudit(ctx: AdminContext, orgId: string, entry: {
  action: string; field?: string; oldValue?: string | null; newValue?: string | null; reason?: string | null; studyId?: string | null;
}) {
  const { error } = await ctx.db.from("audit_trail").insert([{
    user_id: ctx.user.id,
    user_email: ctx.user.email ?? ctx.user.id,
    org_id: orgId,
    action: entry.action,
    study_id: entry.studyId || null,
    field_changed: entry.field ?? null,
    old_value: entry.oldValue ?? null,
    new_value: entry.newValue ?? null,
    signature_reason: entry.reason ?? null,
  }]);
  if (error) throw new Error(`Audit write failed: ${error.message}`);
}

export type TicketRef = { id: string; org_id: string; title: string | null; status: string | null; study_id: string | null };

export async function loadTicket(ctx: AdminContext, id: string): Promise<TicketRef> {
  const { data, error } = await ctx.db.from("support_tickets").select("id,org_id,title,status,study_id").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw notFound("Ticket not found");
  return data as TicketRef;
}

/** Throws on a Supabase error, otherwise returns the rows (never null). */
export function rows<T>(res: { data: T[] | null; error: { message: string } | null }): T[] {
  if (res.error) throw new Error(res.error.message);
  return res.data ?? [];
}

type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>;
const PAGE = 1000; // PostgREST returns at most 1000 rows per request

/**
 * Reads every row of a list, page by page. `query(from, to)` must build a fresh, ORDERED query with `.range(from, to)`
 * each time (a stable order keeps pages from overlapping).
 */
export async function allRows<T>(query: (from: number, to: number) => Page<T>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const page = rows(await query(from, from + PAGE - 1));
    out.push(...page);
    if (page.length < PAGE) return out;
  }
}

// Fix 28: a filter with hundreds of ids makes the request URL too long and the request fails before it reaches the
// database. Lists of ids are sent in chunks of this size.
const ID_CHUNK = 100;
const chunks = (ids: string[]) => Array.from({ length: Math.ceil(ids.length / ID_CHUNK) }, (_, i) => ids.slice(i * ID_CHUNK, (i + 1) * ID_CHUNK));

/** allRows for `.in(column, ids)` queries: every row for every id, read 100 ids at a time. Re-sort if order matters. */
export async function allRowsIn<T>(ids: string[], query: (chunk: string[], from: number, to: number) => Page<T>): Promise<T[]> {
  const out: T[] = [];
  for (const c of chunks(ids)) out.push(...await allRows<T>((f, t) => query(c, f, t)));
  return out;
}

/** Sums an exact `head: true` count over `.in(column, ids)`, 100 ids at a time. */
export async function countIn(ids: string[], query: (chunk: string[]) => PromiseLike<{ count: number | null; error: { message: string } | null }>): Promise<number> {
  let n = 0;
  for (const c of chunks(ids)) {
    const { count, error } = await query(c);
    if (error) throw new Error(error.message);
    n += count ?? 0;
  }
  return n;
}

/** Runs `fn` over the items with at most `limit` running at once. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]); }
  }));
  return out;
}

/**
 * organizations.created_at and user_roles.created_at are `timestamp without time zone` holding UTC (the database
 * runs in UTC). Without a zone a browser reads them as local time (6 h late in CST), so mark them as UTC.
 */
export function utc<T extends string | null>(s: T): T {
  if (!s || /[zZ]$|[+-]\d\d:?\d\d$/.test(s)) return s;
  return `${s.replace(" ", "T")}Z` as T;
}

export type OrgRow = { id: string; name: string | null; type: string | null; country: string | null; code: string | null; created_at: string };

/** Site360 organisations (type "Site"), with their sites. Site360 data stays in Site360's own tables (Rule 2). */
export async function siteOrgs(db: SupabaseClient) {
  const [orgs, sites] = await Promise.all([
    allRows<{ id: string; name: string | null }>((f, t) => db.from("organizations").select("id,name").eq("type", "Site").order("id").range(f, t)),
    allRows<{ id: string; org_id: string; site_name: string | null; site_code: string | null; country: string | null; city: string | null; pi_name: string | null; created_at: string }>(
      (f, t) => db.from("sites").select("id,org_id,site_name,site_code,country,city,pi_name,created_at").order("created_at", { ascending: false }).order("id").range(f, t)),
  ]);
  const ids = orgs.map((o) => o.id);
  const siteByOrg = new Map<string, string>();
  for (const s of sites) if (!siteByOrg.has(s.org_id)) siteByOrg.set(s.org_id, s.site_name ?? "");
  const label = (orgId: string | null) => (orgId ? siteByOrg.get(orgId) ?? orgs.find((o) => o.id === orgId)?.name ?? null : null);
  return { ids, sites, label };
}

export async function orgNames(db: SupabaseClient): Promise<Map<string, string>> {
  const orgs = await allRows<{ id: string; name: string | null }>((f, t) => db.from("organizations").select("id,name").order("id").range(f, t));
  return new Map(orgs.map((o) => [o.id, o.name ?? ""]));
}
