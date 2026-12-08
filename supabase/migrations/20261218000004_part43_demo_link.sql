-- Part 43 Step C: connect a TMF360 sign-up link to the demo request it was made from ("Convert to Client"),
-- so the client page can show demo → link → account → organisation. Older links have no demo_request_id; the
-- client page then matches the demo by email and says so. demo_requests.status gains the value 'Converted'
-- (no constraint exists on that column; the API validates the values).

alter table signup_tokens add column if not exists demo_request_id uuid references demo_requests(id);
create index if not exists signup_tokens_demo_request_idx on signup_tokens (demo_request_id);

comment on column signup_tokens.demo_request_id is 'Part 43: the demo request this link was generated from (Convert to Client), if any.';
