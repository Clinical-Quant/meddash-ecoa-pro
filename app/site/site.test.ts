// Tests for the Meddash eCOA Pro site portal modules.
//
// Run with Node 24 (built-in test runner, TypeScript type stripping, no
// dependencies to install):
//
//   node --test app/site/site.test.ts
//
// Hand-computed expectations for the ClinRO completion, from
// demo-data/clinician-functioning-rating.json: answers mobility "2",
// transfers "3", self-care dressing "4", self-care eating "2", expression
// "3", comprehension "1" give domain means of (2 + 3) / 2 = 2.5 (mobility),
// (4 + 2) / 2 = 3 (self-care) and (3 + 1) / 2 = 2 (communication), and a
// require-all functioning total of 2 + 3 + 4 + 2 + 3 + 1 = 15. Mobility 2
// keeps mobility_aid hidden (it shows only at mobility <= 1). The rating's
// week_4 window anchored on 2026-11-08 runs from 2026-12-03T00:00:00.000Z
// to 2026-12-09T23:59:59.999Z.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import {
  clinroItems,
  createClinroTask,
  setClinroAnswer,
  startClinroSession,
  submitClinroSession,
  validateClinroSession,
} from "./clinro.ts";
import type { ClinroTaskConfig } from "./clinro.ts";
import {
  answerQuery,
  closeQuery,
  createQueryLog,
  listQueries,
  raiseQuery,
} from "./queries.ts";
import {
  changeSubjectStatus,
  createRegistry,
  enrolSubject,
  listSubjectsBySite,
} from "./subjects.ts";
import type { ResponseRecord } from "../patient/session.ts";
import type { InstrumentDefinition } from "../engine/types.ts";

function loadDemo(name: string): InstrumentDefinition {
  const url = new URL(`../../demo-data/${name}`, import.meta.url);
  return JSON.parse(readFileSync(url, "utf8")) as InstrumentDefinition;
}

const rating = loadDemo("clinician-functioning-rating.json");

const STUDY = "study-demo";
const SITE_A = "site-a";
const SITE_B = "site-b";
const COORDINATOR = { actorId: "user-coord-1", actorRole: "coordinator" };
const CLINICIAN = { actorId: "user-clin-1", actorRole: "clinician" };

const clinroConfig: ClinroTaskConfig = {
  subjectId: "subj-101",
  subjectCode: "SUBJ-101",
  instrumentVersionId: "version-demo-clinro-en-1",
  visitId: "week_4",
  anchorDate: "2026-11-08",
  definition: rating,
};

/** A full set of valid ClinRO answers, per the hand-computed example above. */
function answerRating(session: ReturnType<typeof startClinroSession>): void {
  setClinroAnswer(session, "mobility", "2");
  setClinroAnswer(session, "transfers", "3");
  setClinroAnswer(session, "self_care_dressing", "4");
  setClinroAnswer(session, "self_care_eating", "2");
  setClinroAnswer(session, "communication_expression", "3");
  setClinroAnswer(session, "communication_comprehension", "1");
  setClinroAnswer(session, "global_rating", "improved");
}

function fixtureResponse(id: string, subjectId: string, visitId: string): ResponseRecord {
  return {
    id,
    subjectId,
    instrumentVersionId: "version-demo-clinro-en-1",
    visitId,
    submittedByRole: "clinician",
    answers: {},
    score: null,
    scores: [],
    status: "submitted",
    submittedAt: "2026-12-06T10:00:00.000Z",
    createdAt: "2026-12-06T10:00:00.000Z",
    updatedAt: "2026-12-06T10:00:00.000Z",
  };
}

