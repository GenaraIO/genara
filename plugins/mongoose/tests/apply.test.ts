import { describe, expect, it } from 'bun:test';
import type { Collection, ProjectSpecification } from '@genara-io/model';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack, type StackInput, stubSpec, withDatabase, workloadsOf } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { moduleFile, pascal, schemaFile } from '../src/schema';
import nestManifestJson from '@genara/nestjs/plugin.json';
import nestModule from '@genara/nestjs/src/apply';
import mongodbManifestJson from '@genara/mongodb/plugin.json';
import mongodbModule from '@genara/mongodb/src/apply';

const load = (raw: unknown): PluginManifestV2 => {
  const parsed = parseManifestV2(raw);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  return parsed.manifest;
};

const stack = (specData: ProjectSpecification): StackInput => ({
  plugins: [
    { manifest: load(nestManifestJson), module: nestModule },
    { manifest: load(mongodbManifestJson), module: mongodbModule },
    { manifest: load(manifestJson), module },
  ],
  services: [],
  spec: stubSpec(),
  specData,
});

const reviews: Collection = {
  databaseId: 'db-feeds',
  name: 'reviews',
  timestamps: true,
  fields: [
    { name: 'title', type: 'string', max: 120, unique: true, default: 'Untitled' },
    { name: 'status', type: 'string', enum: ['open', 'done'] },
    { name: 'rating', type: 'number', default: '3' },
    { name: 'price', type: 'decimal', optional: true },
    { name: 'published', type: 'boolean', default: 'true' },
    { name: 'broken', type: 'boolean', default: 'maybe' },
    { name: 'at', type: 'date', default: 'now' },
    { name: 'parentId', type: 'objectId', optional: true, reference: { kind: 'collection', targetId: 'c-feeds' } },
    { name: 'elsewhereId', type: 'objectId', reference: { kind: 'collection', targetId: 'c-other-db' } },
    { name: 'authorId', type: 'uuid', reference: { kind: 'table', targetId: 't-users' } },
    { name: 'blob', type: 'binary', optional: true },
    { name: 'labels', type: 'map', optional: true },
    { name: 'extra', type: 'object' },
    { name: 'author', type: 'object', fields: [{ name: 'name', type: 'string' }] },
    { name: 'tags', type: 'array' },
    { name: 'photos', type: 'array', items: 'object', fields: [{ name: 'url', type: 'string' }, { name: 'meta', type: 'object', fields: [{ name: 'width', type: 'number' }] }] },
    { name: 'relatedIds', type: 'array', items: 'objectId', reference: { kind: 'collection', targetId: 'c-feeds' } },
  ],
  indexes: [
    { name: 'title_text', keys: [{ field: 'title', direction: 1 }], kind: 'text' },
    { name: 'status_1_at_-1', keys: [{ field: 'status', direction: 1 }, { field: 'at', direction: -1 }], kind: 'unique' },
    { name: 'createdAt_1', keys: [{ field: 'createdAt', direction: 1 }], kind: 'ttl', expireAfterSeconds: 3600 },
    { name: 'plain_1', keys: [{ field: 'rating', direction: 1 }], kind: 'normal' },
  ],
};

