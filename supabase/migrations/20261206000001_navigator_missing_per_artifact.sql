-- Navigator: a Core artifact with nothing filed counts as Missing on its own, per study.
--
-- Before: one non-cancelled placeholder anywhere in a study switched the whole "not yet filed" branch off, so a study
-- with a single placeholder lost every other gap (T003: 8 counted records instead of ~200; completeness 50%).
-- Now the check is per artifact within the study: an enabled Core artifact with no live document and no placeholder of
-- its own is Missing. Recommended artifacts are not counted as gaps. Feeds PLC-06 completeness in TMF Health and the
-- Dashboard. Only the last WHERE changes; columns are unchanged.

create or replace view navigator_items with (security_invoker = true) as
 SELECT d.id AS row_id,
    'document'::text AS kind,
    d.id AS document_id,
    d.org_id,
    d.study_id AS study_code,
        CASE
            WHEN (d.status = ANY (ARRAY['Approved'::text, 'Archived'::text])) THEN 'Final'::text
            WHEN (d.file_path IS NULL) THEN 'Incomplete'::text
            ELSE 'Under Revision'::text
        END AS nav_status,
        CASE
            WHEN ((d.status = 'Draft'::text) AND (COALESCE(d.rejection_reason, ''::text) <> ''::text)) THEN 'Returned for rework'::text
            WHEN ((d.file_path IS NULL) AND (d.status <> ALL (ARRAY['Approved'::text, 'Archived'::text]))) THEN 'No file attached'::text
            ELSE COALESCE(d.status, 'Draft'::text)
        END AS current_activity,
    d.artifact_name AS document_type,
    d.artifact_num,
    NULLIF(split_part(d.artifact_num, '.'::text, 1), ''::text) AS zone_num,
        CASE
            WHEN (d.artifact_num ~~ '%.%.%'::text) THEN ((split_part(d.artifact_num, '.'::text, 1) || '.'::text) || split_part(d.artifact_num, '.'::text, 2))
            ELSE NULL::text
        END AS section_num,
    COALESCE(d.document_number, upper("left"((d.id)::text, 8))) AS doc_ref,
    COALESCE(NULLIF(TRIM(BOTH FROM d.custom_file_name), ''::text), d.file_name, d.artifact_name) AS title,
    d.study_country_id,
    sc.country_code,
    d.study_site_id,
    ss.site_number,
    ss.display_name AS site_name,
    NULLIF(d.owner, ''::text) AS owner,
    COALESCE(d.updated_at, (d.created_at AT TIME ZONE 'UTC'::text)) AS last_modified,
        CASE
            WHEN (d.study_site_id IS NOT NULL) THEN 'Site'::text
            WHEN (d.study_country_id IS NOT NULL) THEN 'Country'::text
            ELSE 'Study'::text
        END AS tmf_level,
    d.file_type,
    NULLIF(d.version, ''::text) AS revision,
    (d.file_path IS NOT NULL) AS has_file,
    ((d.status = 'Archived'::text) OR (d.archived_at IS NOT NULL)) AS is_historical,
    NULL::uuid AS placeholder_id,
    NULL::date AS due_date,
    (SELECT count(*)::integer FROM document_links l WHERE l.removed_at IS NULL AND (l.from_document_id = d.id OR l.to_document_id = d.id)) AS link_count
   FROM ((documents d
     LEFT JOIN study_countries sc ON ((sc.id = d.study_country_id)))
     LEFT JOIN study_sites ss ON ((ss.id = d.study_site_id)))
  WHERE (d.deleted_at IS NULL)
