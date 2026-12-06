# Patient app - Meddash eCOA Pro

The patient app is the diary completion flow a subject runs: see today's diary, answer what the instrument shows, submit inside the window, and have the response reach the study database even when the device is offline. It lives in `app/patient/` as dependency-light TypeScript modules over the S2 engine - the logic layer the patient view (React, per the architecture) will render. No UI, no storage and no network live here; every function takes the current time as an argument, so behaviour is deterministic and testable.

| File | Contents |
|---|---|
| `app/patient/session.ts` | Diary task, completion session, response record |
| `app/patient/outbox.ts` | Offline queue and sync |
| `app/patient/reminders.ts` | Schedule building and reminder computation |
| `app/patient/compliance.ts` | Compliance summary |
| `app/patient/patient.test.ts` | Tests, run with `node --test app/patient/patient.test.ts` (Node 24, no dependencies) |

## The diary task

A subject's day starts as a diary task: `createDiaryTask` takes the subject (id and code - codes only, never a name), the instrument version to present, the visit, the subject's anchor date and the instrument definition, and derives the concrete window from the definition's window spec with the engine's `resolveWindow`. That window is the `visit_window` row for this subject and visit (opens_at, closes_at). At any moment the task is in one of three states:

| State | Meaning |
|---|---|
| upcoming | The window has not opened yet |
| open | Inside the window; the diary can be completed |
| closed | The window has passed |

An instrument that defines no window for the visit produces an always-open task. A session can only be started on an open task.

## The completion flow

`startSession` opens a session on an open task. From there the flow is a loop over the engine:

1. `sessionItems` returns the items to present - the engine's `visibleItems` for the answers collected so far. Branching is the engine's, so the patient app can never show an item the definition hides.
2. `setAnswer` records one answer. It accepts only currently visible items; answering a hidden or unknown item throws, because on a real device that can only be a caller bug.
3. `validateSession` runs the engine's `validateAnswers` - required visible items answered, scale bounds respected, choice answers drawn from the defined options.
4. `submitSession` validates, checks the submission time against the task window with the engine's `isWithinWindow`, scores with `computeScores`, and produces the response record. Submitting after the window closes is rejected: a late diary is a missed diary (see compliance), not a backdated one.

The response record is shaped exactly like the `response` table in [data-model.md](data-model.md): subject, instrument version, visit, submitted_by_role (patient), answers, score, status (submitted), submitted_at, and the row audit fields created_at and updated_at. Two details matter:

- **Answers are pruned to visible items.** If a subject reports pain, answers the pain follow-ups, then corrects the pain answer to none, the follow-ups hide again. Their stale answers are dropped at submission, matching how the engine validates and scores (hidden items are ignored everywhere).
- **`score` is the primary rule; `scores` is every rule.** The first scoring rule of the definition is the headline figure that lands in response.score; the full per-rule results ride along so exports and reviewers see domain scores too.

The row-level before/after audit trail (the `audit_log` table) is written by the database layer when the record is stored, per the audit-trail-first design in [architecture.md](architecture.md) - not by this module.

## The offline outbox

Connectivity at a subject's home is not guaranteed, so submission and sending are separate steps. `submitSession` produces the record at completion time; `enqueueResponse` puts it in the outbox; `syncOutbox` sends queued records when connectivity returns.

Design points:

- **Completion time is sacred.** The record's submitted_at is when the diary was completed. Queueing and syncing are tracked on the outbox entry (queuedAt, syncedAt, attempts, lastError), never by rewriting the record.
- **Order is preserved.** The queue drains first-in, first-out, and stops at the first failure: the failed entry and everything behind it stay queued for the next sync. Responses are never reordered around a failure, because a study database should receive a subject's diaries in the order they were completed.
- **The transport is injected.** `syncOutbox` takes a send function that resolves on success and throws on failure. The module itself performs no network calls; a deployment injects the real API call, and tests inject a recorder or a failure to simulate being offline.
- **The shape is the persistence contract.** The outbox here is an in-memory structure; a deployment persists the same entries (local storage or a local database) so queued responses survive an app restart.

## Reminder rules

Reminders are computed, not sent: `dueReminders` takes the subject's schedule (concrete windows, built by `buildSchedule` from an instrument definition or `scheduleFromSpecs` from explicit specs - the same `visit_window` rows the diary task uses) and returns which reminders are due at a given moment. A deployment polls it and turns the result into notifications. Three kinds, each due inside its own interval:

| Kind | Due when | Meaning |
|---|---|---|
| window-open | From the window opening until it closes | Your diary is ready |
| pre-close | From the offset before the close until the close | Your diary window closes soon |
| window-missed | From the close onwards | Your diary window has closed |

The pre-close offset defaults to 240 minutes (4 hours) and is configurable; zero disables it. A visit the subject has already completed (passed in as `completedVisitIds`) raises no reminders at all. Asking twice inside one interval returns the same reminder twice, so the notification layer deduplicates against what it has already shown.

## Compliance definition

`computeCompliance` summarises one subject over a date range, over the same schedule entries. A scheduled window (one whose window overlaps the range) is:

| Outcome | Rule |
|---|---|
| completed | A response for that visit exists with status submitted, queried or locked (any non-draft status) |
| missed | The window has closed and no such response exists |
| pending | Otherwise: the window is still open, or has not opened, so the subject can still complete it |

The headline percentage is **completed / (completed + missed)**, to 2 decimal places - pending windows are excluded from the denominator rather than counted as failures, because a subject cannot be non-compliant with a window that has not closed. The summary also reports the raw counts (scheduled = completed + missed, completed, missed, pending) and the per-visit outcome list, and the percentage is null when no window in range has a decided outcome. Worked fixture from the tests: 4 scheduled windows, 3 completed, 1 missed gives 75 percent. Responses belonging to other subjects never count, matched on subject_id.
