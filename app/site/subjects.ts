// Subject management for the Meddash eCOA Pro site portal.
//
// Site staff enrol demo subjects, list them by site with their schedule
// state, and close out subjects as completed or withdrawn. Subjects are
// identified by code only - there are no name, date-of-birth or other PHI
// fields anywhere in this module, matching the `subject` table in
// docs/data-model.md.
//
// Pure logic with an injectable clock, in the style of the patient app:
// no UI, no storage, no framework. The registry stands in for the database
// tables; every mutation also appends an audit-shaped record (the
// camelCase shape of an `audit_log` row) to the registry's trail, the way
// the database trigger described in docs/architecture.md would.

import { resolveWindow } from "../engine/runtime.ts";
import type { ResolvedWindow, VisitWindowSpec } from "../engine/types.ts";
import type { ResponseRecord } from "../patient/session.ts";

export type SubjectStatus = "screened" | "enrolled" | "completed" | "withdrawn";

/**
 * One demo subject, shaped like the `subject` table in
 * docs/data-model.md. `enrolledOn` is the subject's schedule anchor date:
 * visit windows are resolved against it.
 */
export interface SubjectRecord {
  id: string;
  studyId: string;
  siteId: string;
  /** A code, never a name. Unique within the study. */
  subjectCode: string;
  status: SubjectStatus;
  enrolledOn: string | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * One audit trail entry, shaped like an `audit_log` row in
 * docs/data-model.md (camelCase naming of the TypeScript layer).
 */
export interface AuditRecord {
  id: number;
  tableName: string;
  recordId: string;
  action: "insert" | "update" | "delete";
  actorId: string | null;
  actorRole: string;
  changedAt: string;
  beforeState: SubjectRecord | null;
  afterState: SubjectRecord | null;
}

/** The site portal's subject store: subject rows plus their audit trail. */
export interface SubjectRegistry {
  subjects: SubjectRecord[];
  auditLog: AuditRecord[];
}

export function createRegistry(): SubjectRegistry {
  return { subjects: [], auditLog: [] };
}

export interface Actor {
  /** Auth user id of the actor; null for system actions, as in audit_log. */
  actorId?: string | null;
  /** Role of the actor, recorded in the audit trail. */
  actorRole: string;
}

function appendAudit(
  registry: SubjectRegistry,
  entry: Omit<AuditRecord, "id">,
): AuditRecord {
  const record: AuditRecord = { id: registry.auditLog.length + 1, ...entry };
  registry.auditLog.push(record);
  return record;
}

function assertIsoDate(value: string, field: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(new Date(value).getTime())) {
    throw new Error(`${field} must be an ISO date (YYYY-MM-DD), got: ${value}`);
  }
}

export interface EnrolSubjectInput {
  studyId: string;
  siteId: string;
  subjectCode: string;
  /** Anchor date for the subject's schedule, for example the enrolment day. */
  anchorDate: string;
}

/**
 * Enrol a demo subject at a site. The subject code must be unique within
 * the study (the data model's constraint) and the anchor date becomes
 * enrolled_on. Returns the subject row and the audit record of the
 * enrolment; the audit record is also in registry.auditLog.
 */
