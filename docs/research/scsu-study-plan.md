# Study plan: AI-assisted versus manual filing in an electronic Trial Master File

| | |
|---|---|
| Status | **Draft v0.2, 2026-10-22.** Planning only. Not yet reviewed by the faculty advisor or a statistician. v0.2: student PI with faculty advisor (D1 decided). |
| Institution / IRB | St. Cloud State University (SCSU) Institutional Review Board, submitted through the SCSU IRB Portal |
| Principal Investigator | Rohit Godiya, graduate student, M.S. Applied Clinical Research, SCSU; CRA; founder of Trial360 OS (financial interest, see §12) |
| Faculty advisor | **To be named:** SCSU Applied Clinical Research faculty. Keeps IRB training up to date and takes full responsibility for the student PI's compliance with IRB policy (SCSU IRB handbook). |
| Expected review level | Exempt, category 3 (benign behavioral intervention with adults plus data entry), 45 CFR 46.104(d)(3). **The IRB decides this, not the researchers.** |
| Software under study | TMF360 (Trial360 OS), document classification feature, model and prompt pinned (§6.4) |

---

## 1. Summary in plain language

Clinical research professionals file documents into an electronic Trial Master File (eTMF). Each document must
go to the correct place (artifact) in the DIA TMF Reference Model. TMF360 can suggest the artifact using AI. A
person always makes the final choice.

This study asks two questions:
1. With AI suggestions, do people file **as accurately** as without them?
2. With AI suggestions, do people file **faster**?

Each participant files two small sets of mock (fictitious) documents: one set with AI suggestions, one without.
The order is random. We also look at what people do when the AI is wrong, whether they catch planted errors in
documents, and how easy and tiring the system is to use.

## 2. Roles and responsibilities

| Role | Who | Responsibilities |
|---|---|---|
| Principal Investigator (PI) | Rohit Godiya (student) | Writes and submits the protocol; prepares study materials and the study workspace; reports to the IRB. Sees coded data only (§9). |
| Faculty advisor | SCSU Applied Clinical Research faculty, **to be named** | Responsible for compliance. **Because the PI has a financial interest, the advisor (not the PI):** confirms eligibility, runs consent, issues study logins, holds the key linking names to codes, and sends compensation. |
| Independent statistician | **To be named** (SCSU statistics faculty, or external) | Confirms the sample size; generates the randomisation list; runs the pre-registered analysis |
| Gold-standard reviewers | 2 TMF experts not affiliated with Trial360, plus a third to settle disagreements | Set the correct answer for every mock document |

All research personnel complete CITI human subjects training **before** the protocol is submitted (SCSU
requirement). Non-SCSU personnel (reviewers, an external statistician) give their affiliation and training records
with the submission.

**D1 (decided 2026-10-22):** the student is the PI, with a faculty advisor. **To confirm with the advisor:**
whether the study can also count as the master's capstone or thesis, and whether the department has its own
review step before the IRB.

## 3. Background and rationale

- eTMF filing is manual, repetitive and error-prone. Misfiled documents are a common inspection finding.
- AI classification tools are being added to eTMF systems, but there is little controlled, published evidence on
  whether they help people, or whether people over-trust them (automation bias).
- **Preliminary work (not human subjects research):** before this study, the AI is tested on its own against
  about 190 labelled documents under a separate protocol (TMF360 `docs/validation/ai-accuracy-protocol.md`). Its
  results are used to choose the documents for this study (§6.3) and are reported alongside it.

## 4. Objectives and hypotheses

**Primary**
1. Filing accuracy with AI is **not worse** than without AI, using a margin of 5 percentage points (non-inferiority).
2. Time per document with AI is **shorter** than without AI (superiority).

Testing order: hypothesis 1 is tested first. Hypothesis 2 is tested only if hypothesis 1 passes. This keeps the
overall error rate at 5 %.

**Secondary**
1. **Automation bias:** accuracy on documents where the AI's first suggestion is wrong, with AI versus without AI.
2. **Defect detection:** the share of planted defects (missing signature, wrong version, invalid date) that
   participants flag, with AI versus without AI.
3. **How suggestions are used:** first suggestion taken, second or third taken, overridden, or ignored.
4. **Usability:** System Usability Scale (SUS).
5. **Workload:** NASA Task Load Index (raw NASA-TLX).
6. **Trust:** a short trust-in-automation questionnaire.
7. **Confidence display:** how accurate the shown suggestions were at each displayed confidence band (descriptive).

