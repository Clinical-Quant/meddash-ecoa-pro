// Issue and data-query log for the Meddash eCOA Pro site portal.
//
// A data query is how a reviewer asks a site to clarify one piece of
// collected data: it points at a subject, and optionally at one response
// and one item inside that response, carries the question text, and moves
// through open, answered and closed as the site responds and the reviewer
// accepts the answer. Queries are field-level by design: subject is
// always required, response and item narrow the pointer as far as the
// question reaches.
//
// The S1 data model (docs/data-model.md) has no query table, so the shape
// below is a documented S4 extension - see docs/site-portal.md. It follows
// the model's conventions: UUID primary key, UTC timestamps, and a status
// history kept on the record the way audit_log keeps the trail for the
// core tables.

export type QueryStatus = "open" | "answered" | "closed";

export interface QueryStatusChange {
  status: QueryStatus;
  changedAt: string;
  /** Role of the actor who made the change, for example coordinator or clinician. */
  byRole: string;
  /** The answer text, recorded on the answered transition; otherwise null. */
  note: string | null;
}

/**
 * One data query (S4 extension shape, not an S1 table). `itemId` is the id
 * of an item inside the response's instrument definition; it is null for
 * subject-level and response-level queries.
 */
export interface DataQuery {
  id: string;
  subjectId: string;
  responseId: string | null;
  itemId: string | null;
  queryText: string;
  status: QueryStatus;
  raisedByRole: string;
  raisedAt: string;
  answerText: string | null;
  answeredByRole: string | null;
  answeredAt: string | null;
  closedByRole: string | null;
  closedAt: string | null;
  /** Every status transition, oldest first, starting with the raise. */
  history: QueryStatusChange[];
  createdAt: string;
  updatedAt: string;
}

/** The portal's query store. */
export interface QueryLog {
  queries: DataQuery[];
}

export function createQueryLog(): QueryLog {
  return { queries: [] };
}

export interface RaiseQueryInput {
  subjectId: string;
  responseId?: string | null;
  itemId?: string | null;
  queryText: string;
  raisedByRole: string;
}

/** Raise a query. It starts open, with the raise as its first history entry. */
export function raiseQuery(
  log: QueryLog,
  input: RaiseQueryInput,
  nowIso: string,
  options?: { id?: string },
): DataQuery {
  const text = input.queryText.trim();
  if (!text) throw new Error("queryText must not be empty");
  if (input.itemId != null && input.responseId == null) {
    throw new Error("A field-level query needs a responseId as well as an itemId");
  }
  const query: DataQuery = {
    id: options?.id ?? globalThis.crypto.randomUUID(),
    subjectId: input.subjectId,
    responseId: input.responseId ?? null,
    itemId: input.itemId ?? null,
    queryText: text,
    status: "open",
    raisedByRole: input.raisedByRole,
    raisedAt: nowIso,
    answerText: null,
    answeredByRole: null,
    answeredAt: null,
    closedByRole: null,
    closedAt: null,
    history: [{ status: "open", changedAt: nowIso, byRole: input.raisedByRole, note: null }],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  log.queries.push(query);
  return query;
}

function findQuery(log: QueryLog, queryId: string): DataQuery {
  const query = log.queries.find((q) => q.id === queryId);
  if (!query) throw new Error(`Unknown query: ${queryId}`);
  return query;
}

/**
 * Answer an open query. The answer is recorded on the query and in its
 * history. Only an open query can be answered.
 */
export function answerQuery(
  log: QueryLog,
  queryId: string,
  answer: { answerText: string; byRole: string },
  nowIso: string,
): DataQuery {
  const query = findQuery(log, queryId);
  if (query.status !== "open") {
    throw new Error(`Query ${queryId} is ${query.status}, not open`);
  }
  const text = answer.answerText.trim();
  if (!text) throw new Error("answerText must not be empty");
  query.status = "answered";
  query.answerText = text;
  query.answeredByRole = answer.byRole;
  query.answeredAt = nowIso;
  query.updatedAt = nowIso;
  query.history.push({
    status: "answered",
    changedAt: nowIso,
    byRole: answer.byRole,
    note: text,
  });
  return query;
}

/**
 * Close an answered query: the reviewer accepts the answer. Only an
 * answered query can be closed - an open query still needs its answer.
 */
export function closeQuery(
  log: QueryLog,
  queryId: string,
  actor: { byRole: string },
  nowIso: string,
): DataQuery {
  const query = findQuery(log, queryId);
  if (query.status !== "answered") {
    throw new Error(`Query ${queryId} is ${query.status}, not answered`);
  }
  query.status = "closed";
  query.closedByRole = actor.byRole;
  query.closedAt = nowIso;
  query.updatedAt = nowIso;
  query.history.push({
    status: "closed",
    changedAt: nowIso,
    byRole: actor.byRole,
    note: null,
  });
  return query;
}

export interface ListQueriesFilter {
  subjectId?: string;
  responseId?: string;
  status?: QueryStatus;
}

/** List queries in raise order, optionally filtered by subject, response or status. */
export function listQueries(log: QueryLog, filter?: ListQueriesFilter): DataQuery[] {
  return log.queries.filter(
    (q) =>
      (filter?.subjectId === undefined || q.subjectId === filter.subjectId) &&
      (filter?.responseId === undefined || q.responseId === filter.responseId) &&
      (filter?.status === undefined || q.status === filter.status),
  );
}
