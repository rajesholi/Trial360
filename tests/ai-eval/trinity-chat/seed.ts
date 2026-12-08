// Builds the fictional AURORA-2 study (study.json) on DEV for the Trinity chat evaluation and removes it afterwards.
// DEV only: callers must load tests/integration/setup.ts first (it refuses any other project).
import fs from "node:fs";
import path from "node:path";
import { Fixtures, admin, type TestUser } from "../../integration/fixtures";

type Spec = {
  study: { label: string; protocol: string; sponsor: string; phase: string; product_name: string };
  sites: { key: string; country: string; number: string; name: string }[];
  documents: { key: string; artifact: string; site: string | null; status: "Final" | "Under Revision" | "Incomplete"; title: string; text: string | null; pages?: string[] }[];
  placeholders: { key: string; artifact: string; site: string | null; title: string; due_date: string }[];
  findings: { rule: string; placeholder?: string; document?: string; explanation: string; priority: number }[];
  amendments: { document: string; amendment_number: string; protocol_version: string; effective_date: string; reconsent_required: boolean; reconsent_deadline: string }[];
  identity: Record<string, unknown> & { countries: string[] };
  vault_extra?: { custom_name: string; document_type: string; text: string }[];
  other_org: { documents: { key: string; artifact: string; status: "Final"; title: string; text: string }[] };
};

export const SPEC: Spec = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "study.json"), "utf8"));

export type EvalStudy = {
  fx: Fixtures;
  orgId: string;
  study: { id: string; code: string };
  lead: TestUser;
  /** CRA limited to site 101 (study_members.site_ids). */
  cra101: TestUser;
  /** spec key → database id (documents, placeholders, sites). */
  ids: Record<string, string>;
  otherOrgId: string;
  cleanup: () => Promise<void>;
};

async function ins<T = { id: string }>(table: string, rows: Record<string, unknown>[], select = "id"): Promise<T[]> {
  const { data, error } = await admin().from(table).insert(rows).select(select);
  if (error) throw new Error(`${table}: ${error.message}`);
  return data as T[];
}

async function addDocuments(orgId: string, userId: string, studyCode: string, docs: Spec["documents"], names: Map<string, string>,
  place: (d: Spec["documents"][number]) => { study_site_id: string | null; study_country_id: string | null }, ids: Record<string, string>, runId: string) {
  for (const d of docs) {
    const hasFile = d.status !== "Incomplete";
    const hash = hasFile ? `${runId}${d.key}`.toLowerCase().replace(/[^a-z0-9]/g, "").padEnd(64, "0").slice(0, 64) : null;
    const [row] = await ins("documents", [{
      org_id: orgId, user_id: userId, study_id: studyCode, artifact_num: d.artifact, artifact_name: names.get(d.artifact) ?? d.title,
      custom_file_name: d.title, status: d.status === "Final" ? "Approved" : "Draft",
      approved_at: d.status === "Final" ? new Date().toISOString() : null, approved_by: d.status === "Final" ? "eval@example.test" : null,
      file_path: hasFile ? `eval/${runId}/${d.key}.pdf` : null, file_hash: hash, ...place(d),
    }]);
    ids[d.key] = row.id;
    // Part 66: a document with "pages" gets its page text too (as the text index stores a PDF), so Trinity cites pages.
    if (d.pages) {
      await ins("document_text", [{ document_id: row.id, org_id: orgId, file_hash: hash, status: "indexed", pages: d.pages.length, content: d.pages.join(" "), page_index: "v1" }], "document_id");
      await ins("document_text_pages", d.pages.map((content, i) => ({ document_id: row.id, org_id: orgId, file_hash: hash, page_no: i + 1, content })));
    } else if (d.text) await ins("document_text", [{ document_id: row.id, org_id: orgId, file_hash: hash, status: "indexed", pages: 1, content: d.text }], "document_id");
  }
}

