// ISPOR linguistic validation tracker for the Meddash eCOA Pro
// translation workflow.
//
// Each language version of an instrument moves through the ISPOR steps in
// a fixed order: forward translation, reconciliation, back translation,
// harmonisation, cognitive debriefing, clinician review, proofreading,
// and the screenshot review. The steps are strictly sequential - a step
// cannot start, and so cannot complete, before the step before it is
// complete - because each step works on the output of the previous one.
// A language version counts as validated only when every step is
// complete. The final sign-off then stamps every step record signed off,
// using the sign_off_by / sign_off_at fields of the data model.
//
// Records are shaped like the `translation_workflow_step` table (see
// docs/data-model.md). Two mappings to note, documented in
// docs/translation-workflow.md: the step list extends the S1 step enum
// with clinician_review, and the data model's `proof` step is the
// proofreading step.

import type { ScreenshotChecklist } from "./screenshot.ts";
import { isChecklistSignedOff } from "./screenshot.ts";

export type WorkflowStepName =
  | "forward_translation"
  | "reconciliation"
  | "back_translation"
  | "harmonisation"
  | "cognitive_debriefing"
  | "clinician_review"
  | "proof"
  | "screenshot_review";

export type WorkflowStepStatus =
  | "not_started"
  | "in_progress"
  | "complete"
  | "signed_off";

/** The ISPOR steps in their fixed order. */
export const WORKFLOW_STEPS: readonly WorkflowStepName[] = [
  "forward_translation",
  "reconciliation",
  "back_translation",
  "harmonisation",
  "cognitive_debriefing",
  "clinician_review",
  "proof",
  "screenshot_review",
];

/**
 * One workflow step, shaped like the `translation_workflow_step` table
 * (camelCase in TypeScript). `performedBy` holds a name or a role label;
 * demo data uses role labels.
 */
