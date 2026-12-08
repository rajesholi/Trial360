"use client";
// Saved Navigator views per user (NAV-09, Part 29): save the current view under a name, apply it in one click,
// save over it, or remove it. Private to the user and kept per study on the server.
import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "../../lib/api/client";

const C = { primary: "#F97316", primaryLight: "#FFEDD5", text: "#111827", textSec: "#374151", textTert: "#6B7280", border: "#E5E7EB", bg: "#FFFFFF", bgSec: "#F9FAFB", danger: "#991B1B" };
const btn = (bg: string, color: string): React.CSSProperties => ({ fontSize: "11px", fontWeight: 600, padding: "6px 12px", background: bg, color, border: `0.5px solid ${C.border}`, borderRadius: "6px", cursor: "pointer" });
const small: React.CSSProperties = { border: "none", background: "none", cursor: "pointer", color: C.textTert, padding: "2px 4px", fontSize: "12px" };

export type NavView = {
  chips: { field: string; value: string; label: string }[]; status: string | null; level: string; historical: boolean;
  search: string; inside: boolean; rules: { column: string; op: string; value: string }[]; sort: { column: string; dir: "asc" | "desc" } | null;
  columns: string[]; density: "comfortable" | "compact";
};
type Saved = { id: string; name: string; view: NavView; updated_at: string };

export default function NavigatorViews({ studyId, current, onApply }: { studyId: string; current: NavView; onApply: (v: NavView, name: string) => void }) {
  const [open, setOpen] = useState(false);
  const [views, setViews] = useState<Saved[] | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<{ id: string; kind: "update" | "remove" } | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    apiFetch<{ data: Saved[] }>(`/studies/${studyId}/saved-views`).then((r) => setViews(r.data)).catch((e) => setError((e as Error).message));
  }, [studyId]);
  useEffect(() => { if (open && !views) load(); }, [open, views, load]);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) { setOpen(false); setConfirm(null); } };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  async function run(fn: () => Promise<unknown>) {
    setBusy(true); setError("");
    try { await fn(); setConfirm(null); load(); } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }
  const save = () => run(async () => { await apiFetch(`/studies/${studyId}/saved-views`, { method: "POST", body: JSON.stringify({ name: name.trim(), view: current }) }); setName(""); });
  const update = (id: string) => run(() => apiFetch(`/saved-views/${id}`, { method: "PATCH", body: JSON.stringify({ view: current }) }));
  const remove = (id: string) => run(() => apiFetch(`/saved-views/${id}/remove`, { method: "POST", body: "{}" }));

  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button onClick={() => setOpen((o) => !o)} aria-expanded={open} style={btn(C.bg, C.textSec)}><i className="ti ti-bookmarks" /> Views</button>
      {open && (
        <div role="dialog" aria-label="Saved views" style={{ position: "absolute", right: 0, top: "110%", zIndex: 20, background: C.bg, border: `0.5px solid ${C.border}`, borderRadius: "8px", padding: "8px", boxShadow: "0 6px 20px rgba(0,0,0,.08)", width: "270px" }}>
          <div style={{ fontSize: "11px", fontWeight: 600, color: C.textSec, marginBottom: "4px" }}>My saved views</div>
          {!views && !error && <div style={{ fontSize: "11px", color: C.textTert }}>Loading…</div>}
          {views?.length === 0 && <div style={{ fontSize: "11px", color: C.textTert }}>None yet. Set up the grid, then save it below.</div>}
          {views?.map((v) => (
            <div key={v.id} style={{ display: "flex", alignItems: "center", gap: "2px", padding: "2px 0" }}>
              <button onClick={() => { onApply(v.view, v.name); setOpen(false); }} style={{ ...small, flex: 1, textAlign: "left", color: C.text, fontSize: "11px" }} title="Apply this view">{v.name}</button>
              {confirm?.id === v.id ? (
                <>
                  <button disabled={busy} onClick={() => (confirm.kind === "update" ? update(v.id) : remove(v.id))} style={{ ...small, color: C.primary, fontWeight: 600, fontSize: "11px" }}>{confirm.kind === "update" ? "Save over" : "Remove"}</button>
                  <button onClick={() => setConfirm(null)} style={{ ...small, fontSize: "11px" }}>Cancel</button>
                </>
              ) : (
                <>
                  <button aria-label={`Save the current view over ${v.name}`} onClick={() => setConfirm({ id: v.id, kind: "update" })} style={small}><i className="ti ti-device-floppy" /></button>
                  <button aria-label={`Remove ${v.name}`} onClick={() => setConfirm({ id: v.id, kind: "remove" })} style={small}><i className="ti ti-trash" /></button>
                </>
              )}
            </div>
          ))}
          <div style={{ borderTop: `0.5px solid ${C.border}`, marginTop: "6px", paddingTop: "6px", display: "flex", gap: "4px" }}>
            <input aria-label="Name for this view" placeholder="Name this view" value={name} maxLength={80} onChange={(e) => setName(e.target.value)}
              style={{ flex: 1, fontSize: "11px", padding: "5px 7px", border: `0.5px solid ${C.border}`, borderRadius: "6px", minWidth: 0 }} />
            <button disabled={busy || !name.trim()} onClick={save} style={{ ...btn(C.primary, "#fff"), opacity: busy || !name.trim() ? 0.6 : 1 }}>Save view</button>
          </div>
          <div style={{ fontSize: "10px", color: C.textTert, marginTop: "4px" }}>Saves the tree selections, tile, level, search, filters, sort, columns and density. Only you can see your views.</div>
          {error && <div role="alert" style={{ fontSize: "11px", color: C.danger, marginTop: "4px" }}>{error}</div>}
        </div>
      )}
    </div>
  );
}
