"use client";
// Study Vault (Part 42c): reference copies Trinity reads (protocol, plans). They are not TMF records — TMF files go
// through Document Intake. The server re-checks each file's checksum and reads its text; a Protocol also refreshes
// the protocol profile (AI output, kept with its model).
import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "../../lib/api/client";
import { C, DISPLAY, Badge, Dialog, Empty, ErrorLine, Spinner, btn, card, fmtDate, inputStyle, label, storeFile } from "./ui";
import type { Study } from "./TrinityChat";

const TYPES = ["Protocol", "Protocol Amendment", "Investigator's Brochure", "Statistical Analysis Plan", "Monitoring Plan", "Medical Monitoring Plan",
  "IRB / IEC Decision", "Regulatory Authority Decision", "Clinical Trial Agreement", "Informed Consent Form", "Risk Management Plan", "Quality Plan",
  "Data Management Plan", "Safety Management Plan", "Other"];
type VaultDoc = { id: string; file_name: string; custom_name: string; document_type: string; file_size: number | null; uploaded_by: string; uploaded_at: string };
type Identity = { protocol_number: string | null; sponsor_name: string | null; study_title: string | null; phase: string | null; imp_name: string | null; indication: string | null;
  primary_endpoint: string | null; study_duration: string | null; countries: string[]; irb_names: string[]; key_milestones: string[]; expected_documents: string[];
  prompt_version: string | null; extracted_at: string };

