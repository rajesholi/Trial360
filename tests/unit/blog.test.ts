// Part 38 (D6): Markdown rendering never lets script through; slugs and reading time.
import { describe, expect, it } from "vitest";
import { readingMinutes, renderMarkdown, slugify } from "@/lib/blog";

describe("renderMarkdown", () => {
  it("renders ordinary Markdown", () => {
    const html = renderMarkdown("## Inspection readiness\n\nA **bold** claim and a [link](https://example.com).\n\n- one\n- two");
    expect(html).toContain("<h2>Inspection readiness</h2>");
    expect(html).toContain("<strong>bold</strong>");
    expect(html).toContain('<a href="https://example.com" target="_blank" rel="noopener noreferrer">link</a>');
    expect(html).toContain("<li>one</li>");
  });

  it("shows raw HTML as text", () => {
    const html = renderMarkdown('<script>alert(1)</script>\n\nHi <img src=x onerror="alert(1)">');
    expect(html).not.toMatch(/<script|<img src=x/i);
    expect(html).toContain("&lt;script&gt;");
  });

  it("drops unsafe link and image targets", () => {
    const html = renderMarkdown("[click](javascript:alert(1)) and ![x](data:image/svg+xml;base64,AAAA) and [ok](/blog)");
    expect(html).not.toMatch(/javascript:|data:image/i);
    expect(html).toContain("click");
    expect(html).toContain('<a href="/blog">ok</a>');
  });

  it("escapes attributes", () => {
    const html = renderMarkdown('![a" onload="x](https://example.com/a.png "t\\" onmouseover=\\"y")');
    expect(html).not.toMatch(/" onload="|" onmouseover="/);
  });

  it("keeps own-site links in the same tab", () => {
    expect(renderMarkdown("[home](https://www.trial360os.com/index.html)")).not.toContain("target=");
  });
});

describe("slugify", () => {
  it("makes readable addresses", () => {
    expect(slugify("ICH E6(R3): What changes for Sites?")).toBe("ich-e6-r3-what-changes-for-sites");
    expect(slugify("  Café — résumé  ")).toBe("cafe-resume");
    expect(slugify("!!!")).toBe("");
  });
});

describe("readingMinutes", () => {
  it("is at least one minute", () => {
    expect(readingMinutes("")).toBe(1);
    expect(readingMinutes("word ".repeat(1100))).toBe(5);
  });
});
