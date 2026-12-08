# Legal page drafts (not published)

`privacy.draft.html` and `terms.draft.html` are the website Privacy notice and Terms of use, drafted 2026-10-21.
They live here, not in `public/`, so they are not served until the owner details are filled in.

To publish:
1. Replace every `[OWNER: …]` field (7 in total): legal entity name and address, privacy contact email,
   security contact email, hosting region, demo-request retention period, governing law.
2. Have the text reviewed by counsel.
3. Move them to `public/privacy.html` and `public/terms.html` and update the "Last updated" date.
4. Add Privacy and Terms links back to the footer Company column of `public/trial360.html`,
   and a Privacy link on `/book-demo` (it collects personal data).

## Suggested values (Claude, 2026-11-04; owner confirms)

| Field | Suggestion | Why |
|---|---|---|
| Legal entity name and registered address | From the company facts sheet (`docs/enterprise/company-facts.md` row 1) | Must match the registry extract |
| Privacy contact email | `privacy@trial360os.com` | A role address survives staff changes; set it up as a forwarding alias |
| Security contact email | `security@trial360os.com` | Same; also publish it in `/.well-known/security.txt` |
| Hosting region | "United States (Supabase us-east-1, Vercel iad1)" | Matches production today (`docs/trust/security-architecture.md`); change if an EU deployment is used |
| Demo-request retention | 24 months after last contact | Common for B2B sales leads; long enough for a sales cycle, short enough to justify under GDPR |
| Jurisdiction (governing law) | The state or country where the company is registered | Counsel decides; avoids a foreign forum for a small company |

Counsel review is still required before publishing.
