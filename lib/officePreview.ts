// Office preview (VWR-01, Part 30): reads a .docx, .xlsx or .pptx in the browser and returns plain data (text, emphasis,
// tables, sheet values, slide text) for the viewer to draw as page elements. Never HTML; nothing is converted or stored,
// and the original file stays the record. Images, charts and formulas are not drawn.
// JSZip is loaded when a file is opened, not with the page: its browser build brings Node polyfills whose start-up
// feature check uses eval, which the Content-Security-Policy refuses (OWASP A02).
import type JSZip from "jszip";
import { XMLParser } from "fast-xml-parser";

export type Run = { text: string; b?: boolean; i?: boolean; u?: boolean };
export type Block =
  | { kind: "p"; style: "h1" | "h2" | "h3" | "title" | "li" | "p"; runs: Run[] }
  | { kind: "table"; rows: string[][] };
export type OfficePreview =
  | { type: "docx"; blocks: Block[]; notes: string[] }
  | { type: "xlsx"; sheets: { name: string; rows: string[][]; truncated: boolean }[]; notes: string[] }
  | { type: "pptx"; slides: { n: number; paragraphs: string[] }[]; notes: string[] };

export const PREVIEWABLE = /\.(docx|xlsx|pptx)$/i;
const MAX_UNPACKED = 25 * 1024 * 1024;
const MAX_ROWS = 20000;
const MAX_COLS = 200;

type Node = Record<string, unknown>;
// Values stay text: "007" must not become 7.
const ordered = new XMLParser({ preserveOrder: true, ignoreAttributes: false, attributeNamePrefix: "@_", trimValues: false, parseTagValue: false });
const flat = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_", trimValues: false, parseTagValue: false,
  isArray: (name) => ["sheet", "row", "c", "si", "r", "Relationship", "xf", "numFmt", "p:sldId"].includes(name) });

/** The tag name of a preserveOrder node (its single non-attribute key). */
const tagOf = (n: Node) => Object.keys(n).find((k) => k !== ":@") ?? "";
const kids = (n: Node): Node[] => { const v = n[tagOf(n)]; return Array.isArray(v) ? (v as Node[]) : []; };
const attr = (n: Node, a: string) => (n[":@"] as Record<string, string> | undefined)?.[`@_${a}`];
const find = (list: Node[], tag: string) => list.find((n) => tagOf(n) === tag);
const textOf = (n: Node): string => {
  if ("#text" in n) return String(n["#text"]);
  return kids(n).map(textOf).join("");
};