test("enrolment and listing by site, with schedule states", () => {
  const registry = createRegistry();
  const first = enrolSubject(
    registry,
    { studyId: STUDY, siteId: SITE_A, subjectCode: "SUBJ-101", anchorDate: "2026-11-08" },
    COORDINATOR,
    "2026-11-08T09:00:00.000Z",
    { id: "subj-101" },
  );
  enrolSubject(
    registry,
    { studyId: STUDY, siteId: SITE_A, subjectCode: "SUBJ-102", anchorDate: "2026-11-20" },
    COORDINATOR,
    "2026-11-20T09:00:00.000Z",
    { id: "subj-102" },
  );
  enrolSubject(
    registry,
    { studyId: STUDY, siteId: SITE_B, subjectCode: "SUBJ-201", anchorDate: "2026-11-08" },
    COORDINATOR,
    "2026-11-08T09:30:00.000Z",
    { id: "subj-201" },
  );

  // The enrolment itself is audited as an insert with no before state.
  assert.equal(first.subject.status, "enrolled");
  assert.equal(first.subject.enrolledOn, "2026-11-08");
  assert.equal(first.audit.action, "insert");
  assert.equal(first.audit.tableName, "subject");
  assert.equal(first.audit.beforeState, null);
  assert.equal(first.audit.afterState?.subjectCode, "SUBJ-101");
  assert.equal(registry.auditLog.length, 3);

  // Subject codes are unique within the study, across sites.
  assert.throws(
    () =>
      enrolSubject(
        registry,
        { studyId: STUDY, siteId: SITE_B, subjectCode: "SUBJ-101", anchorDate: "2026-12-01" },
        COORDINATOR,
        "2026-12-01T09:00:00.000Z",
      ),
    /already exists/,
  );

  const now = "2026-12-06T12:00:00.000Z";
  const siteA = listSubjectsBySite(registry, SITE_A, {
    windowSpecs: rating.visitWindows,
    nowIso: now,
  });
  assert.deepEqual(
    siteA.map((r) => r.subject.subjectCode),
    ["SUBJ-101", "SUBJ-102"],
  );
  // SUBJ-101 anchored 2026-11-08: week_4 window is open on 2026-12-06.
  assert.equal(siteA[0].schedule[0].visitId, "week_4");
  assert.equal(siteA[0].schedule[0].window.opensAt, "2026-12-03T00:00:00.000Z");
  assert.equal(siteA[0].schedule[0].window.closesAt, "2026-12-09T23:59:59.999Z");
  assert.equal(siteA[0].schedule[0].state, "open");
  // SUBJ-102 anchored 2026-11-20: the same visit is still upcoming.
  assert.equal(siteA[1].schedule[0].state, "upcoming");

  // A submitted response for the visit marks that visit completed.
  const withResponse = listSubjectsBySite(registry, SITE_A, {
    windowSpecs: rating.visitWindows,
    responses: [fixtureResponse("resp-clinro-1", "subj-101", "week_4")],
    nowIso: now,
  });
  assert.equal(withResponse[0].schedule[0].state, "completed");
  assert.equal(withResponse[1].schedule[0].state, "upcoming");

  // Listing is per site: site B sees only its own subject.
  const siteB = listSubjectsBySite(registry, SITE_B, {
    windowSpecs: rating.visitWindows,
    nowIso: now,
  });
  assert.deepEqual(
    siteB.map((r) => r.subject.subjectCode),
    ["SUBJ-201"],
  );
});

test("withdrawal is reflected in the listing and in the audit trail", () => {
  const registry = createRegistry();
  enrolSubject(
    registry,
    { studyId: STUDY, siteId: SITE_A, subjectCode: "SUBJ-101", anchorDate: "2026-11-08" },
    COORDINATOR,
    "2026-11-08T09:00:00.000Z",
    { id: "subj-101" },
  );

  const { subject, audit } = changeSubjectStatus(
    registry,
    "subj-101",
    "withdrawn",
    CLINICIAN,
    "2026-12-05T15:00:00.000Z",
  );
  assert.equal(subject.status, "withdrawn");
  assert.equal(subject.updatedAt, "2026-12-05T15:00:00.000Z");
  assert.equal(audit.action, "update");
  assert.equal(audit.actorRole, "clinician");
  assert.equal(audit.beforeState?.status, "enrolled");
  assert.equal(audit.afterState?.status, "withdrawn");
  assert.equal(registry.auditLog.length, 2);

  const rows = listSubjectsBySite(registry, SITE_A);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].subject.status, "withdrawn");

  // A withdrawn subject is final.
  assert.throws(
    () => changeSubjectStatus(registry, "subj-101", "completed", CLINICIAN, "2026-12-06T09:00:00.000Z"),
    /already withdrawn/,
  );
});

