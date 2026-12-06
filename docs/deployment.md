# Deployment guide - Meddash eCOA Pro

> **Standing warning.** Meddash eCOA Pro is a research and education MVP. It must not hold real patient data or any protected health information (PHI), and it must not be used to run a regulated production trial. It has not undergone computer system validation, and parts of the security model ship as stubs (see the row-level security note below). Deploy it with demo data, to study and demonstrate the eCOA workflow - nothing else.

This guide covers the two supported shapes: a hosted Supabase project, and a self-hosted Docker stack on one machine. Both run the same Postgres schema (`db/schema.sql`) and the same application modules.

## Prerequisites

| Need | Why |
|---|---|
| Node 24 or later | Runs the application modules and the test suites (built-in test runner, TypeScript type stripping, no dependencies to install) |
| A Supabase project, or Docker with Docker Compose | The backend: Postgres, auth, row-level security |
| This repository | `git clone` of meddash-ecoa-pro |
| The demo data in `demo-data/` | The worked example study used throughout the docs; demo data only, no PHI |

## Path A - Supabase (hosted)

1. Create a project at supabase.com and note the project URL and keys (see Environment variables).
2. Apply the schema. In the Supabase dashboard, open the SQL editor, paste the full contents of `db/schema.sql`, and run it. The same file can be applied from the command line instead:

   ```
   psql "$DATABASE_URL" -f db/schema.sql
   ```

   The schema creates the fourteen tables of the data model, the audit log with its trigger function, and enables row-level security on every table.
3. **Complete the row-level security policies before any real use.** The schema ships RLS policy stubs: row-level security is enabled, but the per-role, per-site policies described in `docs/architecture.md` are commented placeholders. Until real policies are written and tested, treat the database as a demo sandbox - anyone with the anon key and an account can reach more data than a production deployment would allow. This is the single most important unfinished item in the MVP, and it is one reason the standing warning above exists.
4. Load the demo study (optional): create the study, site, subject, visit and instrument version rows to match `demo-data/demo-study.md`, load the two instrument definitions from `demo-data/daily-symptom-diary.json` and `demo-data/clinician-functioning-rating.json` as the `structure` of their instrument versions, and insert the response records from `demo-data/demo-responses.json`.
5. Point the application at the project with the environment variables below and run it.

## Path B - Self-host Docker (sketch)

The self-host path runs a local Postgres (standing in for the Supabase database) and a Node service for the application modules. **The compose file below is a sketch**: it shows the intended shape and starts a database you can apply the schema to; it is not a hardened or complete Supabase self-hosting stack (a full self-hosted Supabase deployment adds the auth, REST and storage services from the Supabase self-hosting documentation).

```yaml
# docker-compose.yml - SKETCH, not a production stack
services:
  db:
    image: postgres:16
    environment:
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:-ecoa-demo}
      POSTGRES_DB: ecoa
    ports:
      - "5432:5432"
    volumes:
      - ecoa-db:/var/lib/postgresql/data
  app:
    image: node:24
    working_dir: /repo
    volumes:
      - .:/repo
    environment:
      DATABASE_URL: postgres://postgres:${POSTGRES_PASSWORD:-ecoa-demo}@db:5432/ecoa
    command: sleep infinity   # shell in and run the modules and tests
volumes:
  ecoa-db:
```

With the sketch running, the one-command path to a working demo database is:

```
docker compose up -d db
docker compose exec app psql "$DATABASE_URL" -f db/schema.sql
docker compose exec app node --test app/exports/exports.test.ts
```

The audit trigger pattern and RLS behave the same on this Postgres as on Supabase; the Supabase-specific parts (auth sessions, the REST layer) are not reproduced by the sketch, and the RLS policy stubs need the same completion work as on the hosted path.

## Environment variables

| Variable | Used for | Notes |
|---|---|---|
| SUPABASE_URL | Hosted path: the project URL | Public; safe in client configuration |
| SUPABASE_ANON_KEY | Hosted path: client-side access | Public by design; row-level security is what protects the data, which is why the policy stubs matter |
| SUPABASE_SERVICE_ROLE_KEY | Server-side administration only | Bypasses row-level security. Never ship it to a browser, never commit it |
| DATABASE_URL | Direct Postgres access (schema application, exports, the Docker path) | Contains the database password; keep it in the deployment environment only |
| POSTGRES_PASSWORD | Docker sketch only | Defaults to a demo value in the sketch; change it for anything beyond a laptop demo |

No variable in this list belongs in the repository. The demo needs no real credentials at all beyond a throwaway database password.

## After deploying: verify

1. Run the full test suite against the checkout - all five suites, 42 tests:

   ```
   node --test app/engine/engine.test.ts app/patient/patient.test.ts app/site/site.test.ts app/i18n/i18n.test.ts app/exports/exports.test.ts
   ```

2. Generate the demo exports from `demo-data/demo-responses.json` (the exports test does exactly this) and confirm the flat export shows twelve responses with the scores tabulated in `demo-data/demo-study.md`.
3. Confirm the standing warning at the top of this guide still describes your deployment: demo data only, no PHI, no regulated trial. If it does not, stop - the MVP is the wrong tool.
