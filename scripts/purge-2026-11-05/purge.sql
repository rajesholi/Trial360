-- Test-data purge, PROD, 2026-11-05. Owner decision (Rohit, in session): permanently delete every organisation,
-- document, account and user that was test data; keep only the client "Bridge" (Dr. Sushma) and the platform admin
-- login rohit.godiyaa@gmail.com. Full backup taken first: Desktop\trial360-prod-backup-2026-11-05 (189 tables,
-- 7,760 rows, 21 accounts, 58 files). Record: docs/purge-record-2026-11-05.md.
--
-- One transaction. It aborts (nothing changes) if: Bridge or the admin is missing; any Bridge row would be removed;
-- any row would be left pointing at a deleted parent; any account to delete still has data pointing at it.
-- Storage files are removed afterwards through the Storage API (scripts/purge-2026-11-05/purge-storage.mjs).

begin;

-- ---- What to keep (the only lines that differ in a DEV rehearsal) ----
select set_config('purge.keep_org',   '426821b8-d8bd-445a-b54d-f197e0e36db7', true);  -- Bridge
select set_config('purge.keep_users', '43e8523a-eca5-4a04-8ef2-95cb3d6ff432,24508fb3-1282-43a0-9fb5-3d4727ec716b', true); -- admin, Dr. Sushma
select set_config('purge.keep_admin_email', 'rohit.godiyaa@gmail.com', true);
select set_config('purge.keep_demo',  '3207d950-a24e-468e-b41c-49e0107b1d28', true);  -- Dr. Sushma's demo request
select set_config('purge.keep_token', 'cd8fb206-3d45-470f-bcf4-b210ae53045b', true);  -- the link she signed up with

create temp table _purge_log (step text, tbl text, n bigint) on commit drop;
create temp table _bridge_before (tbl text primary key, n bigint) on commit drop;

do $$
declare
  k uuid := current_setting('purge.keep_org')::uuid;
  ku uuid[] := string_to_array(current_setting('purge.keep_users'), ',')::uuid[];
  r record; n bigint;
begin
  if (select count(*) from organizations where id = k) <> 1 then raise exception 'ABORT: keep organisation not found'; end if;
  if (select count(*) from auth.users where id = any(ku)) <> cardinality(ku) then raise exception 'ABORT: a kept account is missing'; end if;
  if not exists (select 1 from auth.users u join admin_users a on lower(a.email) = lower(u.email)
                 where lower(u.email) = lower(current_setting('purge.keep_admin_email')) and u.id = any(ku) and a.is_active) then
    raise exception 'ABORT: the admin login is not among the kept accounts';
  end if;
  -- Snapshot every kept row count (org-scoped tables) to prove afterwards that nothing of Bridge was touched.
  for r in select c.table_name t, string_agg(format('%I = %L', c.column_name, k), ' or ') cond
           from information_schema.columns c join information_schema.tables tb using (table_schema, table_name)
           where c.table_schema = 'public' and tb.table_type = 'BASE TABLE' and c.column_name in ('org_id', 'organization_id') and c.data_type = 'uuid'
           group by 1 loop
    execute format('select count(*) from public.%I where %s', r.t, r.cond) into n;
    insert into _bridge_before values (r.t, n);
  end loop;
  insert into _bridge_before select 'organizations', count(*) from organizations where id = k;
end $$;

-- Triggers (append-only guards, audit triggers, hash chain) and FK checks are off for the deletes below; the sweep
-- and the checks at the end replace the FK checks, and FK checks are back on before any account is deleted.
set local session_replication_role = replica;

do $$
declare
  k uuid := current_setting('purge.keep_org')::uuid;
  ku uuid[] := string_to_array(current_setting('purge.keep_users'), ',')::uuid[];
  r record; n bigint; total bigint; bridge_hit bigint; pass int := 0; has_org text;
