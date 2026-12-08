-- Part 30 — certify a scanned batch with one password entry (CCP-07). Plan: docs/part30-plan.md (D121).
-- The batch proof (from the password re-check in the API) is used once; each document is then certified through
-- certify_document with a single-use proof derived from it, so every document gets its own signature, record and audit.
-- All or nothing: any failure rolls the whole batch back.

create or replace function certify_documents(p_documents uuid[], p_method text, p_source_description text, p_source_location text,
  p_checks jsonb, p_reauth uuid) returns integer
language plpgsql security definer set search_path = public as $$
declare
  v_doc uuid;
  v_child uuid;
  v_n integer := 0;
  v_org uuid;
  v_title text;
begin
  if p_documents is null or cardinality(p_documents) = 0 then raise exception 'Select the documents to certify'; end if;
  if cardinality(p_documents) > 200 then raise exception 'Certify at most 200 documents at a time'; end if;
  if (select count(distinct x) from unnest(p_documents) x) <> cardinality(p_documents) then raise exception 'A document is selected twice'; end if;
  if p_method not in ('paper_scan', 'electronic_conversion') then
    raise exception 'A batch is a paper scan or an electronic conversion; certify electronic duplicates one at a time';
  end if;

  update reauth_proofs set used_at = now()
    where id = p_reauth and user_id = auth.uid() and purpose = 'certified_copy' and used_at is null and expires_at > now();
  if not found then raise exception 'Re-enter your password to sign the certification' using errcode = '42501'; end if;

  foreach v_doc in array p_documents loop
    insert into reauth_proofs (user_id, purpose) values (auth.uid(), 'certified_copy') returning id into v_child;
    begin
      perform certify_document(v_doc, p_method, p_source_description, p_source_location, null, p_checks, v_child);
    exception when others then
      select coalesce(nullif(trim(custom_file_name), ''), artifact_name, 'a document') into v_title from documents where id = v_doc;
      raise exception 'Nothing was certified: % (%)', sqlerrm, coalesce(v_title, 'a document you cannot see') using errcode = sqlstate;
    end;
    v_n := v_n + 1;
  end loop;

  select org_id into v_org from documents where id = p_documents[1];
  insert into audit_trail (user_id, org_id, action, field_changed, new_value, signature_reason)
  values (auth.uid(), v_org, 'Certified a batch of copies (electronic signature)', 'certified_copy',
          v_n || ' documents', replace(p_method, '_', ' ') || ': ' || trim(p_source_description));
  return v_n;
end;
$$;
revoke all on function certify_documents(uuid[], text, text, text, jsonb, uuid) from public, anon;
grant execute on function certify_documents(uuid[], text, text, text, jsonb, uuid) to authenticated;
