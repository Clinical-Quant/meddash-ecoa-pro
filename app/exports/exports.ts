// Data exports for Meddash eCOA Pro (S7).
//
// Four exports, all generated from response records of the S3/S4 shape
// (app/patient/session.ts) plus a small context that resolves the ids on
// those records to the codes and names a data transfer needs:
//
// - Flat CSV: one row per response, one column per scoring rule.
// - Long CSV: one row per item answer.
// - SDTM-shaped QS CSV: one row per item answer in the style of the CDISC
//   SDTM Questionnaires domain. This is an educational mapping, NOT a
//   validated CDISC submission dataset - see docs/data-exports.md.
// - eTMF index CSV: the study's document artefacts in a TMF
//   reference-model style index.
//
// Pure functions, no dependencies beyond the engine runtime (used for
// per-item scores, so an export can never disagree with the scoring that
// produced the response record).

import { itemScore } from "../engine/runtime.ts";
import type {
  AnswerValue,
  InstrumentDefinition,
  InstrumentType,
  Item,
} from "../engine/types.ts";
import type { ResponseRecord } from "../patient/session.ts";
import { toCsv } from "./csv.ts";

/** What the context knows about one subject: their code and their site. */
export interface ExportSubject {
  subjectCode: string;
  siteNumber: string;
}

/** What the context knows about one instrument version. */
export interface ExportInstrumentVersion {
  instrumentId: string;
  name: string;
  type: InstrumentType;
  versionNumber: number;
  language: string;
  definition: InstrumentDefinition;
}

/**
 * The lookup context an export runs against: the study identifier used as
 * STUDYID, subjects by subject id, instrument versions by version id, and
 * visit names by visit id. In a deployment this is built from the study,
 * subject, site, instrument_version and visit tables; the demo study in
 * demo-data/demo-responses.json carries the same fields.
 */
export interface ExportContext {
  studyId: string;
  subjects: Record<string, ExportSubject>;
  instrumentVersions: Record<string, ExportInstrumentVersion>;
  visits: Record<string, { name: string }>;
}

interface Resolved {
  record: ResponseRecord;
  subject: ExportSubject;
  version: ExportInstrumentVersion;
  visitName: string;
}

function resolve(record: ResponseRecord, context: ExportContext): Resolved {
  const subject = context.subjects[record.subjectId];
  if (!subject) throw new Error(`Export context has no subject ${record.subjectId}`);
  const version = context.instrumentVersions[record.instrumentVersionId];
  if (!version) {
    throw new Error(`Export context has no instrument version ${record.instrumentVersionId}`);
  }
  const visitName = record.visitId
    ? (context.visits[record.visitId]?.name ?? record.visitId)
    : "";
  return { record, subject, version, visitName };
}

/** Deterministic export order: submission time, then record id. */
function sorted(records: ResponseRecord[]): ResponseRecord[] {
  return [...records].sort((a, b) => {
    const at = a.submittedAt ?? a.createdAt;
    const bt = b.submittedAt ?? b.createdAt;
    if (at !== bt) return at < bt ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });
}

function formatNumber(value: number | null): string {
  return value === null ? "" : String(value);
}

/** The stored answer as transfer text: lists join with "; ", numbers as-is. */
function answerText(value: AnswerValue): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.join("; ");
  return String(value);
}

/** The display label(s) for a choice answer; empty for non-choice items. */
function answerLabel(item: Item, value: AnswerValue): string {
  if (!item.options) return "";
  const values = Array.isArray(value) ? value : [value];
  const labels: string[] = [];
  for (const v of values) {
    const option = item.options.find((o) => o.value === v);
    if (option) labels.push(option.label);
  }
  return labels.join("; ");
}

/** The answered items of a record, in definition order. */
function answeredItems(resolved: Resolved): { item: Item; value: AnswerValue }[] {
  const out: { item: Item; value: AnswerValue }[] = [];
  for (const item of resolved.version.definition.items) {
    const value = resolved.record.answers[item.id];
    if (value !== undefined) out.push({ item, value });
  }
  return out;
}

export const FLAT_HEADER = [
  "response_id",
  "subject_code",
  "site_number",
  "instrument",
  "instrument_version",
  "visit",
  "submitted_by_role",
  "status",
  "submitted_at",
  "score",
];

/**
 * Flat export: one row per response. After the fixed columns, one column
 * per scoring rule (`score_<rule id>`) covering every rule of every
 * instrument in the record set, in first-seen order; a response carries a
 * value only in its own instrument's rule columns. Every record passed in
 * is exported, whatever its status - filtering for analysis is the
 * receiver's decision, and the status column travels with the row.
 */