begin
  -- 1. Every org-scoped row that is not Bridge's (rows with no organisation are test data too).
  for r in select c.table_name t, string_agg(format('%I = %L', c.column_name, k), ' or ') cond
           from information_schema.columns c join information_schema.tables tb using (table_schema, table_name)
           where c.table_schema = 'public' and tb.table_type = 'BASE TABLE' and c.column_name in ('org_id', 'organization_id') and c.data_type = 'uuid'
           group by 1 loop
    execute format('delete from public.%I where not coalesce(%s, false)', r.t, r.cond);
    get diagnostics n = row_count;
    if n > 0 then insert into _purge_log values ('1 org rows', r.t, n); end if;
  end loop;
  delete from organizations where id <> k;
  get diagnostics n = row_count; insert into _purge_log values ('1 org rows', 'organizations', n);

  -- 2. Rows tied to a person or a sales lead rather than an organisation.
  delete from notification_preferences where user_id is null or not (user_id = any(ku));
  get diagnostics n = row_count; insert into _purge_log values ('2 user rows', 'notification_preferences', n);
  delete from auth_attempts where user_id is null or not (user_id = any(ku));
  get diagnostics n = row_count; insert into _purge_log values ('2 user rows', 'auth_attempts', n);
  delete from user_password_changes where user_id is null or not (user_id = any(ku));
  get diagnostics n = row_count; insert into _purge_log values ('2 user rows', 'user_password_changes', n);
  delete from reauth_proofs where user_id is null or not (user_id = any(ku));
  get diagnostics n = row_count; insert into _purge_log values ('2 user rows', 'reauth_proofs', n);
  delete from signing_sessions where user_id is null or not (user_id = any(ku));
  get diagnostics n = row_count; insert into _purge_log values ('2 user rows', 'signing_sessions', n);
  delete from conversations where study_id is null or study_id not in (select study_id from studies where org_id = k);
  get diagnostics n = row_count; insert into _purge_log values ('2 user rows', 'conversations', n);
  delete from admin_access_log where target_org_id is not null and target_org_id <> k;
  get diagnostics n = row_count; insert into _purge_log values ('2 user rows', 'admin_access_log', n);
  delete from signup_tokens where id <> current_setting('purge.keep_token')::uuid;
  get diagnostics n = row_count; insert into _purge_log values ('2 leads', 'signup_tokens', n);
  delete from demo_requests where id <> current_setting('purge.keep_demo')::uuid;
  get diagnostics n = row_count; insert into _purge_log values ('2 leads', 'demo_requests', n);
  delete from site360_signup_tokens;
  get diagnostics n = row_count; insert into _purge_log values ('2 leads', 'site360_signup_tokens', n);
  delete from site360_demo_requests;
  get diagnostics n = row_count; insert into _purge_log values ('2 leads', 'site360_demo_requests', n);

  -- 3. Sweep: remove rows left pointing at a deleted parent (children of deleted studies, documents, instruments,
  --    conversations…), repeating until none are left. A Bridge row may never be swept.
  loop
    pass := pass + 1; total := 0;
    for r in select c.conrelid::regclass::text child, a.attname col, c.confrelid::regclass::text parent, pa.attname pcol
             from pg_constraint c
             join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
             join pg_attribute pa on pa.attrelid = c.confrelid and pa.attnum = c.confkey[1]
             where c.contype = 'f' and cardinality(c.conkey) = 1
               and (select relnamespace from pg_class where oid = c.conrelid) = 'public'::regnamespace
               and (select relnamespace from pg_class where oid = c.confrelid) = 'public'::regnamespace loop
      select string_agg(format('%I = %L', column_name, k), ' or ') into has_org from information_schema.columns
       where table_schema = 'public' and table_name = r.child and column_name in ('org_id', 'organization_id') and data_type = 'uuid';
      if has_org is not null then
        execute format('select count(*) from %s c where c.%I is not null and not exists (select 1 from %s p where p.%I = c.%I) and coalesce(%s, false)',
                       r.child, r.col, r.parent, r.pcol, r.col, has_org) into bridge_hit;
        if bridge_hit > 0 then raise exception 'ABORT: % Bridge row(s) in % would lose their % parent', bridge_hit, r.child, r.parent; end if;
      end if;
      execute format('delete from %s c where c.%I is not null and not exists (select 1 from %s p where p.%I = c.%I)', r.child, r.col, r.parent, r.pcol, r.col);
      get diagnostics n = row_count;
      if n > 0 then insert into _purge_log values ('3 sweep pass ' || pass, r.child, n); total := total + n; end if;
    end loop;
    exit when total = 0;
    if pass > 20 then raise exception 'ABORT: sweep did not settle'; end if;
  end loop;
end $$;

-- FK checks back on: deleting an account now fails (and the whole purge rolls back) if any row still points at it.
set local session_replication_role = origin;

do $$
declare
  k uuid := current_setting('purge.keep_org')::uuid;
  ku uuid[] := string_to_array(current_setting('purge.keep_users'), ',')::uuid[];
  r record; n bigint; b bigint;
begin
  -- 4. Accounts (auth deletes their identities, sessions and factors).
  delete from auth.users where not (id = any(ku));
  get diagnostics n = row_count; insert into _purge_log values ('4 accounts', 'auth.users', n);

  -- 5. Checks. Bridge unchanged, table by table.
  for r in select * from _bridge_before loop
    if r.tbl = 'organizations' then select count(*) into b from organizations where id = k;
    else
      execute format('select count(*) from public.%I where %s', r.tbl,
        (select string_agg(format('%I = %L', column_name, k), ' or ') from information_schema.columns
          where table_schema = 'public' and table_name = r.tbl and column_name in ('org_id', 'organization_id') and data_type = 'uuid')) into b;
    end if;
    if b <> r.n then raise exception 'ABORT: Bridge rows in % changed from % to %', r.tbl, r.n, b; end if;
  end loop;
  -- Nothing left anywhere pointing at a missing parent.
  for r in select c.conrelid::regclass::text child, a.attname col, c.confrelid::regclass::text parent, pa.attname pcol
           from pg_constraint c
           join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
           join pg_attribute pa on pa.attrelid = c.confrelid and pa.attnum = c.confkey[1]
           where c.contype = 'f' and cardinality(c.conkey) = 1
             and (select relnamespace from pg_class where oid = c.conrelid) = 'public'::regnamespace loop
    execute format('select count(*) from %s c where c.%I is not null and not exists (select 1 from %s p where p.%I = c.%I)', r.child, r.col, r.parent, r.pcol, r.col) into n;
    if n > 0 then raise exception 'ABORT: % orphan row(s) in %.% -> %', n, r.child, r.col, r.parent; end if;
  end loop;
  if (select count(*) from organizations) <> 1 then raise exception 'ABORT: organisations left: %', (select count(*) from organizations); end if;
  if (select count(*) from auth.users) <> cardinality(ku) then raise exception 'ABORT: accounts left: %', (select count(*) from auth.users); end if;
end $$;

select string_agg(step || ' | ' || tbl || ' | ' || n, E'\n' order by step, tbl) as purged,
       (select sum(n) from _purge_log where tbl <> 'auth.users') as rows_deleted,
       (select n from _purge_log where tbl = 'auth.users') as accounts_deleted
from _purge_log;

commit;
