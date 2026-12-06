// ClinRO entry for the Meddash eCOA Pro site portal.
//
// A clinician completing a ClinRO form at a visit is the same flow as a
// patient completing a diary - visible items only, engine validation,
// engine scoring on submit, window enforced at submission - with the
// response recorded as submitted by a clinician. The flow therefore reuses
// the patient app's session module (app/patient/session.ts) wholesale and
// adds only the clinician naming and the submitted-by role on top; the
// record produced is shaped like the `response` table in
// docs/data-model.md with submitted_by_role = clinician.

import {
  createDiaryTask,
  sessionItems,
  setAnswer,
  startSession,
  submitSession,
  validateSession,
} from "../patient/session.ts";
import type {
  DiarySession,
  DiaryTask,
  DiaryTaskConfig,
  ResponseRecord,
} from "../patient/session.ts";
import type { AnswerValue, Item } from "../engine/types.ts";

/** A scheduled ClinRO assessment for one subject: the session module's task, under the portal's name. */
export type ClinroTask = DiaryTask;

export type ClinroTaskConfig = DiaryTaskConfig;

/** A ClinRO completion in progress: the session module's session, under the portal's name. */
export type ClinroSession = DiarySession;

/** A submitted ClinRO response: the `response` table shape, submitted by a clinician. */
export type ClinroResponseRecord = ResponseRecord & { submittedByRole: "clinician" };

/**
 * Build the ClinRO task for a subject at a given moment: the instrument
 * version to present, the visit window resolved from the definition's
 * window spec against the subject's anchor date, and whether the task is
 * upcoming, open or closed.
 */
export function createClinroTask(config: ClinroTaskConfig, nowIso: string): ClinroTask {
  return createDiaryTask(config, nowIso);
}

/** Start a ClinRO completion. The task must be open at the start time. */
export function startClinroSession(task: ClinroTask, nowIso: string): ClinroSession {
  return startSession(task, nowIso);
}

/** The items to present now, in definition order, for the answers so far. */
export function clinroItems(session: ClinroSession): Item[] {
  return sessionItems(session);
}

/**
 * Record one answer. Only items the engine currently shows can be
 * answered; an answer for a hidden or unknown item throws.
 */
export function setClinroAnswer(
  session: ClinroSession,
  itemId: string,
  value: AnswerValue,
): void {
  setAnswer(session, itemId, value);
}

/** Engine validation over the answers collected so far. Empty means ready. */
export function validateClinroSession(session: ClinroSession): string[] {
  return validateSession(session);
}

/**
 * Submit the ClinRO session: validate, check the window at the submission
 * time, score with the engine, and produce the response record with
 * submitted_by_role = clinician. Answers are pruned to the visible items,
 * exactly as in the patient flow. Throws when the answers are not
 * submittable or the window has closed.
 */
export function submitClinroSession(
  session: ClinroSession,
  nowIso: string,
  options?: { id?: string },
): ClinroResponseRecord {
  const record = submitSession(session, nowIso, {
    id: options?.id,
    submittedByRole: "clinician",
  });
  return record as ClinroResponseRecord;
}
