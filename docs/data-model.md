# Data model - Meddash eCOA Pro

Conventions: every table has a UUID primary key `id` unless stated otherwise. `created_at` and `updated_at` are UTC timestamps set by the database. Subjects are demo subjects identified by code only - the model has no fields for names, dates of birth, or any other PHI. The implementing schema is `db/schema.sql`; table and field names here match it exactly.

## study

One clinical study (protocol) in the system.

| Field | Type | Notes |
|---|---|---|
| id | uuid, PK | |
| name | text | Study title |
| protocol_number | text | Sponsor protocol identifier |
| phase | text | For example Phase 2, Phase 3 |
| sponsor_name | text | |
| status | text | draft, active, closed |
| default_language | text | Language code, for example en |
| created_by | uuid | Auth user who created the study |
| created_at | timestamptz | |
| updated_at | timestamptz | |

## site

A trial site belonging to one study.

| Field | Type | Notes |
|---|---|---|
| id | uuid, PK | |
| study_id | uuid, FK to study | |
| site_number | text | Unique within the study |
| name | text | Site name |
| country | text | |
| language | text | Primary language code at the site |
| status | text | active, inactive |
| created_at | timestamptz | |
| updated_at | timestamptz | |

## subject

A demo participant, identified by code only.

| Field | Type | Notes |
|---|---|---|
| id | uuid, PK | |
| study_id | uuid, FK to study | |
| site_id | uuid, FK to site | The site the subject belongs to |
| subject_code | text | Unique within the study; a code, never a name |
| status | text | screened, enrolled, completed, withdrawn |
| enrolled_on | date | Nullable until enrolment |
| created_at | timestamptz | |
| updated_at | timestamptz | |

## instrument

A questionnaire or assessment definition (PRO diary, ClinRO form, ObsRO form, PerfO task).

| Field | Type | Notes |
|---|---|---|
| id | uuid, PK | |
| study_id | uuid, FK to study | |
| name | text | |
| type | text | PRO, ClinRO, ObsRO, PerfO |
| description | text | |
| scoring_method | text | How the score is derived, in words; the executable rule lives in the version structure |
| status | text | draft, active, retired |
| created_at | timestamptz | |
| updated_at | timestamptz | |

## instrument_version

One immutable, language-specific version of an instrument. A response always references the exact version presented.

| Field | Type | Notes |
|---|---|---|
| id | uuid, PK | |
| instrument_id | uuid, FK to instrument | |
| version_number | integer | Increments per instrument and language |
| language | text | Language code this version renders in |
| status | text | draft, in_review, approved, released |
| structure | jsonb | Items, response scales (NRS, VAS, Likert), branching logic, scoring rule |
| released_at | timestamptz | Set when status becomes released; released versions are not edited |
| created_at | timestamptz | |
| updated_at | timestamptz | |

## visit

A scheduled study visit in the protocol schedule.

| Field | Type | Notes |
|---|---|---|
| id | uuid, PK | |
| study_id | uuid, FK to study | |
| name | text | For example Screening, Week 4 |
| sequence | integer | Order in the schedule |
| day_offset | integer | Nominal study day relative to the subject start |
| created_at | timestamptz | |
| updated_at | timestamptz | |

## visit_window

The concrete open/close window of one visit for one subject, derived from the visit schedule.

| Field | Type | Notes |
|---|---|---|
| id | uuid, PK | |
| visit_id | uuid, FK to visit | |
| subject_id | uuid, FK to subject | |
| opens_at | timestamptz | Responses accepted from this time |
| closes_at | timestamptz | Responses accepted until this time |
| status | text | scheduled, open, completed, missed |
| created_at | timestamptz | |
| updated_at | timestamptz | |

## response

One submitted (or drafted) completion of an instrument version by or for a subject.

| Field | Type | Notes |
|---|---|---|
| id | uuid, PK | |
| subject_id | uuid, FK to subject | |
| instrument_version_id | uuid, FK to instrument_version | The exact version answered |
| visit_id | uuid, FK to visit | Nullable for unscheduled or diary entries |
| submitted_by_role | text | patient, clinician, observer |
| answers | jsonb | Item-by-item answers |
| score | numeric | Nullable; computed from the version scoring rule where defined |
| status | text | draft, submitted, queried, locked |
| submitted_at | timestamptz | Set on submission |
| created_at | timestamptz | |
| updated_at | timestamptz | |

## translation_string

One translatable string of one instrument version, in one target language.