UNION ALL
 SELECT p.id AS row_id,
    'placeholder'::text AS kind,
    NULL::uuid AS document_id,
    p.org_id,
    s.study_id AS study_code,
        CASE
            WHEN (p.due_date < CURRENT_DATE) THEN 'Missing'::text
            ELSE 'Expected'::text
        END AS nav_status,
        CASE
            WHEN (p.due_date < CURRENT_DATE) THEN 'Overdue'::text
            ELSE 'Expected'::text
        END AS current_activity,
    p.artifact_name AS document_type,
    p.artifact_num,
    NULLIF(split_part(p.artifact_num, '.'::text, 1), ''::text) AS zone_num,
        CASE
            WHEN (p.artifact_num ~~ '%.%.%'::text) THEN ((split_part(p.artifact_num, '.'::text, 1) || '.'::text) || split_part(p.artifact_num, '.'::text, 2))
            ELSE NULL::text
        END AS section_num,
    NULL::text AS doc_ref,
    COALESCE(NULLIF(TRIM(BOTH FROM p.title), ''::text), p.artifact_name) AS title,
    p.study_country_id,
    sc.country_code,
    p.study_site_id,
    ss.site_number,
    ss.display_name AS site_name,
    COALESCE(NULLIF(TRIM(BOTH FROM p.responsible_org), ''::text), NULLIF(TRIM(BOTH FROM p.responsible_dept), ''::text)) AS owner,
    COALESCE(p.updated_at, p.created_at) AS last_modified,
    initcap(p.level) AS tmf_level,
    NULL::text AS file_type,
    NULL::text AS revision,
    false AS has_file,
    false AS is_historical,
    p.id AS placeholder_id,
    p.due_date,
    0 AS link_count
   FROM (((placeholders p
     JOIN studies s ON ((s.id = p.study_id)))
     LEFT JOIN study_countries sc ON ((sc.id = p.study_country_id)))
     LEFT JOIN study_sites ss ON ((ss.id = p.study_site_id)))
  WHERE (p.status = 'open'::text)
UNION ALL
 SELECT c.id AS row_id,
    'missing'::text AS kind,
    NULL::uuid AS document_id,
    c.org_id,
    c.study_id AS study_code,
    'Missing'::text AS nav_status,
    'Not yet filed'::text AS current_activity,
    c.artifact_name AS document_type,
    c.artifact_num,
    NULLIF(split_part(c.artifact_num, '.'::text, 1), ''::text) AS zone_num,
        CASE
            WHEN (c.artifact_num ~~ '%.%.%'::text) THEN ((split_part(c.artifact_num, '.'::text, 1) || '.'::text) || split_part(c.artifact_num, '.'::text, 2))
            ELSE NULL::text
        END AS section_num,
    NULL::text AS doc_ref,
    c.artifact_name AS title,
    NULL::uuid AS study_country_id,
    NULL::text AS country_code,
    NULL::uuid AS study_site_id,
    NULL::text AS site_number,
    NULL::text AS site_name,
    NULL::text AS owner,
    NULL::timestamp with time zone AS last_modified,
    'Study'::text AS tmf_level,
    NULL::text AS file_type,
    NULL::text AS revision,
    false AS has_file,
    false AS is_historical,
    NULL::uuid AS placeholder_id,
    NULL::date AS due_date,
    0 AS link_count
   FROM tmf_config c
  WHERE ((c.type = 'artifact'::text) AND c.is_enabled AND (c.classification = 'Core'::text) AND (c.artifact_num IS NOT NULL) AND (NOT (EXISTS ( SELECT 1
           FROM documents d
          WHERE ((d.org_id = c.org_id) AND (d.study_id = c.study_id) AND (d.artifact_num = c.artifact_num) AND (d.deleted_at IS NULL) AND (d.archived_at IS NULL) AND (d.status IS DISTINCT FROM 'Archived'::text))))) AND (NOT (EXISTS ( SELECT 1
           FROM (placeholders p
             JOIN studies s ON ((s.id = p.study_id)))
          WHERE ((s.org_id = c.org_id) AND (s.study_id = c.study_id) AND (p.artifact_num = c.artifact_num) AND (p.status <> 'cancelled'::text))))));
