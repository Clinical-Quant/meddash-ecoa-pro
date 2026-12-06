// Offline outbox for Meddash eCOA Pro patient responses.
//
// A subject completes a diary where connectivity is unreliable, so a
// submitted response is not sent at completion time: it is queued in the
// outbox and synced later. The queue is a plain in-memory structure here;
// a deployment persists the same shape (for example in local storage or a
// local database) so queued responses survive an app restart. The
// transport is an injectable send function - no real network in this
// module - so tests simulate connectivity by choosing whether send
// resolves or throws.

import type { ResponseRecord } from "./session.ts";

export type OutboxEntryState = "queued" | "synced";

export interface OutboxEntry {
  record: ResponseRecord;
  state: OutboxEntryState;
  /** When the response entered the queue (device clock at completion). */
  queuedAt: string;
  /** When the sync succeeded; null while queued. */
  syncedAt: string | null;
  /** How many sync attempts have been made against this entry. */
  attempts: number;
  /** Message of the last failed attempt; null when none or after success. */
  lastError: string | null;
}

export interface Outbox {
  entries: OutboxEntry[];
}

export function createOutbox(): Outbox {
  return { entries: [] };
}

/**
 * Queue a submitted response for sync. The record keeps its original
 * submittedAt (the completion time); the outbox tracks queueing and sync
 * separately, so a late sync never rewrites when the diary was completed.
 */
export function enqueueResponse(outbox: Outbox, record: ResponseRecord, nowIso: string): OutboxEntry {
  if (outbox.entries.some((e) => e.record.id === record.id)) {
    throw new Error(`Response ${record.id} is already in the outbox`);
  }
  const entry: OutboxEntry = {
    record,
    state: "queued",
    queuedAt: nowIso,
    syncedAt: null,
    attempts: 0,
    lastError: null,
  };
  outbox.entries.push(entry);
  return entry;
}

/** Entries still waiting to sync, in queue order. */
export function pendingEntries(outbox: Outbox): OutboxEntry[] {
  return outbox.entries.filter((e) => e.state === "queued");
}

/**
 * The transport: sends one response record and resolves on success, throws
 * or rejects on failure. A deployment injects the real API call; tests
 * inject a recorder or a failure.
 */
export type SendFunction = (record: ResponseRecord) => Promise<void>;

export interface SyncResult {
  /** Ids of the responses sent by this sync, in the order they were sent. */
  sentIds: string[];
  /** Id of the entry whose send failed and stopped the drain; null on a clean drain. */
  failedId: string | null;
  /** Entries still queued after this sync. */
  remaining: number;
}

/**
 * Drain the queue in order (first completed, first sent). Stops at the
 * first failure: responses are never reordered around a failure, and the
 * failed entry plus everything behind it stay queued for the next sync.
 */
export async function syncOutbox(
  outbox: Outbox,
  send: SendFunction,
  nowIso: string,
): Promise<SyncResult> {
  const sentIds: string[] = [];
  let failedId: string | null = null;
  for (const entry of pendingEntries(outbox)) {
    entry.attempts += 1;
    try {
      await send(entry.record);
    } catch (error) {
      entry.lastError = error instanceof Error ? error.message : String(error);
      failedId = entry.record.id;
      break;
    }
    entry.state = "synced";
    entry.syncedAt = nowIso;
    entry.lastError = null;
    sentIds.push(entry.record.id);
  }
  return { sentIds, failedId, remaining: pendingEntries(outbox).length };
}
