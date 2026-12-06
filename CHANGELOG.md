# Changelog

All notable changes to Meddash eCOA Pro are recorded here. Steps refer to the module map in the README.

## 2026-12-06 - S4: Site portal

- Subject management (`app/site/subjects.ts`): enrolment of code-only demo subjects (no PHI fields anywhere) with the study-wide unique-code rule and the anchor date stored as enrolled_on; a per-site listing that resolves each subject's visit windows from their own anchor date and reports every visit as upcoming, open, completed or missed; completion and withdrawal close-out with final-state protection. Every mutation appends an audit-shaped record (the `audit_log` shape: action, actor, before and after state) to the registry trail.
- ClinRO entry (`app/site/clinro.ts`): the clinician completion flow reuses the patient app's session module end to end - visible items only, engine validation, engine scoring, window enforced at submission - and produces a response record shaped like the `response` table with submitted_by_role = clinician. The session module's response record now carries the data model's full role set (patient, clinician, observer; patient stays the default) so both portals share one record shape.
- Issue and query log (`app/site/queries.ts`): field-level data queries against a subject, a response, or one item in a response, with an open, answered, closed lifecycle (an open query cannot be closed unanswered) and a full status history on each query. The S1 data model has no query table, so the query shape is a documented S4 extension in the TypeScript layer only; `db/schema.sql` is unchanged.
- Tests (`app/site/site.test.ts`): 5 tests over enrolment and per-site listing with schedule states, withdrawal reflected in the listing and the audit trail, a ClinRO completion against the demo clinician rating (hand-computed domain means 2.5, 3 and 2, total 15), a query raised, answered and closed with its status history, and an out-of-window ClinRO submission rejected. Run with the Node 24 built-in test runner, no dependencies. The S2 engine (18) and S3 patient (7) suites still pass.
- Documentation (`docs/site-portal.md`): the three functions, the query extension note with its natural schema landing spot, and the ties back to the data model.

## 2026-12-06 - S3: Patient app

- Session model (`app/patient/session.ts`): a diary task built from a subject, an instrument definition and an anchor date, with the visit window resolved by the engine and an upcoming/open/closed state; a completion flow that steps through visible items only, validates and scores with the engine, rejects submission outside the window, and produces a response record shaped exactly like the `response` table (answers pruned to visible items, primary rule in `score`, all rule results in `scores`).
- Offline outbox (`app/patient/outbox.ts`): submitted responses queue with a queued/synced state and drain in order on sync through an injectable send function; the drain stops at the first failure so responses are never reordered, and sync never rewrites a record's completion time.
- Reminders (`app/patient/reminders.ts`): schedule building from instrument window specs, and a pure due-reminder computation - window-open, pre-close (default 4 hours before close) and window-missed - with completed visits raising nothing.
- Compliance view (`app/patient/compliance.ts`): per-subject scheduled vs completed vs missed vs pending over a date range; the percentage is completed over decided windows, so a still-open window is never counted as a failure.
- Tests (`app/patient/patient.test.ts`): 7 tests over the diary task states, the full completion flow against the demo diary (expected scores 12 and 4.5, hand-computed in the S2 worked example), late-submission rejection, outbox ordering and failure handling, reminder timing, and compliance math (4 scheduled, 3 completed, 1 missed = 75 percent). Run with the Node 24 built-in test runner, no dependencies.
- Documentation (`docs/patient-app.md`): the diary flow, outbox design, reminder rules and compliance definition, each tied back to the data model.

## 2026-12-06 - S2: Instrument engine

- Instrument definition format (`app/engine/types.ts` and `app/engine/instrument.schema.json`): items of seven types (likert, nrs, vas, single-choice, multi-choice, free-text, datetime), branching conditions expressed as data (comparison, answered, all, any, not), scoring rules (sum, mean, domain subscores, reversed items, require-all or prorated missing data) and visit window specs. The format is the content of `instrument_version.structure` in the data model.
- Runtime (`app/engine/runtime.ts`): pure functions for branching evaluation, per-item and per-rule scoring, answer validation and visit-window resolution and checking. No UI, no storage, no dependencies.
- Demo instruments (`demo-data/daily-symptom-diary.json`, `demo-data/clinician-functioning-rating.json`): a PRO daily symptom diary with pain branching, a reversed sleep item and a prorated symptom total; a ClinRO clinician rating of daily functioning with three domain means and a require-all total. Invented demo content only, no PHI.
- Tests (`app/engine/engine.test.ts`): 18 tests over branching, scoring, visit windows and validation, run with the Node 24 built-in test runner (`node --test app/engine/engine.test.ts`), no dependencies. Expected scores were computed by hand from the definitions and re-checked independently.
- Documentation (`docs/instrument-engine.md`): the definition format, item types, branching model, scoring model and visit windows, with the diary as a worked example.

## 2026-12-06 - S1: Foundation

- Repository created with README, MIT license, and folder skeleton (`app/patient`, `app/site`, `app/sponsor`, `db`, `docs`, `uat`, `sop`, `demo-data`).
- Architecture note (`docs/architecture.md`): one React + TypeScript codebase with role-based views (patient, site/clinician, sponsor/coordinator), Supabase backend (Postgres, auth, row-level security), self-host Docker option, audit-trail-first design.
- Data model (`docs/data-model.md`): study, site, subject, instrument, instrument_version, visit, visit_window, response, translation_string, translation_workflow_step, uat_script, uat_run, device_register, audit_log.
- Postgres/Supabase schema (`db/schema.sql`) implementing the data model, with the audit log table, an audit trigger function stub, and row-level security enabled with policy stubs.
- Honest framing stated in the README: research and education MVP, not a validated system for regulated production trials, demo data only, no PHI.
