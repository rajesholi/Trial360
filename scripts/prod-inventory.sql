-- PROD inventory: what actually exists right now (read-only). Run at session start, and before saying whether an
-- organisation, site, study or user exists:  npx supabase db query --linked -f scripts/prod-inventory.sql
-- Product: organizations.type 'Site' = Site360; every other type = TMF360. Counts only, no personal details.
select
  o.name                                                     as organisation,
  case when o.type = 'Site' then 'Site360' else 'TMF360' end as product,
  o.type,
  o.created_at::date                                         as created,
  (select count(*) from user_roles ur where ur.org_id = o.id and ur.is_active)          as active_users,
  (select string_agg(s.site_name, ', ' order by s.site_name) from sites s where s.org_id = o.id) as sites,
  (select string_agg(st.study_id, ', ' order by st.study_id) from studies st where st.org_id = o.id) as studies
from organizations o
order by o.created_at;