export function toFlatCsv(records: ResponseRecord[], context: ExportContext): string {
  const resolved = sorted(records).map((r) => resolve(r, context));
  const ruleIds: string[] = [];
  for (const r of resolved) {
    for (const rule of r.version.definition.scoring) {
      if (!ruleIds.includes(rule.id)) ruleIds.push(rule.id);
    }
  }
  const header = [...FLAT_HEADER, ...ruleIds.map((id) => `score_${id}`)];
  const rows = resolved.map(({ record, subject, version, visitName }) => {
    const byRule = new Map(record.scores.map((s) => [s.ruleId, s.value]));
    return [
      record.id,
      subject.subjectCode,
      subject.siteNumber,
      version.name,
      version.versionNumber,
      visitName,
      record.submittedByRole,
      record.status,
      record.submittedAt ?? "",
      formatNumber(record.score),
      ...ruleIds.map((id) => formatNumber(byRule.get(id) ?? null)),
    ];
  });
  return toCsv(header, rows);
}

export const LONG_HEADER = [
  "response_id",
  "subject_code",
  "site_number",
  "instrument",
  "visit",
  "item_id",
  "item_label",
  "item_type",
  "answer_value",
  "answer_label",
  "item_score",
];

/**
 * Long export: one row per item answer, in definition item order within
 * each response. `answer_value` is the stored value (option values for
 * choice items, lists joined with "; "); `answer_label` carries the
 * display label(s) for choice items; `item_score` is the engine's numeric
 * contribution of the item, empty where the item type carries no score.
 */
export function toLongCsv(records: ResponseRecord[], context: ExportContext): string {
  const rows: (string | number)[][] = [];
  for (const r of sorted(records).map((rec) => resolve(rec, context))) {
    for (const { item, value } of answeredItems(r)) {
      rows.push([
        r.record.id,
        r.subject.subjectCode,
        r.subject.siteNumber,
        r.version.name,
        r.visitName,
        item.id,
        item.label,
        item.type,
        answerText(value),
        answerLabel(item, value),
        formatNumber(itemScore(item, value)),
      ]);
    }
  }
  return toCsv(LONG_HEADER, rows);
}

/**
 * Derive an SDTM-style QSTESTCD from an item id: uppercase, strip every
 * non-alphanumeric character, truncate to the 8-character SDTM limit.
 * Documented in docs/data-exports.md; a production mapping would assign
 * controlled terminology codes by hand instead of deriving them.
 */
export function toTestCd(itemId: string): string {
  return itemId.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
}

export const QS_HEADER = [
  "STUDYID",
  "DOMAIN",
  "USUBJID",
  "QSSEQ",
  "QSCAT",
  "QSTESTCD",
  "QSTEST",
  "QSORRES",
  "QSSTRESC",
  "VISIT",
  "QSDTC",
];

/**
 * SDTM-shaped QS export: one row per item answer for submitted and locked
 * responses only (drafts and queried records are not transfer data).
 * USUBJID is STUDYID joined to the subject code. QSSEQ numbers the rows
 * per subject and questionnaire category. QSORRES is the result as
 * collected (option labels for choice items); QSSTRESC is the numeric
 * score as character text where the item carries one, else QSORRES.
 *
 * This dataset is SDTM-shaped for education and inspection. It is NOT a
 * validated CDISC submission dataset: no controlled terminology review,
 * no define.xml, no conformance checks have been performed.
 */
export function toSdtmQsCsv(records: ResponseRecord[], context: ExportContext): string {
  const transferable = records.filter(
    (r) => r.status === "submitted" || r.status === "locked",
  );
  const resolved = sorted(transferable).map((r) => resolve(r, context));
  const sequences = new Map<string, number>();
  const rows: (string | number)[][] = [];
  for (const r of resolved) {
    const usubjid = `${context.studyId}-${r.subject.subjectCode}`;
    const qscat = r.version.name;
    const key = `${usubjid}|${qscat}`;
    for (const { item, value } of answeredItems(r)) {
      const seq = (sequences.get(key) ?? 0) + 1;
      sequences.set(key, seq);
      const orres = item.options ? answerLabel(item, value) : answerText(value);
      const score = itemScore(item, value);
      rows.push([
        context.studyId,
        "QS",
        usubjid,
        seq,
        qscat,
        toTestCd(item.id),
        item.label,
        orres,
        score === null ? orres : String(score),
        r.visitName,
        r.record.submittedAt ?? "",
      ]);
    }
  }
  return toCsv(QS_HEADER, rows);
}

/** One document artefact in the eTMF index. */
export interface EtmfArtefact {
  /** TMF zone, for example "05 Data Management". */
  zone: string;
  /** TMF section within the zone. */
  section: string;
  /** Artefact name as filed. */
  artefact: string;
  /** Version as filed, for example "1.0". */
  version: string;
  /** Filing date, ISO date. */
  date: string;
  /** Where the artefact lives: a repository path or URL. */
  location?: string;
}

export const ETMF_HEADER = ["zone", "section", "artefact", "version", "date", "location"];

/**
 * eTMF index export: the study's document artefacts in a TMF
 * reference-model style index (zone, section, artefact, version, date).
 * The zone and section names follow the TMF Reference Model structure in
 * simplified form; the index lists artefacts, it does not hold them.
 */
export function toEtmfIndexCsv(artefacts: EtmfArtefact[]): string {
  const rows = artefacts.map((a) => [
    a.zone,
    a.section,
    a.artefact,
    a.version,
    a.date,
    a.location ?? "",
  ]);
  return toCsv(ETMF_HEADER, rows);
}