| Field | Type | Notes |
|---|---|---|
| id | uuid, PK | |
| instrument_version_id | uuid, FK to instrument_version | The target-language version |
| string_key | text | Stable key matching the source version item or label |
| source_text | text | Text in the source language |
| language | text | Target language code |
| translated_text | text | Nullable until translated |
| status | text | pending, translated, reviewed, approved |
| created_at | timestamptz | |
| updated_at | timestamptz | |

## translation_workflow_step

One step of the ISPOR linguistic validation workflow for one instrument version in one language, including the screenshot review and its sign-off.

| Field | Type | Notes |
|---|---|---|
| id | uuid, PK | |
| instrument_version_id | uuid, FK to instrument_version | |
| language | text | Language code the step applies to |
| step | text | forward_translation, reconciliation, back_translation, harmonisation, cognitive_debriefing, proof, screenshot_review |
| status | text | not_started, in_progress, complete, signed_off |
| performed_by | text | Name or role of the person who performed the step (demo data: role labels) |
| performed_at | timestamptz | |
| notes | text | |
| sign_off_by | text | Set when the step is signed off |
| sign_off_at | timestamptz | |
| created_at | timestamptz | |
| updated_at | timestamptz | |

## uat_script

A reusable user acceptance test script.

| Field | Type | Notes |
|---|---|---|
| id | uuid, PK | |
| study_id | uuid, FK to study | Nullable; null means a system-level script not tied to one study |
| script_code | text | For example UAT-001 |
| title | text | |
| module | text | The module under test, for example instrument_engine |
| steps | jsonb | Ordered test steps |
| expected_results | text | What a pass looks like |
| created_at | timestamptz | |
| updated_at | timestamptz | |

## uat_run

One execution of a UAT script.

| Field | Type | Notes |
|---|---|---|
| id | uuid, PK | |
| uat_script_id | uuid, FK to uat_script | |
| run_by | text | Name or role of the tester |
| run_at | timestamptz | |
| result | text | pass, fail, blocked |
| evidence_ref | text | Link or path to screenshots or logs evidencing the run |
| notes | text | |
| created_at | timestamptz | |

## device_register

One provisioned device (or BYOD enrolment record) tracked by a site.

| Field | Type | Notes |
|---|---|---|
| id | uuid, PK | |
| site_id | uuid, FK to site | |
| subject_id | uuid, FK to subject | Nullable while the device is in stock |
| device_type | text | For example tablet, phone, provisioned_handset |
| serial_number | text | Device serial or asset tag |
| status | text | in_stock, issued, returned, retired |
| issued_at | timestamptz | |
| returned_at | timestamptz | |
| created_at | timestamptz | |
| updated_at | timestamptz | |

## audit_log

Append-only audit trail. One row per create, update or delete on any business table. Written by trigger in the same transaction as the change.

| Field | Type | Notes |
|---|---|---|
| id | bigint, PK | Generated identity; ordering key for the trail |
| table_name | text | Table that changed |
| record_id | uuid | Id of the changed record |
| action | text | insert, update, delete |
| actor_id | uuid | Auth user who made the change; nullable for system actions |
| actor_role | text | Role of the actor at the time of the change |
| changed_at | timestamptz | Database timestamp of the change |
| before_state | jsonb | Row before the change; null on insert |
| after_state | jsonb | Row after the change; null on delete |

## Relationships at a glance

| From | To | Relationship |
|---|---|---|
| site.study_id | study | Many sites per study |
| subject.study_id, subject.site_id | study, site | Many subjects per study and site |
| instrument.study_id | study | Many instruments per study |
| instrument_version.instrument_id | instrument | Many versions per instrument (one per language and revision) |
| visit.study_id | study | Many visits per study |
| visit_window.visit_id, visit_window.subject_id | visit, subject | One window per visit per subject |
| response.subject_id, response.instrument_version_id, response.visit_id | subject, instrument_version, visit | Many responses per subject |
| translation_string.instrument_version_id | instrument_version | Many strings per version |
| translation_workflow_step.instrument_version_id | instrument_version | Many workflow steps per version |
| uat_script.study_id | study | Many scripts per study, or system-level when null |
| uat_run.uat_script_id | uat_script | Many runs per script |
| device_register.site_id, device_register.subject_id | site, subject | Many devices per site; a device is issued to at most one subject at a time |
| audit_log.record_id | any business table | Polymorphic by table_name; no foreign key by design |
