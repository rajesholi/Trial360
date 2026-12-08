# Security awareness training (SOP-008 §3.2, SOC 2 CC1.5 / CC2.2)

For everyone at Trial360 with access to production, the source code or client information, including contractors.
Taken on joining (before access is granted) and **yearly**. About 45 minutes. Pass mark: 8 of 10.
Version 1.0, 2026-11-04. Approved by: QA reviewer (open).

## 1. What we protect and why
- TMF360 holds clinical-trial records for clients: GxP records whose integrity regulators inspect (21 CFR Part 11,
  EU GMP Annex 11). A wrong change or a leak can harm a trial, a patient or a client's inspection.
- What matters most: client documents and metadata; the audit trail and signatures; user accounts; the keys that
  unlock production (Supabase service key, Vercel, GitHub, Resend, Anthropic, API keys).

## 2. Secrets
- Secrets live only in the hosting providers' environment settings, never in code, chat, tickets, screenshots,
  e-mail or AI prompts. `.env` files stay on your machine and are never committed.
- If a secret might have been exposed (pasted somewhere, committed, laptop lost): report it at once (section 6); it
  will be rotated. Reporting fast is never a problem; hiding it is.

## 3. Phishing and social engineering
- Check the sender's real address and the link target before clicking. Providers never ask for passwords or codes
  by e-mail.
- Nobody, including a "client" or "the founder", gets credentials, data exports or access changes by e-mail or
  chat request alone. Access goes through User management with a reason; exports go through the product.
- Unexpected attachments, invoices or "shared documents": verify through another channel first.

## 4. Accounts and devices
- Two-factor sign-in on every work account (GitHub, Vercel, Supabase, Google, password manager).
- A password manager; unique passwords; never reuse.
- Laptop: full-disk encryption on, screen lock within 5 minutes, automatic updates on, no shared accounts.
- Lost or stolen device: report within 1 hour.

## 5. Handling client data
- Use client data only for the client's service. Never copy it to personal storage, test environments or AI tools.
- The DEV environment holds structure and test data only; never load real client data into it.
- Due-diligence questionnaires and client files stay in the git-ignored `clients/` folder and are never committed.
- Records are never deleted to fix a problem (soft delete only); corrections go through the product's workflows.

## 6. Reporting an incident
- Anything suspicious (a strange sign-in alert, a possible leak, a user seeing another study's data, a broken audit
  chain): tell the incident lead **immediately** (SOP-005). Note the time and what you saw; do not try to clean it up.

## 7. AI coding assistants
- An AI assistant may draft code, but the person who commits is accountable for it (SOP-003).
- Never paste secrets or client data into an AI prompt. Destructive commands against production are blocked by the
  repository's guard hook; never disable it.

---

## Quiz

1. Where may the Supabase service-role key be stored? **(a)** a `.env` file committed so the team has it **(b)** the
   hosting provider's environment settings **(c)** a pinned chat message
2. You pasted an API key into a public issue and deleted it a minute later. What do you do? **(a)** report it so the key
   is rotated **(b)** nothing, it was only a minute **(c)** edit the issue history
3. A client e-mails asking you to export all of their study's documents to a new address urgently. **(a)** export
   and send them **(b)** forward the e-mail to the founder's personal address **(c)** ask them to use the export
   in the product, or confirm through a known contact first
4. Which may hold real client documents? **(a)** DEV **(b)** production **(c)** both
5. Two-factor sign-in is required on: **(a)** every work account **(b)** production accounts only **(c)** none
6. A filed document has the wrong date. You: **(a)** delete it and upload it again **(b)** change it in the database **(c)** correct it
   through the product's workflow with a reason
7. Your laptop is stolen. Report within: **(a)** 1 hour **(b)** 1 week **(c)** only if client data was on it
8. You may paste client document text into a public AI chatbot to summarise it. **(a)** true **(b)** false
9. A user reports seeing another study's records. This is: **(a)** a possible Critical incident to
   report at once **(b)** a support question **(c)** expected for administrators
10. Who is accountable for code an AI assistant drafted? **(a)** the AI vendor **(b)** nobody **(c)** the person
    who commits it

Answers: 1 b · 2 a · 3 c · 4 b · 5 a · 6 c · 7 a · 8 b · 9 a · 10 c

## Training record

| Name | Role | Version | Date taken | Score | Pass | Trainer / checker | Signature |
|---|---|---|---|---|---|---|---|
| | | 1.0 | | /10 | | | |

File completed records as quality records (SOP-001) and in the annual training matrix (SOP-008).
