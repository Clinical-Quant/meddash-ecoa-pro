# Instrument engine - Meddash eCOA Pro

The instrument engine is the core of the system: it defines what an instrument is, decides which items a respondent sees, and computes scores from answers. It lives in `app/engine/` as pure TypeScript functions with no UI and no storage, so the patient app, the site portal and the sponsor view all run the same code and can never drift apart.

| File | Contents |
|---|---|
| `app/engine/types.ts` | The instrument definition format as TypeScript types |
| `app/engine/instrument.schema.json` | The same format as a JSON Schema (draft 2020-12) |
| `app/engine/runtime.ts` | Branching, scoring, validation and visit-window functions |
| `app/engine/engine.test.ts` | Tests, run with `node --test app/engine/engine.test.ts` (Node 24, no dependencies) |
| `demo-data/daily-symptom-diary.json` | Worked PRO demo instrument |
| `demo-data/clinician-functioning-rating.json` | Worked ClinRO demo instrument |

A definition is the content of the `structure` field of an `instrument_version` row (see [data-model.md](data-model.md)). Because a released version is immutable, every response can be re-scored later against the exact definition the subject saw.

## How an instrument is defined

An instrument definition carries:

| Part | Meaning |
|---|---|
| `instrumentId`, `name`, `type` | Which instrument row it belongs to; type is PRO, ClinRO, ObsRO or PerfO |
| `version` | Version number, language and status (draft, in_review, approved, released) |
| `items` | The questions, in presentation order |
| `scoring` | The scoring rules (see below) |
| `visitWindows` | When responses are accepted (see below) |

## Item types

| Type | Answer stored | Scored as |
|---|---|---|
| `likert` | The chosen option value | The option's `score` |
| `nrs` | A number between `min` and `max`, in `step` increments (numeric rating scale) | The number itself |
| `vas` | A number between `min` and `max` (visual analogue scale, `unit` labels the scale) | The number itself |
| `single-choice` | The chosen option value | The option's `score` |
| `multi-choice` | A list of option values | The sum of the chosen options' scores (an option without a score counts as 0) |
| `free-text` | Text | Not scored |
| `datetime` | An ISO timestamp string | Not scored |

Options are data: each has a stored `value`, a display `label`, and an optional numeric `score`. Two instruments can reuse the same scale (for example a 0-4 Likert set) by repeating the option list.

## Branching model

Branching is data, not code. Any item can carry a `visibleWhen` condition; without one it is always shown. A condition is one of:

| Kind | Meaning |
|---|---|
| `comparison` | Compare one item's answer with a value: `eq`, `neq`, `gt`, `gte`, `lt`, `lte` |
| `answered` | True when the named item has an answer |
| `all` / `any` | Every / at least one of a list of conditions holds |
| `not` | Negates one condition |

Rules of the model:

- A comparison against an unanswered item is false, so dependent items stay hidden until their controlling item is answered.
- Choice items store option values as strings. When the condition value is a number, a numeric-string answer (a Likert value `"1"`, say) is compared numerically. This is what makes a rule like "show the mobility aid item when mobility is 1 or below" work against stored Likert values.
- Ordering comparisons (`gt`, `gte`, `lt`, `lte`) on non-numeric values are false.
- Hidden items are ignored everywhere else: they are not required by validation and they drop out of scoring.

`visibleItems(definition, answers)` returns the items to present, in definition order, for the answers collected so far. The UI re-runs it on every answer change.

## Scoring model

A scoring rule names a set of items and how to combine them:

| Field | Meaning |
|---|---|
| `method` | `sum` or `mean` |
| `itemIds` | The items in the rule. Domain subscores are just rules over a subset of items |
| `reverseItemIds` | Items reversed before combining: `min + max - raw`, using the item's own score range. Used when one item runs in the opposite direction to the rest of the scale |
| `missingData` | For sums: `require-all` (default) scores only when every considered item is answered; `prorate` scales the answered sum up to the full item count. Means always average the answered items |
| `minItemsAnswered` | Below this many answered items the score is null (default 1) |
| `decimalPlaces` | Rounding of the reported score (default 2) |

Only visible items are considered. A rule reports its value (or null when it cannot be scored), how many items were answered, and how many were considered, so a null is always explainable. `computeScores` returns one result per rule, in definition order; the result is what lands in `response.score` (for the primary rule) and in exports.

`validateAnswers` checks a finished answer set: required visible items answered, NRS/VAS answers inside their scale bounds, and choice answers drawn from the defined options.

## Visit windows

A window spec says when an instrument may be completed, relative to a subject anchor date (for example the enrolment date):

| Field | Meaning |
|---|---|
| `visitId` | The visit the window belongs to |
| `dayOffset` | The nominal day, relative to the anchor date |
| `openBeforeDays` | The window opens this many days before the nominal day |
| `openAfterDays` | The window closes this many days after the nominal day |

`resolveWindow` turns a spec plus an anchor date into concrete timestamps - the start (UTC) of the opening day through the end (UTC) of the closing day - which is what gets stored per subject in a `visit_window` row. `checkVisitWindow` tests a submission timestamp against the spec and returns null (not a verdict) when the instrument defines no window for that visit. The MVP works in whole UTC days; site-local timezones are a deployment concern handled when responses are collected.

## Worked example: the daily symptom diary

From `demo-data/daily-symptom-diary.json`. Seven items: `pain_now` (NRS 0-10), then three items that exist only when pain is present - `pain_location` (multi-choice), `pain_interference` (Likert 0-4) and `worst_pain_time` (datetime), each with the condition `pain_now gt 0` - then `fatigue` (Likert 0-4), `sleep_quality` (single-choice, scored 0-4 from very poor to very good) and an optional free-text `day_note`.

Two scoring rules:

- `symptom_total`: sum of pain, interference and fatigue plus sleep quality **reversed** (good sleep must lower a symptom total), prorated, needing at least 3 answered items. Range 0-22.
- `pain_mean`: mean of the two pain items.

Take these answers:

| Item | Answer | Score used |
|---|---|---|
| pain_now | 6 | 6 |
| pain_location | back, leg | not in any rule |
| pain_interference | "3" (quite a bit) | 3 |
| fatigue | "2" (moderately) | 2 |
| sleep_quality | "good" | 3, reversed to 0 + 4 - 3 = 1 |
| worst_pain_time | 2026-12-06T14:30:00.000Z | not scored |
| day_note | "Felt better after lunch." | not scored |

Because pain is 6, all three pain follow-up items are visible. The scores: `symptom_total` = 6 + 3 + 2 + 1 = **12** (all four items answered, so proration changes nothing); `pain_mean` = (6 + 3) / 2 = **4.5**.

Change only `pain_now` to 0 and the follow-up items disappear: `pain_interference` drops out of both rules, so `pain_mean` becomes 0 over a single considered item, and `symptom_total` considers three items instead of four.

The diary also carries a window spec (nominal day 0, no early or late days): anchored on 2026-12-06, a submission at 2026-12-06T20:15:00.000Z is inside the window and one at 2026-12-07T00:30:00.000Z is outside it. Both cases, and every score above, are asserted in `app/engine/engine.test.ts`.
