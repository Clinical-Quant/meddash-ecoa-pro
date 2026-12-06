// Screenshot review for the Meddash eCOA Pro translation workflow.
//
// A translated instrument is reviewed the way a respondent will actually
// see it: as rendered screens. The screenshot review walks a fixed set of
// checks over the target-language build - text truncation, line breaks,
// character set rendering, right-to-left layout where the language needs
// it, branching visibility unchanged against the source, and scoring
// labels - and the language version cannot be signed off while any check
// is unreviewed or failing.
//
// The S1 data model folds the screenshot review into the
// translation_workflow_step table as the screenshot_review step, so there
// is no checklist table in db/schema.sql. The checklist shape below is a
// documented S5 extension in the TypeScript layer only - see
// docs/translation-workflow.md. It follows the model's conventions: UUID
// primary key, UTC timestamps, and the sign-off recorded on the record.

export type ScreenshotCheckKey =
  | "truncation"
  | "line_breaks"
  | "character_set"
  | "rtl_layout"
  | "branching_visibility"
  | "scoring_labels";

export type ScreenshotCheckResult = "pass" | "fail" | "na";

export interface ScreenshotCheckDefinition {
  key: ScreenshotCheckKey;
  label: string;
  description: string;
}

/** The standard checks, in review order. */
export const SCREENSHOT_CHECKS: readonly ScreenshotCheckDefinition[] = [
  {
    key: "truncation",
    label: "No truncated text",
    description:
      "No label, instruction or option is cut off at any supported screen size.",
  },
  {
    key: "line_breaks",
    label: "Line breaks are clean",
    description:
      "Wrapped text breaks at word boundaries and never splits a word or a number from its unit.",
  },
  {
    key: "character_set",
    label: "Character set renders correctly",
    description:
      "Accents, diacritics and special characters of the target language render as intended, with no missing-glyph boxes.",
  },
  {
    key: "rtl_layout",
    label: "Right-to-left layout",
    description:
      "For right-to-left languages the layout mirrors correctly; mark na for left-to-right languages.",
  },
  {
    key: "branching_visibility",
    label: "Branching visibility unchanged",
    description:
      "Items appear and hide under exactly the same conditions as in the source-language version.",
  },
  {
    key: "scoring_labels",
    label: "Scoring labels correct",
    description:
      "Score-bearing labels (scale anchors, option wording tied to scoring) match the approved translation.",
  },
];

/** Language codes written right to left, for the rtl_layout check. */
export const RTL_LANGUAGES: readonly string[] = ["ar", "fa", "he", "ur"];

export function isRtlLanguage(language: string): boolean {
  return RTL_LANGUAGES.includes(language.toLowerCase());
}

export interface ScreenshotCheckItem {
  key: ScreenshotCheckKey;
  label: string;
  /** Null until a reviewer records a result. */
  result: ScreenshotCheckResult | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  notes: string | null;
}

/**
 * One screenshot-review checklist for one instrument version in one
 * language (S5 extension shape, not an S1 table).
 */
export interface ScreenshotChecklist {
  id: string;
  instrumentVersionId: string;
  language: string;
  items: ScreenshotCheckItem[];
  signedOffBy: string | null;
  signedOffAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateChecklistOptions {
  instrumentVersionId: string;
  language: string;
  nowIso: string;
  id?: string;
}

/** A fresh checklist with every standard check unreviewed. */
export function createScreenshotChecklist(
  options: CreateChecklistOptions,
): ScreenshotChecklist {
  return {
    id: options.id ?? globalThis.crypto.randomUUID(),
    instrumentVersionId: options.instrumentVersionId,
    language: options.language,
    items: SCREENSHOT_CHECKS.map((check) => ({
      key: check.key,
      label: check.label,
      result: null,
      reviewedBy: null,
      reviewedAt: null,
      notes: null,
    })),
    signedOffBy: null,
    signedOffAt: null,
    createdAt: options.nowIso,
    updatedAt: options.nowIso,
  };
}

export interface RecordCheckResultInput {
  byRole: string;
  at: string;
  notes?: string;
}

/**
 * Record (or re-record) one check result. Re-recording is how a fail gets
 * resolved: the reviewer fixes the build and records the new result over
 * the old one. A signed-off checklist is closed to further edits.
 */
export function recordCheckResult(
  checklist: ScreenshotChecklist,
  key: ScreenshotCheckKey,
  result: ScreenshotCheckResult,
  input: RecordCheckResultInput,
): ScreenshotCheckItem {
  if (checklist.signedOffAt !== null) {
    throw new Error("Checklist is already signed off");
  }
  const item = checklist.items.find((i) => i.key === key);
  if (!item) throw new Error(`Unknown screenshot check: ${key}`);
  item.result = result;
  item.reviewedBy = input.byRole;
  item.reviewedAt = input.at;
  item.notes = input.notes ?? item.notes;
  checklist.updatedAt = input.at;
  return item;
}

/**
 * A checklist can be signed off only when every check has a result and no
 * check is failing. An unreviewed check blocks sign-off just as a fail
 * does: silence is not a pass.
 */
export function canSignOffChecklist(checklist: ScreenshotChecklist): boolean {
  return checklist.items.every(
    (item) => item.result !== null && item.result !== "fail",
  );
}

export function isChecklistSignedOff(
  checklist: ScreenshotChecklist,
): boolean {
  return checklist.signedOffAt !== null;
}

/** Sign the checklist off. Throws while any check is unreviewed or failing. */
export function signOffChecklist(
  checklist: ScreenshotChecklist,
  input: { by: string; at: string },
): ScreenshotChecklist {
  if (isChecklistSignedOff(checklist)) {
    throw new Error("Checklist is already signed off");
  }
  const failing = checklist.items
    .filter((item) => item.result === "fail")
    .map((item) => item.key);
  if (failing.length > 0) {
    throw new Error(
      `Cannot sign off: failing checks stand (${failing.join(", ")})`,
    );
  }
  const unreviewed = checklist.items
    .filter((item) => item.result === null)
    .map((item) => item.key);
  if (unreviewed.length > 0) {
    throw new Error(
      `Cannot sign off: unreviewed checks remain (${unreviewed.join(", ")})`,
    );
  }
  checklist.signedOffBy = input.by;
  checklist.signedOffAt = input.at;
  checklist.updatedAt = input.at;
  return checklist;
}
