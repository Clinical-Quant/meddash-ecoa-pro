# Architecture - Meddash eCOA Pro

## Design stance

One codebase, three role-based views, one database, audit trail first. The system is a research and education MVP: it demonstrates the end-to-end eCOA workflow in the open. It is not a validated system for regulated production trials, and it holds demo data only - no PHI.

## Components

| Layer | Choice | Notes |
|---|---|---|
| Web app | React + TypeScript | Single codebase under `app/`; the view a user sees is decided by their role |
| Backend | Supabase | Postgres database, Supabase Auth for sign-in, row-level security (RLS) for per-role and per-site data access |
| Self-host option | Docker | The same Postgres schema and app can run under a self-hosted Supabase stack via Docker Compose |
| Exports | CSV, CDISC-shaped datasets | Generated from `response` and related tables; eTMF index export at S7 |

## Role-based views

| View | Folder | Who | What they do |
|---|---|---|---|
| Patient | `app/patient` | Trial participant (demo subjects only) | Complete PRO diaries and questionnaires, see their schedule and compliance |
| Site / clinician | `app/site` | Site staff, clinicians | Manage subjects, enter ClinRO assessments, raise and answer data queries |
| Sponsor / coordinator | `app/sponsor` | Sponsor team, eCOA coordinator | Configure studies and instruments, run the translation workflow, review UAT, monitor data and exports |

Roles are enforced twice: in the UI (each role sees only its own view) and in the database (RLS policies keyed on the authenticated user, their role, and their site or study assignment). UI hiding alone is never treated as access control.

## Backend

- Postgres is the single source of truth. The full schema is in `db/schema.sql`; the model is documented in [data-model.md](data-model.md).
- Supabase Auth issues the session; the user id from the session is the actor recorded in the audit trail.
- Row-level security is enabled on every table. Policy stubs ship in the schema as commented stubs at S1 and are filled in as each module lands.
- Instrument definitions are versioned: a released `instrument_version` is immutable, so a response always points at the exact version the subject saw.

## Audit-trail-first design

Every create, update and delete on every business table is written to `audit_log` with:

| Field | Meaning |
|---|---|
| Actor | The authenticated user id and their role |
| Timestamp | When the change happened (database clock, UTC) |
| Table and record | Which table and which record id changed |
| Action | Insert, update or delete |
| Before / after | The full row state before and after the change, as JSONB |

The write happens in the same transaction as the change itself (a database trigger pattern, stubbed at S1 and wired per table as modules land), so the trail cannot be skipped by an application code path. The audit log is append-only: no update or delete policies are granted on it.

## Data flow, in one pass

1. A coordinator creates a study, its sites, its visits and visit windows, and builds instruments in the sponsor view.
2. Each instrument is translated through the ISPOR workflow (S5) and released as an immutable version.
3. Site staff enrol demo subjects and assign them to a site.
4. Subjects (patient view) and clinicians (site view) submit responses against a released instrument version, inside the visit window.
5. Responses, scores and compliance are read back in the sponsor view; queries are raised against responses where data needs clarification.
6. Exports (CSV, CDISC-shaped) and the eTMF index are generated from the same tables, and every step above sits in the audit log.

## What is deliberately out of scope for the MVP

- Computer system validation for regulated production use (the UAT kit at S6 demonstrates the practice; it does not constitute validation of a production system)
- Real patient data, PHI, e-signature compliance for regulated trials, and integrations with EDC, IRT or safety systems
- Native mobile apps - the patient view is a mobile-first web app
