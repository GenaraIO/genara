import { resolveKind, type DatabaseKind } from "@genara-io/model";
import { translate, type MessageKey } from "@/i18n";

export type KindInfo = {
  id: DatabaseKind;
  name: string;
  mark: string;
  text: string;
  tags: string[];
};

type Key = MessageKey<"database">;

const RAW_KINDS: { id: DatabaseKind; mark: string }[] = [
  { id: "relational", mark: "Re" },
  { id: "collection", mark: "Co" },
  { id: "keyvalue", mark: "Kv" },
  { id: "vector", mark: "Ve" },
];

const TAGS: Record<DatabaseKind, string[]> = {
  relational: ["foreignKeys", "crossDbRefs", "joins"],
  collection: ["embeddedDocs", "arrays", "indexes", "validation"],
  keyvalue: ["keys", "expiry", "counters"],
  vector: ["embeddings", "similarity"],
};

export const KINDS: KindInfo[] = RAW_KINDS.map((kind) => ({
  ...kind,
  get name() {
    return translate("database", `kind.${kind.id}.name` as Key);
  },
  get text() {
    return translate("database", `kind.${kind.id}.text` as Key);
  },
  get tags() {
    return TAGS[kind.id].map((tag) => translate("database", `tag.${tag}` as Key));
  },
}));

export const kindInfo = (id: DatabaseKind): KindInfo => KINDS.find((kind) => kind.id === id)!;

/** The kind of a stored database; one without a kind derives it from its legacy engine (the API also answers sqlite and others). */
export const kindOf = (resource: { kind?: DatabaseKind; engine?: string }): DatabaseKind =>
  resolveKind({ kind: resource.kind, engine: resource.engine === "mongodb" ? "mongodb" : undefined });

export const DELETE_HINT: Record<DatabaseKind, Key> = {
  relational: "settings.deleteHintTables",
  collection: "settings.deleteHintCollections",
  keyvalue: "settings.deleteHintWorkflow",
  vector: "settings.deleteHintWorkflow",
};

export const KIND_HINT: Record<DatabaseKind, Key> = {
  relational: "settings.kindHintRelational",
  collection: "settings.kindHintCollection",
  keyvalue: "settings.kindHintOther",
  vector: "settings.kindHintOther",
};
