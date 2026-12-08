-- Part 66: Trinity cites the exact page. Plan: docs/part66-plan.md.
--
-- * document_text_pages: the text of each page of a document's current file (PDFs, and scans read by OCR), with a
--   generated tsvector (GIN-indexed). Derived data (re-made from the file at any time), never a record: written only
--   by the server (service role); readable exactly when the document is readable (the documents RLS decides), like
--   document_text (Part 14a). No deletes: a re-index upserts pages 1..n with the new file hash, and every read keeps
--   only pages whose file_hash is the document's current file_hash, so pages of an older file are never shown.
-- * document_text.page_index: null = pages not stored yet (indexed before Part 66); 'v1' = pages stored.
-- * search_document_pages(): ranked page matches (page_no set) plus whole-document matches (page_no null) for files
--   without pages (Word, text). Runs as the caller so row-level security applies. Pages match word forms
--   ('english'); when no page or record holds every word, it falls back to pages and records holding any of them,
--   ranked by ts_rank (more of the words rank higher).

create table if not exists document_text_pages (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references documents(id),
  org_id uuid not null references organizations(id),
  file_hash text,
  page_no integer not null check (page_no >= 1),
  content text not null default '',
  -- 'english': word forms match (reporting / reported / reports), so a question's wording need not be the document's.
  tsv tsvector generated always as (to_tsvector('english', left(content, 200000))) stored,
  created_at timestamptz not null default now(),
  extracted_at timestamptz not null default now(),
  unique (document_id, page_no)
);
create index if not exists document_text_pages_tsv on document_text_pages using gin (tsv);
create index if not exists document_text_pages_org on document_text_pages (org_id);

alter table document_text_pages enable row level security;
revoke insert, update, delete, truncate on document_text_pages from anon, authenticated;
drop policy if exists "readable with the document" on document_text_pages;
create policy "readable with the document" on document_text_pages for select
  using (exists (select 1 from documents d where d.id = document_id));

alter table document_text add column if not exists page_index text;

create or replace function search_document_pages(p_study uuid, p_query text, p_limit integer default 30)
returns table (document_id uuid, page_no integer, rank real, snippet text)
language sql stable security invoker set search_path = public as $$
  with q as (
         select websearch_to_tsquery('english', p_query) as pages_all,
                websearch_to_tsquery('simple', p_query) as text_all,
                -- "any of the words": the AND query with every & turned into | (phrases keep their order operators)
                nullif(replace(websearch_to_tsquery('english', p_query)::text, ' & ', ' | '), '')::tsquery as pages_any,
                nullif(replace(websearch_to_tsquery('simple', p_query)::text, ' & ', ' | '), '')::tsquery as text_any
       ),
       st as (select org_id, study_id from studies where id = p_study),
       docs as (
         select d.id, d.file_hash from documents d
         join st on st.org_id = d.org_id and st.study_id = d.study_id
         where d.deleted_at is null
       ),
       paged as (
         select p.document_id, p.page_no, p.tsv from document_text_pages p
         join docs on docs.id = p.document_id
         where p.file_hash is not distinct from docs.file_hash
       ),
       hits as (
         select 1 as pass, paged.document_id, paged.page_no, ts_rank(paged.tsv, q.pages_all) as rank
         from paged cross join q where paged.tsv @@ q.pages_all
         union all
         select 1, t.document_id, null::integer, ts_rank(t.tsv, q.text_all)
         from document_text t cross join q
         join docs on docs.id = t.document_id
         where t.tsv @@ q.text_all
           and not exists (select 1 from paged where paged.document_id = t.document_id)
       ),
       any_hits as (
         select 2 as pass, paged.document_id, paged.page_no, ts_rank(paged.tsv, q.pages_any) as rank
         from paged cross join q
         where not exists (select 1 from hits) and q.pages_any is not null and paged.tsv @@ q.pages_any
         union all
         select 2, t.document_id, null::integer, ts_rank(t.tsv, q.text_any)
         from document_text t cross join q
         join docs on docs.id = t.document_id
         where not exists (select 1 from hits) and q.text_any is not null and t.tsv @@ q.text_any
           and not exists (select 1 from paged where paged.document_id = t.document_id)
       ),
       top as (
         select * from (select * from hits union all select * from any_hits) h
         order by rank desc
         limit least(greatest(coalesce(p_limit, 30), 1), 100)
       )
  select top.document_id, top.page_no, top.rank,
         case when top.page_no is null
              then ts_headline('simple', left(t.content, 200000), case when top.pass = 1 then q.text_all else q.text_any end,
                               'StartSel=[[, StopSel=]], MaxWords=30, MinWords=12, MaxFragments=2, FragmentDelimiter= … ')
              else ts_headline('english', left(p.content, 200000), case when top.pass = 1 then q.pages_all else q.pages_any end,
                               'StartSel=[[, StopSel=]], MaxWords=30, MinWords=12, MaxFragments=2, FragmentDelimiter= … ')
         end
  from top cross join q
  left join document_text_pages p on p.document_id = top.document_id and p.page_no = top.page_no
  left join document_text t on t.document_id = top.document_id and top.page_no is null
  order by top.rank desc
$$;
revoke execute on function search_document_pages(uuid, text, integer) from public, anon;
grant execute on function search_document_pages(uuid, text, integer) to authenticated;
