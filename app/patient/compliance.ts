// Compliance view for Meddash eCOA Pro.
//
// Compliance answers one question for one subject over a date range: of
// the diaries that should have been completed, how many were? Pure
// function over the subject's schedule and their response records, using
// the same schedule entries as the reminder module.

import type { ScheduleEntry } from "./reminders.ts";
import type { ResponseRecord } from "./session.ts";

export interface ComplianceRange {
  /** ISO timestamp; windows overlapping the range are considered. */
  fromIso: string;
  toIso: string;
}

export type VisitOutcome = "completed" | "missed" | "pending";

export interface VisitCompliance {
  visitId: string;
  outcome: VisitOutcome;
}

export interface ComplianceSummary {
  subjectId: string;
  /**
   * Windows in range whose outcome is decided: completed or missed.
   * This is the denominator of the percentage.
   */
  scheduled: number;
  completed: number;
  missed: number;
  /** Windows in range still open (or not yet open) with no response yet. */
  pending: number;
  /** completed / scheduled as a percentage, 2 decimal places; null when nothing was scheduled. */
  percentage: number | null;
  visits: VisitCompliance[];
}

/**
 * Compute compliance for one subject. A scheduled window counts as:
 *
 * - completed, when a response for that visit exists with a status other
 *   than draft (submitted, queried or locked all count as completed);
 * - missed, when the window has closed by `nowIso` and no such response
 *   exists;
 * - pending, otherwise - the window is still open, or has not opened, so
 *   the subject can still complete it and it is not held against them.
 *
 * A window is in range when it overlaps [fromIso, toIso]. The percentage
 * is completed over decided windows (completed + missed): pending windows
 * are excluded rather than counted as failures.
 */
export function computeCompliance(
  subjectId: string,
  schedule: ScheduleEntry[],
  responses: ResponseRecord[],
  range: ComplianceRange,
  nowIso: string,
): ComplianceSummary {
  const from = new Date(range.fromIso).getTime();
  const to = new Date(range.toIso).getTime();
  const now = new Date(nowIso).getTime();
  const completedVisits = new Set(
    responses
      .filter((r) => r.subjectId === subjectId && r.status !== "draft" && r.visitId !== null)
      .map((r) => r.visitId as string),
  );

  const visits: VisitCompliance[] = [];
  let completed = 0;
  let missed = 0;
  let pending = 0;
  for (const entry of schedule) {
    const opens = new Date(entry.window.opensAt).getTime();
    const closes = new Date(entry.window.closesAt).getTime();
    if (opens > to || closes < from) continue;
    let outcome: VisitOutcome;
    if (completedVisits.has(entry.visitId)) {
      outcome = "completed";
      completed += 1;
    } else if (closes < now) {
      outcome = "missed";
      missed += 1;
    } else {
      outcome = "pending";
      pending += 1;
    }
    visits.push({ visitId: entry.visitId, outcome });
  }

  const scheduled = completed + missed;
  const percentage =
    scheduled === 0 ? null : Math.round((completed / scheduled) * 100 * 100) / 100;
  return { subjectId, scheduled, completed, missed, pending, percentage, visits };
}
