# Demo study - Meddash eCOA Pro

A complete worked example study, small enough to check by hand: one fictional study, two sites, five subjects, two instruments, and twelve completed responses. Everything here is invented demo content - no real patients, no PHI. The machine-readable records live in `demo-data/demo-responses.json` and were produced by running the real S3 patient flow and the real S4 ClinRO flow, so every score in the file is the engine's own output.

## The study

| Field | Value |
|---|---|
| Name | Daily Symptoms and Functioning in Chronic Low Back Pain (Demo Study) |
| Protocol number | DEMO-101 |
| Phase | Phase 2 |
| Sponsor | Meddash Demo Sponsorship (fictional) |
| Status | active |
| Default language | en |

## Sites

| Site number | Name | Country | Language | Status |
|---|---|---|---|---|
| 101 | Northgate Demo Clinic, Toronto (fictional) | Canada | en | active |
| 102 | Riverside Demo Clinic, Montreal (fictional) | Canada | en | active |

## Subjects

Codes only, by design - the data model has no name or birth-date fields.

| Subject code | Site | Enrolled on | Status |
|---|---|---|---|
| 101-001 | 101 | 2026-11-02 | completed |
| 101-002 | 101 | 2026-11-02 | enrolled |
| 101-003 | 101 | 2026-11-04 | enrolled |
| 102-001 | 102 | 2026-11-03 | enrolled |
| 102-002 | 102 | 2026-11-03 | withdrawn |

## Instruments

| Instrument | Type | Version | Definition |
|---|---|---|---|
| Daily Symptom Diary (Demo) | PRO | 1, en, released | `demo-data/daily-symptom-diary.json` |
| Clinician Rating of Daily Functioning (Demo) | ClinRO | 1, en, released | `demo-data/clinician-functioning-rating.json` |

## Schedule

| Visit | Day | What happens |
|---|---|---|
| Daily Diary | Each diary day, window = that day (UTC) | The subject completes the symptom diary in the evening. The diary definition carries a single day-0 window spec, so each diary day's task is anchored on that day |
| Week 4 | Day 28 after enrolment, window plus or minus 3 days | The clinician completes the functioning rating at the site visit |

In this worked example each subject completes the diary on enrolment day and the day after (subject 102-002 withdrew after the first diary), and three subjects reach the Week 4 ClinRO.

## The twelve responses

Primary score = the instrument's first scoring rule (the value in `response.score`). All times UTC.

| Response | Subject | Instrument | Submitted | Primary | All rule scores |
|---|---|---|---|---|---|
| response-demo-001 | 101-001 | Diary, day 0 | 2026-11-02 20:15 | 14 | symptom_total 14, pain_mean 4 |
| response-demo-002 | 101-002 | Diary, day 0 | 2026-11-02 20:40 | 2 | symptom_total 2, pain_mean 0 |
| response-demo-003 | 101-001 | Diary, day 1 | 2026-11-03 20:10 | 9 | symptom_total 9, pain_mean 2.5 |
| response-demo-004 | 101-002 | Diary, day 1 | 2026-11-03 20:25 | 7 | symptom_total 7, pain_mean 2.5 |
| response-demo-005 | 102-001 | Diary, day 0 | 2026-11-03 21:05 | 10 | symptom_total 10, pain_mean 3.5 |
| response-demo-006 | 102-002 | Diary, day 0 | 2026-11-03 21:20 | 1 | symptom_total 1, pain_mean 0.5 |
| response-demo-007 | 101-003 | Diary, day 0 | 2026-11-04 20:30 | 19 | symptom_total 19, pain_mean 5.5 |
| response-demo-008 | 102-001 | Diary, day 1 | 2026-11-04 20:50 | 5 | symptom_total 5, pain_mean 1.5 |
| response-demo-009 | 101-003 | Diary, day 1 | 2026-11-05 20:35 | 16 | symptom_total 16, pain_mean 5 |
| response-demo-010 | 101-001 | ClinRO, Week 4 | 2026-11-30 15:30 | 2.5 | mobility 2.5, self-care 3.5, communication 3.5, functioning_total 19 |
| response-demo-011 | 101-002 | ClinRO, Week 4 | 2026-11-30 16:05 | 1 | mobility 1, self-care 2.5, communication 3.5, functioning_total 14 |
| response-demo-012 | 102-001 | ClinRO, Week 4 | 2026-12-01 15:45 | 3 | mobility 3, self-care 4, communication 4, functioning_total 22 |

Two records worth a second look: response-demo-002 reports pain 0, so the pain branch (location, interference, worst-pain time) stays hidden and the record holds three answers; response-demo-011 rates mobility 1, so the mobility aid item appears and the record holds eight.

## Using the demo data

`demo-data/demo-responses.json` carries the study, site, subject, visit and instrument version rows (in the data model's field naming) plus the twelve response records. Build an export context from it - protocol number as the study id, subject id to code and site, version id to the version and its definition file, visit id to visit name - and the S7 exports (`app/exports/`) produce the flat CSV (12 rows), the long CSV (71 answer rows) and the QS dataset (71 rows). The exports test suite does exactly this and checks the outputs against hand-computed expectations:

```
node --test app/exports/exports.test.ts
```

## The demo study's eTMF index

The artefacts a study file for this demo would hold, in the index shape the S7 export generates (zone and section names follow the TMF Reference Model in simplified form):

| Zone | Section | Artefact | Version | Date |
|---|---|---|---|---|
| 01 Trial Management | 01.01 Trial Master File Plan | Demo study overview | 1.0 | 2026-12-06 |
| 05 Data Management | 05.01 Data Management Plan | Data model | 1.0 | 2026-12-06 |
| 05 Data Management | 05.04 Data Transfers | Data exports (flat CSV, long CSV, QS CSV) | 1.0 | 2026-12-06 |
| 05 Data Management | 05.04 Data Transfers | Demo response records | 1.0 | 2026-12-06 |
| 08 Study Conduct | 08.03 System Validation | UAT execution log | 1.0 | 2026-12-06 |
| 08 Study Conduct | 08.05 Device Management | Device provisioning SOP | 1.0 | 2026-12-06 |
