// End-to-end blog (Part 38): real browser, DEV Supabase only. A writer drafts a post with a picture and sends it for
// review; an editor publishes it; a reader finds it on /blog, on desktop and phone.
// Usage: start `next dev -p 3100` with .env.dev loaded (SUPABASE_SERVICE_ROLE_KEY=$DEV_SUPABASE_SERVICE_ROLE_KEY), then: node tests/e2e/blog.mjs
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { chromium } from "playwright";
process.loadEnvFile(".env.dev");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
if (!url.includes("ikjusswwskrkjwxovgza")) throw new Error("not dev");
const svc = createClient(url, process.env.DEV_SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
const run = randomUUID().slice(0, 8);
const base = "http://localhost:3100";
const shot = (n) => `test-screenshots/e2e-blog-${n}.png`;
const failures = [];
const check = (ok, what) => { console.log(`${ok ? "PASS" : "FAIL"} ${what}`); if (!ok) failures.push(what); };
const people = { writer: { email: `e2e-${run}-writer@example.test`, name: `Wren Writer ${run}`, role: "writer" },
  editor: { email: `e2e-${run}-editor@example.test`, name: `Eddie Editor ${run}`, role: "editor" } };
const password = `Pw-${randomUUID()}`;
const title = `Inspection readiness starts on day one ${run}`;
const slug = `inspection-readiness-starts-on-day-one-${run}`;
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const userIds = [];
let browser;

async function signIn(page, who) {
  await page.goto(`${base}/blog/write`, { waitUntil: "networkidle", timeout: 120000 });
  await page.getByLabel("E-mail").fill(who.email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("heading", { name: "Posts" }).waitFor({ timeout: 60000 });
}

try {
  const must = (r, what) => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r; };
  for (const p of Object.values(people)) {
    userIds.push(must(await svc.auth.admin.createUser({ email: p.email, password, email_confirm: true }), "user").data.user.id);
    must(await svc.from("blog_authors").insert([{ email: p.email, display_name: p.name, role: p.role }]), "author");
  }

  browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  const newPage = async (viewport = { width: 1440, height: 950 }) => {
    const page = await (await browser.newContext({ viewport })).newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => { errors.push(`unexpected dialog: ${d.message()}`); d.dismiss(); });
    return page;
  };

  // Writer
  const w = await newPage();
  await signIn(w, people.writer);
  check(await w.getByText("Writer", { exact: true }).isVisible(), "writer sees their role");
  await w.getByRole("button", { name: "New post" }).click();
  await w.getByLabel("Title").fill(title);
  await w.getByLabel("Summary").fill("Inspection readiness is a habit, not a project. Here is what that looks like in a TMF.");
  check((await w.locator("#slug").inputValue()) === slug, "address follows the title");
  await w.getByLabel("Post text (Markdown)").fill("## Why it matters\n\nInspectors read the **TMF** to reconstruct the trial.\n\n- File on time\n- Check quality\n\n> If it isn't filed, it didn't happen.\n\n<script>alert('x')</script>\n");
  await w.locator('input[type="file"]').last().setInputFiles({ name: "chart.png", mimeType: "image/png", buffer: png });
  await w.waitForFunction(() => document.querySelector('textarea[aria-label="Post text (Markdown)"]').value.includes("/blog-images/"), null, { timeout: 30000 });
  check(true, "picture uploaded and inserted as Markdown");
  check(await w.locator("[data-prose] h2", { hasText: "Why it matters" }).isVisible(), "live preview renders headings");
  check((await w.locator("[data-prose] script").count()) === 0, "preview shows raw HTML as text, not script");
  await w.keyboard.press("Control+s");
  await w.getByText(/^Saved /).waitFor({ timeout: 30000 });
  check(true, "Ctrl+S saves the draft");
  await w.screenshot({ path: shot("1-writer-editor") });
  await w.getByRole("button", { name: "Send for review" }).click();
  check(await w.getByText("What happens next:").isVisible(), "send for review explains what happens next");
  await w.getByRole("alertdialog").getByRole("button", { name: "Send for review" }).click();
  await w.getByText("In review", { exact: true }).first().waitFor({ timeout: 30000 });
  check(!(await w.getByRole("button", { name: "Publish" }).count()), "writer has no Publish button");

  // Editor
  const e = await newPage();
  await signIn(e, people.editor);
  await e.getByText(/waiting for your review/).waitFor({ timeout: 30000 });
  check(true, "editor is told a post waits for review");
  await e.getByRole("button", { name: new RegExp(title) }).click();
  await e.getByRole("button", { name: "Publish" }).click();
  await e.getByRole("alertdialog").getByRole("button", { name: "Publish now" }).click();
  await e.getByRole("link", { name: "View live" }).waitFor({ timeout: 30000 });
  check(true, "editor publishes");
  await e.getByRole("button", { name: "Authors" }).click();
  check(await e.getByText(people.writer.email).isVisible(), "editor sees the author list");
  await e.screenshot({ path: shot("2-editor-authors") });

  // More published posts (straight into the database as the service role) so the index has topics and pages.
  const { data: writerRow } = await svc.from("blog_authors").select("id").eq("email", people.writer.email).single();
  const topics = [["eTMF", "Inspection readiness"], ["ICH E6(R3)", "Oversight"], ["eTMF"], ["Site operations"], ["Inspection readiness", "Quality"]];
  const extra = Array.from({ length: 11 }, (_, i) => ({ slug: `e2e-${run}-extra-${i}`, title: `Grid post ${i} ${run}`, summary: `Summary of grid post ${i}, about ${topics[i % 5].join(" and ")}.`,
    body_md: "Text.", tags: topics[i % 5], status: "published", author_id: writerRow.id }));
  must(await svc.from("blog_posts").insert(extra), "extra posts");

  // Reader
  const r = await newPage();
  await r.goto(`${base}/blog`, { waitUntil: "networkidle" });
  check(/Grid post \d+/.test(await r.locator("article").first().innerText()), "newest posts listed first on /blog");
  check((await r.locator("article").count()) === 9, "first page shows 9 cards");
  await r.screenshot({ path: shot("3-blog-index"), fullPage: true });
  await r.getByRole("button", { name: "Load more" }).click();
  check(await r.getByRole("heading", { name: title }).isVisible(), "older post appears after Load more");
  check((await r.locator("article").count()) > 9, "Load more shows more cards");
  const site = r.getByRole("group", { name: "Topics" }).getByRole("button", { name: /^Site operations \(\d+\)$/ });
  await site.click();
  check((await r.locator("article").count()) >= 2 && (await r.locator("article").filter({ hasNotText: "Site operations" }).count()) === 0, "topic filter shows only that topic");
  check(r.url().includes("topic=Site+operations") || r.url().includes("topic=Site%20operations"), "chosen topic is kept in the address");
  await r.reload({ waitUntil: "networkidle" });
  check((await site.getAttribute("aria-pressed")) === "true", "a shared filtered address opens filtered");
  await r.getByRole("button", { name: /^All \(\d+\)$/ }).click();
  await r.getByLabel("Search the blog").fill(`site operations ${run}`);
  check((await r.locator("article").count()) === 2, "keyword search narrows the cards");
  await r.getByLabel("Search the blog").fill(`zzz-${run}`);
  check(await r.getByText(/No posts match/).isVisible(), "search with no result says so");
  await r.getByRole("button", { name: "Show all posts" }).click();
  await r.getByRole("button", { name: "Load more" }).click();
  await r.getByRole("heading", { name: title }).click();
  await r.waitForURL(`${base}/blog/${slug}`);
  check(await r.getByRole("heading", { level: 1, name: title }).isVisible(), "post page shows the title");
  check(await r.getByText(people.writer.name).first().isVisible(), "byline shows the author");
  check(!(await r.content()).includes(people.writer.email), "author e-mail never reaches readers");
  check(await r.locator("[data-prose] blockquote").isVisible(), "Markdown rendered for readers");
  check((await r.locator("[data-prose] script").count()) === 0, "no script in the published post");
  check((await r.locator('script[type="application/ld+json"]').count()) === 1, "structured data for search engines");
  await r.screenshot({ path: shot("4-post"), fullPage: true });

  const m = await newPage({ width: 390, height: 844 });
  await m.goto(`${base}/blog/${slug}`, { waitUntil: "networkidle" });
  check(await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), "no sideways scroll on a phone");
  await m.screenshot({ path: shot("5-post-phone"), fullPage: true });

  const sitemap = await (await fetch(`${base}/sitemap.xml`)).text();
  check(sitemap.includes(`/blog/${slug}`), "post is in the sitemap");
  const missing = await fetch(`${base}/blog/no-such-post-${run}`);
  check(missing.status === 404, "unknown post is 404");

  check(errors.length === 0, `no page errors${errors.length ? `: ${errors.join(" | ")}` : ""}`);
} catch (err) {
  failures.push(err.message);
  console.error(err);
} finally {
  await browser?.close();
  const { data: posts } = await svc.from("blog_posts").select("id, author_id, blog_authors!inner(email)").in("blog_authors.email", Object.values(people).map((p) => p.email)).is("deleted_at", null);
  for (const p of posts ?? []) await svc.from("blog_posts").update({ deleted_at: new Date().toISOString(), deletion_reason: "e2e cleanup" }).eq("id", p.id);
  await svc.from("blog_authors").update({ is_active: false }).in("email", Object.values(people).map((p) => p.email));
  for (const id of userIds) await svc.auth.admin.deleteUser(id);
  console.log(failures.length ? `\n${failures.length} FAILED` : "\nALL PASSED");
  process.exit(failures.length ? 1 : 0);
}
