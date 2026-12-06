# Traceability matrix - Meddash eCOA Pro

Each requirement area from the build plan (steps S1 to S5) traced to the UAT scripts that cover it (`uat/scripts/`) and to the automated tests behind those scripts. Execution state is as recorded in `uat/execution-log.md` for the run of 2026-12-06. Gaps are stated plainly at the end of each section - a requirement with no executed coverage says so.

## S1 - Foundation (architecture, data model, audit-trail design)

| Requirement | UAT scripts | Automated tests | State |
|---|---|---|---|
| Data model shapes are honoured by the modules built on them | UAT-PAT-02, UAT-SITE-01, UAT-SITE-03, UAT-I18N-01 | Response records, subject records and translation records in the patient, site and i18n suites are asserted against the data model shapes | Executed, pass |
| Audit trail: every change recorded with actor, timestamp, before and after | UAT-SITE-02, UAT-SITE-06 | app/site/site.test.ts - "withdrawal is reflected in the listing and in the audit trail" | Partial - see gaps |

Gaps:

- No UAT script executes against a live database. `db/schema.sql` is not covered by any automated test; the audit trigger in the schema is a stub and the row-level security policies are stubs, so database-level audit and access control are untested.
- UAT-SITE-06 (monitor review of the audit trail) is a manual script and has not been executed.

## S2 - Instrument engine (definition format, branching, scoring, visit windows)

| Requirement | UAT scripts | Automated tests | State |
|---|---|---|---|
| Branching logic shows and hides items by condition | UAT-ENG-01, UAT-ENG-02 | 3 branching tests in app/engine/engine.test.ts | Executed, pass |
| Scoring: sums, means, domain subscores, reversed items, missing-data rules | UAT-ENG-03 | 9 scoring tests in app/engine/engine.test.ts | Executed, pass |
| Visit windows resolve from the anchor date and bound submissions | UAT-ENG-04 | 3 visit window tests in app/engine/engine.test.ts | Executed, pass |
| Answer validation | UAT-ENG-05 | 3 validation tests in app/engine/engine.test.ts | Executed, pass |
| Definition fidelity to a source form | UAT-ENG-06 | None - human content review by design | Not executed - manual script |

Gaps:

- The definition format is verified as JSON structure and runtime behaviour. Nothing renders an instrument on screen in the MVP, so item presentation (including VAS rendering) has no coverage.
- UAT-ENG-06 has not been executed; no clinician has reviewed a definition against a source form.

## S3 - Patient app (diary entry, reminders, offline entry, compliance view)

| Requirement | UAT scripts | Automated tests | State |
|---|---|---|---|
| Diary task and completion flow produce a scored response record | UAT-PAT-01, UAT-PAT-02, UAT-PAT-03 | 3 tests in app/patient/patient.test.ts | Executed, pass |
| Offline entry: queue locally, sync in order, survive a failed sync | UAT-PAT-04 | 2 outbox tests in app/patient/patient.test.ts | Executed, pass (logic level) |
| Reminders at open, before close and after a missed window | UAT-PAT-05 | 1 reminder test in app/patient/patient.test.ts | Executed, pass |
| Compliance view | UAT-PAT-05 | 1 compliance test in app/patient/patient.test.ts | Executed, pass |
| Diary entry on a real device, offline then sync | UAT-PAT-06 | None - needs a device build | Not executed - manual script |

Gaps:

- The offline tests drive an injectable transport stand-in, not a network or a device. On-device behaviour (UAT-PAT-06) is uncovered until a device build exists.
- Reminders are computed values only. No notification is delivered anywhere in the MVP, so reminder delivery has no coverage.

## S4 - Site portal (subject management, ClinRO entry, query log)

| Requirement | UAT scripts | Automated tests | State |
|---|---|---|---|
| Subject enrolment, per-site listing, schedule states | UAT-SITE-01 | 1 test in app/site/site.test.ts | Executed, pass |
| Completion and withdrawal close-out with audit record | UAT-SITE-02 | 1 test in app/site/site.test.ts | Executed, pass |
| ClinRO entry with domain scoring, recorded as clinician | UAT-SITE-03, UAT-SITE-05 | 2 tests in app/site/site.test.ts | Executed, pass |
| Query log: raise, answer, close, status history | UAT-SITE-04 | 1 test in app/site/site.test.ts | Executed, pass |
| Monitor can reconstruct a subject's record end to end | UAT-SITE-06 | None - human review by design | Not executed - manual script |

Gaps:

- The query shape is a documented S4 extension in the TypeScript layer. The S1 data model has no query table and `db/schema.sql` is unchanged, so query persistence has no database coverage.
- UAT-SITE-06 has not been executed; no monitor review has taken place.

## S5 - Translation workflow (string management, ISPOR tracker, screenshot review)

| Requirement | UAT scripts | Automated tests | State |
|---|---|---|---|
| String extraction with stable keys per instrument version | UAT-I18N-01 | 1 test in app/i18n/i18n.test.ts | Executed, pass |
| ISPOR step order enforced; validated only at full completion; sign-off | UAT-I18N-02, UAT-I18N-03 | 2 tests in app/i18n/i18n.test.ts | Executed, pass |
| Screenshot-review checklist with sign-off gating | UAT-I18N-04 | 2 tests in app/i18n/i18n.test.ts | Executed, pass |
| Worked example (French demo diary) state reporting | UAT-I18N-05 | 1 test in app/i18n/i18n.test.ts | Executed, pass |
| Cognitive debriefing with a native speaker | UAT-I18N-06 | None - human linguistic review by design | Not executed - manual script |

Gaps:

- The screenshot checklist shape is a documented S5 extension; the S1 data model has no checklist table, so checklist persistence has no database coverage. The workflow step list also extends the schema enum with one value (`clinician_review`), recorded in docs/translation-workflow.md; the schema itself is unchanged.
- Only one target language (French) exists as a worked example. No second language has been extracted or tracked.
- UAT-I18N-06 has not been executed; the French demo translation was produced for the MVP and has had no native-speaker debriefing.

## Summary

| Area | Scripts | Executed and pass | Not executed (manual) |
|---|---|---|---|
| Instrument engine (S2) | 6 | 5 | 1 |
| Patient app (S3) | 6 | 5 | 1 |
| Site portal (S4) | 6 | 5 | 1 |
| Translation workflow (S5) | 6 | 5 | 1 |
| Foundation (S1) | covered through the module scripts above | partial | database-level coverage absent |

36 automated tests sit behind the 20 executed scripts: engine 18, patient 7, site 5, translation 6 - all passing in the run of 2026-12-06 recorded in `uat/execution-log.md`. S6 (this kit) is the step that produced this matrix; S7 and S8 are not yet built and have no coverage to trace.
