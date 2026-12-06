// Diary reminders for Meddash eCOA Pro.
//
// Reminders are computed, not sent: a pure function over the subject's
// schedule says which reminders are due at a given moment. A deployment
// runs it on a timer and turns the result into notifications; keeping the
// decision pure makes the rules testable and identical everywhere.

import { resolveWindow } from "../engine/runtime.ts";
import type {
  InstrumentDefinition,
  ResolvedWindow,
  VisitWindowSpec,
} from "../engine/types.ts";

/** One visit's concrete window for one subject: a resolved visit_window row. */
export interface ScheduleEntry {
  visitId: string;
  window: ResolvedWindow;
}

/** Resolve every window spec of an instrument against a subject anchor date. */
export function buildSchedule(
  definition: InstrumentDefinition,
  anchorDate: string,
): ScheduleEntry[] {
  return (definition.visitWindows ?? []).map((spec) => ({
    visitId: spec.visitId,
    window: resolveWindow(spec, anchorDate),
  }));
}

/** Resolve an explicit list of window specs against a subject anchor date. */
export function scheduleFromSpecs(
  specs: VisitWindowSpec[],
  anchorDate: string,
): ScheduleEntry[] {
  return specs.map((spec) => ({ visitId: spec.visitId, window: resolveWindow(spec, anchorDate) }));
}

export type ReminderKind = "window-open" | "pre-close" | "window-missed";

export interface Reminder {
  kind: ReminderKind;
  visitId: string;
  /** The moment this reminder triggers. */
  fireAt: string;
  opensAt: string;
  closesAt: string;
}

export interface ReminderOptions {
  /**
   * How long before the window closes the pre-close reminder fires.
   * Default 240 minutes (4 hours). Zero or negative disables it.
   */
  preCloseOffsetMinutes?: number;
  /** Visits the subject has already completed; they raise no reminders. */
  completedVisitIds?: ReadonlySet<string>;
}

const MINUTE_MS = 60 * 1000;

/**
 * The reminders due at `nowIso`, in trigger order. Each kind is due inside
 * its own relevance interval:
 *
 * - window-open: from the window opening until it closes - "your diary is
 *   ready".
 * - pre-close: from `preCloseOffsetMinutes` before the close until the
 *   close - "your diary window closes soon".
 * - window-missed: from the close onwards - "your diary window has
 *   closed".
 *
 * A completed visit raises nothing. The caller decides how often to ask;
 * asking twice inside one interval returns the same reminder twice, so a
 * deployment deduplicates against the reminders it has already shown.
 */
export function dueReminders(
  schedule: ScheduleEntry[],
  nowIso: string,
  options?: ReminderOptions,
): Reminder[] {
  const now = new Date(nowIso).getTime();
  if (Number.isNaN(now)) throw new Error(`Invalid timestamp: ${nowIso}`);
  const offsetMinutes = options?.preCloseOffsetMinutes ?? 240;
  const completed = options?.completedVisitIds ?? new Set<string>();
  const due: Reminder[] = [];

  for (const entry of schedule) {
    if (completed.has(entry.visitId)) continue;
    const opens = new Date(entry.window.opensAt).getTime();
    const closes = new Date(entry.window.closesAt).getTime();
    const base = { visitId: entry.visitId, opensAt: entry.window.opensAt, closesAt: entry.window.closesAt };

    if (now >= opens && now <= closes) {
      due.push({ kind: "window-open", fireAt: entry.window.opensAt, ...base });
      if (offsetMinutes > 0) {
        const fireAt = new Date(closes - offsetMinutes * MINUTE_MS);
        if (now >= fireAt.getTime()) {
          due.push({ kind: "pre-close", fireAt: fireAt.toISOString(), ...base });
        }
      }
    } else if (now > closes) {
      due.push({ kind: "window-missed", fireAt: entry.window.closesAt, ...base });
    }
  }

  return due.sort((a, b) => a.fireAt.localeCompare(b.fireAt));
}