async function open(bytes: ArrayBuffer): Promise<JSZip> {
  const { default: Zip } = await import("jszip");
  const zip = await Zip.loadAsync(bytes);
  let total = 0;
  zip.forEach((_, f) => { total += (f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0; });
  if (total > MAX_UNPACKED) throw new Error("This file is too large to preview; download it to open the original.");
  return zip;
}
const read = async (zip: JSZip, path: string) => (await zip.file(path)?.async("string")) ?? null;

// ---------- Word ----------
function runsOf(p: Node): Run[] {
  const out: Run[] = [];
  const walk = (n: Node) => {
    const t = tagOf(n);
    if (t === "w:del" || t === "w:pPr" || t === "w:instrText") return;   // deleted text, paragraph properties, field codes
    if (t === "w:r") {
      const rPr = find(kids(n), "w:rPr");
      const has = (tag: string) => {
        const x = rPr && find(kids(rPr), tag);
        return !!x && attr(x, "w:val") !== "0" && attr(x, "w:val") !== "false" && attr(x, "w:val") !== "none";
      };
      let text = "";
      for (const c of kids(n)) {
        const ct = tagOf(c);
        if (ct === "w:t") text += textOf(c);
        else if (ct === "w:tab") text += "\t";
        else if (ct === "w:br" || ct === "w:cr") text += "\n";
      }
      if (text) out.push({ text, b: has("w:b") || undefined, i: has("w:i") || undefined, u: has("w:u") || undefined });
      return;
    }
    kids(n).forEach(walk);   // hyperlinks, insertions, smart tags
  };
  kids(p).forEach(walk);
  return out;
}
function styleOf(p: Node): Extract<Block, { kind: "p" }>["style"] {
  const pPr = find(kids(p), "w:pPr");
  const s = (pPr && find(kids(pPr), "w:pStyle") && attr(find(kids(pPr), "w:pStyle")!, "w:val")) || "";
  if (/^title$/i.test(s)) return "title";
  if (/heading ?1$/i.test(s)) return "h1";
  if (/heading ?2$/i.test(s)) return "h2";
  if (/heading ?\d$/i.test(s)) return "h3";
  if ((pPr && find(kids(pPr), "w:numPr")) || /list/i.test(s)) return "li";
  return "p";
}
function blocksOf(list: Node[], out: Block[]) {
  for (const n of list) {
    const t = tagOf(n);
    if (t === "w:p") out.push({ kind: "p", style: styleOf(n), runs: runsOf(n) });
    else if (t === "w:tbl") {
      const rows = kids(n).filter((r) => tagOf(r) === "w:tr").map((r) =>
        kids(r).filter((c) => tagOf(c) === "w:tc").map((c) =>
          kids(c).filter((x) => tagOf(x) === "w:p").map((x) => runsOf(x).map((u) => u.text).join("")).join("\n")));
      out.push({ kind: "table", rows });
    } else if (t === "w:sdt") {
      const content = find(kids(n), "w:sdtContent");
      if (content) blocksOf(kids(content), out);
    }
  }
}
async function docx(zip: JSZip): Promise<OfficePreview> {
  const xml = await read(zip, "word/document.xml");
  if (!xml) throw new Error("This Word file has no document body.");
  const doc = find(ordered.parse(xml) as Node[], "w:document");
  const body = doc && find(kids(doc), "w:body");
  const blocks: Block[] = [];
  if (body) blocksOf(kids(body), blocks);
  const notes = Object.keys(zip.files).some((f) => f.startsWith("word/media/")) ? ["Images in the document are not shown in the preview."] : [];
  return { type: "docx", blocks, notes };
}

// ---------- Excel ----------
const BUILTIN_DATE = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);
const colIndex = (ref: string) => { let n = 0; for (const ch of ref.replace(/\d+$/, "")) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };
function serialToIso(v: number) {
  const ms = Math.round((v - 25569) * 86400000);   // Excel's 1900 date system
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return String(v);
  const iso = d.toISOString();
  return v % 1 ? `${iso.slice(0, 10)} ${iso.slice(11, 16)}` : iso.slice(0, 10);
}
async function xlsx(zip: JSZip): Promise<OfficePreview> {
  const [wbXml, relsXml, ssXml, stXml] = await Promise.all([
    read(zip, "xl/workbook.xml"), read(zip, "xl/_rels/workbook.xml.rels"), read(zip, "xl/sharedStrings.xml"), read(zip, "xl/styles.xml"),
  ]);
  if (!wbXml || !relsXml) throw new Error("This Excel file has no workbook.");
  const wb = flat.parse(wbXml).workbook;
  const rels = new Map<string, string>((flat.parse(relsXml).Relationships?.Relationship ?? []).map((r: Node) => [String(r["@_Id"]), String(r["@_Target"])]));
  const strings: string[] = ssXml ? (flat.parse(ssXml).sst?.si ?? []).map((si: Node) => {
    if (si.t !== undefined) return typeof si.t === "object" ? String((si.t as Node)["#text"] ?? "") : String(si.t);
    return ((si.r as Node[]) ?? []).map((r) => (typeof r.t === "object" ? String((r.t as Node)["#text"] ?? "") : String(r.t ?? ""))).join("");
  }) : [];
  // Which cell styles are dates (built-in or custom formats with day/month/year).
  const dateStyles = new Set<number>();
  if (stXml) {
    const st = flat.parse(stXml).styleSheet ?? {};
    const custom = new Map<number, string>(((st.numFmts?.numFmt ?? []) as Node[]).map((f) => [Number(f["@_numFmtId"]), String(f["@_formatCode"])]));
    ((st.cellXfs?.xf ?? []) as Node[]).forEach((xf, i) => {
      const id = Number(xf["@_numFmtId"] ?? 0);
      const code = custom.get(id)?.replace(/"[^"]*"|\[[^\]]*\]/g, "") ?? "";
      if (BUILTIN_DATE.has(id) || /[dy]/i.test(code)) dateStyles.add(i);
    });
  }
  const sheets: { name: string; rows: string[][]; truncated: boolean }[] = [];
  let budget = MAX_ROWS;
  for (const s of (wb.sheets?.sheet ?? []) as Node[]) {
    const target = rels.get(String(s["@_r:id"])) ?? "";
    const path = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
    const xml = await read(zip, path);
    if (!xml) continue;
    const rowsXml = (flat.parse(xml).worksheet?.sheetData?.row ?? []) as Node[];
    const rows: string[][] = [];
    let truncated = false;
    for (const row of rowsXml) {
      if (budget <= 0) { truncated = true; break; }
      const r = Number(row["@_r"] ?? rows.length + 1) - 1;
      const cells: string[] = [];
      for (const c of (row.c ?? []) as Node[]) {
        const ci = c["@_r"] ? colIndex(String(c["@_r"])) : cells.length;
        if (ci >= MAX_COLS) { truncated = true; continue; }
        const t = String(c["@_t"] ?? "n");
        const raw = c.v === undefined ? "" : typeof c.v === "object" ? String((c.v as Node)["#text"] ?? "") : String(c.v);
        let value = raw;
        if (t === "s") value = strings[Number(raw)] ?? "";
        else if (t === "inlineStr") value = textOfInline(c.is as Node);
        else if (t === "b") value = raw === "1" ? "TRUE" : raw === "0" ? "FALSE" : raw;
        else if (t === "n" && raw !== "" && dateStyles.has(Number(c["@_s"] ?? -1))) value = serialToIso(Number(raw));
        cells[ci] = value;
      }
      while (rows.length < r && rows.length < MAX_ROWS) rows.push([]);   // keep blank rows where the sheet has them
      rows.push(Array.from(cells, (v) => v ?? ""));
      budget--;
    }
    sheets.push({ name: String(s["@_name"] ?? `Sheet ${sheets.length + 1}`), rows, truncated });
  }
  const notes = ["Values are shown as last saved; formulas, charts and formatting are not."];
  if (sheets.some((s) => s.truncated)) notes.push(`Only the first ${MAX_ROWS.toLocaleString()} rows and ${MAX_COLS} columns are shown; download the file for the rest.`);
  return { type: "xlsx", sheets, notes };
}
function textOfInline(is: Node | undefined): string {
  if (!is) return "";
  if (is.t !== undefined) return typeof is.t === "object" ? String((is.t as Node)["#text"] ?? "") : String(is.t);
  return ((is.r as Node[]) ?? []).map((r) => (typeof r.t === "object" ? String((r.t as Node)["#text"] ?? "") : String(r.t ?? ""))).join("");
}