describe('schema classes', () => {
  it('names classes after collections and databases', () => {
    expect(pascal('order_items')).toBe('OrderItems');
    expect(pascal('order-db')).toBe('OrderDb');
  });

  it('renders every field type with its options, nested classes first and the indexes last', () => {
    const file = schemaFile(reviews, new Map([['c-feeds', 'Reviews']]));
    expect(file.startsWith("import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';\nimport { SchemaTypes, Types } from 'mongoose';")).toBe(true);
    for (const line of [
      "@Prop({ type: String, required: true, default: \"Untitled\", unique: true, maxlength: 120 })\n  title!: string;",
      '@Prop({ type: String, required: true, enum: ["open","done"] })',
      '@Prop({ type: Number, required: true, default: 3 })',
      '@Prop({ type: SchemaTypes.Decimal128 })\n  price?: Types.Decimal128;',
      '@Prop({ type: Boolean, required: true, default: true })',
      '@Prop({ type: Boolean, required: true })\n  broken!: boolean;',
      '@Prop({ type: Date, required: true })\n  at!: Date;',
      "@Prop({ type: SchemaTypes.ObjectId, ref: 'Reviews' })\n  parentId?: Types.ObjectId;",
      '@Prop({ type: SchemaTypes.ObjectId, required: true })\n  elsewhereId!: Types.ObjectId;',
      '@Prop({ type: SchemaTypes.UUID, required: true })\n  authorId!: string;',
      '@Prop({ type: Buffer })\n  blob?: Buffer;',
      '@Prop({ type: Map, of: SchemaTypes.Mixed })\n  labels?: Map<string, unknown>;',
      '@Prop({ type: SchemaTypes.Mixed, required: true })\n  extra!: Record<string, unknown>;',
      '@Prop({ type: ReviewsAuthorSchema, required: true })\n  author!: ReviewsAuthor;',
      '@Prop({ type: [String] })\n  tags?: string[];',
      '@Prop({ type: [ReviewsPhotosSchema] })\n  photos?: ReviewsPhotos[];',
      "@Prop({ type: [{ type: SchemaTypes.ObjectId, ref: 'Reviews' }] })\n  relatedIds?: Types.ObjectId[];",
      '@Prop({ type: ReviewsPhotosMetaSchema, required: true })\n  meta!: ReviewsPhotosMeta;',
    ]) {
      expect(file).toContain(line);
    }
    expect(file.indexOf('class ReviewsPhotosMeta')).toBeLessThan(file.indexOf('class ReviewsPhotos {'));
    expect(file.indexOf('class ReviewsPhotos {')).toBeLessThan(file.indexOf('class Reviews {'));
    expect(file).toContain("@Schema({ _id: false })\nexport class ReviewsAuthor {");
    expect(file).toContain("@Schema({ collection: 'reviews', timestamps: true })\nexport class Reviews {");
    expect(file).toContain(`ReviewsSchema.index({"title":"text"}, { name: 'title_text' });`);
    expect(file).toContain(`ReviewsSchema.index({"status":1,"at":-1}, { name: 'status_1_at_-1', unique: true });`);
    expect(file).toContain(`ReviewsSchema.index({"createdAt":1}, { name: 'createdAt_1', expireAfterSeconds: 3600 });`);
    expect(file).toContain(`ReviewsSchema.index({"rating":1}, { name: 'plain_1' });`);
  });

  it('imports only what a plain collection needs', () => {
    const plain = schemaFile({ ...reviews, timestamps: false, fields: [{ name: 'title', type: 'string' }], indexes: [] }, new Map());
    expect(plain).toContain("@Schema({ collection: 'reviews' })");
    expect(plain).not.toContain("from 'mongoose'");
    expect(plain.trimEnd().endsWith('export const ReviewsSchema = SchemaFactory.createForClass(Reviews);')).toBe(true);
    const mixed = schemaFile({ ...reviews, fields: [{ name: 'x', type: 'object' }], indexes: [] }, new Map());
    expect(mixed).toContain("import { SchemaTypes } from 'mongoose';");
  });

  it('renders an enum reference as enum: [...], a subset by enumValues, a number enum too', () => {
    const enums = {
      'e-kind': { name: 'Kind', kind: 'string' as const, members: [{ name: 'A', value: 'a' }, { name: 'B', value: 'b' }, { name: 'C', value: 'c' }] },
      'e-level': { name: 'Level', kind: 'number' as const, members: [{ name: 'Low', value: 1 }, { name: 'High', value: 2 }] },
    };
    const field = (extra: object) => extra as Collection['fields'][number];
    const file = schemaFile(
      {
        ...reviews,
        indexes: [],
        fields: [
          field({ name: 'kind', type: 'string', enumId: 'e-kind' }),
          field({ name: 'sub', type: 'string', enumId: 'e-kind', enumValues: ['c', 'a'] }),
          field({ name: 'level', type: 'number', enumId: 'e-level' }),
          field({ name: 'kinds', type: 'array', items: 'string', enumId: 'e-kind', enum: ['x'] }),
          field({ name: 'old', type: 'string', enum: ['x'] }),
          field({ name: 'gone', type: 'string', enumId: 'e-missing', enum: ['y'] }),
          field({ name: 'tags', type: 'array', items: 'string' }),
        ],
      },
      new Map(),
      enums,
    );
    expect(file).toContain(`@Prop({ type: String, required: true, enum: ["a","b","c"] })\n  kind!: string;`);
    expect(file).toContain(`required: true, enum: ["a","c"] })\n  sub!`);
    expect(file).toContain(`@Prop({ type: Number, required: true, enum: [1,2] })\n  level!: number;`);
    expect(file).toContain(`@Prop({ type: [{ type: String, enum: ["a","b","c"] }] })\n  kinds?: string[];`);
    expect(file).toContain(`required: true, enum: ["x"] })\n  old!`);
    expect(file).toContain(`required: true, enum: ["y"] })\n  gone!`);
    expect(file).toContain('@Prop({ type: [String] })\n  tags?');
  });

  it('wires one connection per database, named only when there are several', () => {
    const single = moduleFile('feeds', [reviews], 'MONGODB_URI', null);
    expect(single).toContain("import { Reviews, ReviewsSchema } from './reviews.schema';");
    expect(single).toContain('MongooseModule.forRootAsync({ useFactory: () => ({ uri: process.env.MONGODB_URI, autoIndex: false }) })');
    expect(single).toContain('MongooseModule.forFeature([{ name: Reviews.name, schema: ReviewsSchema }])');
    expect(single).toContain('export class FeedsMongoModule {}');
    const named = moduleFile('log-db', [], 'LOG_DB_MONGODB_URI', 'log-db');
    expect(named).toContain("connectionName: 'log-db', useFactory");
    expect(named).toContain("MongooseModule.forFeature([], 'log-db')");
  });
});

