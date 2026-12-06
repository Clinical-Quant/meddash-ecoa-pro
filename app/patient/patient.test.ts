// Tests for the Meddash eCOA Pro patient app modules.
//
// Run with Node 24 (built-in test runner, TypeScript type stripping, no
// dependencies to install):
//
//   node --test app/patient/patient.test.ts
//
// Expected scores come from the worked example in
// docs/instrument-engine.md, computed by hand from
// demo-data/daily-symptom-diary.json: with pain 6, interference "3",
// fatigue "2" and sleep "good" (reversed), the symptom total is
// 6 + 3 + 2 + (0 + 4 - 3) = 12 and the pain mean is (6 + 3) / 2 = 4.5.
// The diary window anchored on 2026-12-06 runs from
// 2026-12-06T00:00:00.000Z to 2026-12-06T23:59:59.999Z.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { computeCompliance } from "./compliance.ts";
import { createOutbox, enqueueResponse, pendingEntries, syncOutbox } from "./outbox.ts";
import { buildSchedule, dueReminders, scheduleFromSpecs } from "./reminders.ts";
import {
  createDiaryTask,
  sessionItems,
  setAnswer,
  startSession,
  submitSession,
  validateSession,
} from "./session.ts";
import type { DiaryTaskConfig, ResponseRecord } from "./session.ts";
import type { InstrumentDefinition } from "../engine/types.ts";

