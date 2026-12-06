// Instrument engine runtime for Meddash eCOA Pro.
//
// Pure functions over an InstrumentDefinition and an AnswerSet: branching
// evaluation, per-item scoring, rule scoring, answer validation and visit
// window checks. No UI, no storage, no framework dependencies. The same
// functions run in the patient app, the site portal and the sponsor view,
// so what a subject sees and how a response is scored can never drift apart.

import type {
  AnswerSet,
  AnswerValue,
  Condition,
  InstrumentDefinition,
  Item,
  ResolvedWindow,
  ScoreResult,
  ScoringRule,
  VisitWindowSpec,
} from "./types.ts";

/** True when an answer counts as provided: not null, not empty text, not an empty list. */
export function isAnswered(value: AnswerValue | undefined): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === "string") return value.length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

/** A value as a number, when it is one or is a clean numeric string like "3". */
function asNumber(value: number | string): number | null {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim() !== "" && !Number.isNaN(Number(value))) {
    return Number(value);
  }
  return null;
}

/**
 * Evaluate a branching condition against the answers collected so far.
 * A comparison against an unanswered item is always false. Choice items
 * store option values as strings, so when the condition value is a number
 * a numeric-string answer (for example a Likert value "1") is compared
 * numerically; ordering comparisons on non-numeric values are false.
 */
export function evaluateCondition(condition: Condition, answers: AnswerSet): boolean {
  switch (condition.kind) {
    case "answered":
      return isAnswered(answers[condition.itemId]);
    case "comparison": {
      const actual = answers[condition.itemId];
      if (!isAnswered(actual) || Array.isArray(actual)) return false;
      const expected = condition.value;
      const actualNum = asNumber(actual);
      const expectedNum = asNumber(expected);
      const numeric = actualNum !== null && expectedNum !== null;
      switch (condition.operator) {
        case "eq":
          return numeric ? actualNum === expectedNum : actual === expected;
        case "neq":
          return numeric ? actualNum !== expectedNum : actual !== expected;
        case "gt":
          return numeric && actualNum > expectedNum;
        case "gte":
          return numeric && actualNum >= expectedNum;
        case "lt":
          return numeric && actualNum < expectedNum;
        case "lte":
          return numeric && actualNum <= expectedNum;
      }
      return false;
    }
    case "all":
      return condition.conditions.every((c) => evaluateCondition(c, answers));
    case "any":
      return condition.conditions.some((c) => evaluateCondition(c, answers));
    case "not":
      return !evaluateCondition(condition.condition, answers);
  }
}

/** True when the item is shown for the given answers. */
export function isItemVisible(item: Item, answers: AnswerSet): boolean {
  if (!item.visibleWhen) return true;
  return evaluateCondition(item.visibleWhen, answers);
}

/** The items to present, in definition order, for the given answers. */
export function visibleItems(definition: InstrumentDefinition, answers: AnswerSet): Item[] {
  return definition.items.filter((item) => isItemVisible(item, answers));
}

function findItem(definition: InstrumentDefinition, itemId: string): Item | undefined {
  return definition.items.find((item) => item.id === itemId);
}

/**
 * The numeric contribution of one item's answer, or null when the item is
 * not answered or its type carries no score (free-text, datetime).
 * Choice items contribute the score of the chosen option; multi-choice
 * sums the scores of the selected options (an option without a score
 * counts as 0). NRS and VAS items contribute the entered value.
 */
export function itemScore(item: Item, answer: AnswerValue | undefined): number | null {
  if (!isAnswered(answer)) return null;
  switch (item.type) {
    case "nrs":
    case "vas":
      return typeof answer === "number" ? answer : null;
    case "likert":
    case "single-choice": {
      const option = item.options?.find((o) => o.value === answer);
      return option && typeof option.score === "number" ? option.score : null;
    }
    case "multi-choice": {
      if (!Array.isArray(answer)) return null;
      let total = 0;
      for (const value of answer) {
        const option = item.options?.find((o) => o.value === value);
        if (option && typeof option.score === "number") total += option.score;
      }
      return total;
    }
    default:
      return null;
  }
}

/** The lowest and highest score an item can contribute, or null when unscored. */
export function itemScoreRange(item: Item): { min: number; max: number } | null {
  switch (item.type) {
    case "nrs":
    case "vas":
      if (typeof item.min === "number" && typeof item.max === "number") {
        return { min: item.min, max: item.max };
      }
      return null;
    case "likert":
    case "single-choice": {
      const scores = (item.options ?? [])
        .map((o) => o.score)
        .filter((s): s is number => typeof s === "number");
      if (scores.length === 0) return null;
      return { min: Math.min(...scores), max: Math.max(...scores) };
    }
    case "multi-choice": {
      const scores = (item.options ?? []).map((o) => (typeof o.score === "number" ? o.score : 0));
      if (scores.length === 0) return null;
      return { min: 0, max: scores.reduce((a, b) => a + b, 0) };
    }
    default:
      return null;
  }
}

function roundTo(value: number, decimalPlaces: number): number {
  const factor = 10 ** decimalPlaces;
  return Math.round(value * factor) / factor;
}

