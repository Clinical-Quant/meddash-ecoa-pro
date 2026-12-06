# Changelog

All notable changes to Meddash eCOA Pro are recorded here. Steps refer to the module map in the README.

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