test("ClinRO completion scores the three domains and the total, as clinician", () => {
  const task = createClinroTask(clinroConfig, "2026-12-06T10:00:00.000Z");
  assert.equal(task.state, "open");
  assert.equal(task.window?.opensAt, "2026-12-03T00:00:00.000Z");
  assert.equal(task.window?.closesAt, "2026-12-09T23:59:59.999Z");

  const session = startClinroSession(task, "2026-12-06T10:00:00.000Z");
  setClinroAnswer(session, "mobility", "2");
  // Mobility 2 is above the mobility_aid threshold, so the item stays hidden.
  assert.ok(!clinroItems(session).some((i) => i.id === "mobility_aid"));
  assert.throws(() => setClinroAnswer(session, "mobility_aid", "cane"), /not currently visible/);

  setClinroAnswer(session, "transfers", "3");
  setClinroAnswer(session, "self_care_dressing", "4");
  setClinroAnswer(session, "self_care_eating", "2");
  setClinroAnswer(session, "communication_expression", "3");
  setClinroAnswer(session, "communication_comprehension", "1");
  setClinroAnswer(session, "global_rating", "improved");
  assert.deepEqual(validateClinroSession(session), []);

  const record = submitClinroSession(session, "2026-12-06T10:20:00.000Z", { id: "resp-clinro-1" });
  assert.equal(record.id, "resp-clinro-1");
  assert.equal(record.subjectId, "subj-101");
  assert.equal(record.instrumentVersionId, "version-demo-clinro-en-1");
  assert.equal(record.visitId, "week_4");
  assert.equal(record.submittedByRole, "clinician");
  assert.equal(record.status, "submitted");
  assert.equal(record.submittedAt, "2026-12-06T10:20:00.000Z");
  assert.equal(record.answers.mobility_aid, undefined);
  // Hand-computed above: domain means 2.5, 3 and 2; total 15; the primary
  // rule (mobility domain) is the record's score.
  assert.equal(record.scores.find((s) => s.ruleId === "mobility_domain")?.value, 2.5);
  assert.equal(record.scores.find((s) => s.ruleId === "self_care_domain")?.value, 3);
  assert.equal(record.scores.find((s) => s.ruleId === "communication_domain")?.value, 2);
  assert.equal(record.scores.find((s) => s.ruleId === "functioning_total")?.value, 15);
  assert.equal(record.score, 2.5);
});

test("a query is raised, answered and closed, with its status history", () => {
  const log = createQueryLog();
  const query = raiseQuery(
    log,
    {
      subjectId: "subj-101",
      responseId: "resp-clinro-1",
      itemId: "transfers",
      queryText: "Transfers scored 3 but the visit note describes full assistance. Please confirm.",
      raisedByRole: "coordinator",
    },
    "2026-12-06T11:00:00.000Z",
    { id: "query-1" },
  );
  assert.equal(query.status, "open");
  assert.equal(query.subjectId, "subj-101");
  assert.equal(query.responseId, "resp-clinro-1");
  assert.equal(query.itemId, "transfers");
  assert.equal(query.history.length, 1);
  assert.equal(query.history[0].status, "open");

  // An open query cannot be closed before it is answered.
  assert.throws(
    () => closeQuery(log, "query-1", { byRole: "coordinator" }, "2026-12-06T11:30:00.000Z"),
    /not answered/,
  );

  answerQuery(
    log,
    "query-1",
    { answerText: "Confirmed: the subject transferred with standby assist only; score stands.", byRole: "clinician" },
    "2026-12-06T14:00:00.000Z",
  );
  assert.equal(query.status, "answered");
  assert.equal(query.answeredByRole, "clinician");
  assert.equal(query.answeredAt, "2026-12-06T14:00:00.000Z");

  // An answered query cannot be answered again.
  assert.throws(
    () => answerQuery(log, "query-1", { answerText: "Again.", byRole: "clinician" }, "2026-12-06T14:30:00.000Z"),
    /not open/,
  );

  closeQuery(log, "query-1", { byRole: "coordinator" }, "2026-12-06T16:00:00.000Z");
  assert.equal(query.status, "closed");
  assert.equal(query.closedByRole, "coordinator");
  assert.equal(query.closedAt, "2026-12-06T16:00:00.000Z");
  assert.deepEqual(
    query.history.map((h) => h.status),
    ["open", "answered", "closed"],
  );
  assert.deepEqual(
    query.history.map((h) => h.changedAt),
    ["2026-12-06T11:00:00.000Z", "2026-12-06T14:00:00.000Z", "2026-12-06T16:00:00.000Z"],
  );
  assert.equal(
    query.history[1].note,
    "Confirmed: the subject transferred with standby assist only; score stands.",
  );

  // Field-level queries need their response; filters see the closed query.
  assert.throws(
    () =>
      raiseQuery(
        log,
        { subjectId: "subj-101", itemId: "transfers", queryText: "No response given.", raisedByRole: "coordinator" },
        "2026-12-06T17:00:00.000Z",
      ),
    /needs a responseId/,
  );
  assert.equal(listQueries(log, { subjectId: "subj-101", status: "closed" }).length, 1);
  assert.equal(listQueries(log, { status: "open" }).length, 0);
});

test("a ClinRO submission after the window closes is rejected", () => {
  const task = createClinroTask(clinroConfig, "2026-12-06T10:00:00.000Z");
  const session = startClinroSession(task, "2026-12-06T10:00:00.000Z");
  answerRating(session);
  assert.deepEqual(validateClinroSession(session), []);
  // The week_4 window closes at the end of 2026-12-09.
  assert.throws(
    () => submitClinroSession(session, "2026-12-10T09:00:00.000Z"),
    /outside the visit window/,
  );
});
