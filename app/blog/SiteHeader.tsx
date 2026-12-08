"use client";
// The public site's floating liquid-glass header (as on public/trialfinder360.html and /book-demo), for the blog pages.
// Styles live in Chrome.tsx (SITE_CSS, .bl-* classes).
/* eslint-disable @next/next/no-html-link-for-pages -- the home page and its #sections are static HTML (public/index.html) */
import Link from "next/link";
import { useEffect, useState } from "react";

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("click", close);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("click", close); document.removeEventListener("keydown", onKey); };
  }, [open]);

  return (
    <header className="bl-header">
      <div className="bl-header-in">
        <nav className="bl-nav" aria-label="Main">
          <a href="/" className="bl-logo">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/images/home/logo-mark.png" width={157} height={139} alt="" />
            <span>Trial360 <b>OS</b></span>
          </a>
          <div className="bl-nav-links">
            <a href="/index.html#mission">Our mission</a>
            <div className={`bl-nav-drop${open ? " open" : ""}`}>
              <button type="button" aria-expanded={open} aria-haspopup="true" onClick={(e) => { e.stopPropagation(); setOpen((o) => !o); }}>
                Platform
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"><path d="m6 9 6 6 6-6" /></svg>
              </button>
              <div className="bl-nav-menu">
                <a href="/trial360.html">Platform overview</a>
                <a href="/index.html#product">In the product</a>
                <a href="/index.html#lifecycle">Trial lifecycle</a>
                <a href="/index.html#compliance">Security &amp; compliance</a>
              </div>
            </div>
            <a href="/trialfinder360.html">Find a Clinical Trial</a>
            <a href="/index.html#academy">Research Academy</a>
            <Link href="/blog" aria-current="page">Blog</Link>
          </div>
          <div className="bl-nav-actions">
            <a href="/contact.html" className="bl-pill line">Talk to sales</a>
            <a href="/book-demo" className="bl-pill solid">Request access</a>
          </div>
        </nav>
      </div>
    </header>
  );
}
