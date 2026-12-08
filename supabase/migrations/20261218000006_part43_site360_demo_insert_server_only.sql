-- Part 43 Step F: the Site360 "Book a demo" form now posts to POST /api/v1/site360/demo-requests (validated, abuse
-- limits, status always Pending, team emailed). Browsers no longer insert into site360_demo_requests.
-- Apply on PROD only AFTER the new form is deployed (the old form inserted directly).

drop policy if exists "anyone can submit a site360 demo request" on site360_demo_requests;
drop policy if exists "public insert" on site360_demo_requests;