describe('genara/mongoose', () => {
  const withFeeds = withDatabase(MINI_SPEC, 'svc-api', 'feeds', 'readwrite', 'mongodb');

  it('writes the schemas and the module of the database, and wires them into the service', async () => {
    const store = new MemoryStore();
    expect((await runStack(store, stack(withFeeds))).errors).toEqual([]);
    const root = 'services/billing-api';
    expect(store.read(`${root}/src/feeds/records.schema.ts`)).toContain("@Schema({ collection: 'records', timestamps: true })");
    expect(store.read(`${root}/src/feeds/feeds.mongo.module.ts`)).toContain('process.env.MONGODB_URI');
    expect(store.read(`${root}/src/app.module.ts`)).toContain("import { FeedsMongoModule } from './feeds/feeds.mongo.module';");
    expect(store.read(`${root}/src/app.module.ts`)).toContain('imports: [HealthModule, FeedsMongoModule]');
    expect(JSON.parse(store.read(`${root}/package.json`)!).dependencies).toMatchObject({ '@nestjs/mongoose': '^12.0.1', mongoose: '^9.12.1' });
    expect(store.read(`${root}/.env-example`)).toContain('MONGODB_URI=\n');
  });

  it('resolves enumId against the spec enums of the run', async () => {
    const store = new MemoryStore();
    const [id] = Object.keys(withFeeds.collections ?? {});
    const spec = {
      ...withFeeds,
      enums: { 'e-kind': { name: 'Kind', kind: 'string', members: [{ name: 'A', value: 'a' }] } },
      collections: { [id!]: { ...withFeeds.collections![id!]!, fields: [{ name: 'kind', type: 'string', enumId: 'e-kind' }], indexes: [] } },
    } as unknown as ProjectSpecification;
    expect((await runStack(store, stack(spec))).errors).toEqual([]);
    expect(store.read('services/billing-api/src/feeds/records.schema.ts')).toContain('enum: ["a"]');
  });

  it('names one connection and one key per database when there are several', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(withDatabase(withFeeds, 'svc-api', 'log-db', 'read', 'mongodb')));
    const root = 'services/billing-api';
    expect(store.read(`${root}/src/feeds/feeds.mongo.module.ts`)).toContain("connectionName: 'feeds'");
    expect(store.read(`${root}/src/log-db/log-db.mongo.module.ts`)).toContain('process.env.LOG_DB_MONGODB_URI');
    const env = store.read(`${root}/.env-example`)!;
    expect(env).toContain('FEEDS_MONGODB_URI=\n');
    expect(env).toContain('LOG_DB_MONGODB_URI=\n');
  });

  it('wires a group of genara/mongodb as one connection with the collections of its databases', async () => {
    const specData = withDatabase(withFeeds, 'svc-api', 'log-db', 'read', 'mongodb');
    const ids = Object.keys(specData.databases ?? {});
    const [, second] = Object.values(specData.collections ?? {});
    second!.name = 'entries';
    specData.plugins = [
      ...(specData.plugins ?? []),
      { id: 'genara/mongodb', version: '2.17.0', enabled: true, configuration: { options: { groups: [{ name: 'docs', databaseIds: ids }] }, rules: {} }, serviceIds: [] },
    ] as typeof specData.plugins;
    const store = new MemoryStore();
    expect((await runStack(store, stack(specData))).errors).toEqual([]);
    const root = 'services/billing-api';
    expect(store.list().filter((path) => path.endsWith('.mongo.module.ts'))).toEqual([`${root}/src/docs/docs.mongo.module.ts`]);
    expect(store.list().filter((path) => path.startsWith(`${root}/src/docs/`) && path.endsWith('.schema.ts')).length).toBe(Object.keys(specData.collections ?? {}).length);
    expect(store.read(`${root}/src/docs/docs.mongo.module.ts`)).toContain('process.env.MONGODB_URI');
    expect(store.read(`${root}/src/app.module.ts`)).toContain('DocsMongoModule');
  });

  it('wires only the databases this installation was chosen for', async () => {
    const specData = withDatabase(withFeeds, 'svc-api', 'log-db', 'read', 'mongodb');
    specData.plugins = [
      ...(specData.plugins ?? []),
      { id: 'genara/mongoose', version: '0.4.0', enabled: true, configuration: { rules: {}, options: {} }, serviceIds: [], databaseIds: ['db-feeds'] },
    ] as typeof specData.plugins;
    const store = new MemoryStore();
    expect((await runStack(store, stack(specData))).errors).toEqual([]);
    const root = 'services/billing-api';
    expect(store.read(`${root}/src/feeds/feeds.mongo.module.ts`)).not.toBeNull();
    expect(store.read(`${root}/src/log-db/log-db.mongo.module.ts`)).toBeNull();
    // One database left, so no per-database connection name.
    expect(store.read(`${root}/.env-example`)).toContain('MONGODB_URI=\n');
  });

  it('leaves a service alone that reaches no MongoDB database', async () => {
    const store = new MemoryStore();
    await runStack(store, stack(withDatabase(MINI_SPEC, 'svc-api', 'billing')));
    expect(store.list().some((path) => path.endsWith('.mongo.module.ts'))).toBe(false);
    expect(JSON.parse(store.read('services/billing-api/package.json')!).dependencies).not.toHaveProperty('mongoose');
  });

  it('gives the whole project as one app every MongoDB database and the address of each in .env-example', async () => {
    const specData = withDatabase(withFeeds, 'svc-api', 'log-db', 'read', 'mongodb');
    specData.workloads = workloadsOf([{ name: 'app', serviceIds: Object.keys(specData.services) }]);
    specData.plugins = [
      ...(specData.plugins ?? []),
      { id: 'genara/nestjs', version: '0.7.0', enabled: true, configuration: { options: {}, rules: {} }, serviceIds: [] },
    ] as typeof specData.plugins;
    const store = new MemoryStore();
    expect((await runStack(store, stack(specData))).errors).toEqual([]);
    expect(store.read('services/app/src/feeds/feeds.mongo.module.ts')).not.toBeNull();
    expect(store.read('services/app/src/log-db/log-db.mongo.module.ts')).not.toBeNull();
    expect(store.read('services/app/.env-example')).toEndWith('FEEDS_MONGODB_URI=\nLOG_DB_MONGODB_URI=\n');
    expect(store.read('services/app/.env.example')).toBeNull();
  });

  it('is deterministic (mandatory)', async () => {
    await assertDeterministic(stack(withFeeds));
  });
});