## 5. Study design

- **Type:** randomised, counterbalanced, two-period crossover (within-subject).
- **Sequences:** 4. Each participant is randomly assigned one, with equal numbers in each:

  | Sequence | Session 1 | Session 2 |
  |---|---|---|
  | 1 | Set A, with AI | Set B, without AI |
  | 2 | Set A, without AI | Set B, with AI |
  | 3 | Set B, with AI | Set A, without AI |
  | 4 | Set B, without AI | Set A, with AI |

- **Two sessions, 7–14 days apart, about 60 minutes each.** This avoids fatigue and limits learning between
  conditions.
- **Remote, in a web browser.** No member of the research team watches or interacts during the task, so
  participants are not influenced. A researcher can be reached by email for technical problems.
- **Randomisation:** the statistician generates the allocation list in blocks of 4 before recruitment starts. The
  faculty advisor holds it and assigns each participant's sequence.

## 6. Materials

### 6.1 Documents
- **All documents are mock documents with fictitious data.** No real participant data and no personal data.
  Sources: public documents (for example, protocols and consent forms posted on ClinicalTrials.gov, public FDA
  forms), public templates completed with fictitious data, and rule-based synthetic documents.
- **Pool:** 60 documents.
  - Set A: 25
  - Set B: 25
  - Practice set: 10, used only for training
- **Matching:** Sets A and B are matched on artifact type, TMF zone, length and difficulty. The reviewers rate
  difficulty before the study.

### 6.2 Gold standard
- Two independent TMF experts label each document with the correct artifact (DIA TMF Reference Model v3.3.1)
  and list any defects. They work separately.
- Agreement is reported as Cohen's kappa. A third expert settles any disagreement.
- Labels are fixed and recorded (with a SHA-256 hash of each file) **before** any participant takes part.

### 6.3 Planted defects and AI errors
- **Defects:** about 5 documents per set (20 %) contain one defect: missing signature, version mismatch, or an
  invalid or missing date.
- **AI errors:** about 4 documents per set (15 %) are ones where the AI's first suggestion is wrong, as found in
  the preliminary test. They are chosen before the study and recorded in the pre-registration.
- **This is not deception.** The consent form tells participants that suggestions can be wrong and that they
  must check every one. It does not say which documents.

### 6.4 The AI condition
- **Classification only:** the top 3 suggested artifacts, each with a confidence value, a short reason and a
  quote from the page. TMF360's other AI features (metadata extraction, pre-QC checks) are **off** in both
  conditions.
- **Suggestions are generated once before the study and frozen.** Every participant sees exactly the same
  suggestion for the same document. This removes the AI's run-to-run variation and lets us plan the AI-error
  documents. The model, model version and prompt version (`classify-v3`) are recorded.
- **The without-AI condition** is the same screen with the suggestion panel hidden.

### 6.5 The study workspace
- A separate TMF360 training workspace, created for each participant, pre-loaded with their document set and
  marked as a training study. It contains no customer data.
- Participants sign in with a study login issued by the faculty advisor (for example, `P07`). Their real name
  and email are not stored in TMF360.
- **The task for each document:** open it, choose the artifact, flag any defect (or confirm there is none), and
  submit.
- **Time** is recorded by the server, from opening the document to submitting it.

## 7. Participants

### 7.1 Eligibility
**Inclusion:**
- age 18 or older
- at least 1 year of work experience filing or reviewing TMF or ISF documents (CRA, CTA, TMF specialist,
  study start-up, clinical research coordinator, or a similar role)
- able to read English and use a web browser

**Exclusion:**
- current or past users of TMF360
- employees, contractors, investors or family members of Trial360 OS or its founder
- anyone who helped prepare or label the study documents
- students currently taught or supervised by the faculty advisor, to avoid any pressure to take part
- the PI's current classmates in the same course section. Other SCSU Applied Clinical Research students and alumni
  may take part if they meet the inclusion criteria, but the PI does not invite them personally (§7.3).

### 7.2 Sample size
- **Target: 28 participants who complete both sessions** (7 per sequence). We plan to recruit 32, to allow for
  about 12 % dropping out.
- **Time:** to detect a 25 % reduction (within-person effect size 0.6), with 80 % power and two-sided α 0.05,
  we need about 24 people.