export function enrolSubject(
  registry: SubjectRegistry,
  input: EnrolSubjectInput,
  actor: Actor,
  nowIso: string,
  options?: { id?: string },
): { subject: SubjectRecord; audit: AuditRecord } {
  const code = input.subjectCode.trim();
  if (!code) throw new Error("subjectCode must not be empty");
  assertIsoDate(input.anchorDate, "anchorDate");
  const clash = registry.subjects.find(
    (s) => s.studyId === input.studyId && s.subjectCode === code,
  );
  if (clash) {
    throw new Error(`Subject code ${code} already exists in study ${input.studyId}`);
  }
  const subject: SubjectRecord = {
    id: options?.id ?? globalThis.crypto.randomUUID(),
    studyId: input.studyId,
    siteId: input.siteId,
    subjectCode: code,
    status: "enrolled",
    enrolledOn: input.anchorDate,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  registry.subjects.push(subject);
  const audit = appendAudit(registry, {
    tableName: "subject",
    recordId: subject.id,
    action: "insert",
    actorId: actor.actorId ?? null,
    actorRole: actor.actorRole,
    changedAt: nowIso,
    beforeState: null,
    afterState: { ...subject },
  });
  return { subject, audit };
}

export type SubjectScheduleState = "upcoming" | "open" | "completed" | "missed";

export interface SubjectVisitState {
  visitId: string;
  window: ResolvedWindow;
  state: SubjectScheduleState;
}

export interface SubjectListRow {
  subject: SubjectRecord;
  /** One entry per scheduled visit, in spec order. Empty when no schedule is supplied. */
  schedule: SubjectVisitState[];
}

export interface ListSubjectsOptions {
  /** The study schedule, as visit window specs; resolved per subject against enrolled_on. */
  windowSpecs?: VisitWindowSpec[];
  /** Responses used to mark visits completed (any status other than draft counts). */
  responses?: ResponseRecord[];
  /** Required when windowSpecs are supplied: the moment the states are computed at. */
  nowIso?: string;
}

/**
 * List the subjects of one site, each with their schedule state: for every
 * visit in the supplied schedule, whether that visit is upcoming, open,
 * completed (a non-draft response exists for it) or missed (the window has
 * closed with no response). Subjects appear in enrolment order.
 */
export function listSubjectsBySite(
  registry: SubjectRegistry,
  siteId: string,
  options?: ListSubjectsOptions,
): SubjectListRow[] {
  const specs = options?.windowSpecs ?? [];
  if (specs.length > 0 && !options?.nowIso) {
    throw new Error("nowIso is required when windowSpecs are supplied");
  }
  const now = options?.nowIso ? new Date(options.nowIso).getTime() : 0;
  if (specs.length > 0 && Number.isNaN(now)) {
    throw new Error(`Invalid timestamp: ${options?.nowIso}`);
  }
  const responses = options?.responses ?? [];
  return registry.subjects
    .filter((s) => s.siteId === siteId)
    .map((subject) => {
      const schedule: SubjectVisitState[] = specs.map((spec) => {
        if (!subject.enrolledOn) {
          throw new Error(`Subject ${subject.subjectCode} has no anchor date to resolve a schedule`);
        }
        const window = resolveWindow(spec, subject.enrolledOn);
        const completed = responses.some(
          (r) =>
            r.subjectId === subject.id && r.visitId === spec.visitId && r.status !== "draft",
        );
        let state: SubjectScheduleState;
        if (completed) state = "completed";
        else if (now < new Date(window.opensAt).getTime()) state = "upcoming";
        else if (now <= new Date(window.closesAt).getTime()) state = "open";
        else state = "missed";
        return { visitId: spec.visitId, window, state };
      });
      return { subject, schedule };
    });
}

export type SubjectEndStatus = "completed" | "withdrawn";

/**
 * Close out a subject as completed or withdrawn. Only a screened or
 * enrolled subject can be closed out; a subject already completed or
 * withdrawn is final. Returns the updated row and the audit record of the
 * change, whose before and after states are the row around the transition.
 */
export function changeSubjectStatus(
  registry: SubjectRegistry,
  subjectId: string,
  next: SubjectEndStatus,
  actor: Actor,
  nowIso: string,
): { subject: SubjectRecord; audit: AuditRecord } {
  const subject = registry.subjects.find((s) => s.id === subjectId);
  if (!subject) throw new Error(`Unknown subject: ${subjectId}`);
  if (subject.status === "completed" || subject.status === "withdrawn") {
    throw new Error(`Subject ${subject.subjectCode} is already ${subject.status} and cannot change`);
  }
  const before: SubjectRecord = { ...subject };
  subject.status = next;
  subject.updatedAt = nowIso;
  const audit = appendAudit(registry, {
    tableName: "subject",
    recordId: subject.id,
    action: "update",
    actorId: actor.actorId ?? null,
    actorRole: actor.actorRole,
    changedAt: nowIso,
    beforeState: before,
    afterState: { ...subject },
  });
  return { subject, audit };
}