// ---------- PowerPoint ----------
async function pptx(zip: JSZip): Promise<OfficePreview> {
  const [presXml, relsXml] = await Promise.all([read(zip, "ppt/presentation.xml"), read(zip, "ppt/_rels/presentation.xml.rels")]);
  if (!presXml || !relsXml) throw new Error("This PowerPoint file has no slides.");
  const rels = new Map<string, string>((flat.parse(relsXml).Relationships?.Relationship ?? []).map((r: Node) => [String(r["@_Id"]), String(r["@_Target"])]));
  const list = (flat.parse(presXml)["p:presentation"]?.["p:sldIdLst"]?.["p:sldId"] ?? []) as Node[];
  const slides: { n: number; paragraphs: string[] }[] = [];
  for (const [i, s] of list.entries()) {
    const target = rels.get(String(s["@_r:id"])) ?? "";
    const xml = await read(zip, target.startsWith("/") ? target.slice(1) : `ppt/${target.replace(/^\.\//, "")}`);
    if (!xml) continue;
    const paragraphs: string[] = [];
    const walk = (n: Node) => {
      if (tagOf(n) === "a:p") {
        const text = kids(n).filter((r) => tagOf(r) === "a:r" || tagOf(r) === "a:fld").map((r) => {
          const t = find(kids(r), "a:t");
          return t ? textOf(t) : "";
        }).join("");
        if (text.trim()) paragraphs.push(text);
        return;
      }
      kids(n).forEach(walk);
    };
    (ordered.parse(xml) as Node[]).forEach(walk);
    slides.push({ n: i + 1, paragraphs });
  }
  return { type: "pptx", slides, notes: ["Slide text only; pictures, charts and layout are not shown."] };
}

/** Builds the preview for an Office file, or throws a message to show instead. */
export async function officePreview(bytes: ArrayBuffer, fileName: string): Promise<OfficePreview> {
  if (!PREVIEWABLE.test(fileName)) throw new Error("This file type cannot be previewed; download it to open the original.");
  const zip = await open(bytes);
  const ext = fileName.toLowerCase().split(".").pop();
  return ext === "docx" ? docx(zip) : ext === "xlsx" ? xlsx(zip) : pptx(zip);
}