- **Accuracy:** to show non-inferiority within 5 percentage points (standard deviation of the within-person
  difference about 8 points, one-sided α 0.025, 80 % power), we need about 20 people.
- **The statistician confirms these numbers before submission.**

### 7.3 Recruitment
- **Channels:** LinkedIn posts, ACRP and DIA community groups, the SCSU Applied Clinical Research alumni network,
  and invitations passed on by participants (snowball).
- **All recruitment text is approved by the IRB first.** If SCSU students are invited by university email, the
  SCSU email policy applies (IRB approval is required before sending).
- **Recruitment is general, not personal.** The PI posts the approved texts, but does not personally ask
  colleagues, classmates, customers or business contacts to join.
- Interested people complete a short screening form that goes to the faculty advisor. The advisor confirms
  eligibility and sends the consent form.

### 7.4 Compensation
- **$100 electronic gift card in total:** $40 after session 1 and $60 after session 2. People who withdraw keep
  what they have earned.
- Trial360 OS funds the compensation, and the consent form says so.

## 8. Procedures

| Step | What happens | Time |
|---|---|---|
| 1 | Screening form and eligibility check | 5 min |
| 2 | Consent: online form, participant agrees before any study activity | 10 min |
| 3 | Background questionnaire: role, years of experience, eTMF systems used (no names) | 5 min |
| 4 | **Session 1:** video tutorial and 10 practice documents (with AI shown for the practice set, so both conditions are explained) | 15 min |
| 5 | Session 1 task: 25 documents in the assigned condition | ~30–40 min |
| 6 | SUS, NASA-TLX and trust questionnaire | 10 min |
| 7 | 7–14 days later, **session 2:** 2-minute refresher, 25 documents in the other condition, same questionnaires | ~45–55 min |
| 8 | Final questions (preference, comments) and debrief: what the study tested, and which documents had planted defects and AI errors | 5 min |

Participants can stop at any time. A session not finished within 24 hours of starting is counted as incomplete.

## 9. Data

### 9.1 What is collected
- **Contact data,** for consent and payment only: name, email. **Held only by the faculty advisor, kept
  separately from study data.**
- **Study data, by participant code only:**
  - the answer chosen and defect flags for each document
  - time per document
  - AI suggestion use
  - questionnaire answers
  - role and years of experience

### 9.2 Protection
- The key linking codes to names is held only by the faculty advisor, in SCSU-approved storage.
- The PI and Trial360 OS see coded data only.
- Results are reported in groups only. No individual's results are shared with anyone, including their employer.
- TMF360 data is hosted on Trial360 OS's cloud database, with access restricted to the study team.
- **Open decision D2:** data location (SCSU OneDrive or another SCSU-approved store) to be confirmed with the
  faculty advisor.

### 9.3 Retention and sharing
- Study records are kept for **3 years after the study ends**, then the contact data and key are destroyed.
- The coded data set, the documents and the analysis code are shared publicly after publication. Nothing in
  them can identify a participant.
- The consent form states that coded data may be used in future research without further consent.

## 10. Risks and benefits

**Risks: minimal.**
- Boredom or tiredness: limited by two short sessions and optional breaks.
- Loss of confidentiality about job performance: limited by codes, separate storage of identities and group-only
  reporting.
- There is no physical, legal or financial risk. The documents are fictitious.

**Benefits:**
- No direct benefit to participants beyond the compensation.
- For the field: evidence on whether AI filing help is safe and useful, including how often people follow wrong
  suggestions.

## 11. Analysis plan

The analysis plan is registered on the Open Science Framework (OSF) **before the first participant enrols**.

**Primary**
- **Accuracy:** a mixed-effects logistic regression. Fixed effects are condition, period and set; random effects
  are participant and document. Non-inferiority passes if the lower bound of the 95 % confidence interval for
  the difference (with AI minus without AI) is above −5 percentage points.
- **Time:** a linear mixed model on log time per document, with the same terms. The result is reported as a
  percentage change with a 95 % confidence interval.

**Checks**
- carryover (sequence × condition) and period effects
- **Populations:** everyone who completed at least one session, and, separately, everyone who completed both

**Secondary**
- **Automation bias:** accuracy on AI-error documents, with AI versus without AI. Because sets cross over, the
  same document is filed without AI by other participants.
- **Defect detection rate:** the same mixed model as accuracy.
- **SUS and NASA-TLX:** paired comparison between conditions.
- **Suggestion use and the confidence bands:** descriptive.

