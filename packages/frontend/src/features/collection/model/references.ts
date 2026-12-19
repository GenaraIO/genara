import { translate } from "@/i18n";
import type { CollectionResponse, FieldReference } from "@core/schemas/collection";
import { flattenFields, typeLabel } from "./fields";

type Named = { id: string; name: string; databaseId: string };
type DatabaseRef = { id: string; name: string; kind?: string };

export type ReferenceTarget = Named & { kind: FieldReference["kind"] };
export type ReferenceRow = {
  from: string;
  to: string;
  target: ReferenceTarget;
  sameDatabase: boolean;
  targetKind: string;
  storedAs: string;
};
export type EmbeddedRow = { path: string; type: string; count: number };

export type ReferenceContext = { collections: Named[]; tables: Named[]; databases: DatabaseRef[] };

export function findTarget(reference: FieldReference, context: ReferenceContext): ReferenceTarget | undefined {
  const pool = reference.kind === "collection" ? context.collections : context.tables;
  const target = pool.find((entry) => entry.id === reference.targetId);
  return target && { ...target, kind: reference.kind };
}

/** "feeds._id" inside the same database, "userdb.users" across databases. */
export function targetLabel(target: ReferenceTarget, fromDatabaseId: string, databases: DatabaseRef[]): string {
  const own = target.kind === "collection" ? `${target.name}._id` : target.name;
  if (target.databaseId === fromDatabaseId) return own;
  const database = databases.find((entry) => entry.id === target.databaseId)?.name ?? translate("collection", "anotherDatabase");
  return `${database}.${own}`;
}

function rowsOf(collection: CollectionResponse, context: ReferenceContext): ReferenceRow[] {
  return flattenFields(collection.fields).flatMap(({ path, field }) => {
    const target = field.reference && findTarget(field.reference, context);
    if (!target) return [];
    const targetKind = context.databases.find((entry) => entry.id === target.databaseId)?.kind ?? "relational";
    return [
      {
        from: `${collection.name}.${path.join(".")}`,
        to: targetLabel(target, collection.databaseId, context.databases),
        target,
        sameDatabase: target.databaseId === collection.databaseId,
        targetKind,
        storedAs: typeLabel(field),
      },
    ];
  });
}

/** Every reference a collection of this database holds, in collection order. */
export function outgoingReferences(databaseId: string, collections: CollectionResponse[], context: ReferenceContext): ReferenceRow[] {
  return collections.filter((collection) => collection.databaseId === databaseId).flatMap((collection) => rowsOf(collection, context));
}

/** References from collections of other databases into this one. */
export function incomingReferences(databaseId: string, collections: CollectionResponse[], context: ReferenceContext): ReferenceRow[] {
  return collections
    .filter((collection) => collection.databaseId !== databaseId)
    .flatMap((collection) => rowsOf(collection, context))
    .filter((row) => row.target.databaseId === databaseId);
}

/** Embedded objects and lists of objects: data stored inside the document, not referenced. */
export function embeddedObjects(databaseId: string, collections: CollectionResponse[]): EmbeddedRow[] {
  return collections
    .filter((collection) => collection.databaseId === databaseId)
    .flatMap((collection) =>
      flattenFields(collection.fields)
        .filter(({ field }) => field.type === "object" || (field.type === "array" && field.items === "object"))
        .map(({ path, field }) => ({ path: `${collection.name}.${path.join(".")}`, type: typeLabel(field), count: field.fields?.length ?? 0 })),
    );
}