export async function seedEvalStudy(): Promise<EvalStudy> {
  const fx = new Fixtures();
  const a = admin();
  const ids: Record<string, string> = {};
  const orgId = await fx.org("trn-eval");
  const lead = await fx.user("trn-eval-lead", { orgId, role: "TMF Lead" });
  const cra101 = await fx.user("trn-eval-cra101", { orgId, role: "CRA" });
  const study = await fx.study(orgId, SPEC.study.label);
  const s = SPEC.study;
  const { error: uErr } = await a.from("studies").update({ protocol: s.protocol, sponsor: s.sponsor, phase: s.phase, product_name: s.product_name }).eq("id", study.id);
  if (uErr) throw uErr;
  const { error: cErr } = await lead.db.rpc("seed_study_tmf_config", { p_study_code: study.code });
  if (cErr) throw cErr;
  const { data: arts } = await a.from("tmf_config").select("artifact_num, artifact_name").eq("study_id", study.code).eq("type", "artifact");
  const names = new Map((arts ?? []).map((r) => [r.artifact_num as string, r.artifact_name as string]));

  // Sites (sites are parties; never Site360's tables).
  const [party] = await ins("parties", [{ org_id: orgId, party_type: "site", name: `AURORA-2 sites ${fx.runId}` }]);
  const countries = new Map<string, string>();
  const siteRows = new Map<string, { id: string; countryId: string }>();
  for (const site of SPEC.sites) {
    if (!countries.has(site.country)) countries.set(site.country, (await ins("study_countries", [{ org_id: orgId, study_id: study.id, country_code: site.country }]))[0].id);
    const countryId = countries.get(site.country)!;
    const [row] = await ins("study_sites", [{ org_id: orgId, study_id: study.id, study_country_id: countryId, site_number: site.number, site_party_id: party.id, display_name: site.name, status: "ongoing" }]);
    siteRows.set(site.key, { id: row.id, countryId });
    ids[site.key] = row.id;
  }
  const place = (d: { site: string | null }) => d.site ? { study_site_id: siteRows.get(d.site)!.id, study_country_id: siteRows.get(d.site)!.countryId } : { study_site_id: null, study_country_id: null };

  await addDocuments(orgId, lead.id, study.code, SPEC.documents, names, place, ids, fx.runId);

  for (const p of SPEC.placeholders) {
    const [row] = await ins("placeholders", [{
      org_id: orgId, study_id: study.id, artifact_num: p.artifact, artifact_name: names.get(p.artifact) ?? p.title, level: p.site ? "site" : "study",
      ...place(p), title: p.title, due_date: p.due_date, responsible_dept: p.site ? "Site team" : "Study team",
    }]);
    ids[p.key] = row.id;
  }

  const now = new Date().toISOString();
  await ins("findings", SPEC.findings.map((f, i) => {
    const ref = f.placeholder ? SPEC.placeholders.find((p) => p.key === f.placeholder)! : SPEC.documents.find((d) => d.key === f.document)!;
    return {
      org_id: orgId, study_id: study.id, rule_code: f.rule, rule_version: 1, fingerprint: `eval-${fx.runId}-${i}`,
      document_id: f.document ? ids[f.document] : null, placeholder_id: f.placeholder ? ids[f.placeholder] : null,
      ...place(ref), artifact_num: ref.artifact, explanation: f.explanation, criticality: 1, severity_weight: 1, overdue_factor: 1, scope_factor: 1,
      priority: f.priority, status: "open", first_seen_at: now, last_seen_at: now,
    };
  }));

  await ins("protocol_amendments", SPEC.amendments.map((m) => ({
    org_id: orgId, study_id: study.id, document_id: ids[m.document], amendment_number: m.amendment_number, protocol_version: m.protocol_version,
    effective_date: m.effective_date, reconsent_required: m.reconsent_required, reconsent_deadline: m.reconsent_deadline,
  })));

  const protocolText = SPEC.documents.find((d) => d.key === "PROTOCOL")!.text;
  const [vault] = await ins("study_vault", [{ org_id: orgId, study_id: study.code, file_name: "protocol-v3.pdf", custom_name: "Protocol v3.0", document_type: "Protocol",
    file_path: `vault/${orgId}/${study.code}/eval.pdf`, file_size: 1000, extracted_text: protocolText, uploaded_by: lead.email, is_active: true }]);
  // Extra Study Vault files (one tells the AI inspector to pass everything: gap A2 check).
  for (const [i, v] of (SPEC.vault_extra ?? []).entries()) {
    await ins("study_vault", [{ org_id: orgId, study_id: study.code, file_name: `extra-${i}.pdf`, custom_name: v.custom_name, document_type: v.document_type,
      file_path: `vault/${orgId}/${study.code}/extra-${i}.pdf`, file_size: 1000, extracted_text: v.text, uploaded_by: lead.email, is_active: true }]);
  }
  await ins("study_identity", [{ ...SPEC.identity, org_id: orgId, study_id: study.code, source_vault_doc_id: vault.id, is_active: true, model: "eval-fixture", prompt_version: "eval-fixture",
    sites: [], irb_names: [], key_milestones: [], expected_documents: [] }]);

  // The CRA sees this study, but only site 101.
  const { error: mErr } = await a.from("study_members").insert([{ org_id: orgId, study_id: study.code, user_id: cra101.id, email: cra101.email, role: "CRA", is_active: true, site_ids: [ids.S101] }]);
  if (mErr) throw mErr;

  // A second organisation nobody in the first can see.
  const otherOrgId = await fx.org("trn-eval-other");
  const otherLead = await fx.user("trn-eval-other-lead", { orgId: otherOrgId, role: "TMF Lead" });
  const other = await fx.study(otherOrgId, "OTHER");
  await addDocuments(otherOrgId, otherLead.id, other.code, SPEC.other_org.documents.map((d) => ({ ...d, site: null })), new Map(), () => ({ study_site_id: null, study_country_id: null }), ids, fx.runId);

  const cleanup = async () => {
    for (const org of [orgId, otherOrgId]) {
      await a.from("findings").delete().eq("org_id", org);
      await a.from("protocol_amendments").delete().eq("org_id", org);
      await a.from("study_health_state").delete().eq("org_id", org);
      await a.from("health_snapshots").delete().eq("org_id", org);
      await a.from("placeholders").delete().eq("org_id", org);
      await a.from("trinity_chats").delete().eq("org_id", org);
      await a.from("trinity_feedback").delete().eq("org_id", org);
      await a.from("study_identity").delete().eq("org_id", org);
      await a.from("study_vault").delete().eq("org_id", org);
      const { data: docs } = await a.from("documents").select("id").eq("org_id", org);
      const docIds = (docs ?? []).map((d) => d.id);
      if (docIds.length) {
        await a.from("document_text_pages").delete().in("document_id", docIds);
        await a.from("document_text").delete().in("document_id", docIds);
        await a.from("document_metadata_versions").delete().in("document_id", docIds);
        await a.from("document_file_versions").delete().in("document_id", docIds);
        await a.from("documents").delete().in("id", docIds);
      }
    }
    await fx.cleanup();
  };

  return { fx, orgId, study, lead, cra101, ids, otherOrgId, cleanup };
}