**Commitments**
- **Results are published whatever they show,** including if AI performs worse.
- The independent statistician runs the analysis.
- Any change from the registered plan is reported as a deviation.

## 12. Conflict of interest management
- The PI founded and owns Trial360 OS, the company that makes TMF360. This is disclosed:
  - to the IRB
  - in the consent form
  - in every presentation and publication
- **Why this matters more with a student PI:** the person running the study gains if the result is good. The
  controls below take every step where bias could enter (who takes part, the correct answers, scoring, analysis)
  out of the PI's hands.
- **Controls:**
  - the faculty advisor, not the PI, handles eligibility, consent, randomisation and identities
  - the gold standard is set by independent experts before any data is collected
  - scoring is automatic against the fixed gold standard
  - the plan is pre-registered
  - an independent statistician does the analysis
  - publication is committed whatever the result
  - the data and code are shared
- The PI does not recruit people they manage or have a business relationship with, and does not contact
  participants about TMF360 sales during or after the study. The PI never learns who took part.
- **To ask the IRB and the advisor:** whether SCSU has a separate conflict of interest disclosure form for
  students.

## 13. Documents to prepare for the IRB Portal

| # | Document | Owner |
|---|---|---|
| 1 | IRB Protocol Form (in the portal; this plan is the source) | PI, reviewed by the faculty advisor |
| 2 | Informed consent form (online), using the SCSU template if one is provided | PI |
| 3 | Recruitment texts: LinkedIn post, email, community post | PI |
| 4 | Screening questionnaire | PI |
| 5 | Background questionnaire | PI |
| 6 | SUS, NASA-TLX, trust questionnaire | PI |
| 7 | Debrief text | PI |
| 8 | Screenshots of the task screens (with and without AI) | PI |
| 9 | Conflict of interest disclosure and management plan | PI, signed off by the faculty advisor |
| 10 | Letter of support from Trial360 OS (use of software, funding of compensation) | PI, as company owner |
| 11 | CITI certificates for all research personnel, including the faculty advisor | Everyone |

## 14. Timeline

| When | Milestone |
|---|---|
| Oct – Nov 2026 | Agree a faculty advisor; confirm the statistician and reviewers; CITI training; run the preliminary AI test |
| Nov 2026 | Build the document pool; independent gold standard; finalise this plan with the faculty advisor |
| Late Nov – Dec 2026 | Submit to the SCSU IRB Portal. Board meetings are Nov 9 and Dec 7, 2026, and Jan 11, 2027; exempt reviews are done by the IRB Chair and may not wait for a meeting. |
| Dec 2026 – Jan 2027 | Prepare the study workspace; pilot with 2–3 people who are not participants; register on OSF |
| Feb – Mar 2027 | Recruitment and data collection |
| Apr 2027 | Analysis by the statistician |
| May – Jun 2027 | Manuscript, for example to *Therapeutic Innovation & Regulatory Science* (DIA) |

## 15. Budget (estimate)

| Item | Cost |
|---|---|
| Participant compensation: 32 × $100 | $3,200 |
| Gold-standard reviewers (if paid): 3 × ~$300 | ~$900 |
| AI usage to generate frozen suggestions and the preliminary test | under $100 |
| IRB fee | Usually none for SCSU-affiliated studies; to confirm |
| Open-access publication fee (optional) | $0 – 2,500 |
| **Total** | **about $4,200 – 6,700** |

## 16. Open decisions

| # | Decision | Recommendation |
|---|---|---|
| D1 | Who is the SCSU PI? | **Decided:** the student (Rohit Godiya), with an Applied Clinical Research faculty advisor |
| D2 | Where is identifiable data stored? | SCSU OneDrive under the faculty advisor |
| D3 | Pre-QC (AI defect checks) in the AI condition? | No. Test classification only, so the result is clean. |
| D4 | Statistician | An SCSU statistics faculty member, as a co-author |
| D5 | Compensation amount | $100 in total, as above |
| D6 | Target journal | *Therapeutic Innovation & Regulatory Science*, or *JMIR Formative Research* |

## 17. What the system needs later (not built yet)
Listed so the plan is complete. These are built only after the plan is approved:
1. per-participant training workspaces with AI on or off per workspace
2. frozen, pre-generated suggestions
3. server-timed task events
4. recording which suggestion was used
5. a defect-flag step in the task
6. a scoring export by participant code
