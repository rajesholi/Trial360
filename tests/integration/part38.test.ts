// Part 38 — blog (docs/part38-plan.md D1–D8): a writer drafts and sends for review, an editor publishes; readers see
// only published posts; writers cannot publish or touch others' posts, even straight against the database; times are
// the server's; deletion is soft and keeps every revision. Blog rows written here stay behind soft-deleted (revisions
// are append-only), like audit rows.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as postsRoute from "@/app/api/v1/blog/posts/route";
import * as postRoute from "@/app/api/v1/blog/posts/[id]/route";
import * as revisionsRoute from "@/app/api/v1/blog/posts/[id]/revisions/route";
import * as authorsRoute from "@/app/api/v1/blog/authors/route";
import * as authorRoute from "@/app/api/v1/blog/authors/[id]/route";
import * as meRoute from "@/app/api/v1/blog/me/route";
import * as imagesRoute from "@/app/api/v1/blog/images/route";
import { Fixtures, admin, anonClient, apiRequest, call, type TestUser } from "./fixtures";

const fx = new Fixtures();
let editor: TestUser, writer: TestUser, writer2: TestUser, outsider: TestUser;
const authorIds: Record<string, string> = {};
const postIds: string[] = [];
const invitedEmail = `test-${fx.runId}-blog-new@example.test`;

async function author(u: TestUser, role: "writer" | "editor", name: string) {
  const { data, error } = await admin().from("blog_authors").insert([{ email: u.email, display_name: name, role }]).select("id").single();
  if (error) throw error;
  authorIds[u.email] = data.id;
}

async function create(u: TestUser, title: string) {
  const r = await call(postsRoute.POST, { token: u.token, method: "POST", body: { title, summary: "S", body_md: "Hello **world**", tags: ["test"] } });
  expect(r.status).toBe(201);
  postIds.push(r.body.id);
  return r.body;
}

beforeAll(async () => {
  editor = await fx.user("blog-editor", { signingReady: false });
  writer = await fx.user("blog-writer", { signingReady: false });
  writer2 = await fx.user("blog-writer2", { signingReady: false });
  outsider = await fx.user("blog-outsider", { signingReady: false });
  await author(editor, "editor", `Editor ${fx.runId}`);
  await author(writer, "writer", `Writer ${fx.runId}`);
  await author(writer2, "writer", `Writer two ${fx.runId}`);
  fx.trackEmail(invitedEmail);
});

afterAll(async () => {
  const a = admin();
  const { data: left } = await a.from("blog_posts").select("id").in("id", postIds).is("deleted_at", null);
  for (const p of left ?? []) await a.from("blog_posts").update({ deleted_at: new Date().toISOString(), deletion_reason: "test cleanup" }).eq("id", p.id);
  await a.from("blog_authors").update({ is_active: false }).in("email", [editor.email, writer.email, writer2.email, invitedEmail]);
  await fx.cleanup();
});

describe("who can use the editor", () => {
  it("needs a session", async () => {
    expect((await call(postsRoute.GET, {})).status).toBe(401);
  });
  it("refuses someone who is not an author", async () => {
    expect((await call(postsRoute.GET, { token: outsider.token })).status).toBe(403);
  });
  it("tells an author their role", async () => {
    const r = await call(meRoute.GET, { token: writer.token });
    expect(r.status).toBe(200);
    expect(r.body.role).toBe("writer");
    expect(r.body.author.id).toBe(authorIds[writer.email]);
  });
});

