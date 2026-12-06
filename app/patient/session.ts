// Patient diary session model for Meddash eCOA Pro.
//
// Turns an instrument definition plus a subject anchor date into today's
// diary task, then walks the completion flow on top of the S2 engine:
// visible items only, engine validation, engine scoring on submit, and a
// response record shaped exactly like the `response` table in
// docs/data-model.md. Pure logic with an injectable clock (every function
// takes the current time as an argument): no UI, no storage, no framework.

import {
  computeScores,
  isWithinWindow,
  resolveWindow,
  validateAnswers,
  visibleItems,
} from "../engine/runtime.ts";
import type {
  AnswerSet,
  AnswerValue,
  InstrumentDefinition,
  Item,
  ResolvedWindow,
  ScoreResult,
} from "../engine/types.ts";

export type DiaryTaskState = "upcoming" | "open" | "closed";

/**
 * Today's diary task for one subject: which instrument version to present,
 * the concrete visit window derived from the engine's window spec, and
 * whether the task can be completed at the given time. A task whose
 * instrument defines no window for the visit is always open.
 */
export interface DiaryTask {
  subjectId: string;
  /** Demo subject code, never a name. Matches subject.subject_code. */
  subjectCode: string;
  /** The instrument_version row the responses will reference. */
  instrumentVersionId: string;
  visitId: string;
  definition: InstrumentDefinition;
  window: ResolvedWindow | null;
  state: DiaryTaskState;
}

export interface DiaryTaskConfig {
  subjectId: string;
  subjectCode: string;
  instrumentVersionId: string;
  visitId: string;
  /** ISO date the subject's schedule is anchored on, for example enrolment. */
  anchorDate: string;
  definition: InstrumentDefinition;
}

/** Build the diary task for a subject at a given moment. */
export function createDiaryTask(config: DiaryTaskConfig, nowIso: string): DiaryTask {
  const spec = config.definition.visitWindows?.find((w) => w.visitId === config.visitId);
  const window = spec ? resolveWindow(spec, config.anchorDate) : null;
  let state: DiaryTaskState = "open";
  if (window) {
    const now = new Date(nowIso).getTime();
    if (Number.isNaN(now)) throw new Error(`Invalid timestamp: ${nowIso}`);
    if (now < new Date(window.opensAt).getTime()) state = "upcoming";
    else if (now > new Date(window.closesAt).getTime()) state = "closed";
  }
  return {
    subjectId: config.subjectId,
    subjectCode: config.subjectCode,
    instrumentVersionId: config.instrumentVersionId,
    visitId: config.visitId,
    definition: config.definition,
    window,
    state,
  };
}

/**
 * One submitted (or drafted) completion, shaped exactly like the `response`
 * table in docs/data-model.md, in the camelCase naming of the TypeScript
 * layer. `score` is the value of the instrument's primary (first) scoring
 * rule - the figure that lands in response.score - and `scores` carries
 * every rule result so exports and reviewers can see the full picture.
 * createdAt and updatedAt are the audit fields the table carries on the
 * row itself; the row-level before/after trail lives in audit_log and is
 * written by the database layer, not here.
 */
export interface ResponseRecord {
  id: string;
  subjectId: string;
  instrumentVersionId: string;
  visitId: string | null;
  /** The data model allows patient, clinician and observer; the patient app submits as patient, the site portal (S4) reuses this shape as clinician. */
  submittedByRole: "patient" | "clinician" | "observer";
  answers: AnswerSet;
  score: number | null;
  scores: ScoreResult[];
  status: "draft" | "submitted" | "queried" | "locked";
  submittedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** A diary completion in progress: a task plus the answers collected so far. */
export interface DiarySession {
  task: DiaryTask;
  answers: AnswerSet;
  startedAt: string;
  submittedRecord: ResponseRecord | null;
}

/** Start a completion session. The task must be open at the start time. */
export function startSession(task: DiaryTask, nowIso: string): DiarySession {
  if (task.state !== "open") {
    throw new Error(`Diary task for visit ${task.visitId} is ${task.state}, not open`);
  }
  return { task, answers: {}, startedAt: nowIso, submittedRecord: null };
}

/** The items to present now, in definition order, for the answers so far. */
export function sessionItems(session: DiarySession): Item[] {
  return visibleItems(session.task.definition, session.answers);
}

/**
 * Record one answer. Only items the engine currently shows can be
 * answered: branching decides what is on screen, so an answer for a hidden
 * or unknown item is a caller bug and throws.
 */
export function setAnswer(session: DiarySession, itemId: string, value: AnswerValue): void {
  if (session.submittedRecord) throw new Error("Session is already submitted");
  const item = sessionItems(session).find((i) => i.id === itemId);
  if (!item) throw new Error(`Item ${itemId} is not currently visible`);
  session.answers[itemId] = value;
}

/** Engine validation over the answers collected so far. Empty means ready. */
export function validateSession(session: DiarySession): string[] {
  return validateAnswers(session.task.definition, session.answers);
}

/**
 * Submit the session: validate, check the window at the submission time,
 * score with the engine, and produce the response record. The record's
 * answers are pruned to the items visible in the final answer set, so an
 * answer left behind by a branching change (pain reported, then corrected
 * to none) never reaches the record. Throws with the problem list when the
 * answers are not submittable, and when the window has closed.
 */
export function submitSession(
  session: DiarySession,
  nowIso: string,
  options?: { id?: string; submittedByRole?: ResponseRecord["submittedByRole"] },
): ResponseRecord {
  if (session.submittedRecord) throw new Error("Session is already submitted");
  const problems = validateSession(session);
  if (problems.length > 0) {
    throw new Error(`Answers are not submittable: ${problems.join("; ")}`);
  }
  if (session.task.window && !isWithinWindow(nowIso, session.task.window)) {
    throw new Error(`Submission at ${nowIso} is outside the visit window`);
  }
  const visibleIds = new Set(sessionItems(session).map((i) => i.id));
  const answers: AnswerSet = {};
  for (const [itemId, value] of Object.entries(session.answers)) {
    if (visibleIds.has(itemId)) answers[itemId] = value;
  }
  const scores = computeScores(session.task.definition, answers);
  const record: ResponseRecord = {
    id: options?.id ?? globalThis.crypto.randomUUID(),
    subjectId: session.task.subjectId,
    instrumentVersionId: session.task.instrumentVersionId,
    visitId: session.task.visitId,
    submittedByRole: options?.submittedByRole ?? "patient",
    answers,
    score: scores.length > 0 ? scores[0].value : null,
    scores,
    status: "submitted",
    submittedAt: nowIso,
    createdAt: session.startedAt,
    updatedAt: nowIso,
  };
  session.submittedRecord = record;
  return record;
}
