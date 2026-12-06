# UAT execution log - Meddash eCOA Pro

One row per script in the library (`uat/scripts/`), shaped on the `uat_run` table in the data model: script, run by, run date, result, evidence reference, notes. A row is recorded only for an execution that actually happened. Scripts that have never been run carry the result "not executed - manual script" - they are never recorded as passed.

## Run record - 2026-12-06

| Field | Value |
|---|---|
| Run date | 2026-12-06 |
| Run by | automated suite (the four module test suites, executed for this log) |
| Runner | Node v24.22.1 built-in test runner (`node --test`), no dependencies |
| Suites executed | `app/engine/engine.test.ts` - 18 tests, 18 pass, 0 fail |
| | `app/patient/patient.test.ts` - 7 tests, 7 pass, 0 fail |
| | `app/site/site.test.ts` - 5 tests, 5 pass, 0 fail |
| | `app/i18n/i18n.test.ts` - 6 tests, 6 pass, 0 fail |
| Totals | 36 automated tests executed, 36 pass, 0 fail |
| Script outcome | 24 scripts in the library: 20 executed through the automated suites, all pass; 4 not executed (manual scripts, listed at the end) |

## Executed scripts

| Script | Result | Evidence (test file - test name) | Notes |
|---|---|---|---|
| UAT-ENG-01 | pass | app/engine/engine.test.ts - "branching: pain of 0 hides the pain follow-up items" | |
| UAT-ENG-02 | pass | app/engine/engine.test.ts - "branching: pain above 0 shows the pain follow-up items"; "branching: ClinRO mobility aid shows only at mobility 1 or below" | |
| UAT-ENG-03 | pass | app/engine/engine.test.ts - "scoring: symptom total sums with the sleep item reversed"; "scoring: pain domain mean averages the two pain items"; "scoring: prorated sum scales up when one item is missing"; "scoring: sum is null below the minimum answered count"; "scoring: hidden items drop out of a mean"; "scoring: ClinRO domain means"; "scoring: ClinRO functioning total is a require-all sum"; "scoring: require-all sum is null when an item is missing, mean still scores"; "scoring: a single-choice answer contributes its option score" | Expected scores hand-computed from the definitions |
| UAT-ENG-04 | pass | app/engine/engine.test.ts - "visit window: a same-day diary timestamp is inside, the next day is outside"; "visit window: Week 4 spec resolves to a 7-day span around day 28"; "visit window: an undefined visit returns null, not a verdict" | |
| UAT-ENG-05 | pass | app/engine/engine.test.ts - "validation: a complete diary answer set passes"; "validation: an out-of-range NRS answer is reported"; "validation: a missing required answer is reported, hidden items are not required" | |
| UAT-PAT-01 | pass | app/patient/patient.test.ts - "diary task is upcoming before the window, open inside it, closed after it" | |
| UAT-PAT-02 | pass | app/patient/patient.test.ts - "completion steps through visible items only and produces a scored response record" | Expected scores 12 and 4.5, hand-computed |
| UAT-PAT-03 | pass | app/patient/patient.test.ts - "submission after the window closes is rejected" | |
| UAT-PAT-04 | pass | app/patient/patient.test.ts - "offline outbox holds two responses and drains them in order on sync"; "outbox stops at the first failure and the rest stay queued for the next sync" | Transport is an injectable stand-in; see UAT-PAT-06 for the on-device gap |
| UAT-PAT-05 | pass | app/patient/patient.test.ts - "reminders fire at open, before close, and after a missed window"; "compliance: 4 scheduled, 3 completed, 1 missed is 75 percent" | Reminders are computed, not delivered; no notification service exists in the MVP |
| UAT-SITE-01 | pass | app/site/site.test.ts - "enrolment and listing by site, with schedule states" | |
| UAT-SITE-02 | pass | app/site/site.test.ts - "withdrawal is reflected in the listing and in the audit trail" | Audit record is the application-level audit-shaped trail; the database audit trigger is still a stub (S1) |
| UAT-SITE-03 | pass | app/site/site.test.ts - "ClinRO completion scores the three domains and the total, as clinician" | Expected scores hand-computed |
| UAT-SITE-04 | pass | app/site/site.test.ts - "a query is raised, answered and closed, with its status history" | Query shape is the documented S4 extension |
| UAT-SITE-05 | pass | app/site/site.test.ts - "a ClinRO submission after the window closes is rejected" | |
| UAT-I18N-01 | pass | app/i18n/i18n.test.ts - "extraction produces the expected key set and count for the demo diary" | 30 keys, hand-counted |
| UAT-I18N-02 | pass | app/i18n/i18n.test.ts - "workflow step order is enforced: step 3 cannot move before step 2 completes" | |
| UAT-I18N-03 | pass | app/i18n/i18n.test.ts - "validated flag is set only at full completion, then sign-off stamps every step" | |
| UAT-I18N-04 | pass | app/i18n/i18n.test.ts - "screenshot_review cannot complete without a signed-off checklist"; "screenshot sign-off is blocked while a fail stands and allowed once resolved" | Checklist shape is the documented S5 extension |
| UAT-I18N-05 | pass | app/i18n/i18n.test.ts - "demo fixture loads and reports its mid-state correctly" | |

## Not executed - manual scripts

These scripts require a human (a clinician reviewer, a provisioned device, a monitor, a native speaker). They have not been run, and no pass is claimed for them.

| Script | Result | Why it has not been run |
|---|---|---|
| UAT-ENG-06 | not executed - manual script | Needs a clinician reviewer working from a paper source form; none assigned for the MVP |
| UAT-PAT-06 | not executed - manual script | Needs a device build of the patient app on a provisioned handset; the MVP has no device build |
| UAT-SITE-06 | not executed - manual script | Needs a reviewer acting as study monitor; none assigned for the MVP |
| UAT-I18N-06 | not executed - manual script | Needs a native-speaker reviewer for the target language; none assigned for the MVP |

## Blank run record template

Copy this block for each future execution, one per script run, and file it with the study records. It mirrors the `uat_run` table: uat_script_id, run_by, run_at, result (pass, fail, blocked), evidence_ref, notes.

```
script_code:
run_by:
run_at:
result:
evidence_ref:
notes:
```