describe("writing, review and publishing", () => {
  let post: { id: string; slug: string; row_version: number; author_id: string; status: string };

  it("a writer creates a draft in their own name", async () => {
    post = await create(writer, `Blog test ${fx.runId}`);
    expect(post.status).toBe("draft");
    expect(post.author_id).toBe(authorIds[writer.email]);
    expect(post.slug).toBe(`blog-test-${fx.runId}`.toLowerCase());
  });

  it("refuses a second post at the same address", async () => {
    const r = await call(postsRoute.POST, { token: writer2.token, method: "POST", body: { title: `Blog test ${fx.runId}` } });
    expect(r.status).toBe(409);
  });

  it("readers do not see drafts", async () => {
    const { data } = await anonClient().from("blog_posts").select("id").eq("id", post.id);
    expect(data).toEqual([]);
  });

  it("a writer cannot publish, through the API or the database", async () => {
    const r = await call(postRoute.PATCH, { token: writer.token, method: "PATCH", params: { id: post.id }, body: { row_version: post.row_version, status: "published" } });
    expect(r.status).toBe(403);
    const { error } = await writer.db.from("blog_posts").update({ status: "published" }).eq("id", post.id);
    expect(error?.message).toMatch(/Only an editor can publish/);
  });

  it("another writer cannot edit the post", async () => {
    const r = await call(postRoute.PATCH, { token: writer2.token, method: "PATCH", params: { id: post.id }, body: { row_version: post.row_version, title: "Hijacked" } });
    expect(r.status).toBe(403);
    const { data } = await writer2.db.from("blog_posts").update({ title: "Hijacked" }).eq("id", post.id).select("id");
    expect(data ?? []).toEqual([]);
  });

  it("the writer edits and sends it for review", async () => {
    const r = await call(postRoute.PATCH, { token: writer.token, method: "PATCH", params: { id: post.id },
      body: { row_version: post.row_version, body_md: "Edited **text**", status: "in_review" } });
    expect(r.status).toBe(200);
    expect(r.body.status).toBe("in_review");
    expect(r.body.row_version).toBe(post.row_version + 1);
    post = r.body;
  });

  it("a stale version is refused", async () => {
    const r = await call(postRoute.PATCH, { token: editor.token, method: "PATCH", params: { id: post.id }, body: { row_version: post.row_version - 1, title: "Old" } });
    expect(r.status).toBe(409);
  });

  it("the editor publishes; the server sets the time", async () => {
    const before = Date.now();
    const r = await call(postRoute.PATCH, { token: editor.token, method: "PATCH", params: { id: post.id }, body: { row_version: post.row_version, status: "published" } });
    expect(r.status).toBe(200);
    expect(r.body.status).toBe("published");
    expect(Date.parse(r.body.published_at)).toBeGreaterThan(before - 60_000);
    post = r.body;
  });

  it("client-supplied publication times are ignored", async () => {
    await editor.db.from("blog_posts").update({ published_at: "2000-01-01T00:00:00Z", created_at: "2000-01-01T00:00:00Z" }).eq("id", post.id);
    const { data } = await admin().from("blog_posts").select("published_at, created_at, row_version").eq("id", post.id).single();
    expect(data!.published_at.startsWith("2000")).toBe(false);
    expect(data!.created_at.startsWith("2000")).toBe(false);
    post.row_version = data!.row_version;
  });

  it("readers see the published post and a byline without an e-mail", async () => {
    const anon = anonClient();
    const { data } = await anon.from("blog_posts").select("id, title").eq("id", post.id);
    expect(data?.length).toBe(1);
    const { data: bylines } = await anon.rpc("blog_bylines");
    const mine = (bylines as { id: string }[]).find((b) => b.id === authorIds[writer.email]);
    expect(mine).toBeTruthy();
    expect(JSON.stringify(mine)).not.toContain("@");
    const { data: authors } = await anon.from("blog_authors").select("email");
    expect(authors).toEqual([]);
  });

  it("the writer cannot change the published post", async () => {
    const r = await call(postRoute.PATCH, { token: writer.token, method: "PATCH", params: { id: post.id }, body: { row_version: post.row_version, title: "Changed" } });
    expect(r.status).toBe(403);
  });

  it("every save is kept as a revision", async () => {
    const r = await call(revisionsRoute.GET, { token: writer.token, params: { id: post.id } });
    expect(r.status).toBe(200);
    expect(r.body.revisions.length).toBeGreaterThanOrEqual(3);
    expect(r.body.revisions[0].row_version).toBe(post.row_version);
    const { error } = await admin().from("blog_post_revisions").delete().eq("post_id", post.id);
    expect(error?.message).toMatch(/cannot be changed or removed/);
  });

  it("deleting needs an editor and a reason, and is soft", async () => {
    const asWriter = await call(postRoute.DELETE, { token: writer.token, method: "DELETE", params: { id: post.id }, body: { row_version: post.row_version, reason: "No" } });
    expect(asWriter.status).toBe(403);
    const noReason = await call(postRoute.DELETE, { token: editor.token, method: "DELETE", params: { id: post.id }, body: { row_version: post.row_version, reason: "" } });
    expect(noReason.status).toBe(400);
    const ok = await call(postRoute.DELETE, { token: editor.token, method: "DELETE", params: { id: post.id }, body: { row_version: post.row_version, reason: "Test post" } });
    expect(ok.status).toBe(200);
    const { data } = await anonClient().from("blog_posts").select("id").eq("id", post.id);
    expect(data).toEqual([]);
    const { data: row } = await admin().from("blog_posts").select("deleted_at, deleted_by, deletion_reason, pre_deletion_status").eq("id", post.id).single();
    expect(row).toMatchObject({ deleted_by: editor.email, deletion_reason: "Test post", pre_deletion_status: "published" });
    const list = await call(postsRoute.GET, { token: editor.token });
    expect(list.body.posts.some((p: { id: string }) => p.id === post.id)).toBe(false);
  });
});

