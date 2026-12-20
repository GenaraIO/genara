import { listAllowedValues, type Enums } from './enums.js';
import type { BsonType, Collection, CollectionField, CollectionIndex, DocumentValidation } from '@genara-io/model';

type JsonSchema = Record<string, unknown>;
type MongoIndex = { name: string; key: Record<string, 1 | -1 | 'text'>; unique?: true; expireAfterSeconds?: number; partialFilterExpression?: JsonSchema };
type CollectionPlan = { name: string; validator?: { $jsonSchema: JsonSchema }; validationAction?: 'error' | 'warn'; indexes: MongoIndex[] };

// Mongoose stores a number as a double or an int, a UUID as BSON binary subtype 4.
const BSON: Record<BsonType, string | string[]> = {
  string: 'string',
  number: ['double', 'int', 'long'],
  decimal: 'decimal',
  boolean: 'bool',
  date: 'date',
  objectId: 'objectId',
  uuid: 'binData',
  binary: 'binData',
  object: 'object',
  array: 'array',
  map: 'object',
};

function objectSchema(fields: CollectionField[], enums: Enums): JsonSchema {
  const required = fields.filter((field) => !field.optional && field.type !== 'array').map((field) => field.name);
  return {
    bsonType: 'object',
    ...(required.length > 0 ? { required } : {}),
    properties: Object.fromEntries(fields.map((field) => [field.name, fieldSchema(field, enums)])),
  };
}

function valueSchema(type: BsonType, field: CollectionField, enums: Enums): JsonSchema {
  if (type === 'object' && field.fields?.length) return objectSchema(field.fields, enums);
  // An enum reference wins over the plain list; a number enum compares equal across int, long and double.
  const allowed = listAllowedValues(field, enums) ?? (type === 'string' ? field.enum : undefined);
  return {
    bsonType: BSON[type],
    ...(allowed?.length ? { enum: allowed } : {}),
    ...(type === 'string' && field.max ? { maxLength: field.max } : {}),
  };
}

function fieldSchema(field: CollectionField, enums: Enums): JsonSchema {
  if (field.type !== 'array') return valueSchema(field.type, field, enums);
  // max and the plain enum describe the list itself; an enum reference checks each item.
  const item = valueSchema(field.items ?? 'string', { ...field, max: undefined, enum: undefined }, enums);
  return { bsonType: 'array', items: item, ...(field.max ? { maxItems: field.max } : {}) };
}

/** The $jsonSchema a collection's documents are checked against: its fields, _id and the timestamps Mongoose keeps. */
export function documentSchema(collection: Pick<Collection, 'fields' | 'timestamps'>, enums: Enums = {}): JsonSchema {
  const schema = objectSchema(collection.fields, enums);
  const properties = schema.properties as JsonSchema;
  properties._id = { bsonType: 'objectId' };
  if (collection.timestamps) Object.assign(properties, { createdAt: { bsonType: 'date' }, updatedAt: { bsonType: 'date' } });
  return schema;
}

function fieldIndexes(fields: CollectionField[], parent = ''): MongoIndex[] {
  return fields.flatMap((field) => {
    const path = parent ? `${parent}.${field.name}` : field.name;
    const own: MongoIndex[] = field.unique ? [{ name: `${path}_1`, key: { [path]: 1 }, unique: true }] : [];
    return [...own, ...fieldIndexes(field.fields ?? [], path)];
  });
}

function toMongoIndex(index: CollectionIndex): MongoIndex {
  const key = Object.fromEntries(index.keys.map((entry) => [entry.field, index.kind === 'text' ? ('text' as const) : entry.direction]));
  const first = index.keys[0]!.field;
  return {
    name: index.name,
    key,
    ...(index.kind === 'unique' ? { unique: true as const } : {}),
    ...(index.kind === 'ttl' && index.expireAfterSeconds ? { expireAfterSeconds: index.expireAfterSeconds } : {}),
    ...(index.partial ? { partialFilterExpression: { [first]: { $exists: true } } } : {}),
  };
}

/** What migrate.mjs makes the database look like: one entry per collection, validator and indexes. */
export function collectionPlan(collections: Collection[], validation: DocumentValidation, enums: Enums = {}): { collections: CollectionPlan[] } {
  return {
    collections: [...collections]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((collection) => ({
        name: collection.name,
        ...(validation === 'off'
          ? {}
          : { validator: { $jsonSchema: documentSchema(collection, enums) }, validationAction: validation === 'warn' ? ('warn' as const) : ('error' as const) }),
        indexes: [...fieldIndexes(collection.fields), ...collection.indexes.map(toMongoIndex)],
      })),
  };
}

// Plain JavaScript on purpose: it runs in the migrate image with nothing but node and the driver.
/** The migrate script of one database; its connection string comes from envKey, else MONGODB_URI as compose sets it for one database. */
export const buildMigrateScript = (envKey: string): string => `// Generated. Makes the database in ${envKey} (or MONGODB_URI) match collections.json: creates missing collections,
// sets each validator and creates, replaces or drops indexes. Safe to run on every deploy.
import { readFileSync } from 'node:fs';
import { MongoClient } from 'mongodb';

const uri = process.env.${envKey} || process.env.MONGODB_URI;
if (!uri) {
  console.error('${envKey} is not set');
  process.exit(1);
}

const { collections } = JSON.parse(readFileSync(new URL('./collections.json', import.meta.url), 'utf8'));
const client = new MongoClient(uri);

// MongoDB lists a text index under internal keys (_fts, _ftsx), so a text index is compared by its name alone.
const isText = (index) => index.textIndexVersion !== undefined || Object.values(index.key).includes('text');
const options = (index) =>
  isText(index)
    ? \`text:\${index.name}\`
    : JSON.stringify([index.key, index.unique ?? false, index.expireAfterSeconds ?? null, index.partialFilterExpression ?? null]);

async function syncIndexes(target, wanted) {
  const current = await target.indexes();
  const byName = new Map(wanted.map((index) => [index.name, index]));
  for (const index of current) {
    if (index.name === '_id_') continue;
    const desired = byName.get(index.name);
    if (!desired || options(desired) !== options(index)) await target.dropIndex(index.name);
    else byName.delete(index.name);
  }
  if (byName.size > 0) await target.createIndexes([...byName.values()]);
}

try {
  await client.connect();
  const db = client.db();
  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((entry) => entry.name));
  for (const collection of collections) {
    const validation = collection.validator
      ? { validator: collection.validator, validationLevel: 'strict', validationAction: collection.validationAction }
      : { validator: {}, validationLevel: 'off' };
    if (existing.has(collection.name)) await db.command({ collMod: collection.name, ...validation });
    else await db.createCollection(collection.name, validation);
    await syncIndexes(db.collection(collection.name), collection.indexes);
    console.log(\`\${collection.name}: \${collection.indexes.length} index(es), validation \${collection.validationAction ?? 'off'}\`);
  }
} finally {
  await client.close();
}
`;
