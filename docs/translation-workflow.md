# Translation workflow - Meddash eCOA Pro (S5)

The translation workflow turns a source-language instrument into a validated target-language version, following the ISPOR linguistic validation process. It has three parts, all in `app/i18n/`:

| Part | File | What it does |
|---|---|---|
| String extraction | `app/i18n/strings.ts` | Pulls every translatable string out of an instrument definition into `translation_string` records |
| ISPOR tracker | `app/i18n/workflow.ts` | Moves one language version through the ISPOR steps in fixed order, with a validated flag and a final sign-off |
| Screenshot review | `app/i18n/screenshot.ts` | The rendered-screen checklist for a language version, with its own sign-off |

A worked example ships in `demo-data/daily-symptom-diary-fr-translation.json`: the demo daily symptom diary extracted for French, fully translated, with the workflow at a mid-state and the checklist partially completed. It was produced by running the modules in this step over the diary, so it cannot drift from the code.

## String extraction

An instrument definition (the S2 format, the content of `instrument_version.structure`) carries its text inline. `extractStrings` walks the definition and emits one record per string, in a stable order, each with a stable key derived from the item and option ids:

| String class | Key | Source in the definition |
|---|---|---|
| Instrument title | `instrument.title` | The instrument `name` |
| Item label | `item.<itemId>.label` | The item `label` |
| Item instructions | `item.<itemId>.instructions` | The item `instructions`, when the definition carries one (a field the S2 format reserves; extraction picks it up when present) |
| Option label | `item.<itemId>.option.<value>.label` | Each choice option's `label` |

Because the keys are derived from ids, the same definition always produces the same key set: the demo diary produces 30 strings (1 title, 7 item labels, 22 option labels). A translation file is a map from string key to translated text; `applyTranslations` fills the records in and moves them to status `translated`, and throws on a key that matches no extracted string, so a translation with nowhere to land surfaces as a defect instead of being dropped. Strings then move through `reviewed` and `approved` via `setStringStatus`, and `translationCoverage` counts a set by status.

Records are shaped like the `translation_string` table: the version reference is the target-language instrument version, `language` is the target language, and `sourceLanguage` is carried from the source version's definition (in the database it is the source version's language, not a column on `translation_string`).

## The ISPOR step tracker

One workflow per instrument version per language, with one `translation_workflow_step` record per step. The steps run in a fixed order, because each step works on the output of the one before it:

| Order | Step | What happens |
|---|---|---|
| 1 | forward_translation | Independent forward translation of every extracted string into the target language |
| 2 | reconciliation | The forward translations are merged into one reconciled version |
| 3 | back_translation | The reconciled version is translated back into the source language, blind to the original |
| 4 | harmonisation | The back translation is compared against the source and against other language versions; discrepancies are resolved |
| 5 | cognitive_debriefing | Target-language respondents work through the instrument and report what each item means to them |
| 6 | clinician_review | A clinician checks the debriefed version for clinical accuracy of wording |
| 7 | proof | Proofreading of the final text (the proofreading step) |
| 8 | screenshot_review | The rendered screens are reviewed and signed off (see the checklist below) |

The order is enforced in code: `startStep` and `completeStep` both refuse to move a step while any earlier step is incomplete, and a step must be started before it can complete. `isValidated` is true only when every step is complete - a version with one step in progress or untouched is not validated, whatever its other steps say. The final sign-off (`signOffWorkflow`) is a separate act on top of validation: it stamps every step record `signed_off` with the sign-off actor and time, using the data model's `sign_off_by` / `sign_off_at` fields.

Two mappings between this tracker and the S1 data model, stated plainly:

- The S1 step enum in `db/schema.sql` lists seven steps; this tracker adds `clinician_review` between `cognitive_debriefing` and `proof`, because the ISPOR sequence this module implements includes a clinician review pass. It is a TypeScript-layer extension of the enum, in the same spirit as the S4 query extension: when the schema is next revised, the step check constraint gains the one value. The remaining steps match the enum exactly, and the data model's `proof` is the proofreading step.
- Step statuses use the data model's enum: `not_started` (nothing begun), `in_progress`, `complete`, `signed_off`.

The screenshot_review step is wired to the checklist: completing it requires the signed-off screenshot checklist for the same instrument version and language, passed in by the caller. There is no way to complete the step on an unsigned or failing checklist.

## The screenshot-review checklist

The checklist reviews the translated instrument as rendered screens, over six standard checks:

| Check | What the reviewer confirms |
|---|---|
| truncation | No label, instruction or option is cut off at any supported screen size |
| line_breaks | Wrapped text breaks at word boundaries and never splits a word or a number from its unit |
| character_set | Accents, diacritics and special characters render as intended, with no missing-glyph boxes |
| rtl_layout | Right-to-left languages mirror correctly; reviewers mark this `na` for left-to-right languages |
| branching_visibility | Items appear and hide under exactly the same conditions as in the source-language version |
| scoring_labels | Score-bearing labels match the approved translation |

Each check is recorded `pass`, `fail` or `na`, with the reviewer role and the time. A fail is resolved by fixing the build and re-recording the check. Sign-off requires every check recorded and none failing: an unreviewed check blocks sign-off just as a fail does, because silence is not a pass.

### The checklist shape is an S5 extension

The S1 data model folds the screenshot review into `translation_workflow_step` as the screenshot_review step, and `db/schema.sql` is unchanged by this step. The `ScreenshotChecklist` shape in `app/i18n/screenshot.ts` is a documented extension, written to the model's conventions (UUID primary key, UTC timestamps, the sign-off recorded on the record). When the schema is next revised, the natural landing spot is a `screenshot_checklist` table (one row per instrument version and language, with its sign-off fields) plus a `screenshot_check_item` table (check key, result, reviewer role, timestamps, notes), or the items held as a jsonb column on the checklist row. Until then the shape lives in the TypeScript layer only, and nothing in the database layer depends on it.

## Ties to the data model

| Workflow concept | Data model |
|---|---|
| TranslationString | `translation_string` table, field for field (camelCase in TypeScript); `sourceLanguage` is the source version's language, not a column |
| TranslationWorkflowStep | `translation_workflow_step` table, field for field; step list extends the S1 enum with `clinician_review` (see above) |
| Workflow validated flag | Derived: every `translation_workflow_step` for the version and language is complete or signed off |
| ScreenshotChecklist | S5 extension - no S1 table; see the extension note above |
| Demo fixture | `demo-data/daily-symptom-diary-fr-translation.json`: strings, workflow and checklist for the diary's French version, mid-state |
