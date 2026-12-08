// Part 43 E: admin alert emails go to the team inbox, escape what visitors typed, and never throw.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { alertAdmins } from "@/lib/api/adminAlerts";

const sent: { to: string; subject: string; html: string }[] = [];

beforeEach(() => {
  sent.length = 0;
  process.env.RESEND_API_KEY = "test-key";
  delete process.env.ADMIN_ALERT_EMAIL;
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)));
    return new Response("{}", { status: 200 });
  }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.RESEND_API_KEY;
  delete process.env.ADMIN_ALERT_EMAIL;
});

describe("alertAdmins", () => {
  it("emails info@trial360os.com by default, with the details and a link", async () => {
    await alertAdmins("New demo request: Ana", "Someone booked a demo.", [["Email", "ana@x.test"], ["Empty", ""]], { path: "/admin", label: "Open" }, "https://www.trial360os.com");
    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("info@trial360os.com");
    expect(sent[0].subject).toBe("New demo request: Ana");
    expect(sent[0].html).toContain("ana@x.test");
    expect(sent[0].html).toContain('href="https://www.trial360os.com/admin"');
    expect(sent[0].html).not.toContain("Empty"); // blank rows are left out
  });

  it("ADMIN_ALERT_EMAIL overrides the recipients", async () => {
    process.env.ADMIN_ALERT_EMAIL = "a@x.test, b@x.test";
    await alertAdmins("s", "i", []);
    expect(sent.map((m) => m.to)).toEqual(["a@x.test", "b@x.test"]);
  });

  it("escapes what a visitor typed", async () => {
    await alertAdmins("s", "i", [["Message", '<script>alert("x")</script>']]);
    expect(sent[0].html).not.toContain("<script>");
    expect(sent[0].html).toContain("&lt;script&gt;");
  });

  it("never throws when sending fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network down"); }));
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(alertAdmins("s", "i", [])).resolves.toBeUndefined();
    spy.mockRestore();
  });
});
