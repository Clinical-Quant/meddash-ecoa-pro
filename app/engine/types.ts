// Instrument definition types for the Meddash eCOA Pro instrument engine.
//
// An instrument definition is data, not code. It is the TypeScript shape of
// the JSON stored in the `structure` field of an instrument_version row
// (see docs/data-model.md): items, response scales, branching logic and the
// scoring rule. A released instrument_version is immutable, so a response
// always points at the exact definition the subject saw.

export type InstrumentType = "PRO" | "ClinRO" | "ObsRO" | "PerfO";

export type ItemType =
  | "likert"
  | "nrs"
  | "vas"
  | "single-choice"
  | "multi-choice"
  | "free-text"
  | "datetime";

export interface ChoiceOption {
  /** Stored answer value for this option. */
  value: string;
  /** Text shown to the respondent. */
  label: string;
  /** Numeric contribution of this option when the item is scored. */
  score?: number;
}

export type ComparisonOperator = "eq" | "neq" | "gt" | "gte" | "lt" | "lte";

/**
 * Branching rule, expressed as data. An item with a `visibleWhen` condition
 * is shown only when the condition evaluates to true against the answers
 * collected so far. Conditions compose with all / any / not.
 */
export type Condition =
  | {
      kind: "comparison";
      itemId: string;
      operator: ComparisonOperator;
      value: number | string;
    }
  | { kind: "answered"; itemId: string }
  | { kind: "all"; conditions: Condition[] }
  | { kind: "any"; conditions: Condition[] }
  | { kind: "not"; condition: Condition };

export interface Item {
  id: string;
  type: ItemType;
  label: string;
  required?: boolean;
  /** Options for likert, single-choice and multi-choice items. */
  options?: ChoiceOption[];
  /** Scale bounds for nrs and vas items. */
  min?: number;
  max?: number;
  /** Scale increment for nrs and vas items. */
  step?: number;
  /** Display unit, for example "cm" on a vas. */
  unit?: string;
  /** Branching rule. Absent means the item is always visible. */
  visibleWhen?: Condition;
}

export interface ScoringRule {
  id: string;
  label: string;
  method: "sum" | "mean";
  itemIds: string[];
  /** Items whose numeric score is reversed (min + max - raw) before combining. */
  reverseItemIds?: string[];
  /**
   * How a sum handles unanswered items. "require-all" (the default) returns
   * null unless every considered item is answered. "prorate" scales the sum
   * of the answered items up to the full item count. Means always average
   * the answered items.
   */
  missingData?: "require-all" | "prorate";
  /** Below this many answered items the score is null. Default 1. */
  minItemsAnswered?: number;
  /** Rounding for the reported score. Default 2. */
  decimalPlaces?: number;
}

/**
 * A visit window expressed relative to a subject anchor date (for example
 * the enrolment date). The concrete opens_at / closes_at timestamps of a
 * visit_window row are derived from this spec per subject.
 */
export interface VisitWindowSpec {
  visitId: string;
  /** Nominal day relative to the anchor date. */
  dayOffset: number;
  /** The window opens this many days before the nominal day. */
  openBeforeDays: number;
  /** The window closes this many days after the nominal day. */
  openAfterDays: number;
}

export interface InstrumentDefinition {
  /** Maps to the id of the instrument row this definition belongs to. */
  instrumentId: string;
  name: string;
  type: InstrumentType;
  version: {
    versionNumber: number;
    language: string;
    status: "draft" | "in_review" | "approved" | "released";
  };
  items: Item[];
  scoring: ScoringRule[];
  visitWindows?: VisitWindowSpec[];
}

/** One answer. Choice items store option values; multi-choice stores a list. */
export type AnswerValue = number | string | string[] | null;

export type AnswerSet = Record<string, AnswerValue>;

export interface ScoreResult {
  ruleId: string;
  label: string;
  /** Null when the rule cannot be scored from the answers given. */
  value: number | null;
  itemsAnswered: number;
  /** Items in the rule that exist in the definition and are visible. */
  itemsConsidered: number;
}

export interface ResolvedWindow {
  /** ISO timestamp, UTC, start of the opening day. */
  opensAt: string;
  /** ISO timestamp, UTC, end of the closing day. */
  closesAt: string;
}
