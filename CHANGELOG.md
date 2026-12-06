# Changelog

All notable changes to Meddash eCOA Pro are recorded here. Steps refer to the module map in the README.

## 2026-12-06 - S1: Foundation

- Repository created with README, MIT license, and folder skeleton (`app/patient`, `app/site`, `app/sponsor`, `db`, `docs`, `uat`, `sop`, `demo-data`).
- Architecture note (`docs/architecture.md`): one React + TypeScript codebase with role-based views (patient, site/clinician, sponsor/coordinator), Supabase backend (Postgres, auth, row-level security), self-host Docker option, audit-trail-first design.
- Data model (`docs/data-model.md`): study, site, subject, instrument, instrument_version, visit, visit_window, response, translation_string, translation_workflow_step, uat_script, uat_run, device_register, audit_log.
- Postgres/Supabase schema (`db/schema.sql`) implementing the data model, with the audit log table, an audit trigger function stub, and row-level security enabled with policy stubs.
- Honest framing stated in the README: research and education MVP, not a validated system for regulated production trials, demo data only, no PHI.
