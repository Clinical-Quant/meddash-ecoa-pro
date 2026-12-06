// Tests for the Meddash eCOA Pro translation workflow (S5).
//
// Run with Node 24 (built-in test runner, TypeScript type stripping, no
// dependencies to install):
//
//   node --test app/i18n/i18n.test.ts
//
// The extraction expectations were counted by hand from
// demo-data/daily-symptom-diary.json before the module was written: the
// diary has 1 instrument title, 7 item labels, and 22 option labels
// (7 pain locations, 5 + 5 Likert anchors, 5 sleep options) - 30 strings
// in total, listed in full in EXPECTED_KEYS below.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import type { InstrumentDefinition } from "../engine/types.ts";
import {
  applyTranslations,
  extractStrings,
  translationCoverage,
} from "./strings.ts";
import type { TranslationString } from "./strings.ts";
import {
  canSignOffChecklist,
  createScreenshotChecklist,
  recordCheckResult,
  signOffChecklist,
} from "./screenshot.ts";
import type { ScreenshotChecklist } from "./screenshot.ts";
import {
  completeStep,
  createWorkflow,
  isValidated,
  signOffWorkflow,
  startStep,
  workflowProgress,
} from "./workflow.ts";
import type { TranslationWorkflow } from "./workflow.ts";

