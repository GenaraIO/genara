import { randomUUID } from 'node:crypto';
import type { PrismaClient } from '../../../services/genara-oss/prisma/genara-db/generated/prisma/client';

// A client or the client of an open transaction: both offer the entity version table.
type Db = Pick<PrismaClient, 'entityVersion'>;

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

/** One checkpoint per change, numbered per entity like the SaaS history; returns the new version number. */
export async function recordVersion(db: Db, entry: VersionEntry): Promise<number> {
  const last = await db.entityVersion.findFirst({
    where: { project_id: entry.projectId, entity_type: entry.entityType, entity_id: entry.entityId },
    orderBy: { version: 'desc' },
    select: { version: true, state: true },
  });
  const version = (last?.version ?? 0) + 1;
  const diff = entry.action === 'UPDATED' ? computeDiff((last?.state ?? null) as Snapshot | null, entry.state) : null;
  // A save that changed nothing writes no entry.
  if (entry.action === 'UPDATED' && last?.state && entry.state && !diff) return last.version;
  await db.entityVersion.create({
    data: {
      id: randomUUID(),
      project_id: entry.projectId,
      entity_type: entry.entityType,
      entity_id: entry.entityId,
      entity_name: entry.entityName,
      version,
      kind: 'CHECKPOINT',
      action: entry.action,
      actor_id: LOCAL_ACTOR,
      state: (entry.state ?? undefined) as never,
      diff: (diff ?? undefined) as never,
      reverted_to_version: entry.revertedToVersion ?? null,
      created_at: new Date(),
    },
  });
  return version;
}
