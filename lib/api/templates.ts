// Document Template Center (Part 23, STG-06, D73). Templates are stored at <org>/templates/<sha256>.<ext>.
// "Add from template" copies one into a study's Document Intake: the copy carries the study, artifact, title and a
// unique instance ID in its document properties, so each copy has its own hash (intake duplicate rules still apply).
import { createHash, randomUUID } from "node:crypto";
import JSZip from "jszip";
import { PDFDocument } from "pdf-lib";
import { renderTitle } from "../titlepattern";
import type { RequestContext } from "./auth";
import { dbError, type StudyRef } from "./db";
import { ruleFor } from "./fields";
import { hashStoredFile } from "./files";
import { invalidRequest, notFound } from "./http";
import { serviceClient } from "./service";

export const TEMPLATE_EXT = /\.(pdf|docx|xlsx|pptx)$/i;
const MAX_BYTES = 30 * 1024 * 1024;

export type Template = {
  id: string; org_id: string; artifact_num: string; name: string; description: string | null; version_label: string | null;
  file_path: string; file_name: string; file_type: string | null; file_size_bytes: number; file_hash: string; status: string; row_version: number;
};

type Props = { title: string; subject: string; keywords: string };

const xmlEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Sets an element in an OOXML core-properties document (replacing it or adding it before the closing tag). */
function setCoreProp(xml: string, tag: string, value: string): string {
  const el = `<${tag}>${xmlEscape(value)}</${tag}>`;
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?(?:/>|>[\\s\\S]*?</${tag}>)`);
  return re.test(xml) ? xml.replace(re, el) : xml.replace(/<\/cp:coreProperties>/, `${el}</cp:coreProperties>`);
}

const CORE_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties ' +
  'xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" ' +
  'xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"></cp:coreProperties>';

/** Writes title, subject and keywords into the file's document properties. The content is not changed. */
export async function stampFile(bytes: Uint8Array, fileName: string, p: Props): Promise<Uint8Array> {
  if (/\.pdf$/i.test(fileName)) {
    const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
    pdf.setTitle(p.title);
    pdf.setSubject(p.subject);
    pdf.setKeywords([p.keywords]);
    return pdf.save();
  }
  if (!TEMPLATE_EXT.test(fileName)) throw invalidRequest("Templates must be PDF, Word (.docx), Excel (.xlsx) or PowerPoint (.pptx) files");
  const zip = await JSZip.loadAsync(bytes);
  let core = await zip.file("docProps/core.xml")?.async("string");
  if (!core) {
    core = CORE_XML;
    const types = await zip.file("[Content_Types].xml")?.async("string");
    const rels = await zip.file("_rels/.rels")?.async("string");
    if (!types || !rels) throw invalidRequest("This Office file could not be read");
    if (!types.includes("/docProps/core.xml")) {
      zip.file("[Content_Types].xml", types.replace("</Types>",
        '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>'));
    }
    if (!rels.includes("docProps/core.xml")) {
      zip.file("_rels/.rels", rels.replace("</Relationships>",
        '<Relationship Id="rIdCore23" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>'));
    }
  }
  core = setCoreProp(core, "dc:title", p.title);
  core = setCoreProp(core, "dc:subject", p.subject);
  core = setCoreProp(core, "cp:keywords", p.keywords);
  zip.file("docProps/core.xml", core);
  return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
}

/** Registers a template file the browser stored at <org>/templates/<sha256>.<ext>; the server re-hashes it first. */
export async function verifyTemplateFile(ctx: RequestContext, path: string, hash: string) {
  const prefix = `${ctx.orgId}/templates/${hash}.`;
  if (!path.startsWith(prefix) || path.slice(prefix.length).includes("/")) {
    throw invalidRequest("Template files must be stored at <organisation>/templates/<sha256>.<extension>");
  }
  const stored = await hashStoredFile(path);
  if (!stored) throw invalidRequest("The template file was not found in storage. Upload it again.");
  if (stored !== hash) throw invalidRequest("The stored template file does not match its checksum. Upload it again.");
}

/** Makes a new Document Intake item for the study from a template. */
export async function addFromTemplate(ctx: RequestContext, study: StudyRef, templateId: string, scope: { site?: string | null; country?: string | null }) {
  const { data: t, error } = await ctx.db.from("document_templates").select("*").eq("id", templateId).maybeSingle();
  if (error) throw dbError(error);
  if (!t) throw notFound("Template not found");
  const tpl = t as Template;
  if (tpl.status !== "active") throw invalidRequest("This template is retired");

  const svc = serviceClient();
  const { data: blob } = await svc.storage.from("Documents").download(tpl.file_path);
  if (!blob) throw notFound("The template file could not be read");
  if (blob.size > MAX_BYTES) throw invalidRequest("The template is too large (30 MB maximum)");

  // Title from the artifact's pattern (IDX-06), with the study's names.
  const [{ data: art }, { data: site }, { data: country }, rule] = await Promise.all([
    ctx.db.from("tmf_config").select("artifact_name").eq("study_id", study.study_id).eq("type", "artifact").eq("artifact_num", tpl.artifact_num).limit(1).maybeSingle(),
    scope.site ? ctx.db.from("study_sites").select("site_number, display_name").eq("id", scope.site).eq("study_id", study.id).maybeSingle() : Promise.resolve({ data: null }),
    scope.country ? ctx.db.from("study_countries").select("country_code").eq("id", scope.country).eq("study_id", study.id).maybeSingle() : Promise.resolve({ data: null }),
    ruleFor(ctx, tpl.artifact_num),
  ]);
  const title = renderTitle(rule?.title_pattern, {
    artifact: art?.artifact_name ?? tpl.name, artifact_num: tpl.artifact_num, study: study.study_id,
    site: site?.site_number, site_name: site?.display_name, country: country?.country_code, version: tpl.version_label,
    file_name: tpl.file_name, date: new Date().toISOString().slice(0, 10),
  });

  const instance = randomUUID();
  const bytes = await stampFile(new Uint8Array(await blob.arrayBuffer()), tpl.file_name, {
    title, subject: `${study.study_id} ${tpl.artifact_num}`, keywords: `trial360-template:${tpl.id};instance:${instance}`,
  });
  const hash = createHash("sha256").update(bytes).digest("hex");
  const ext = tpl.file_name.split(".").pop()!.toLowerCase();
  const path = `${study.org_id}/${study.study_id}/${hash}.${ext}`;
  const up = await svc.storage.from("Documents").upload(path, bytes, { contentType: tpl.file_type || "application/octet-stream", upsert: false });
  if (up.error && !/exists/i.test(up.error.message)) throw new Error(`Could not store the copy: ${up.error.message}`);

  const fileName = `${(title || tpl.name).replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 250)}.${ext}`;
  const { data: itemId, error: rpcErr } = await ctx.db.rpc("add_intake_from_template", {
    p_study: study.id, p_template: tpl.id, p_file_path: path, p_file_name: fileName, p_file_size: bytes.length, p_file_hash: hash, p_title: title,
    p_country: country ? scope.country : null, p_site: site ? scope.site : null,
  });
  if (rpcErr) throw dbError(rpcErr);

  // Same integrity check as an upload: the server re-hashes what is stored (only the server records it).
  const stored = await hashStoredFile(path);
  const verification_status = !stored ? "missing" : stored === hash ? "verified" : "mismatch";
  const { error: vErr } = await svc.from("intake_items").update({ verification_status }).eq("id", itemId);
  if (vErr) throw dbError(vErr);
  const { data: item, error: iErr } = await ctx.db.from("intake_items").select("*").eq("id", itemId).single();
  if (iErr) throw dbError(iErr);
  return item;
}
