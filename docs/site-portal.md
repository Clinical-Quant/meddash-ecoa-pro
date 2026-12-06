# Site portal - Meddash eCOA Pro

The site portal is what site staff and clinicians work in: enrol subjects, see who is due what, enter clinician-rated (ClinRO) assessments at visits, and run the data-query loop with the study team. It lives in `app/site/` as dependency-light TypeScript modules over the S2 engine and the S3 session module - the logic layer the site view (React, per the architecture) will render. No UI, no storage and no network live here; every function takes the current time as an argument, so behaviour is deterministic and testable.

| File | Contents |
|---|---|
| `app/site/subjects.ts` | Subject registry: enrolment, per-site listing with schedule state, completion and withdrawal, audit trail |
| `app/site/clinro.ts` | ClinRO completion flow, reusing the patient session module with submitted_by_role = clinician |
| `app/site/queries.ts` | Issue and data-query log: raise, answer, close, with a status history per query |
| `app/site/site.test.ts` | Tests, run with `node --test app/site/site.test.ts` (Node 24, no dependencies) |

## Subject management

`createRegistry` opens an empty registry: subject rows plus an audit trail, standing in for the `subject` and `audit_log` tables. `enrolSubject` adds one demo subject from a study, a site, a subject code and an anchor date. Subjects are codes only - the module has no field that could hold a name or any other PHI, matching the data model. The code must be unique within the study, as the `subject` table requires; the anchor date becomes `enrolled_on` and is the date visit windows resolve against. Enrolment appends an audit-shaped record (an insert with a null before state) to the registry trail.

`listSubjectsBySite` returns one site's subjects in enrolment order, each with their schedule state. Given the study's visit window specs (the same specs the instrument definitions carry) and the current time, each subject's windows are resolved from their own anchor date with the engine's `resolveWindow`, and each visit is in one of four states:

| State | Meaning |
|---|---|
| upcoming | The window has not opened yet |
| open | Inside the window; the assessment can be entered |
| completed | A response with a status other than draft exists for the visit |
| missed | The window has closed with no response |

A response counts toward completion whichever role submitted it, mirroring the compliance rule in the patient app.

`changeSubjectStatus` closes a subject out as completed or withdrawn. Only a screened or enrolled subject can be closed out; a completed or withdrawn subject is final. The change appends an audit-shaped update record carrying the row before and after the transition, so the listing and the trail always agree. In the deployed system the same trail is written by the database trigger described in [architecture.md](architecture.md); here the registry keeps it so the behaviour is testable without a database.

## ClinRO entry

A clinician rating a subject at a visit runs the same completion flow as a patient diary - the instrument decides what is visible, the engine validates and scores, the window is enforced at submission - so `app/site/clinro.ts` reuses the patient app's session module (`app/patient/session.ts`) directly rather than duplicating it. The task, session, item-stepping and validation functions are the session module's own, under portal names; the one behavioural difference is at submission, where the record is produced with `submitted_by_role` set to clinician. To make that possible the session module's response record now carries the data model's full role set (patient, clinician, observer), with patient remaining the default.

The record produced is shaped like the `response` table in [data-model.md](data-model.md): subject, instrument version, visit, submitted_by_role (clinician), answers pruned to the visible items, the primary rule's value in `score` and every rule result in `scores`, status submitted, and the row audit fields. The worked example in the tests uses the demo ClinRO instrument (`demo-data/clinician-functioning-rating.json`): domain means of 2.5, 3 and 2 and a functioning total of 15 for the hand-computed answer set, with the mobility-aid item correctly hidden at a mobility score of 2.

## Issue and query log

A data query is the study team's way of asking a site to clarify one piece of collected data. `raiseQuery` opens one against a subject, optionally narrowed to one response and to one item inside that response - a field-level query needs its response, so an item without a response is rejected. The query carries the question text and the raising role, and then moves through a fixed lifecycle:

| Transition | Function | Rule |
|---|---|---|
| (new) to open | `raiseQuery` | Starts the history |
| open to answered | `answerQuery` | Records the answer text and the answering role |
| answered to closed | `closeQuery` | The reviewer accepts the answer; an open query cannot be closed |

Every transition is appended to the query's `history` (status, timestamp, actor role, and the answer text on the answered transition), so the record shows the whole conversation, not just the end state. `listQueries` reads the log back, filterable by subject, response or status.

### The query shape is an S4 extension

The S1 data model has no query table, and `db/schema.sql` is unchanged by this step. The `DataQuery` shape in `app/site/queries.ts` is a documented extension, written to the model's conventions (UUID primary key, UTC timestamps, a status lifecycle, the trail kept with the record). When the schema is next revised, the natural landing spot is a `data_query` table with subject_id, a nullable response_id, a nullable item_id, query text, status (open, answered, closed), the raising, answering and closing roles and timestamps, and a history column or a companion `data_query_history` table mirroring `audit_log`. Until then the shape lives in the TypeScript layer only, and nothing in the database layer depends on it.

## Ties to the data model

| Portal concept | Data model |
|---|---|
| SubjectRecord | `subject` table, field for field (camelCase in TypeScript) |
| AuditRecord | `audit_log` row shape: table, record, action, actor and role, timestamp, before and after state |
| Schedule state per visit | Derived from `visit_window` (opens_at, closes_at) plus `response` existence, per subject |
| ClinroResponseRecord | `response` table with submitted_by_role = clinician |
| DataQuery | S4 extension - no S1 table; see the extension note above |
