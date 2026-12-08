// Test fixtures in the DEV project: throwaway organisations and users, removed after each file.
// Audit rows written during tests stay behind by design (the audit trail is append-only).
import { createHmac, randomUUID } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { tokenClaim } from "@/lib/api/auth";
import { ESIGNATURE_STATEMENT } from "@/lib/api/signing";

const url = () => process.env.NEXT_PUBLIC_SUPABASE_URL!;
const anonKey = () => process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;

/** Current 6-digit code for a base32 TOTP secret (RFC 6238), as an authenticator app shows it. */
export function totp(secretB32: string, at = Date.now()): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const c of secretB32.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, "0");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const h = createHmac("sha1", key).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  return String((((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1_000_000).padStart(6, "0");
}

let adminClient: SupabaseClient | null = null;
/** Service-role client for setting up and tearing down fixtures. Bypasses RLS. */
export function admin(): SupabaseClient {
  adminClient ??= createClient(url(), process.env.DEV_SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return adminClient;
}

/** A client with no session, i.e. an anonymous visitor. */
export function anonClient(): SupabaseClient {
  return createClient(url(), anonKey(), { auth: { persistSession: false, autoRefreshToken: false } });
}

export type TestUser = { id: string; email: string; password: string; token: string; orgId: string | null; db: SupabaseClient };

export class Fixtures {
  readonly runId = randomUUID().slice(0, 8);
  private userIds: string[] = [];
  private orgIds: string[] = [];
  private documentIds: string[] = [];
  private files: { bucket: string; path: string }[] = [];
  private studyIds: string[] = [];
  private memberUserIds: string[] = [];

  private emails: string[] = [];
  private adminEmails: string[] = [];

  /** Registers an email whose auth account (created by code under test) is removed in cleanup(). */
  trackEmail(email: string) {
    this.emails.push(email.toLowerCase());
  }

  /** Registers an organisation created by code under test for removal in cleanup(). */
  trackOrg(id: string) {
    this.orgIds.push(id);
  }

  /** Registers a storage file for removal in cleanup(). */
  trackFile(bucket: string, path: string) {
    this.files.push({ bucket, path });
  }

  /** Creates an organisation; pass type "Site" for a Site360 site organisation. */
  async org(label: string, type?: string): Promise<string> {
    const { data, error } = await admin()
      .from("organizations")
      .insert([{ name: `test-${this.runId}-${label}`, ...(type ? { type } : {}) }])
      .select("id")
      .single();
    if (error) throw error;
    this.orgIds.push(data.id);
    return data.id;
  }

  /**
   * Creates a confirmed auth user, optionally with an active role in an org, and signs them in. Unless
   * signingReady is false, the user has accepted the e-signature statement and confirmed their identity for this
   * session (Part 32e), so signature tests exercise the password check itself.
   */
  async user(label: string, opts: { orgId?: string; role?: string; signingReady?: boolean } = {}): Promise<TestUser> {
    const email = `test-${this.runId}-${label}@example.test`;
    const password = `Pw-${randomUUID()}`;
    const { data, error } = await admin().auth.admin.createUser({ email, password, email_confirm: true });
    if (error || !data.user) throw error ?? new Error("createUser failed");
    this.userIds.push(data.user.id);

    if (opts.orgId) {
      const { error: roleErr } = await admin().from("user_roles").insert([{
        user_id: data.user.id, org_id: opts.orgId, role: opts.role ?? "System Administrator",
        email, is_active: true,
      }]);
      if (roleErr) throw roleErr;
    }

    const db = anonClient();
    const { data: session, error: signInErr } = await db.auth.signInWithPassword({ email, password });
    if (signInErr || !session.session) throw signInErr ?? new Error("sign-in failed");
    if (opts.signingReady !== false) await this.confirmSigning(data.user.id, session.session.access_token);
    return { id: data.user.id, email, password, token: session.session.access_token, orgId: opts.orgId ?? null, db };
  }

  /** Records the e-signature statement acceptance and this session's signing identity, as POST /me/signing does. */
  async confirmSigning(userId: string, token: string) {
    const sessionId = tokenClaim(token, "session_id");
    const ack = await admin().from("esignature_acknowledgements").upsert([{ user_id: userId, statement_version: ESIGNATURE_STATEMENT.version,
      statement_text: ESIGNATURE_STATEMENT.text }], { onConflict: "user_id,statement_version", ignoreDuplicates: true });
    if (ack.error) throw ack.error;
    const { error } = await admin().from("signing_sessions").insert([{ session_id: sessionId, user_id: userId }]);
    if (error) throw error;
  }

  /**
   * Part 44: makes `user` a platform admin (admin_users) with a verified authenticator, and returns the user with an
   * aal2 session (two-factor step done), as the admin portals require. The admin_users row is removed in cleanup().
   */
  async platformAdmin(user: TestUser): Promise<TestUser & { totpSecret: string }> {
    const { error } = await admin().from("admin_users").insert([{ email: user.email, is_active: true }]);
    if (error) throw error;
    this.adminEmails.push(user.email);
    const { data: enrol, error: eErr } = await user.db.auth.mfa.enroll({ factorType: "totp", friendlyName: "test" });
    if (eErr || !enrol) throw eErr ?? new Error("enroll failed");
    const { error: vErr } = await user.db.auth.mfa.challengeAndVerify({ factorId: enrol.id, code: totp(enrol.totp.secret) });
    if (vErr) throw vErr;
    const { data: s } = await user.db.auth.getSession();
    return { ...user, token: s.session!.access_token, totpSecret: enrol.totp.secret };
  }

  /** Creates a study and returns its row id (studies.id) and code (studies.study_id). */
  async study(orgId: string, label: string): Promise<{ id: string; code: string }> {
    const code = `S-${this.runId}-${label}`;
    const { data, error } = await admin().from("studies").insert([{ org_id: orgId, study_id: code, status: "Startup" }])
      .select("id").single();
    if (error) throw error;
    this.studyIds.push(data.id);
    return { id: data.id, code };
  }

  /** Gives a user access to a study through study membership (as User Management does). */
  async member(orgId: string, studyCode: string, user: TestUser, role: string) {
    const { error } = await admin().from("study_members").insert([{
      org_id: orgId, study_id: studyCode, user_id: user.id, email: user.email, role, is_active: true,
    }]);
    if (error) throw error;
    this.memberUserIds.push(user.id);
  }

  async document(fields: { orgId: string; userId: string; studyId: string; title?: string }): Promise<string> {
    const { data, error } = await admin().from("documents").insert([{
      org_id: fields.orgId, user_id: fields.userId, study_id: fields.studyId,
      artifact_name: fields.title ?? "Test document", status: "Draft",
    }]).select("id").single();
    if (error) throw error;
    this.documentIds.push(data.id);
    return data.id;
  }

  async cleanup() {
    const a = admin();
    if (this.adminEmails.length) await a.from("admin_users").delete().in("email", this.adminEmails);
    for (const f of this.files) await a.storage.from(f.bucket).remove([f.path]);
    // Study structure and directory rows (children first).
    if (this.orgIds.length) {
      // Memberships can reference CRO parties (Part 17), so they go before the directory.
      await a.from("study_members").delete().in("org_id", this.orgIds);
      // QC tasks whose decisions were signed stay behind (signatures are append-only), and so
      // then do their documents and organisation; everything else is removed.
      // Derived text of test documents (Part 14a, Part 66 pages) goes first: it references the documents.
      for (const t of ["document_text_pages", "document_text", "document_tasks", "qc_reasons", "file_plan_steps", "workflow_settings",
        "tmf_config", "milestones", "contact_roles", "study_sites", "study_countries", "study_parties", "persons", "parties"]) {
        await a.from(t).delete().in("org_id", this.orgIds);
      }
    }
    if (this.memberUserIds.length) await a.from("study_members").delete().in("user_id", this.memberUserIds);
    if (this.studyIds.length) await a.from("studies").delete().in("id", this.studyIds);
    if (this.documentIds.length) await a.from("documents").delete().in("id", this.documentIds);
    if (this.orgIds.length) await a.from("user_invitations").delete().in("org_id", this.orgIds);
    if (this.emails.length) {
      const { data } = await a.auth.admin.listUsers({ perPage: 1000 });
      for (const u of data?.users ?? []) {
        if (u.email && this.emails.includes(u.email.toLowerCase())) this.userIds.push(u.id);
      }
    }
    if (this.orgIds.length) await a.from("user_roles").delete().in("org_id", this.orgIds);
    if (this.userIds.length) await a.from("user_roles").delete().in("user_id", this.userIds);
    for (const id of this.userIds) await a.auth.admin.deleteUser(id);
    // Document ID counters (Part 23) belong to the organisation.
    if (this.orgIds.length) await a.from("document_number_counters").delete().in("org_id", this.orgIds);
    if (this.orgIds.length) await a.from("organizations").delete().in("id", this.orgIds);
  }
}

type Handler<P> = (req: Request, ctx: { params: Promise<P> }) => Promise<Response>;

/** Calls a route handler the way Next.js would, returning status and parsed JSON. */
export async function call<P extends Record<string, string>>(
  handler: Handler<P>,
  opts: { token?: string; method?: string; body?: unknown; params?: P },
): Promise<{ status: number; body: any }> { // eslint-disable-line @typescript-eslint/no-explicit-any
  const req = apiRequest("/api/v1/test", {
    method: opts.method ?? "GET",
    token: opts.token,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    headers: opts.body === undefined ? undefined : { "Content-Type": "application/json" },
  });
  const res = await handler(req, { params: Promise.resolve((opts.params ?? {}) as P) });
  return { status: res.status, body: await res.json() };
}

/** Builds a Request like the browser would send to an API route. */
export function apiRequest(path: string, init: RequestInit & { token?: string } = {}): Request {
  const headers = new Headers(init.headers);
  if (init.token) headers.set("Authorization", `Bearer ${init.token}`);
  return new Request(`http://localhost${path}`, { ...init, headers });
}
