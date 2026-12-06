// Tests for the Meddash eCOA Pro instrument engine.
//
// Run with Node 24 (built-in test runner, TypeScript type stripping, no
// dependencies to install):
//
//   node --test app/engine/engine.test.ts
//
// Every expected score below was computed by hand from the demo instrument
// definitions in demo-data/ before the runtime was written. The arithmetic
// is shown next to each expectation.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  checkVisitWindow,
  computeScores,
  isItemVisible,
  itemScore,
  resolveWindow,
  validateAnswers,
  visibleItems,
} from "./runtime.ts";
import type { AnswerSet, InstrumentDefinition } from "./types.ts";

function loadDemo(name: string): InstrumentDefinition {
  const url = new URL(`../../demo-data/${name}`, import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as InstrumentDefinition;
}

const diary = loadDemo("daily-symptom-diary.json");
const clinro = loadDemo("clinician-functioning-rating.json");

function item(definition: InstrumentDefinition, itemId: string) {
  const found = definition.items.find((i) => i.id === itemId);
  assert.ok(found, `item ${itemId} exists`);
  return found;
}

function score(definition: InstrumentDefinition, answers: AnswerSet, ruleId: string) {
  const result = computeScores(definition, answers).find((r) => r.ruleId === ruleId);
  assert.ok(result, `rule ${ruleId} exists`);
  return result;
}

// ---------------------------------------------------------------- branching

test("branching: pain of 0 hides the pain follow-up items", () => {
  const answers: AnswerSet = { pain_now: 0, fatigue: "1", sleep_quality: "fair" };
  const visible = visibleItems(diary, answers).map((i) => i.id);
  assert.deepEqual(visible, ["pain_now", "fatigue", "sleep_quality", "day_note"]);
  assert.equal(isItemVisible(item(diary, "pain_location"), answers), false);
  assert.equal(isItemVisible(item(diary, "pain_interference"), answers), false);
  assert.equal(isItemVisible(item(diary, "worst_pain_time"), answers), false);
});

test("branching: pain above 0 shows the pain follow-up items", () => {
  const answers: AnswerSet = { pain_now: 6 };
  assert.equal(isItemVisible(item(diary, "pain_location"), answers), true);
  assert.equal(isItemVisible(item(diary, "pain_interference"), answers), true);
  assert.equal(isItemVisible(item(diary, "worst_pain_time"), answers), true);
});

test("branching: ClinRO mobility aid shows only at mobility 1 or below", () => {
  assert.equal(isItemVisible(item(clinro, "mobility_aid"), { mobility: "1" }), true);
  assert.equal(isItemVisible(item(clinro, "mobility_aid"), { mobility: "0" }), true);
  assert.equal(isItemVisible(item(clinro, "mobility_aid"), { mobility: "3" }), false);
  // Unanswered controlling item: the dependent item stays hidden.
  assert.equal(isItemVisible(item(clinro, "mobility_aid"), {}), false);
});

// ----------------------------------------------------------------- scoring

// Diary answers used by the next two tests:
//   pain_now 6, pain_interference "3" (score 3), fatigue "2" (score 2),
//   sleep_quality "good" (score 3, reversed on a 0-4 range -> 1).
const diaryFull: AnswerSet = {
  pain_now: 6,
  pain_location: ["back", "leg"],
  pain_interference: "3",
  fatigue: "2",
  sleep_quality: "good",
  worst_pain_time: "2026-12-06T14:30:00.000Z",
  day_note: "Felt better after lunch.",
};

test("scoring: symptom total sums with the sleep item reversed", () => {
  // 6 + 3 + 2 + (0 + 4 - 3) = 12. All 4 items answered, so no proration.
  const result = score(diary, diaryFull, "symptom_total");
  assert.equal(result.value, 12);
  assert.equal(result.itemsAnswered, 4);
  assert.equal(result.itemsConsidered, 4);
});

test("scoring: pain domain mean averages the two pain items", () => {
  // (6 + 3) / 2 = 4.5
  assert.equal(score(diary, diaryFull, "pain_mean").value, 4.5);
});

test("scoring: prorated sum scales up when one item is missing", () => {
  // sleep_quality unanswered. Answered: pain 4 + interference 2 + fatigue 3 = 9.
  // Prorated to 4 items: 9 * 4 / 3 = 12.
  const answers: AnswerSet = { pain_now: 4, pain_interference: "2", fatigue: "3" };
  const result = score(diary, answers, "symptom_total");
  assert.equal(result.value, 12);
  assert.equal(result.itemsAnswered, 3);
  assert.equal(result.itemsConsidered, 4);
});

test("scoring: sum is null below the minimum answered count", () => {
  // Only pain and fatigue answered: 2 < minItemsAnswered 3.
  const answers: AnswerSet = { pain_now: 4, fatigue: "3" };
  assert.equal(score(diary, answers, "symptom_total").value, null);
});

test("scoring: hidden items drop out of a mean", () => {
  // pain_now 0 hides pain_interference, so the pain mean is over pain_now alone: 0 / 1 = 0.
  const answers: AnswerSet = { pain_now: 0, fatigue: "1", sleep_quality: "fair" };
  const result = score(diary, answers, "pain_mean");
  assert.equal(result.value, 0);
  assert.equal(result.itemsConsidered, 1);
});

// ClinRO answers used by the next tests. Likert values carry scores 0-4:
//   mobility 1, transfers 2, dressing 3, eating 4, expression 3, comprehension 2.
const clinroFull: AnswerSet = {
  mobility: "1",
  transfers: "2",
  mobility_aid: "walker",
  self_care_dressing: "3",
  self_care_eating: "4",
  communication_expression: "3",
  communication_comprehension: "2",
  global_rating: "improved",
};

test("scoring: ClinRO domain means", () => {
  // mobility (1 + 2) / 2 = 1.5; self-care (3 + 4) / 2 = 3.5; communication (3 + 2) / 2 = 2.5
  assert.equal(score(clinro, clinroFull, "mobility_domain").value, 1.5);
  assert.equal(score(clinro, clinroFull, "self_care_domain").value, 3.5);
  assert.equal(score(clinro, clinroFull, "communication_domain").value, 2.5);
});

test("scoring: ClinRO functioning total is a require-all sum", () => {
  // 1 + 2 + 3 + 4 + 3 + 2 = 15
  assert.equal(score(clinro, clinroFull, "functioning_total").value, 15);
});

test("scoring: require-all sum is null when an item is missing, mean still scores", () => {
  const answers: AnswerSet = { ...clinroFull };
  delete answers["communication_comprehension"];
  assert.equal(score(clinro, answers, "functioning_total").value, null);
  // The communication mean falls back to the one answered item: 3 / 1 = 3.
  assert.equal(score(clinro, answers, "communication_domain").value, 3);
});

test("scoring: a single-choice answer contributes its option score", () => {
  // mobility_aid "walker" carries score 2.
  assert.equal(itemScore(item(clinro, "mobility_aid"), "walker"), 2);
  // Unscored types and unanswered items contribute null.
  assert.equal(itemScore(item(diary, "day_note"), "some text"), null);
  assert.equal(itemScore(item(diary, "pain_now"), null), null);
});

// ------------------------------------------------------------- visit windows

test("visit window: a same-day diary timestamp is inside, the next day is outside", () => {
  // Diary spec: nominal day 0, no early or late days, anchored 2026-12-06.
  assert.equal(checkVisitWindow(diary, "daily_diary", "2026-12-06", "2026-12-06T20:15:00.000Z"), true);
  assert.equal(checkVisitWindow(diary, "daily_diary", "2026-12-06", "2026-12-07T00:30:00.000Z"), false);
  assert.equal(checkVisitWindow(diary, "daily_diary", "2026-12-06", "2026-12-05T23:30:00.000Z"), false);
});

test("visit window: Week 4 spec resolves to a 7-day span around day 28", () => {
  // ClinRO spec: dayOffset 28, open 3 days before, close 3 days after.
  // Anchor 2026-12-01 -> opens 2026-12-26, closes 2027-01-01.
  const spec = clinro.visitWindows?.[0];
  assert.ok(spec);
  const window = resolveWindow(spec, "2026-12-01");
  assert.equal(window.opensAt, "2026-12-26T00:00:00.000Z");
  assert.equal(window.closesAt, "2027-01-01T23:59:59.999Z");
  assert.equal(checkVisitWindow(clinro, "week_4", "2026-12-01", "2026-12-29T12:00:00.000Z"), true);
  assert.equal(checkVisitWindow(clinro, "week_4", "2026-12-01", "2026-12-25T12:00:00.000Z"), false);
  assert.equal(checkVisitWindow(clinro, "week_4", "2026-12-01", "2027-01-02T00:00:00.000Z"), false);
});

test("visit window: an undefined visit returns null, not a verdict", () => {
  assert.equal(checkVisitWindow(diary, "week_99", "2026-12-06", "2026-12-06T12:00:00.000Z"), null);
});

// --------------------------------------------------------------- validation

test("validation: a complete diary answer set passes", () => {
  assert.deepEqual(validateAnswers(diary, diaryFull), []);
});

test("validation: an out-of-range NRS answer is reported", () => {
  const answers: AnswerSet = {
    pain_now: 12,
    pain_interference: "2",
    fatigue: "2",
    sleep_quality: "good",
  };
  const problems = validateAnswers(diary, answers);
  assert.equal(problems.length, 1);
  assert.match(problems[0] ?? "", /pain_now/);
  assert.match(problems[0] ?? "", /maximum of 10/);
});

test("validation: a missing required answer is reported, hidden items are not required", () => {
  // fatigue missing -> one problem. pain_interference is required but hidden
  // at pain 0, so it is not reported.
  const answers: AnswerSet = { pain_now: 0, sleep_quality: "fair" };
  const problems = validateAnswers(diary, answers);
  assert.deepEqual(problems, ["Missing required answer: fatigue"]);
});
