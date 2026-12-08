import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { fetchReceivedEmail, verifySvixSignature } from "@/lib/api/resend-inbound";

const keyBytes = Buffer.from("part32d-test-signing-key-32bytes!");
const secret = `whsec_${keyBytes.toString("base64")}`;
const now = 1_760_000_000_000;
const sign = (id: string, ts: string, body: string) => createHmac("sha256", keyBytes).update(`${id}.${ts}.${body}`).digest("base64");
const headers = (h: Record<string, string>) => new Headers(h);

describe("Resend webhook signature (Part 32d, D139)", () => {
  const body = JSON.stringify({ type: "email.received", data: { email_id: "4ef9a417-02e9-4d39-ad75-9611e0fcc33c" } });
  const ts = String(now / 1000);

  it("accepts a correct signature, also among several", () => {
    const good = `v1,${sign("msg_1", ts, body)}`;
    expect(verifySvixSignature(body, headers({ "svix-id": "msg_1", "svix-timestamp": ts, "svix-signature": good }), secret, now)).toBe(true);
    expect(verifySvixSignature(body, headers({ "svix-id": "msg_1", "svix-timestamp": ts, "svix-signature": `v1,AAAA ${good}` }), secret, now)).toBe(true);
  });

  it("rejects a changed body, wrong secret, missing headers, other versions and old timestamps", () => {
    const good = `v1,${sign("msg_1", ts, body)}`;
    const h = { "svix-id": "msg_1", "svix-timestamp": ts, "svix-signature": good };
    expect(verifySvixSignature(body + " ", headers(h), secret, now)).toBe(false);
    expect(verifySvixSignature(body, headers(h), `whsec_${Buffer.from("another-key").toString("base64")}`, now)).toBe(false);
    expect(verifySvixSignature(body, headers(h), undefined, now)).toBe(false);
    expect(verifySvixSignature(body, headers({ "svix-id": "msg_1", "svix-timestamp": ts }), secret, now)).toBe(false);
    expect(verifySvixSignature(body, headers({ ...h, "svix-signature": good.replace("v1,", "v2,") }), secret, now)).toBe(false);
    expect(verifySvixSignature(body, headers(h), secret, now + 6 * 60 * 1000)).toBe(false);
  });
});

describe("fetchReceivedEmail", () => {
  it("maps the received email and its attachments, leaving inline images out", async () => {
    process.env.RESEND_API_KEY = "re_test";
    const id = "4ef9a417-02e9-4d39-ad75-9611e0fcc33c";
    const seen: string[] = [];
    const fake = (async (url: string) => {
      seen.push(url);
      const json = url.endsWith("/attachments")
        ? { data: [
          { filename: "logo.png", content_type: "image/png", content_disposition: "inline", download_url: "https://inbound-cdn.resend.com/a" },
          { filename: "CV Dr Lee.pdf", content_type: "application/pdf", content_disposition: "attachment", download_url: "https://inbound-cdn.resend.com/b" },
        ] }
        : { from: "Site 101 <coordinator@clinic.example>", to: ["t003-k7f2m9@intake.trial360os.com"], subject: "CV", message_id: "<m1@clinic>" };
      return new Response(JSON.stringify(json), { status: 200 });
    }) as unknown as typeof fetch;
    const m = await fetchReceivedEmail(id, fake);
    expect(seen).toEqual([`https://api.resend.com/emails/receiving/${id}`, `https://api.resend.com/emails/receiving/${id}/attachments`]);
    expect(m).toEqual({ message_id: "<m1@clinic>", from: "Site 101 <coordinator@clinic.example>", to: ["t003-k7f2m9@intake.trial360os.com"], subject: "CV",
      attachments: [{ filename: "CV Dr Lee.pdf", content_type: "application/pdf", url: "https://inbound-cdn.resend.com/b" }] });
    await expect(fetchReceivedEmail("../../evil", fake)).rejects.toThrow(/Unexpected email id/);
  });
});