function loadDemo(name: string): InstrumentDefinition {
  const url = new URL(`../../demo-data/${name}`, import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as InstrumentDefinition;
}

const diary = loadDemo("daily-symptom-diary.json");

const config: DiaryTaskConfig = {
  subjectId: "subject-demo-001",
  subjectCode: "DEMO-001",
  instrumentVersionId: "version-demo-diary-en-1",
  visitId: "daily_diary",
  anchorDate: "2026-12-06",
  definition: diary,
};

function itemIds(session: ReturnType<typeof startSession>): string[] {
  return sessionItems(session).map((i) => i.id);
}

/** A completed diary through the no-pain path, for outbox fixtures. */
function completedDiaryRecord(id: string): ResponseRecord {
  const task = createDiaryTask(config, "2026-12-06T09:00:00.000Z");
  const session = startSession(task, "2026-12-06T09:00:00.000Z");
  setAnswer(session, "pain_now", 0);
  setAnswer(session, "fatigue", "1");
  setAnswer(session, "sleep_quality", "fair");
  return submitSession(session, "2026-12-06T09:05:00.000Z", { id });
}

test("diary task is upcoming before the window, open inside it, closed after it", () => {
  const before = createDiaryTask(config, "2026-12-05T12:00:00.000Z");
  assert.equal(before.state, "upcoming");
  assert.equal(before.window?.opensAt, "2026-12-06T00:00:00.000Z");
  assert.equal(before.window?.closesAt, "2026-12-06T23:59:59.999Z");
  assert.throws(() => startSession(before, "2026-12-05T12:00:00.000Z"), /not open/);

  const inside = createDiaryTask(config, "2026-12-06T09:00:00.000Z");
  assert.equal(inside.state, "open");

  const after = createDiaryTask(config, "2026-12-07T00:30:00.000Z");
  assert.equal(after.state, "closed");
  assert.throws(() => startSession(after, "2026-12-07T00:30:00.000Z"), /not open/);
});

test("completion steps through visible items only and produces a scored response record", () => {
  const task = createDiaryTask(config, "2026-12-06T09:00:00.000Z");
  const session = startSession(task, "2026-12-06T09:00:00.000Z");

  // Pain follow-ups stay hidden until pain is reported.
  assert.deepEqual(itemIds(session), ["pain_now", "fatigue", "sleep_quality", "day_note"]);
  assert.throws(() => setAnswer(session, "pain_interference", "3"), /not currently visible/);

  // Required visible items unanswered: pain_now, fatigue, sleep_quality.
  assert.equal(validateSession(session).length, 3);

  setAnswer(session, "pain_now", 6);
  assert.deepEqual(itemIds(session), [
    "pain_now",
    "pain_location",
    "pain_interference",
    "fatigue",
    "sleep_quality",
    "worst_pain_time",
    "day_note",
  ]);

  setAnswer(session, "pain_location", ["back", "leg"]);
  setAnswer(session, "pain_interference", "3");
  setAnswer(session, "fatigue", "2");
  setAnswer(session, "sleep_quality", "good");
  setAnswer(session, "worst_pain_time", "2026-12-06T14:30:00.000Z");
  setAnswer(session, "day_note", "Felt better after lunch.");
  assert.deepEqual(validateSession(session), []);

  const record = submitSession(session, "2026-12-06T20:15:00.000Z", { id: "resp-diary-1" });
  assert.equal(record.id, "resp-diary-1");
  assert.equal(record.subjectId, "subject-demo-001");
  assert.equal(record.instrumentVersionId, "version-demo-diary-en-1");
  assert.equal(record.visitId, "daily_diary");
  assert.equal(record.submittedByRole, "patient");
  assert.equal(record.status, "submitted");
  assert.equal(record.submittedAt, "2026-12-06T20:15:00.000Z");
  assert.equal(record.createdAt, "2026-12-06T09:00:00.000Z");
  assert.equal(record.updatedAt, "2026-12-06T20:15:00.000Z");
  assert.equal(record.answers.pain_now, 6);
  // Hand-computed in docs/instrument-engine.md: total 12, pain mean 4.5.
  assert.equal(record.score, 12);
  assert.equal(record.scores.find((s) => s.ruleId === "symptom_total")?.value, 12);
  assert.equal(record.scores.find((s) => s.ruleId === "pain_mean")?.value, 4.5);

  assert.throws(() => submitSession(session, "2026-12-06T20:16:00.000Z"), /already submitted/);
});

test("submission after the window closes is rejected", () => {
  const task = createDiaryTask(config, "2026-12-06T09:00:00.000Z");
  const session = startSession(task, "2026-12-06T09:00:00.000Z");
  setAnswer(session, "pain_now", 0);
  setAnswer(session, "fatigue", "1");
  setAnswer(session, "sleep_quality", "fair");
  assert.throws(
    () => submitSession(session, "2026-12-07T00:30:00.000Z"),
    /outside the visit window/,
  );
});

test("offline outbox holds two responses and drains them in order on sync", async () => {
  const outbox = createOutbox();
  const first = completedDiaryRecord("resp-a");
  const second = completedDiaryRecord("resp-b");
  enqueueResponse(outbox, first, "2026-12-06T09:05:00.000Z");
  enqueueResponse(outbox, second, "2026-12-06T09:06:00.000Z");
  assert.equal(pendingEntries(outbox).length, 2);

  const sentOrder: string[] = [];
  const result = await syncOutbox(
    outbox,
    async (record) => {
      sentOrder.push(record.id);
    },
    "2026-12-06T18:00:00.000Z",
  );
  assert.deepEqual(sentOrder, ["resp-a", "resp-b"]);
  assert.deepEqual(result.sentIds, ["resp-a", "resp-b"]);
  assert.equal(result.failedId, null);
  assert.equal(result.remaining, 0);
  assert.ok(outbox.entries.every((e) => e.state === "synced"));
  assert.ok(outbox.entries.every((e) => e.syncedAt === "2026-12-06T18:00:00.000Z"));
  // The records keep their completion times; sync does not rewrite them.
  assert.equal(first.submittedAt, "2026-12-06T09:05:00.000Z");
});

test("outbox stops at the first failure and the rest stay queued for the next sync", async () => {
  const outbox = createOutbox();
  enqueueResponse(outbox, completedDiaryRecord("resp-a"), "2026-12-06T09:05:00.000Z");
  enqueueResponse(outbox, completedDiaryRecord("resp-b"), "2026-12-06T09:06:00.000Z");

  const failed = await syncOutbox(
    outbox,
    async () => {
      throw new Error("offline");
    },
    "2026-12-06T18:00:00.000Z",
  );
  assert.deepEqual(failed.sentIds, []);
  assert.equal(failed.failedId, "resp-a");
  assert.equal(failed.remaining, 2);
  assert.equal(outbox.entries[0].attempts, 1);
  assert.equal(outbox.entries[0].lastError, "offline");
  assert.equal(outbox.entries[1].attempts, 0);

  const retried = await syncOutbox(outbox, async () => {}, "2026-12-06T19:00:00.000Z");
  assert.deepEqual(retried.sentIds, ["resp-a", "resp-b"]);
  assert.equal(retried.remaining, 0);
});

test("reminders fire at open, before close, and after a missed window", () => {
  const schedule = buildSchedule(diary, "2026-12-06");
  assert.equal(schedule.length, 1);

  const atOpen = dueReminders(schedule, "2026-12-06T01:00:00.000Z");
  assert.deepEqual(atOpen.map((r) => r.kind), ["window-open"]);

  // Close is 23:59:59.999; the 4-hour pre-close reminder fires at 19:59:59.999.
  const beforeClose = dueReminders(schedule, "2026-12-06T21:00:00.000Z");
  assert.deepEqual(beforeClose.map((r) => r.kind), ["window-open", "pre-close"]);
  assert.equal(beforeClose[1].fireAt, "2026-12-06T19:59:59.999Z");

  const afterClose = dueReminders(schedule, "2026-12-07T01:00:00.000Z");
  assert.deepEqual(afterClose.map((r) => r.kind), ["window-missed"]);

  const completed = dueReminders(schedule, "2026-12-07T01:00:00.000Z", {
    completedVisitIds: new Set(["daily_diary"]),
  });
  assert.deepEqual(completed, []);
});

test("compliance: 4 scheduled, 3 completed, 1 missed is 75 percent", () => {
  const specs = [0, 1, 2, 3].map((dayOffset) => ({
    visitId: `day${dayOffset + 1}`,
    dayOffset,
    openBeforeDays: 0,
    openAfterDays: 0,
  }));
  const schedule = scheduleFromSpecs(specs, "2026-12-02");

  function fixtureRecord(id: string, subjectId: string, visitId: string): ResponseRecord {
    return {
      id,
      subjectId,
      instrumentVersionId: "version-demo-diary-en-1",
      visitId,
      submittedByRole: "patient",
      answers: {},
      score: null,
      scores: [],
      status: "submitted",
      submittedAt: "2026-12-06T08:00:00.000Z",
      createdAt: "2026-12-06T08:00:00.000Z",
      updatedAt: "2026-12-06T08:00:00.000Z",
    };
  }

  const responses = [
    fixtureRecord("r1", "subject-demo-001", "day1"),
    fixtureRecord("r2", "subject-demo-001", "day2"),
    fixtureRecord("r3", "subject-demo-001", "day3"),
    // Another subject's day4 response must not count for this subject.
    fixtureRecord("r4", "subject-demo-002", "day4"),
  ];

  const summary = computeCompliance(
    "subject-demo-001",
    schedule,
    responses,
    { fromIso: "2026-12-01T00:00:00.000Z", toIso: "2026-12-31T23:59:59.999Z" },
    "2026-12-06T12:00:00.000Z",
  );
  assert.equal(summary.scheduled, 4);
  assert.equal(summary.completed, 3);
  assert.equal(summary.missed, 1);
  assert.equal(summary.pending, 0);
  assert.equal(summary.percentage, 75);
  assert.deepEqual(
    summary.visits.map((v) => v.outcome),
    ["completed", "completed", "completed", "missed"],
  );
});
