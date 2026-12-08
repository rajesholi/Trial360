# Uptime monitoring and status page (owner set-up, about 10 minutes)

Why external: a monitor running inside TMF360 cannot record TMF360 being down, so the SLA (99.5 % per month,
`docs/enterprise/sla.md`) must be measured from outside. TMF360 already exposes the check the monitor needs:
`GET https://www.trial360os.com/api/status` returns 200 `{"status":"ok","database":"ok"}` when the application and its
database answer, and 503 otherwise (no data, version or error detail).

## Set-up

1. Create an account with an external monitoring service that offers a public status page with uptime history
   (for example Better Stack or UptimeRobot; both have free tiers).
2. Add two monitors, 1-minute interval, from at least two regions:
   - **Application and database:** HTTPS `https://www.trial360os.com/api/status`, expect HTTP 200 and the text
     `"status":"ok"`.
   - **Sign-in page:** HTTPS `https://www.trial360os.com/platform`, expect HTTP 200.
3. Alerts: e-mail and phone push to the incident lead (SOP-005) after 2 failed checks.
4. Create the public status page with both monitors, named "Trial360 OS", showing 90-day history. Optional: a custom
   domain `status.trial360os.com` (a DNS CNAME given by the service).
5. In Vercel (production environment) set `NEXT_PUBLIC_STATUS_PAGE_URL` to the status page address and redeploy.
   The `/trust` page then links to it instead of the raw health check.
6. Tell Claude: the question bank answers DD-092 and the SLA measurement line are updated, and the monthly
   availability figure can be quoted from the status page.

## Monthly record

Save the monitor's monthly uptime report (PDF or screenshot) as a quality record; it is the evidence for SLA credits
and for SOC 2 A1.
