# Meddash eCOA Pro

An open-source MVP for electronic Clinical Outcome Assessment (eCOA): the systems a clinical trial uses to capture how a patient is doing, on a device instead of on paper.

It covers the four outcome assessment types:

| Type | Who reports | Example |
|---|---|---|
| PRO | The patient | Daily symptom diary, pain score |
| ClinRO | The clinician | Clinician-rated assessment at a visit |
| ObsRO | A caregiver or observer | Parent reports a child's sleep |
| PerfO | A measured task | Timed walk test recorded on a tablet |

## Status

Steps S1, S2, S3, S4, S5, S6 and S7 of 8 are built: the foundation (architecture, data model, database schema), the instrument engine (definition format, branching and scoring runtime, demo instruments, tests), the patient app (diary flow, offline outbox, reminders, compliance), the site portal (subject management, ClinRO entry, query log), the translation workflow (string extraction, ISPOR step tracker, screenshot review), the UAT and validation kit (script library, execution log, traceability matrix, device-provisioning SOP) and the data exports with the deployment guide (flat and long CSV transfers, SDTM-shaped QS dataset, eTMF index, worked demo study). The remaining module lands per the map below.

## Module map

| Step | Module | Contents |
|---|---|---|
| S1 | Foundation | Repo, architecture note, data model, audit-trail design - built |
| S2 | Instrument engine | Questionnaire builder: PRO diary, ClinRO form, NRS/VAS scales, branching logic, visit windows, scoring - built |
| S3 | Patient app | Diary entry, reminders, offline entry, compliance view - built |
| S4 | Site portal | Subject management, ClinRO entry, query/issue log - built |
| S5 | Translation workflow | String management per language, ISPOR step tracker (forward translation, reconciliation, back translation, harmonisation, cognitive debriefing, proof), screenshot-review checklist with sign-off - built |
| S6 | UAT and validation kit | UAT script library, execution log, validation record templates, device-provisioning SOP and register template - built |
| S7 | Data and docs | Data-transfer exports (CSV, CDISC-shaped), eTMF index export, full deploy guide, demo study with sample data, one-command deploy - built |
| S8 | Launch pack | GitHub release v0.1, launch posts, explainer |

## Honest framing - read this first

Meddash eCOA Pro is a research and education MVP. It is NOT a validated system for regulated production trials. Do not use it to collect data in a real clinical trial, and do not put real patient data or any protected health information (PHI) in it. Demo data only.

It exists so the end-to-end eCOA workflow - instrument configuration, branching logic, linguistic validation, screenshot review, UAT, audit trail, data export - can be studied, forked, deployed and inspected in the open. A production eCOA system additionally requires formal computer system validation, vendor qualification, and regulatory compliance work that this MVP does not claim.

## Stack

- Web app: React + TypeScript, one codebase, role-based views (patient, site/clinician, sponsor/coordinator)
- Backend: Supabase (Postgres, auth, row-level security)
- Self-host option: Docker
- Exports: CSV and CDISC-shaped datasets
- Audit trail: every create and update carries actor, timestamp, and before/after state

See [docs/architecture.md](docs/architecture.md) and [docs/data-model.md](docs/data-model.md).

## Instrument engine (S2)

The engine in `app/engine/` defines instruments as data (the content of an `instrument_version.structure`): items of seven types (Likert, NRS, VAS, single-choice, multi-choice, free-text, date/time), branching rules expressed as data, scoring rules (sums, means, domain subscores, reversed items, prorated missing data) and visit windows. A small pure-function runtime evaluates branching and computes scores. Two demo instruments ship in `demo-data/`: a daily symptom diary (PRO) and a clinician rating of daily functioning (ClinRO). Full documentation: [docs/instrument-engine.md](docs/instrument-engine.md).

Run the engine tests (Node 24, no dependencies to install):

```
node --test app/engine/engine.test.ts
```

## Patient app (S3)

The patient app in `app/patient/` is the diary completion flow as testable logic on top of the engine: a session model that turns an instrument and an anchor date into today's diary task (window, open/closed state), a completion flow that steps through visible items only and produces a response record shaped like the `response` table, an offline outbox that queues submitted responses and drains them in order when connectivity returns, computed reminders (window open, before close, missed), and a compliance view (scheduled vs completed vs missed). Full documentation: [docs/patient-app.md](docs/patient-app.md).

Run the patient app tests:

```
node --test app/patient/patient.test.ts
```

## Site portal (S4)

