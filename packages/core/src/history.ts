import { randomUUID } from 'node:crypto';
import type { Prisma as HistoryPrisma } from '../../../services/genara-oss/prisma/history-db/generated/prisma/client';
import type { Prisma } from '../../../services/genara-oss/prisma/project-db/generated/prisma/client';
import { getDb, getHistoryDb } from './db';

export type VersionAction = 'CREATED' | 'UPDATED' | 'DELETED' | 'REVERTED' | 'DUPLICATED';
export type Snapshot = Record<string, unknown>;

export type VersionEntry = {
  projectId: string;
  entityType: string;
  entityId: string;
  entityName: string;
  action: VersionAction;
  // The entity as the UI reads it; null for a delete, so restoring that version deletes again.
  state: Snapshot | null;
  revertedToVersion?: number;
};

export type FieldDiff = Record<string, { from: unknown; to: unknown }>;

// One person uses this program; the feed shows every change as theirs.
export const LOCAL_ACTOR = 'local';

const DIFF_IGNORED_KEYS = new Set(['updatedAt', 'createdAt']);

function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(value as Snapshot).sort()) {
      if (!DIFF_IGNORED_KEYS.has(key)) sorted[key] = canonicalize((value as Snapshot)[key]);
    }
    return sorted;
  }
  return value;
}

/** The keys whose value differs, as the feed shows them; null when nothing differs or a side is missing. */
export function computeDiff(before: Snapshot | null, after: Snapshot | null): FieldDiff | null {
  if (!before || !after) return null;
  const diff: FieldDiff = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (DIFF_IGNORED_KEYS.has(key)) continue;
    if (JSON.stringify(canonicalize(before[key])) !== JSON.stringify(canonicalize(after[key]))) {
      diff[key] = { from: canonicalize(before[key]), to: canonicalize(after[key]) };
    }
  }
  return Object.keys(diff).length > 0 ? diff : null;
}

// A snapshot goes through JSON, so dates and undefined leave as the UI reads them.
export const toSnapshot = (value: unknown): Snapshot => JSON.parse(JSON.stringify(value)) as Snapshot;

// What the open transactions want to have recorded, kept until they are committed.
const pending = new WeakMap<object, VersionEntry[]>();

/**
 * A transaction on the model whose changes go into the history. The history is a database of its own, so it cannot commit
 * together with the model: the entries are written right after. A program that ends in between loses an entry of the
 * history, never a change, and a transaction that rolls back leaves no entry.
 */
export async function transact<T>(work: (tx: Prisma.TransactionClient) => Promise<T>, options?: { timeout: number }): Promise<T> {
  const entries: VersionEntry[] = [];
  const result = await getDb().$transaction((tx) => {
    pending.set(tx, entries);
    return work(tx);
  }, options);
  if (entries.length === 0) return result;
  try {
    await getHistoryDb().$transaction(async (history) => {
      for (const entry of entries) await writeVersion(history, entry);
    });
  } catch (error) {
    // The change is saved: answering with a failure would make the person save it a second time.
    console.error(`history: ${entries.length} change(s) of project ${entries[0]!.projectId} were saved without a history entry:`, error);
  }
  return result;
}

/** Notes a change made in the transaction `tx` of `transact`, for the history. */
export function recordVersion(tx: Prisma.TransactionClient, entry: VersionEntry): void {
  const entries = pending.get(tx);
  if (!entries) throw new Error('recordVersion needs the transaction of transact()');
  entries.push(entry);
}

/** One checkpoint per change, numbered per entity like the SaaS history. */
async function writeVersion(history: HistoryPrisma.TransactionClient, entry: VersionEntry): Promise<void> {
  const last = await history.entityVersion.findFirst({
    where: { project_id: entry.projectId, entity_type: entry.entityType, entity_id: entry.entityId },
    orderBy: { version: 'desc' },
    select: { version: true, state: true },
  });
  const diff = entry.action === 'UPDATED' ? computeDiff((last?.state ?? null) as Snapshot | null, entry.state) : null;
  // A save that changed nothing writes no entry.
  if (entry.action === 'UPDATED' && last?.state && entry.state && !diff) return;
  await history.entityVersion.create({
    data: {
      id: randomUUID(),
      project_id: entry.projectId,
      entity_type: entry.entityType,
      entity_id: entry.entityId,
      entity_name: entry.entityName,
      version: (last?.version ?? 0) + 1,
      kind: 'CHECKPOINT',
      action: entry.action,
      actor_id: LOCAL_ACTOR,
      state: (entry.state ?? undefined) as never,
      diff: (diff ?? undefined) as never,
      reverted_to_version: entry.revertedToVersion ?? null,
      created_at: new Date(),
    },
  });
}