const size = (n: number | null) => (n == null ? "" : n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default function TrinityVault({ study, canUpload }: { study: Study; canUpload: boolean }) {
  const [docs, setDocs] = useState<VaultDoc[] | null>(null);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [type, setType] = useState("Protocol");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState<VaultDoc | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const base = `/studies/${study.id}/trinity`;

  const load = useCallback(async () => {
    try {
      const [v, i] = await Promise.all([apiFetch<{ data: VaultDoc[] }>(`${base}/vault`), apiFetch<{ data: Identity | null }>(`${base}/identity`)]);
      setDocs(v.data); setIdentity(i.data);
    } catch (e) { setError((e as Error).message); setDocs([]); }
  }, [base]);
  useEffect(() => { setDocs(null); setIdentity(null); load(); }, [load]);

  async function upload() {
    if (!file) return;
    setError(""); setNotice("");
    try {
      setBusy("Uploading…");
      const { path, hash } = await storeFile(`vault/${study.org_id}/${study.study_id}`, file);
      setBusy(type === "Protocol" ? "Reading the protocol (this can take a minute)…" : "Reading the text…");
      const r = await apiFetch<{ text_found: boolean; identity: Identity | null; identity_note: string | null }>(`${base}/vault`, {
        method: "POST", body: JSON.stringify({ file_path: path, file_name: file.name, file_type: file.type || null, file_hash: hash, document_type: type, custom_name: name.trim() || null }),
      });
      await load();
      setNotice([
        `${name.trim() || file.name} added to the Study Vault.`,
        r.text_found ? "Trinity can read its text." : "No text could be read from it (it may be a scan), so Trinity can't quote it.",
        type === "Protocol" ? (r.identity ? "The protocol profile was refreshed." : `The protocol profile was not refreshed${r.identity_note ? `: ${r.identity_note}` : "."}`) : "",
      ].filter(Boolean).join(" "));
      setFile(null); setName("");
    } catch (e) { setError((e as Error).message); }
    setBusy("");
  }

  const field = (k: string, v: string | null | undefined) => v ? (
    <div style={{ display: "grid", gridTemplateColumns: "130px 1fr", gap: "8px", fontSize: "12px", padding: "4px 0", borderBottom: `1px solid ${C.track}` }}>
      <span style={{ color: C.textMuted }}>{k}</span><span style={{ color: C.text }}>{v}</span>
    </div>
  ) : null;
  const list = (k: string, v: string[] | null | undefined) => (v && v.length ? field(k, v.join("; ")) : null);

  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1.4fr) minmax(0,1fr)", gap: "14px", alignItems: "start" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
        {canUpload && (
          <div style={card()}>
            <div style={{ fontFamily: DISPLAY, fontSize: "15px", fontWeight: 600, color: C.text }}>Add to the Study Vault</div>
            <div style={{ fontSize: "12px", color: C.textMuted, margin: "3px 0 12px" }}>Reference copies Trinity reads: the protocol, plans and approvals. They are not filed in the TMF; use Document Intake for that.</div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px" }}>
              <div><label style={label}>Document type</label>
                <select value={type} onChange={(e) => setType(e.target.value)} style={inputStyle}>{TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
              <div><label style={label}>Name (optional)</label>
                <input value={name} onChange={(e) => setName(e.target.value)} maxLength={300} placeholder={file?.name ?? "e.g. Protocol v3.0"} style={inputStyle} /></div>
            </div>
            <input ref={picker} type="file" hidden accept=".pdf,.docx,.txt,.csv,.md" onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ""; }} />
            <div style={{ display: "flex", alignItems: "center", gap: "10px", marginTop: "12px", flexWrap: "wrap" }}>
              <button onClick={() => picker.current?.click()} style={btn()}><i className="ti ti-file-upload" />{file ? "Change file" : "Choose file"}</button>
              <span style={{ fontSize: "12px", color: file ? C.text : C.textFaint }}>{file ? `${file.name} · ${size(file.size)}` : "PDF, Word (.docx) or text, up to 20 MB"}</span>
              <button onClick={upload} disabled={!file || !!busy} style={btn("primary", { marginLeft: "auto", opacity: !file || busy ? 0.6 : 1 })}>{busy ? <Spinner size={12} /> : <i className="ti ti-upload" />}Add to vault</button>
            </div>
            {file && <div style={{ fontSize: "11px", color: C.textMuted, marginTop: "8px" }}><b>What happens next:</b> the server checks the file&apos;s checksum and reads its text so Trinity can use it.{type === "Protocol" ? " For a protocol, Trinity also reads the protocol profile (one AI call) and replaces the current profile." : ""} The upload is recorded in the audit trail.</div>}
            {busy && <div style={{ fontSize: "12px", color: C.textMuted, marginTop: "8px" }}><Spinner size={12} /> {busy}</div>}
            {notice && <div style={{ fontSize: "12px", color: C.greenDark, background: C.greenLight, border: `1px solid ${C.green}`, borderRadius: "8px", padding: "8px 10px", marginTop: "10px" }}>{notice}</div>}
            <ErrorLine text={error} />
          </div>
        )}
        {!canUpload && <ErrorLine text={error} />}

        <div style={card({ padding: 0 })}>
          <div style={{ padding: "14px 18px", borderBottom: `1px solid ${C.border}`, display: "flex", alignItems: "center", gap: "8px" }}>
            <span style={{ fontFamily: DISPLAY, fontSize: "15px", fontWeight: 600, color: C.text }}>In the vault</span>
            {docs && <Badge text={String(docs.length)} color={C.textSec} bg={C.track} />}
          </div>
          {docs === null ? <div style={{ padding: "18px", fontSize: "12px", color: C.textMuted }}><Spinner /> Loading…</div>
            : docs.length === 0 ? <Empty icon="ti-database" title="The vault is empty" hint={canUpload ? "Add the protocol first. Trinity reads its profile from it." : "Someone with upload rights can add the protocol."} />
            : docs.map((d) => (
              <div key={d.id} style={{ display: "flex", alignItems: "center", gap: "12px", padding: "11px 18px", borderBottom: `1px solid ${C.track}` }}>
                <i className={`ti ${/\.pdf$/i.test(d.file_name) ? "ti-file-type-pdf" : "ti-file-text"}`} style={{ fontSize: "20px", color: C.navyLight }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: "13px", fontWeight: 600, color: C.text, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{d.custom_name}</div>
                  <div style={{ fontSize: "11px", color: C.textMuted }}>{d.document_type} · {size(d.file_size)} · {d.uploaded_by} · {fmtDate(d.uploaded_at)}</div>
                </div>
                {canUpload && <button onClick={() => setRemoving(d)} style={btn("ghost", { padding: "5px 9px" })}><i className="ti ti-archive" />Remove</button>}
              </div>
            ))}
        </div>
      </div>

      <div style={card()}>
        <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
          <i className="ti ti-id-badge-2" style={{ fontSize: "18px", color: C.orange }} />
          <span style={{ fontFamily: DISPLAY, fontSize: "15px", fontWeight: 600, color: C.text }}>Protocol profile</span>
        </div>
        {!identity ? <Empty icon="ti-file-search" title="No protocol profile yet" hint="Add a Protocol (PDF) to the vault; Trinity reads its key facts once." /> : (
          <>
            {field("Protocol", identity.protocol_number)}{field("Title", identity.study_title)}{field("Sponsor", identity.sponsor_name)}{field("Phase", identity.phase)}
            {field("Product", identity.imp_name)}{field("Indication", identity.indication)}{field("Primary endpoint", identity.primary_endpoint)}{field("Duration", identity.study_duration)}
            {list("Countries", identity.countries)}{list("Ethics committees", identity.irb_names)}{list("Milestones", identity.key_milestones)}{list("Required documents", identity.expected_documents)}
            <div style={{ fontSize: "10px", color: C.textFaint, marginTop: "10px" }}>Read by Trinity{identity.prompt_version ? ` (${identity.prompt_version})` : ""} on {fmtDate(identity.extracted_at)}. Check it against the protocol.</div>
          </>
        )}
      </div>

      {removing && (
        <Dialog title={`Remove "${removing.custom_name}" from the vault?`} confirm="Remove" danger reasonLabel="Reason (kept in the audit trail)"
          next="Trinity stops reading this file. The record is kept with who removed it, when and why; it can't be restored, so add the file again if needed."
          onCancel={() => setRemoving(null)}
          onConfirm={async (reason) => {
            await apiFetch(`${base}/vault/${removing.id}`, { method: "DELETE", body: JSON.stringify({ reason }) });
            setRemoving(null); setNotice(`${removing.custom_name} removed from the vault.`); await load();
          }} />
      )}
    </div>
  );
}
