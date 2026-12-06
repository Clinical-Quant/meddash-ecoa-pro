-- Meddash eCOA Pro - Postgres / Supabase schema
-- Step S1: foundation. Implements docs/data-model.md exactly.
-- Research and education MVP. Demo data only. No PHI.
--
-- Row-level security: RLS is enabled on every table at the end of this file.
-- The policy definitions ship as commented stubs at S1 and are filled in as
-- each module lands (S2-S4). Do not expose this schema publicly without
-- replacing the stubs with real policies.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- study
-- ---------------------------------------------------------------------------
create table study (
    id              uuid primary key default gen_random_uuid(),
    name            text not null,
    protocol_number text not null,
    phase           text,
    sponsor_name    text,
    status          text not null default 'draft'
                    check (status in ('draft', 'active', 'closed')),
    default_language text not null default 'en',
    created_by      uuid,
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- site
-- ---------------------------------------------------------------------------
create table site (
    id          uuid primary key default gen_random_uuid(),
    study_id    uuid not null references study (id) on delete cascade,
    site_number text not null,
    name        text not null,
    country     text,
    language    text not null default 'en',
    status      text not null default 'active'
                check (status in ('active', 'inactive')),
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now(),
    unique (study_id, site_number)
);

-- ---------------------------------------------------------------------------
-- subject (demo subjects, identified by code only - no PHI fields by design)
-- ---------------------------------------------------------------------------
create table subject (
    id           uuid primary key default gen_random_uuid(),
    study_id     uuid not null references study (id) on delete cascade,
    site_id      uuid not null references site (id) on delete cascade,
    subject_code text not null,
    status       text not null default 'screened'
                 check (status in ('screened', 'enrolled', 'completed', 'withdrawn')),
    enrolled_on  date,
    created_at   timestamptz not null default now(),
    updated_at   timestamptz not null default now(),
    unique (study_id, subject_code)
);

-- ---------------------------------------------------------------------------
-- instrument
-- ---------------------------------------------------------------------------
create table instrument (
    id             uuid primary key default gen_random_uuid(),
    study_id       uuid not null references study (id) on delete cascade,
    name           text not null,
    type           text not null
                   check (type in ('PRO', 'ClinRO', 'ObsRO', 'PerfO')),
    description    text,
    scoring_method text,
    status         text not null default 'draft'
                   check (status in ('draft', 'active', 'retired')),
    created_at     timestamptz not null default now(),
    updated_at     timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- instrument_version (immutable once released)
-- ---------------------------------------------------------------------------
create table instrument_version (
    id             uuid primary key default gen_random_uuid(),
    instrument_id  uuid not null references instrument (id) on delete cascade,
    version_number integer not null,
    language       text not null default 'en',
    status         text not null default 'draft'
                   check (status in ('draft', 'in_review', 'approved', 'released')),
    structure      jsonb not null default '{}'::jsonb,
    released_at    timestamptz,
    created_at     timestamptz not null default now(),
    updated_at     timestamptz not null default now(),
    unique (instrument_id, version_number, language)
);

-- ---------------------------------------------------------------------------
-- visit
-- ---------------------------------------------------------------------------
create table visit (
    id         uuid primary key default gen_random_uuid(),
    study_id   uuid not null references study (id) on delete cascade,
    name       text not null,
    sequence   integer not null,
    day_offset integer not null default 0,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (study_id, sequence)
);

-- ---------------------------------------------------------------------------
-- visit_window (one visit instantiated for one subject)
-- ---------------------------------------------------------------------------
create table visit_window (
    id         uuid primary key default gen_random_uuid(),
    visit_id   uuid not null references visit (id) on delete cascade,
    subject_id uuid not null references subject (id) on delete cascade,
    opens_at   timestamptz not null,
    closes_at  timestamptz not null,
    status     text not null default 'scheduled'
               check (status in ('scheduled', 'open', 'completed', 'missed')),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (visit_id, subject_id),
    check (closes_at > opens_at)
);

-- ---------------------------------------------------------------------------
-- response
-- ---------------------------------------------------------------------------
create table response (
    id                    uuid primary key default gen_random_uuid(),
    subject_id            uuid not null references subject (id) on delete cascade,
    instrument_version_id uuid not null references instrument_version (id),
    visit_id              uuid references visit (id),
    submitted_by_role     text not null
                          check (submitted_by_role in ('patient', 'clinician', 'observer')),
    answers               jsonb not null default '{}'::jsonb,
    score                 numeric,
    status                text not null default 'draft'
                          check (status in ('draft', 'submitted', 'queried', 'locked')),
    submitted_at          timestamptz,
    created_at            timestamptz not null default now(),
    updated_at            timestamptz not null default now()
);

create index response_subject_idx on response (subject_id);
create index response_version_idx on response (instrument_version_id);

-- ---------------------------------------------------------------------------
-- translation_string
-- ---------------------------------------------------------------------------
create table translation_string (
    id                    uuid primary key default gen_random_uuid(),
    instrument_version_id uuid not null references instrument_version (id) on delete cascade,
    string_key            text not null,
    source_text           text not null,
    language              text not null,
    translated_text       text,
    status                text not null default 'pending'
                          check (status in ('pending', 'translated', 'reviewed', 'approved')),
    created_at            timestamptz not null default now(),
    updated_at            timestamptz not null default now(),
    unique (instrument_version_id, string_key)
);

-- ---------------------------------------------------------------------------
-- translation_workflow_step (ISPOR linguistic validation workflow, incl.
-- screenshot review with sign-off)
-- ---------------------------------------------------------------------------
create table translation_workflow_step (
    id                    uuid primary key default gen_random_uuid(),
    instrument_version_id uuid not null references instrument_version (id) on delete cascade,
    language              text not null,
    step                  text not null
                          check (step in ('forward_translation', 'reconciliation',
                                          'back_translation', 'harmonisation',
                                          'cognitive_debriefing', 'proof',
                                          'screenshot_review')),
    status                text not null default 'not_started'
                          check (status in ('not_started', 'in_progress', 'complete', 'signed_off')),
    performed_by          text,
    performed_at          timestamptz,
    notes                 text,
    sign_off_by           text,
    sign_off_at           timestamptz,
    created_at            timestamptz not null default now(),
    updated_at            timestamptz not null default now(),
    unique (instrument_version_id, language, step)
);

-- ---------------------------------------------------------------------------
-- uat_script
-- ---------------------------------------------------------------------------
create table uat_script (
    id              uuid primary key default gen_random_uuid(),
    study_id        uuid references study (id) on delete cascade,
    script_code     text not null unique,
    title           text not null,
    module          text not null,
    steps           jsonb not null default '[]'::jsonb,
    expected_results text,
    created_at      timestamptz not null default now(),
    updated_at      timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- uat_run
-- ---------------------------------------------------------------------------
create table uat_run (
    id            uuid primary key default gen_random_uuid(),
    uat_script_id uuid not null references uat_script (id) on delete cascade,
    run_by        text not null,
    run_at        timestamptz not null default now(),
    result        text not null
                  check (result in ('pass', 'fail', 'blocked')),
    evidence_ref  text,
    notes         text,
    created_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- device_register
-- ---------------------------------------------------------------------------
create table device_register (
    id            uuid primary key default gen_random_uuid(),
    site_id       uuid not null references site (id) on delete cascade,
    subject_id    uuid references subject (id) on delete set null,
    device_type   text not null,
    serial_number text not null unique,
    status        text not null default 'in_stock'
                  check (status in ('in_stock', 'issued', 'returned', 'retired')),
    issued_at     timestamptz,
    returned_at   timestamptz,
    created_at    timestamptz not null default now(),
    updated_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- audit_log (append-only; written by trigger in the same transaction as the
-- change it records - see the trigger function stub below)
-- ---------------------------------------------------------------------------
create table audit_log (
    id           bigint generated always as identity primary key,
    table_name   text not null,
    record_id    uuid not null,
    action       text not null
                 check (action in ('insert', 'update', 'delete')),
    actor_id     uuid,
    actor_role   text,
    changed_at   timestamptz not null default now(),
    before_state jsonb,
    after_state  jsonb
);

create index audit_log_record_idx on audit_log (table_name, record_id);
create index audit_log_changed_idx on audit_log (changed_at);

-- Audit trigger function (pattern stub at S1; attached per table as each
-- module lands). The actor is read from the Supabase auth context.
create or replace function audit_log_write() returns trigger
language plpgsql
as $$
begin
    if tg_op = 'INSERT' then
        insert into audit_log (table_name, record_id, action, actor_id, after_state)
        values (tg_table_name, new.id, 'insert',
                nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub',
                to_jsonb(new));
        return new;
    elsif tg_op = 'UPDATE' then
        insert into audit_log (table_name, record_id, action, actor_id, before_state, after_state)
        values (tg_table_name, new.id, 'update',
                nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub',
                to_jsonb(old), to_jsonb(new));
        return new;
    elsif tg_op = 'DELETE' then
        insert into audit_log (table_name, record_id, action, actor_id, before_state)
        values (tg_table_name, old.id, 'delete',
                nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub',
                to_jsonb(old));
        return old;
    end if;
    return null;
end;
$$;

-- Example attachment (uncomment per table as modules land):
-- create trigger study_audit after insert or update or delete on study
--     for each row execute function audit_log_write();

-- ---------------------------------------------------------------------------
-- Row-level security: enabled on every table.
-- POLICY STUBS: the statements below are intentionally commented out. They
-- mark where per-role policies land (patient sees own subject rows; site
-- staff see their site; sponsor/coordinator see their study). Replace the
-- stubs with real policies before any non-local deployment.
-- ---------------------------------------------------------------------------
alter table study                     enable row level security;
alter table site                      enable row level security;
alter table subject                   enable row level security;
alter table instrument                enable row level security;
alter table instrument_version        enable row level security;
alter table visit                     enable row level security;
alter table visit_window              enable row level security;
alter table response                  enable row level security;
alter table translation_string        enable row level security;
alter table translation_workflow_step enable row level security;
alter table uat_script                enable row level security;
alter table uat_run                   enable row level security;
alter table device_register           enable row level security;
alter table audit_log                 enable row level security;

-- create policy study_select_own on study for select
--     using (created_by = auth.uid());
-- create policy subject_select_site on subject for select
--     using (site_id in (select site_id from site_assignment where user_id = auth.uid()));
-- create policy response_insert_patient on response for insert
--     with check (submitted_by_role = 'patient');
-- create policy audit_log_select_sponsor on audit_log for select
--     using (actor_role = 'sponsor');
-- No insert, update or delete policies are ever created on audit_log:
-- the trail is append-only via the trigger and read-only to clients.
