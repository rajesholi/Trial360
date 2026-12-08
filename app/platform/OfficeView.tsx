"use client";
// Draws an Office preview (VWR-01, Part 30) as page elements: never as HTML from the file, so nothing in a document
// can run. The banner says it is a preview and that the original file is the record.
import { useState } from "react";
import type { OfficePreview, Run } from "../../lib/officePreview";

const C = { text: "#111827", textSec: "#374151", textTert: "#6B7280", border: "#E5E7EB", bg: "#FFFFFF", bgSec: "#F9FAFB", primary: "#F97316", primaryLight: "#FFF7ED", info: "#1E3A8A", infoBg: "#EFF6FF" };
const cell: React.CSSProperties = { border: `0.5px solid ${C.border}`, padding: "4px 8px", verticalAlign: "top", whiteSpace: "pre-wrap", fontSize: "12px" };

const runEl = (r: Run, i: number) => (
  <span key={i} style={{ fontWeight: r.b ? 700 : undefined, fontStyle: r.i ? "italic" : undefined, textDecoration: r.u ? "underline" : undefined, whiteSpace: "pre-wrap" }}>{r.text}</span>
);
const SIZE = { title: "22px", h1: "18px", h2: "15px", h3: "13px", li: "13px", p: "13px" } as const;

export default function OfficeView({ preview, zoom }: { preview: OfficePreview; zoom: number }) {
  const [sheet, setSheet] = useState(0);
  return (
    <div data-testid="office-preview" style={{ width: "100%", maxWidth: `${Math.round(820 * zoom)}px`, display: "flex", flexDirection: "column", gap: "8px" }}>
      <div role="note" style={{ fontSize: "12px", padding: "8px 12px", borderRadius: "8px", background: C.infoBg, color: C.info }}>
        <i className="ti ti-eye" /> Preview: the original file is the record. Download it for the exact original.{preview.notes.length ? ` ${preview.notes.join(" ")}` : ""}
      </div>
      <div style={{ background: C.bg, boxShadow: "0 1px 6px rgba(0,0,0,.25)", padding: "32px 40px", color: C.text, fontSize: `${13 * zoom}px`, minHeight: "300px" }}>
        {preview.type === "docx" && (preview.blocks.length === 0
          ? <div style={{ color: C.textTert }}>The document has no text.</div>
          : preview.blocks.map((b, i) => b.kind === "table" ? (
            <table key={i} style={{ borderCollapse: "collapse", margin: "8px 0", width: "100%" }}>
              <tbody>{b.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k} style={cell}>{c}</td>)}</tr>)}</tbody>
            </table>
          ) : (
            <div key={i} role={b.style.startsWith("h") || b.style === "title" ? "heading" : undefined}
              style={{ fontSize: SIZE[b.style], fontWeight: b.style === "p" || b.style === "li" ? 400 : 700, margin: b.style === "p" || b.style === "li" ? "0 0 6px" : "12px 0 6px",
                paddingLeft: b.style === "li" ? "18px" : 0, minHeight: "1em" }}>
              {b.style === "li" && <span aria-hidden style={{ marginLeft: "-14px", marginRight: "6px" }}>•</span>}
              {b.runs.map(runEl)}
            </div>
          )))}
        {preview.type === "xlsx" && (
          <>
            {preview.sheets.length > 1 && (
              <div role="tablist" style={{ display: "flex", gap: "4px", marginBottom: "8px", flexWrap: "wrap" }}>
                {preview.sheets.map((s, i) => (
                  <button key={i} role="tab" aria-selected={sheet === i} onClick={() => setSheet(i)}
                    style={{ fontSize: "11px", padding: "4px 10px", borderRadius: "6px", border: `0.5px solid ${C.border}`, cursor: "pointer", background: sheet === i ? C.primaryLight : C.bg, color: sheet === i ? C.primary : C.textSec }}>{s.name}</button>
                ))}
              </div>
            )}
            {preview.sheets[sheet] ? (
              <div style={{ overflowX: "auto" }}>
                <div style={{ fontSize: "12px", fontWeight: 700, marginBottom: "6px" }}>{preview.sheets[sheet].name}</div>
                {preview.sheets[sheet].rows.length === 0 ? <div style={{ color: C.textTert }}>This sheet is empty.</div> : (
                  <table aria-label={`Sheet ${preview.sheets[sheet].name}`} style={{ borderCollapse: "collapse" }}>
                    <tbody>{preview.sheets[sheet].rows.map((r, j) => (
                      <tr key={j}><th style={{ ...cell, background: C.bgSec, color: C.textTert, fontWeight: 400 }}>{j + 1}</th>{r.map((c, k) => <td key={k} style={cell}>{c}</td>)}</tr>
                    ))}</tbody>
                  </table>
                )}
              </div>
            ) : <div style={{ color: C.textTert }}>The workbook has no sheets.</div>}
          </>
        )}
        {preview.type === "pptx" && (preview.slides.length === 0 ? <div style={{ color: C.textTert }}>The presentation has no slides.</div> : preview.slides.map((s) => (
          <section key={s.n} aria-label={`Slide ${s.n}`} style={{ border: `0.5px solid ${C.border}`, borderRadius: "8px", padding: "12px 16px", marginBottom: "10px" }}>
            <div style={{ fontSize: "10px", color: C.textTert, marginBottom: "4px" }}>Slide {s.n}</div>
            {s.paragraphs.length === 0 ? <div style={{ color: C.textTert }}>No text on this slide.</div>
              : s.paragraphs.map((p, i) => <div key={i} style={{ fontWeight: i === 0 ? 700 : 400, marginBottom: "4px", whiteSpace: "pre-wrap" }}>{p}</div>)}
          </section>
        )))}
      </div>
    </div>
  );
}