The site portal in `app/site/` is the logic layer for site staff and clinicians: a subject registry (enrolment of code-only demo subjects, a per-site listing with each visit's schedule state - upcoming, open, completed or missed - and completion or withdrawal, every change recorded in an audit-shaped trail), the ClinRO entry flow (the patient session module reused, with responses recorded as submitted by a clinician), and the data-query log (field-level queries against a subject, a response or a single item, moving through open, answered and closed with a full status history). The query shape is a documented extension: the S1 data model has no query table and the schema is unchanged. Full documentation: [docs/site-portal.md](docs/site-portal.md).

Run the site portal tests:

```
node --test app/site/site.test.ts
```

## Translation workflow (S5)

The translation workflow in `app/i18n/` takes an instrument from its source language to a validated target-language version, following the ISPOR linguistic validation process. String extraction pulls every translatable string out of a definition (instrument title, item labels and instructions, option labels) into `translation_string` records with stable keys derived from item and option ids - the demo diary produces 30. The ISPOR tracker moves a language version through eight steps in fixed order (forward translation, reconciliation, back translation, harmonisation, cognitive debriefing, clinician review, proofreading, screenshot review); a step cannot move before the one before it completes, and the version counts as validated only when every step is complete. The screenshot review is a six-check rendered-screen checklist (truncation, line breaks, character set, right-to-left layout, branching visibility, scoring labels) whose sign-off requires every check recorded and none failing, and the workflow's screenshot_review step cannot complete without it. A worked example - the demo diary in French, mid-workflow - ships in `demo-data/daily-symptom-diary-fr-translation.json`. The checklist shape is a documented extension: the S1 data model has no checklist table and the schema is unchanged. Full documentation: [docs/translation-workflow.md](docs/translation-workflow.md).

Run the translation workflow tests:

```
node --test app/i18n/i18n.test.ts
```

## UAT and validation kit (S6)

The kit in `uat/` holds 24 UAT scripts - six per built module area (instrument engine, patient app, site portal, translation workflow) - in a fixed field set shaped on the `uat_script` table, each traced to the plan requirement it covers. Twenty scripts map to the automated module suites; the execution log in `uat/execution-log.md` records the run of 2026-12-06 (36 automated tests, 36 pass) against those scripts, shaped on the `uat_run` table, with a blank run-record template for future executions. The four remaining scripts are manual by design (clinician content review, on-device walkthrough, monitor audit review, native-speaker debriefing) and are recorded as not executed - no pass is claimed for them. `uat/traceability.md` traces every S1 to S5 requirement area to its scripts and tests, with the gaps stated plainly: no coverage executes against a live database, reminders are computed but never delivered, and the query and screenshot-checklist shapes are documented extensions without schema tables. The device-provisioning SOP in `sop/device-provisioning.md` covers the `device_register` lifecycle from stock to retirement, with a worked example register in `demo-data/device-register-demo.csv`.

Run the full automated evidence base:

```
node --test app/engine/engine.test.ts app/patient/patient.test.ts app/site/site.test.ts app/i18n/i18n.test.ts
```

## Data exports and demo study (S7)

The exports in `app/exports/` turn response records into the files a study team ships: a flat CSV (one row per response, one column per scoring rule), a long CSV (one row per item answer, with display labels and per-item scores from the engine itself), an SDTM-shaped QS dataset (submitted and locked responses only), and an eTMF index of the study's document artefacts. The QS dataset is SDTM-shaped for education - it is not a validated CDISC submission dataset, and the mapping notes in [docs/data-exports.md](docs/data-exports.md) say exactly where it falls short, including a QSTESTCD collision the tests make visible. A complete worked demo study - one fictional study, two sites, five subjects, twelve completed responses produced by running the real S3 and S4 flows - ships in [demo-data/demo-study.md](demo-data/demo-study.md) with its records in `demo-data/demo-responses.json`.

Run the exports tests:

```
node --test app/exports/exports.test.ts
```

## Deploy overview

The full deploy guide is [docs/deployment.md](docs/deployment.md), including the standing warning that this MVP must not hold real patient data or run a regulated production trial. In outline:

1. Create a Supabase project (or use the self-host Docker stack).
2. Apply `db/schema.sql` to the Postgres database.
3. Complete the row-level security policy stubs before any real use - the guide is explicit about this.
4. Load the demo study from `demo-data/`.
5. Configure the web app with the project URL and anon key, then run it.

## Repository layout

| Path | Contents |
|---|---|
| `app/patient` | Patient-facing diary app (S3) |
| `app/site` | Site and clinician portal (S4) |
| `app/sponsor` | Sponsor and coordinator dashboard |
| `app/engine` | Instrument engine: definition format, runtime, tests (S2) |
| `app/exports` | Data exports: flat and long CSV, SDTM-shaped QS, eTMF index (S7) |
| `app/i18n` | Translation workflow: string extraction, ISPOR tracker, screenshot review (S5) |
| `db` | Postgres/Supabase schema |
| `docs` | Architecture, data model, instrument engine, patient app, site portal, translation workflow, data exports and deployment |
| `uat` | UAT scripts, run logs, validation records (S6) |
| `sop` | Standard operating procedures, including device provisioning (S6) |
| `demo-data` | Demo instruments (S2), the French translation worked example (S5), the demo device register (S6) and demo study sample data, no PHI (S7) |

## License

MIT. See [LICENSE](LICENSE).
