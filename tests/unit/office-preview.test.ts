// VWR-01 (Part 30): Office previews read text, emphasis, tables, sheet values and slide text, keep values as text,
// and refuse what they cannot show safely.
import JSZip from "jszip";
import { describe, expect, it } from "vitest";
import { officePreview } from "@/lib/officePreview";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const bytes = async (files: Record<string, string>) => {
  const zip = new JSZip();
  for (const [p, c] of Object.entries(files)) zip.file(p, c);
  const buf = await zip.generateAsync({ type: "uint8array" });
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
};

describe("Word preview", () => {
  it("keeps headings, emphasis, list items, tables and order; skips deleted text and field codes", async () => {
    const doc = `<?xml version="1.0"?><w:document ${W}><w:body>
      <w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Protocol &amp; scope</w:t></w:r></w:p>
      <w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Bold</w:t></w:r><w:r><w:t xml:space="preserve"> and </w:t></w:r><w:r><w:rPr><w:i/></w:rPr><w:t>italic</w:t></w:r>
        <w:del><w:r><w:delText>removed</w:delText></w:r></w:del><w:r><w:instrText>PAGE</w:instrText></w:r></w:p>
      <w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t>007</w:t></w:r></w:p>
      <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Site</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>101</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
      <w:p><w:r><w:t>&lt;script&gt;alert(1)&lt;/script&gt;</w:t></w:r></w:p>
    </w:body></w:document>`;
    const p = await officePreview(await bytes({ "word/document.xml": doc, "word/media/image1.png": "x" }), "plan.docx");
    if (p.type !== "docx") throw new Error("type");
    expect(p.blocks[0]).toEqual({ kind: "p", style: "h1", runs: [{ text: "Protocol & scope" }] });
    expect(p.blocks[1]).toMatchObject({ kind: "p", style: "p", runs: [{ text: "Bold", b: true }, { text: " and " }, { text: "italic", i: true }] });
    expect(p.blocks[2]).toEqual({ kind: "p", style: "li", runs: [{ text: "007" }] });
    expect(p.blocks[3]).toEqual({ kind: "table", rows: [["Site", "101"]] });
    expect(p.blocks[4]).toMatchObject({ runs: [{ text: "<script>alert(1)</script>" }] });   // text, drawn as text
    expect(p.notes.join(" ")).toMatch(/Images/);
  });
});

describe("Excel preview", () => {
  it("reads shared strings, numbers as text, booleans, inline strings and dates, in their cells", async () => {
    const files = {
      "xl/workbook.xml": `<workbook xmlns:r="r"><sheets><sheet name="Log" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>`,
      "xl/sharedStrings.xml": `<sst><si><t>Subject</t></si><si><r><t>Visit </t></r><r><t>date</t></r></si></sst>`,
      "xl/styles.xml": `<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>`,
      "xl/worksheets/sheet1.xml": `<worksheet><sheetData>
        <row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>
        <row r="3"><c r="A3"><v>0042</v></c><c r="B3" t="b"><v>1</v></c><c r="C3" s="1"><v>45580</v></c><c r="D3" t="inlineStr"><is><t>ok</t></is></c></row>
      </sheetData></worksheet>`,
    };
    const p = await officePreview(await bytes(files), "log.xlsx");
    if (p.type !== "xlsx") throw new Error("type");
    expect(p.sheets[0].name).toBe("Log");
    expect(p.sheets[0].rows).toEqual([["Subject", "", "Visit date"], [], ["0042", "TRUE", "2024-10-15", "ok"]]);
  });
});

describe("PowerPoint preview", () => {
  it("lists each slide's text in slide order", async () => {
    const A = 'xmlns:a="a" xmlns:p="p"';
    const files = {
      "ppt/presentation.xml": `<p:presentation ${A} xmlns:r="r"><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId1"/></p:sldIdLst></p:presentation>`,
      "ppt/_rels/presentation.xml.rels": `<Relationships><Relationship Id="rId1" Target="slides/slide1.xml"/><Relationship Id="rId2" Target="slides/slide2.xml"/></Relationships>`,
      "ppt/slides/slide1.xml": `<p:sld ${A}><a:p><a:r><a:t>Second</a:t></a:r></a:p></p:sld>`,
      "ppt/slides/slide2.xml": `<p:sld ${A}><a:p><a:r><a:t>Kick-off </a:t></a:r><a:r><a:t>meeting</a:t></a:r></a:p><a:p><a:r><a:t> </a:t></a:r></a:p></p:sld>`,
    };
    const p = await officePreview(await bytes(files), "deck.pptx");
    if (p.type !== "pptx") throw new Error("type");
    expect(p.slides).toEqual([{ n: 1, paragraphs: ["Kick-off meeting"] }, { n: 2, paragraphs: ["Second"] }]);
  });
});

describe("limits", () => {
  it("refuses legacy formats and very large unpacked files", async () => {
    await expect(officePreview(await bytes({ a: "b" }), "old.doc")).rejects.toThrow(/cannot be previewed/);
    await expect(officePreview(await bytes({ "word/document.xml": "x".repeat(26 * 1024 * 1024) }), "big.docx")).rejects.toThrow(/too large/);
  });
});
