"use client";
// Derived files of a document (Part 23, DI-04): a PDF rendition of images, OCR text of scans. The original file is
// never changed and stays the record. Downloads are audited.
import { useEffect, useState } from "react";
import { apiFetch } from "../../lib/api/client";

type Rendition = { id: string; kind: "pdf_rendition" | "ocr_text" | "pdfa"; status: "done" | "unsupported" | "failed" | "skipped"; current: boolean;
  pages: number | null; generator: string; detail: string | null; created_at: string };

const C = { text: "#111827", textSec: "#374151", textTert: "#6B7280", border: "#E5E7EB", bgSec: "#F9FAFB", danger: "#991B1B", success: "#065F46" };
const btn: React.CSSProperties = { fontSize: "10px", fontWeight: 600, padding: "3px 8px", background: C.bgSec, color: C.textSec, border: `0.5px solid ${C.border}`, borderRadius: "6px", cursor: "pointer" };
const KIND = { pdf_rendition: "PDF rendition", ocr_text: "OCR text", pdfa: "PDF/A-2b archive copy" } as const;
const STATUS = { done: "Ready", unsupported: "Not available for this file type", failed: "Failed", skipped: "Not run" } as const;

export default function DerivedFiles({ documentId, canDownload, canGenerate }: { documentId: string; canDownload: boolean; canGenerate: boolean }) {
  const [list, setList] = useState<Rendition[] | null>(null);
  const [reloads, setReloads] = useState(0);
  const [msg, setMsg] = useState("");
  useEffect(() => {
    let cancelled = false;
    apiFetch<{ data: Rendition[] }>(`/documents/${documentId}/renditions`).then((r) => { if (!cancelled) setList(r.data.filter((x) => x.current)); }).catch(() => setList([]));
    return () => { cancelled = true; };
  }, [documentId, reloads]);

  async function download(r: Rendition) {
    setMsg("");
    try {
      const res = await apiFetch<{ url: string }>(`/documents/${documentId}/renditions/${r.id}`, { method: "POST" });
      window.open(res.url, "_blank", "noopener");
    } catch (e) { setMsg((e as Error).message); }
  }
  async function generate() {
    setMsg("Generating derived files…");
    try {
      await apiFetch(`/documents/${documentId}/renditions`, { method: "POST" });
      setTimeout(() => { setReloads((n) => n + 1); setMsg(""); }, 4000);
    } catch (e) { setMsg((e as Error).message); }
  }

  if (!list) return null;
  return (
    <div style={{ marginTop: "8px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: "6px", marginBottom: "4px" }}>
        <div style={{ fontSize: "11px", fontWeight: 600, color: C.textSec, flex: 1 }}>Derived files</div>
        {canGenerate && <button onClick={generate} style={btn}><i className="ti ti-refresh" /> Generate</button>}
      </div>
      {list.length === 0 ? (
        <div style={{ fontSize: "10px", color: C.textTert }}>None. Images get a PDF rendition and scans get OCR text (unless switched off in AI settings); the original stays the record.</div>
      ) : list.map((r) => (
        <div key={r.id} style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "10px", color: C.textSec, padding: "3px 0" }}>
          <i className={r.kind === "ocr_text" ? "ti ti-text-recognition" : r.kind === "pdfa" ? "ti ti-archive" : "ti ti-file-type-pdf"} />
          <span style={{ flex: 1 }} title={r.detail ?? r.generator}>
            {KIND[r.kind]} · <span style={{ color: r.status === "done" ? C.success : r.status === "failed" ? C.danger : C.textTert }}>{STATUS[r.status]}</span>
            {r.status !== "done" && r.detail ? <span style={{ color: C.textTert }}> ({r.detail})</span> : null}
          </span>
          {r.status === "done" && canDownload && <button aria-label={`Download ${KIND[r.kind]}`} onClick={() => download(r)} style={btn}><i className="ti ti-download" /></button>}
        </div>
      ))}
      {msg && <div role="status" style={{ fontSize: "10px", color: C.textTert }}>{msg}</div>}
    </div>
  );
}