function scoreRule(
  definition: InstrumentDefinition,
  rule: ScoringRule,
  answers: AnswerSet,
): ScoreResult {
  const considered: Item[] = [];
  for (const itemId of rule.itemIds) {
    const item = findItem(definition, itemId);
    if (item && isItemVisible(item, answers)) considered.push(item);
  }

  const scores: number[] = [];
  for (const item of considered) {
    let score = itemScore(item, answers[item.id]);
    if (score !== null && rule.reverseItemIds?.includes(item.id)) {
      const range = itemScoreRange(item);
      if (range) score = range.min + range.max - score;
    }
    if (score !== null) scores.push(score);
  }

  const minAnswered = rule.minItemsAnswered ?? 1;
  let value: number | null = null;
  if (scores.length >= minAnswered && considered.length > 0) {
    const sum = scores.reduce((a, b) => a + b, 0);
    if (rule.method === "mean") {
      value = sum / scores.length;
    } else if (rule.missingData === "prorate") {
      value = (sum * considered.length) / scores.length;
    } else if (scores.length === considered.length) {
      value = sum;
    }
    if (value !== null) value = roundTo(value, rule.decimalPlaces ?? 2);
  }

  return {
    ruleId: rule.id,
    label: rule.label,
    value,
    itemsAnswered: scores.length,
    itemsConsidered: considered.length,
  };
}

/** Compute every scoring rule of the instrument for the given answers. */
export function computeScores(definition: InstrumentDefinition, answers: AnswerSet): ScoreResult[] {
  return definition.scoring.map((rule) => scoreRule(definition, rule, answers));
}

/**
 * Check an answer set for completeness and validity. Returns a list of
 * human-readable problems; an empty list means the answers are submittable.
 * Hidden items are not required and their answers are ignored.
 */
export function validateAnswers(definition: InstrumentDefinition, answers: AnswerSet): string[] {
  const problems: string[] = [];
  for (const item of visibleItems(definition, answers)) {
    const answer = answers[item.id];
    if (!isAnswered(answer)) {
      if (item.required) problems.push(`Missing required answer: ${item.id}`);
      continue;
    }
    if (item.type === "nrs" || item.type === "vas") {
      if (typeof answer !== "number") {
        problems.push(`Answer for ${item.id} must be a number`);
      } else {
        if (typeof item.min === "number" && answer < item.min) {
          problems.push(`Answer for ${item.id} is below the minimum of ${item.min}`);
        }
        if (typeof item.max === "number" && answer > item.max) {
          problems.push(`Answer for ${item.id} is above the maximum of ${item.max}`);
        }
      }
    }
    if (item.type === "likert" || item.type === "single-choice") {
      if (!item.options?.some((o) => o.value === answer)) {
        problems.push(`Answer for ${item.id} is not one of the defined options`);
      }
    }
    if (item.type === "multi-choice") {
      if (!Array.isArray(answer)) {
        problems.push(`Answer for ${item.id} must be a list of option values`);
      } else {
        for (const value of answer) {
          if (!item.options?.some((o) => o.value === value)) {
            problems.push(`Answer for ${item.id} includes an undefined option: ${value}`);
          }
        }
      }
    }
  }
  return problems;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Derive the concrete window for one subject from a window spec and the
 * subject anchor date (an ISO date, for example "2026-12-06"). The window
 * opens at the start (UTC) of the day `dayOffset - openBeforeDays` and
 * closes at the end (UTC) of the day `dayOffset + openAfterDays`. The MVP
 * works in whole UTC days; site-local timezones are a deployment concern.
 */
export function resolveWindow(spec: VisitWindowSpec, anchorDate: string): ResolvedWindow {
  const anchor = new Date(`${anchorDate}T00:00:00.000Z`).getTime();
  if (Number.isNaN(anchor)) throw new Error(`Invalid anchor date: ${anchorDate}`);
  const opens = new Date(anchor + (spec.dayOffset - spec.openBeforeDays) * DAY_MS);
  const closes = new Date(anchor + (spec.dayOffset + spec.openAfterDays) * DAY_MS + DAY_MS - 1);
  return { opensAt: opens.toISOString(), closesAt: closes.toISOString() };
}

/** True when the timestamp falls inside the window, bounds inclusive. */
export function isWithinWindow(timestampIso: string, window: ResolvedWindow): boolean {
  const t = new Date(timestampIso).getTime();
  if (Number.isNaN(t)) return false;
  return t >= new Date(window.opensAt).getTime() && t <= new Date(window.closesAt).getTime();
}

/**
 * Check a submission timestamp against the instrument's window spec for a
 * visit. Returns null when the instrument defines no window for the visit.
 */
export function checkVisitWindow(
  definition: InstrumentDefinition,
  visitId: string,
  anchorDate: string,
  timestampIso: string,
): boolean | null {
  const spec = definition.visitWindows?.find((w) => w.visitId === visitId);
  if (!spec) return null;
  return isWithinWindow(timestampIso, resolveWindow(spec, anchorDate));
}