export interface TranslationWorkflowStep {
  id: string;
  instrumentVersionId: string;
  language: string;
  step: WorkflowStepName;
  status: WorkflowStepStatus;
  performedBy: string | null;
  performedAt: string | null;
  notes: string | null;
  signOffBy: string | null;
  signOffAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** The full workflow for one instrument version in one language. */
export interface TranslationWorkflow {
  instrumentVersionId: string;
  language: string;
  steps: TranslationWorkflowStep[];
}

export interface CreateWorkflowOptions {
  instrumentVersionId: string;
  language: string;
  nowIso: string;
  /** Deterministic id hook for tests and fixtures; defaults to random UUIDs. */
  idFor?: (step: WorkflowStepName) => string;
}

/** A new workflow with one not-started record per step, in order. */
export function createWorkflow(
  options: CreateWorkflowOptions,
): TranslationWorkflow {
  return {
    instrumentVersionId: options.instrumentVersionId,
    language: options.language,
    steps: WORKFLOW_STEPS.map((step) => ({
      id: options.idFor
        ? options.idFor(step)
        : globalThis.crypto.randomUUID(),
      instrumentVersionId: options.instrumentVersionId,
      language: options.language,
      step,
      status: "not_started" as WorkflowStepStatus,
      performedBy: null,
      performedAt: null,
      notes: null,
      signOffBy: null,
      signOffAt: null,
      createdAt: options.nowIso,
      updatedAt: options.nowIso,
    })),
  };
}

function findStep(
  workflow: TranslationWorkflow,
  step: WorkflowStepName,
): TranslationWorkflowStep {
  const record = workflow.steps.find((s) => s.step === step);
  if (!record) throw new Error(`Unknown workflow step: ${step}`);
  return record;
}

function isComplete(record: TranslationWorkflowStep): boolean {
  return record.status === "complete" || record.status === "signed_off";
}

/**
 * Throw unless every step before `step` is complete. This is the order
 * rule: the sequence cannot be skipped or reordered.
 */
function assertPreviousComplete(
  workflow: TranslationWorkflow,
  step: WorkflowStepName,
): void {
  const index = WORKFLOW_STEPS.indexOf(step);
  for (const earlier of WORKFLOW_STEPS.slice(0, index)) {
    if (!isComplete(findStep(workflow, earlier))) {
      throw new Error(
        `Step ${step} cannot proceed before ${earlier} is complete`,
      );
    }
  }
}

/**
 * Start a step. Only the next step in the sequence can start: every
 * earlier step must be complete first.
 */
export function startStep(
  workflow: TranslationWorkflow,
  step: WorkflowStepName,
  input: { byRole: string; at: string },
): TranslationWorkflowStep {
  const record = findStep(workflow, step);
  if (record.status !== "not_started") {
    throw new Error(`Step ${step} is ${record.status}, not not_started`);
  }
  assertPreviousComplete(workflow, step);
  record.status = "in_progress";
  record.performedBy = input.byRole;
  record.updatedAt = input.at;
  return record;
}

export interface CompleteStepInput {
  byRole: string;
  at: string;
  notes?: string;
  /**
   * Required for the screenshot_review step: the signed-off screenshot
   * checklist for this same instrument version and language. The step
   * cannot complete on an unsigned or failing checklist.
   */
  screenshotChecklist?: ScreenshotChecklist;
}

/**
 * Complete a step that is in progress. The screenshot_review step also
 * requires the signed-off screenshot checklist for this version and
 * language - the review is the checklist, so there is nothing to complete
 * without it.
 */
export function completeStep(
  workflow: TranslationWorkflow,
  step: WorkflowStepName,
  input: CompleteStepInput,
): TranslationWorkflowStep {
  const record = findStep(workflow, step);
  if (record.status !== "in_progress") {
    throw new Error(`Step ${step} is ${record.status}, not in_progress`);
  }
  assertPreviousComplete(workflow, step);
  if (step === "screenshot_review") {
    const checklist = input.screenshotChecklist;
    if (!checklist) {
      throw new Error(
        "Completing screenshot_review requires the screenshot checklist",
      );
    }
    if (
      checklist.instrumentVersionId !== workflow.instrumentVersionId ||
      checklist.language !== workflow.language
    ) {
      throw new Error(
        "Screenshot checklist does not belong to this workflow",
      );
    }
    if (!isChecklistSignedOff(checklist)) {
      throw new Error(
        "Completing screenshot_review requires a signed-off screenshot checklist",
      );
    }
  }
  record.status = "complete";
  record.performedBy = input.byRole;
  record.performedAt = input.at;
  if (input.notes !== undefined) record.notes = input.notes;
  record.updatedAt = input.at;
  return record;
}

/**
 * A language version is validated only when every step is complete
 * (signed-off steps count as complete). Anything less - one step in
 * progress, one step not started - is not validated.
 */
export function isValidated(workflow: TranslationWorkflow): boolean {
  return workflow.steps.every(isComplete);
}

/**
 * The final sign-off: stamps every step record signed off with the
 * sign-off actor and time, using the data model's sign_off_by /
 * sign_off_at fields. Only a validated workflow can be signed off.
 */
export function signOffWorkflow(
  workflow: TranslationWorkflow,
  input: { by: string; at: string },
): TranslationWorkflow {
  if (!isValidated(workflow)) {
    throw new Error("Only a validated workflow can be signed off");
  }
  for (const record of workflow.steps) {
    record.status = "signed_off";
    record.signOffBy = input.by;
    record.signOffAt = input.at;
    record.updatedAt = input.at;
  }
  return workflow;
}

export interface WorkflowProgress {
  totalSteps: number;
  completedSteps: number;
  /** The first step that is not complete, or null when all are complete. */
  currentStep: WorkflowStepName | null;
  validated: boolean;
  signedOff: boolean;
}

/** Summarise a workflow for progress reporting. */
export function workflowProgress(
  workflow: TranslationWorkflow,
): WorkflowProgress {
  const completed = workflow.steps.filter(isComplete).length;
  const current = workflow.steps.find((s) => !isComplete(s));
  return {
    totalSteps: workflow.steps.length,
    completedSteps: completed,
    currentStep: current ? current.step : null,
    validated: isValidated(workflow),
    signedOff: workflow.steps.every((s) => s.status === "signed_off"),
  };
}
