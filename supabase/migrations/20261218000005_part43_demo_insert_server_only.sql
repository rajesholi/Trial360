-- Part 43 Step E: the TMF360 "Book a demo" form now posts to POST /api/v1/demo-requests, which validates the input,
-- limits abuse, always saves status Pending and emails the team. Browsers no longer insert into demo_requests.
-- Apply on PROD only AFTER the new form is deployed (the old form inserted directly).

drop policy if exists "public can insert demo requests" on demo_requests;
