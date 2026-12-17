import { describe, expect, it } from 'bun:test';
import type { Collection } from '@genara-io/model';
import { buildMigrateScript, collectionPlan, documentSchema } from '../src/mongo';

const reviews: Collection = {
  databaseId: 'd-rev',
  name: 'reviews',
  timestamps: true,
  fields: [
    { name: 'productId', type: 'uuid', reference: { kind: 'table', targetId: 't-1' } },
    { name: 'rating', type: 'number' },
    { name: 'status', type: 'string', enum: ['open', 'done'], max: 20, unique: true },
    { name: 'note', type: 'string', optional: true },
    { name: 'tags', type: 'array', max: 5 },
    { name: 'photos', type: 'array', items: 'object', fields: [{ name: 'url', type: 'string', unique: true }] },
    { name: 'author', type: 'object', fields: [{ name: 'name', type: 'string' }] },
    { name: 'extra', type: 'object' },
  ],
  indexes: [
    { name: 'body_text', keys: [{ field: 'status', direction: 1 }], kind: 'text' },
    { name: 'createdAt_1', keys: [{ field: 'createdAt', direction: 1 }], kind: 'ttl', expireAfterSeconds: 60 },
    { name: 'rating_-1_note_1', keys: [{ field: 'rating', direction: -1 }, { field: 'note', direction: 1 }], kind: 'unique', partial: true },
    { name: 'lost_ttl', keys: [{ field: 'rating', direction: 1 }], kind: 'ttl' },
  ],
};

describe('MongoDB collections as validator and indexes', () => {
  it('turns fields into a $jsonSchema with _id, timestamps, nesting and limits', () => {
    expect(documentSchema(reviews)).toEqual({
      bsonType: 'object',
      required: ['productId', 'rating', 'status', 'author', 'extra'],
      properties: {
        productId: { bsonType: 'binData' },
        rating: { bsonType: ['double', 'int', 'long'] },
        status: { bsonType: 'string', enum: ['open', 'done'], maxLength: 20 },
        note: { bsonType: 'string' },
        tags: { bsonType: 'array', items: { bsonType: 'string' }, maxItems: 5 },
        photos: { bsonType: 'array', items: { bsonType: 'object', required: ['url'], properties: { url: { bsonType: 'string' } } } },
        author: { bsonType: 'object', required: ['name'], properties: { name: { bsonType: 'string' } } },
        extra: { bsonType: 'object' },
        _id: { bsonType: 'objectId' },
        createdAt: { bsonType: 'date' },
        updatedAt: { bsonType: 'date' },
      },
    });
    const bare = documentSchema({ fields: [{ name: 'a', type: 'string', optional: true }], timestamps: false });
    expect(bare).toEqual({ bsonType: 'object', properties: { a: { bsonType: 'string' }, _id: { bsonType: 'objectId' } } });
  });

  it('plans validator and indexes per collection, by validation level', () => {
    const plan = collectionPlan([reviews, { ...reviews, name: 'archive', fields: [], indexes: [] }], 'warn');
    expect(plan.collections.map((collection) => collection.name)).toEqual(['archive', 'reviews']);
    const planned = plan.collections[1]!;
    expect(planned.validationAction).toBe('warn');
    expect(planned.indexes).toEqual([
      { name: 'status_1', key: { status: 1 }, unique: true },
      { name: 'photos.url_1', key: { 'photos.url': 1 }, unique: true },
      { name: 'body_text', key: { status: 'text' } },
      { name: 'createdAt_1', key: { createdAt: 1 }, expireAfterSeconds: 60 },
      { name: 'rating_-1_note_1', key: { rating: -1, note: 1 }, unique: true, partialFilterExpression: { rating: { $exists: true } } },
      { name: 'lost_ttl', key: { rating: 1 } },
    ]);
    expect(collectionPlan([reviews], 'strict').collections[0]!.validationAction).toBe('error');
    const off = collectionPlan([reviews], 'off').collections[0]!;
    expect(off).not.toHaveProperty('validator');
    expect(off).not.toHaveProperty('validationAction');
  });

  it('builds the migrate script around the given connection key, MONGODB_URI as fallback', () => {
    const script = buildMigrateScript('FEEDS_DATABASE_URL');
    expect(script).toContain("import { MongoClient } from 'mongodb';");
    expect(script).toContain('const uri = process.env.FEEDS_DATABASE_URL || process.env.MONGODB_URI;');
    expect(script).toContain("console.error('FEEDS_DATABASE_URL is not set');");
    expect(script).toContain('collMod');
  });
});

const enums = {
  'e-kind': { name: 'Kind', kind: 'string' as const, members: [{ name: 'A', value: 'a' }, { name: 'B', value: 'b' }, { name: 'C', value: 'c' }] },
  'e-level': { name: 'Level', kind: 'number' as const, members: [{ name: 'Low', value: 1 }, { name: 'High', value: 2 }] },
};
const enumFields = [
  { name: 'kind', type: 'string', enumId: 'e-kind' },
  { name: 'sub', type: 'string', enumId: 'e-kind', enumValues: ['c', 'a'] },
  { name: 'level', type: 'number', enumId: 'e-level' },
  { name: 'kinds', type: 'array', items: 'string', enumId: 'e-kind', enum: ['x'] },
  { name: 'old', type: 'string', enum: ['x'] },
  { name: 'gone', type: 'string', enumId: 'e-missing', enum: ['y'] },
] as unknown as Collection['fields'];

describe('enum fields in the validator', () => {
  it('lists the allowed values for a string, a subset, a number and each list item', () => {
    const { properties } = documentSchema({ timestamps: false, fields: enumFields }, enums) as { properties: Record<string, unknown> };
    expect(properties.kind).toEqual({ bsonType: 'string', enum: ['a', 'b', 'c'] });
    expect(properties.sub).toEqual({ bsonType: 'string', enum: ['a', 'c'] });
    expect(properties.level).toEqual({ bsonType: ['double', 'int', 'long'], enum: [1, 2] });
    expect(properties.kinds).toEqual({ bsonType: 'array', items: { bsonType: 'string', enum: ['a', 'b', 'c'] } });
    expect(properties.old).toEqual({ bsonType: 'string', enum: ['x'] });
    expect(properties.gone).toEqual({ bsonType: 'string', enum: ['y'] });
  });

  it('passes the enums through collectionPlan', () => {
    const plan = collectionPlan([{ ...reviews, fields: enumFields, indexes: [] }], 'strict', enums);
    expect(JSON.stringify(plan)).toContain('"enum":["a","b","c"]');
  });
});