describe("authors", () => {
  it("only editors add authors", async () => {
    const r = await call(authorsRoute.POST, { token: writer.token, method: "POST", body: { email: invitedEmail, display_name: "New Person", role: "writer" } });
    expect(r.status).toBe(403);
  });

  it("an editor adds an author, who gets an account", async () => {
    const r = await call(authorsRoute.POST, { token: editor.token, method: "POST", body: { email: invitedEmail, display_name: "New Person", role: "writer" } });
    expect(r.status).toBe(201);
    expect(r.body.author.role).toBe("writer");
    const { data } = await admin().rpc("sign360_user_by_email", { p_email: invitedEmail });
    expect(data).toBeTruthy();
    const again = await call(authorsRoute.POST, { token: editor.token, method: "POST", body: { email: invitedEmail, display_name: "New Person", role: "writer" } });
    expect(again.status).toBe(409);
  });

  it("a writer edits their byline but cannot make themselves an editor", async () => {
    const id = authorIds[writer.email];
    const ok = await call(authorRoute.PATCH, { token: writer.token, method: "PATCH", params: { id }, body: { title: "Clinical Ops", bio: "Writes about sites." } });
    expect(ok.status).toBe(200);
    expect(ok.body.title).toBe("Clinical Ops");
    const r = await call(authorRoute.PATCH, { token: writer.token, method: "PATCH", params: { id }, body: { role: "editor" } });
    expect(r.status).toBe(403);
    await writer.db.from("blog_authors").update({ role: "editor" }).eq("id", id);
    const { data } = await admin().from("blog_authors").select("role").eq("id", id).single();
    expect(data!.role).toBe("writer");
  });

  it("a switched-off author loses access", async () => {
    const id = authorIds[writer2.email];
    expect((await call(authorRoute.PATCH, { token: editor.token, method: "PATCH", params: { id }, body: { is_active: false } })).status).toBe(200);
    expect((await call(postsRoute.GET, { token: writer2.token })).status).toBe(403);
  });
});

describe("images", () => {
  const png = Uint8Array.from(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"));

  async function upload(token: string, bytes: Uint8Array, name: string) {
    const form = new FormData();
    form.append("file", new File([new Uint8Array(bytes)], name));
    const res = await imagesRoute.POST(apiRequest("/api/v1/blog/images", { method: "POST", token, body: form }));
    return { status: res.status, body: await res.json() };
  }

  it("an author uploads a picture and gets a public address", async () => {
    const r = await upload(writer.token, png, "dot.png");
    expect(r.status).toBe(201);
    const path = r.body.url.split("/blog-images/")[1];
    fx.trackFile("blog-images", path);
    const res = await fetch(r.body.url);
    expect(res.status).toBe(200);
  });

  it("refuses files that are not images, and non-authors", async () => {
    expect((await upload(writer.token, new TextEncoder().encode("<svg onload=alert(1)>"), "x.png")).status).toBe(400);
    expect((await upload(outsider.token, png, "dot.png")).status).toBe(403);
  });
});
