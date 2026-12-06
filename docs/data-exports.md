# Data exports - Meddash eCOA Pro

The export module (`app/exports/`) turns response records - the `response` table shape produced by the patient app (S3) and the site portal (S4) - into the files a study team actually ships: flat and long CSV data transfers, an SDTM-shaped QS dataset, and an eTMF index. Exports are pure functions of the records plus an export context (the study identifier, and lookups from subject id to subject code and site, from instrument version id to the version and its definition, and from visit id to visit name). In a deployment the context is built from the study, subject, site, instrument_version and visit tables; the demo study in `demo-data/demo-responses.json` carries the same fields.

Per-item scores in every export come from the engine runtime itself, so an export can never disagree with the scoring that produced the response record.

## Flat CSV - one row per response

| Column | Content |
|---|---|
| response_id | The response record id |
| subject_code | Subject code (never a name) |
| site_number | The subject's site |
| instrument | Instrument name |
| instrument_version | Version number answered |
| visit | Visit name |
| submitted_by_role | patient, clinician or observer |
| status | draft, submitted, queried or locked |
| submitted_at | Submission timestamp (ISO, UTC) |
| score | The instrument's primary (first) scoring rule value |
| score_\<rule id\> | One column per scoring rule of every instrument in the record set, in first-seen order; a response carries values only in its own instrument's rule columns |

Every record passed in is exported, whatever its status. Filtering for analysis is the receiver's decision, and the status column travels with the row so the decision can be made at all.

## Long CSV - one row per item answer

| Column | Content |
|---|---|
| response_id, subject_code, site_number, instrument, visit | As in the flat export |
| item_id, item_label, item_type | The item answered, its label and its type |
| answer_value | The stored value: option values for choice items, lists joined with "; ", numbers as entered |
| answer_label | The display label(s) for choice items; empty otherwise |
| item_score | The engine's numeric contribution of the item; empty where the item type carries no score (free text, date/time) |

Rows follow definition item order within each response. Answers pruned by branching never reach a response record (S3), so they never reach an export: a subject who reported no pain has no pain-location row.

## QS CSV - SDTM-shaped, for education

One row per item answer for submitted and locked responses only - drafts and queried records are not transfer data. The columns follow the CDISC SDTM Questionnaires (QS) domain:

| Column | Mapping |
|---|---|
| STUDYID | The study protocol number from the export context |
| DOMAIN | Always QS |
| USUBJID | STUDYID joined to the subject code, for example DEMO-101-101-001 |
| QSSEQ | Sequence number per subject and questionnaire category, in submission order |
| QSCAT | The instrument (questionnaire) name |
| QSTESTCD | Derived from the item id: uppercase, non-alphanumerics stripped, truncated to the 8-character SDTM limit (pain_now becomes PAINNOW) |
| QSTEST | The item label |
| QSORRES | The result as collected: option labels for choice items, the entered value otherwise |
| QSSTRESC | The item's numeric score as character text where the item carries one; otherwise QSORRES |
| VISIT | The visit name |
| QSDTC | The submission timestamp |

**Honesty note.** This dataset is SDTM-shaped for education and inspection. It is NOT a validated CDISC submission dataset, and it must not be submitted to a regulator as one. A production mapping additionally requires, at minimum: QSTESTCD and QSTEST assigned from controlled terminology rather than derived, a define.xml, CDISC conformance checks (for example Pinnacle 21), and independent programming QC. The derivation also has a known flaw the tests make visible: distinct items can derive to the same code - in the demo ClinRO form, `mobility` and `mobility_aid` both derive to MOBILITY. Derived codes are a teaching device, not a mapping standard.

## eTMF index CSV

The study's document artefacts in a TMF reference-model style index:

| Column | Content |
|---|---|
| zone | TMF zone, for example 05 Data Management |
| section | Section within the zone |
| artefact | Artefact name as filed |
| version | Version as filed |
| date | Filing date (ISO date) |
| location | Where the artefact lives: a repository path or URL |

Zone and section names follow the TMF Reference Model structure in simplified form. The index lists artefacts; it does not hold them, and filing an artefact in the index is not the same as the quality review a real TMF undergoes.

## Running the exports

The exports run anywhere the modules run (Node 24, no dependencies). The test suite builds the demo study context from `demo-data/demo-responses.json` and exercises all four exports against hand-computed expectations:

```
node --test app/exports/exports.test.ts
```