function loadDemo(name: string): InstrumentDefinition {
  const url = new URL(`../../demo-data/${name}`, import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as InstrumentDefinition;
}

function loadFixture(): {
  strings: TranslationString[];
  workflow: TranslationWorkflow;
  screenshotChecklist: ScreenshotChecklist;
} {
  const url = new URL(
    "../../demo-data/daily-symptom-diary-fr-translation.json",
    import.meta.url,
  );
  return JSON.parse(readFileSync(url, "utf8"));
}

const T0 = "2026-12-01T09:00:00.000Z";
const VERSION_ID = "test-version-fr";

const EXPECTED_KEYS = [
  "instrument.title",
  "item.pain_now.label",
  "item.pain_location.label",
  "item.pain_location.option.back.label",
  "item.pain_location.option.neck.label",
  "item.pain_location.option.shoulder.label",
  "item.pain_location.option.arm.label",
  "item.pain_location.option.leg.label",
  "item.pain_location.option.head.label",
  "item.pain_location.option.other.label",
  "item.pain_interference.label",
  "item.pain_interference.option.0.label",
  "item.pain_interference.option.1.label",
  "item.pain_interference.option.2.label",
  "item.pain_interference.option.3.label",
  "item.pain_interference.option.4.label",
  "item.fatigue.label",
  "item.fatigue.option.0.label",
  "item.fatigue.option.1.label",
  "item.fatigue.option.2.label",
  "item.fatigue.option.3.label",
  "item.fatigue.option.4.label",
  "item.sleep_quality.label",
  "item.sleep_quality.option.very_poor.label",
  "item.sleep_quality.option.poor.label",
  "item.sleep_quality.option.fair.label",
  "item.sleep_quality.option.good.label",
  "item.sleep_quality.option.very_good.label",
  "item.worst_pain_time.label",
  "item.day_note.label",
];

function signedOffChecklist(): ScreenshotChecklist {
  const checklist = createScreenshotChecklist({
    instrumentVersionId: VERSION_ID,
    language: "fr",
    nowIso: T0,
  });
  for (const item of checklist.items) {
    recordCheckResult(
      checklist,
      item.key,
      item.key === "rtl_layout" ? "na" : "pass",
      { byRole: "eCOA coordinator", at: T0 },
    );
  }
  return signOffChecklist(checklist, { by: "eCOA coordinator", at: T0 });
}

test("extraction produces the expected key set and count for the demo diary", () => {
  const diary = loadDemo("daily-symptom-diary.json");
  const strings = extractStrings(diary, {
    instrumentVersionId: VERSION_ID,
    targetLanguage: "fr",
    nowIso: T0,
  });
  assert.equal(strings.length, 30);
  assert.deepEqual(
    strings.map((s) => s.stringKey),
    EXPECTED_KEYS,
  );
  // Keys are unique and stable, so translations match back across versions.
  assert.equal(new Set(strings.map((s) => s.stringKey)).size, 30);
  for (const record of strings) {
    assert.equal(record.instrumentVersionId, VERSION_ID);
    assert.equal(record.language, "fr");
    assert.equal(record.sourceLanguage, "en");
    assert.equal(record.translatedText, null);
    assert.equal(record.status, "pending");
    assert.ok(record.sourceText.length > 0);
  }
  const coverage = translationCoverage(strings);
  assert.equal(coverage.total, 30);
  assert.equal(coverage.translated, 0);

  applyTranslations(
    strings,
    { "item.fatigue.label": "À quel point vous êtes-vous senti fatigué ?" },
    T0,
  );
  const fatigue = strings.find((s) => s.stringKey === "item.fatigue.label");
  assert.equal(fatigue?.status, "translated");
  assert.equal(translationCoverage(strings).translated, 1);
  assert.throws(
    () => applyTranslations(strings, { "item.nope.label": "x" }, T0),
    /unknown string key/,
  );
});

test("workflow step order is enforced: step 3 cannot move before step 2 completes", () => {
  const workflow = createWorkflow({
    instrumentVersionId: VERSION_ID,
    language: "fr",
    nowIso: T0,
  });
  // back_translation is step 3; nothing may happen to it while
  // forward_translation (step 1) and reconciliation (step 2) are undone.
  assert.throws(
    () => startStep(workflow, "back_translation", { byRole: "x", at: T0 }),
    /cannot proceed before forward_translation/,
  );
  assert.throws(
    () =>
      completeStep(workflow, "back_translation", { byRole: "x", at: T0 }),
    /not in_progress/,
  );

  startStep(workflow, "forward_translation", {
    byRole: "forward translator",
    at: T0,
  });
  completeStep(workflow, "forward_translation", {
    byRole: "forward translator",
    at: T0,
  });
  // Step 1 done, step 2 not: step 3 still cannot start.
  assert.throws(
    () => startStep(workflow, "back_translation", { byRole: "x", at: T0 }),
    /cannot proceed before reconciliation/,
  );

  startStep(workflow, "reconciliation", { byRole: "reconciler", at: T0 });
  completeStep(workflow, "reconciliation", {
    byRole: "reconciler",
    at: T0,
  });
  const back = startStep(workflow, "back_translation", {
    byRole: "back translator",
    at: T0,
  });
  assert.equal(back.status, "in_progress");
  assert.equal(workflowProgress(workflow).currentStep, "back_translation");
  assert.equal(workflowProgress(workflow).completedSteps, 2);
});

test("validated flag is set only at full completion, then sign-off stamps every step", () => {
  const workflow = createWorkflow({
    instrumentVersionId: VERSION_ID,
    language: "fr",
    nowIso: T0,
  });
  assert.equal(isValidated(workflow), false);
  assert.throws(() => signOffWorkflow(workflow, { by: "lead", at: T0 }), /validated/);

  const checklist = signedOffChecklist();
  const steps = workflowProgress(workflow).totalSteps;
  for (const step of workflow.steps.map((s) => s.step)) {
    startStep(workflow, step, { byRole: "tester", at: T0 });
    completeStep(workflow, step, {
      byRole: "tester",
      at: T0,
      screenshotChecklist: step === "screenshot_review" ? checklist : undefined,
    });
    // Not validated until the very last step completes.
    const done = workflowProgress(workflow).completedSteps;
    assert.equal(isValidated(workflow), done === steps);
  }
  assert.equal(isValidated(workflow), true);

  signOffWorkflow(workflow, { by: "translation lead", at: T0 });
  const progress = workflowProgress(workflow);
  assert.equal(progress.signedOff, true);
  assert.equal(progress.currentStep, null);
  for (const record of workflow.steps) {
    assert.equal(record.status, "signed_off");
    assert.equal(record.signOffBy, "translation lead");
    assert.equal(record.signOffAt, T0);
  }
});

test("screenshot_review cannot complete without a signed-off checklist", () => {
  const workflow = createWorkflow({
    instrumentVersionId: VERSION_ID,
    language: "fr",
    nowIso: T0,
  });
  for (const step of workflow.steps.map((s) => s.step)) {
    if (step === "screenshot_review") break;
    startStep(workflow, step, { byRole: "tester", at: T0 });
    completeStep(workflow, step, { byRole: "tester", at: T0 });
  }
  startStep(workflow, "screenshot_review", { byRole: "tester", at: T0 });
  assert.throws(
    () => completeStep(workflow, "screenshot_review", { byRole: "tester", at: T0 }),
    /requires the screenshot checklist/,
  );
  const unsigned = createScreenshotChecklist({
    instrumentVersionId: VERSION_ID,
    language: "fr",
    nowIso: T0,
  });
  assert.throws(
    () =>
      completeStep(workflow, "screenshot_review", {
        byRole: "tester",
        at: T0,
        screenshotChecklist: unsigned,
      }),
    /signed-off screenshot checklist/,
  );
});

test("screenshot sign-off is blocked while a fail stands and allowed once resolved", () => {
  const checklist = createScreenshotChecklist({
    instrumentVersionId: VERSION_ID,
    language: "fr",
    nowIso: T0,
  });
  // Unreviewed checks block sign-off on their own.
  assert.equal(canSignOffChecklist(checklist), false);
  assert.throws(
    () => signOffChecklist(checklist, { by: "lead", at: T0 }),
    /unreviewed checks remain/,
  );

  recordCheckResult(checklist, "truncation", "fail", {
    byRole: "eCOA coordinator",
    at: T0,
    notes: "Pain interference label is cut off on the small handset.",
  });
  for (const item of checklist.items) {
    if (item.key === "truncation") continue;
    recordCheckResult(
      checklist,
      item.key,
      item.key === "rtl_layout" ? "na" : "pass",
      { byRole: "eCOA coordinator", at: T0 },
    );
  }
  // Every check reviewed, but the truncation fail stands: still blocked.
  assert.equal(canSignOffChecklist(checklist), false);
  assert.throws(
    () => signOffChecklist(checklist, { by: "lead", at: T0 }),
    /failing checks stand \(truncation\)/,
  );

  // The build is fixed and the check re-recorded as a pass: sign-off opens.
  recordCheckResult(checklist, "truncation", "pass", {
    byRole: "eCOA coordinator",
    at: T0,
    notes: "Label wraps to two lines after the fix; nothing is cut off.",
  });
  assert.equal(canSignOffChecklist(checklist), true);
  const signed = signOffChecklist(checklist, {
    by: "translation lead",
    at: T0,
  });
  assert.equal(signed.signedOffBy, "translation lead");
  assert.equal(signed.signedOffAt, T0);
});

test("demo fixture loads and reports its mid-state correctly", () => {
  const fixture = loadFixture();

  // Strings: all 30 extracted, all translated into French.
  assert.equal(fixture.strings.length, 30);
  assert.deepEqual(
    fixture.strings.map((s) => s.stringKey),
    EXPECTED_KEYS,
  );
  for (const record of fixture.strings) {
    assert.equal(record.status, "translated");
    assert.ok(record.translatedText !== null && record.translatedText.length > 0);
    assert.equal(record.language, "fr");
  }
  assert.equal(translationCoverage(fixture.strings).translated, 30);

  // Workflow: forward and reconciliation complete, back translation in
  // progress, everything after untouched, not validated.
  const byStep = new Map(fixture.workflow.steps.map((s) => [s.step, s.status]));
  assert.equal(byStep.get("forward_translation"), "complete");
  assert.equal(byStep.get("reconciliation"), "complete");
  assert.equal(byStep.get("back_translation"), "in_progress");
  assert.equal(byStep.get("harmonisation"), "not_started");
  assert.equal(byStep.get("screenshot_review"), "not_started");
  assert.equal(isValidated(fixture.workflow), false);
  const progress = workflowProgress(fixture.workflow);
  assert.equal(progress.completedSteps, 2);
  assert.equal(progress.currentStep, "back_translation");
  assert.equal(progress.signedOff, false);

  // Checklist: six checks, four reviewed (three pass, one na), two open,
  // not signed off.
  const checklist = fixture.screenshotChecklist;
  assert.equal(checklist.items.length, 6);
  const results = new Map(checklist.items.map((i) => [i.key, i.result]));
  assert.equal(results.get("truncation"), "pass");
  assert.equal(results.get("line_breaks"), "pass");
  assert.equal(results.get("character_set"), "pass");
  assert.equal(results.get("rtl_layout"), "na");
  assert.equal(results.get("branching_visibility"), null);
  assert.equal(results.get("scoring_labels"), null);
  assert.equal(checklist.signedOffAt, null);
  assert.equal(canSignOffChecklist(checklist), false);
});
