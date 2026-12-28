import { describe, expect, it } from 'bun:test';
import type { DatabaseKind } from '@genara-io/model';
import { findPlace, findRival, formatElement, listDefaultElements, listProjectElements, pickEnginePlugin, pickJoiningPlugins, takesNewElement, type InstalledPlugin, type ManifestFacts } from '../src/element-rules.js';

const nestjs: ManifestFacts = { appliesTo: ['service'], contributes: { runtime: {} } };
const fastapi: ManifestFacts = { appliesTo: ['service'], contributes: { runtime: {} } };
const zod: ManifestFacts = { appliesTo: ['service'] };
const kafka: ManifestFacts = { appliesTo: ['event'], contributes: { messaging: {} } };
const postgresql: ManifestFacts = { appliesTo: ['database'], contributes: { persistence: [{ scope: 'relational' }], databaseLayout: { kinds: ['relational'] } } };
const helm: ManifestFacts = {};
const everything: ManifestFacts = { appliesTo: ['service', 'event', 'database', 'cronJob', 'externalTool', 'field'] };

const elements = listProjectElements({
  services: { orders: {}, billing: {} },
  events: { placed: {} },
  databases: { shop: { name: 'shop' }, feeds: { name: 'feeds', engine: 'mongodb' } },
  cronJobs: { nightly: {} },
} as never);

const installed = (manifest: ManifestFacts, ...refs: string[]): InstalledPlugin => ({
  manifest,
  appliesTo: refs.map((ref) => ({ type: ref.split(':')[0] as never, id: ref.split(':')[1]! })),
});

describe('listDefaultElements', () => {
  const listed = (manifest: ManifestFacts, ...others: InstalledPlugin[]) => listDefaultElements(manifest, elements, others).map(formatElement);

  it('gives every element of its types, a tool and a field only by hand', () => {
    expect(listed(everything)).toEqual(['service:orders', 'service:billing', 'event:placed', 'database:shop', 'database:feeds', 'cronJob:nightly']);
    expect(listed(helm)).toEqual([]);
  });

  it('gives a database plugin the kinds it stores', () => {
    expect(listed(postgresql)).toEqual(['database:shop']);
  });

  it('leaves a service to the framework it has, and shares it with every other plugin', () => {
    expect(listed(fastapi, installed(nestjs, 'service:orders'))).toEqual(['service:billing']);
    expect(listed(zod, installed(nestjs, 'service:orders'))).toEqual(['service:orders', 'service:billing']);
    expect(listed(kafka, installed(nestjs, 'service:orders'))).toEqual(['event:placed']);
  });
});

describe('a plugin that depends on a framework', () => {
  const nest: ManifestFacts = { ...nestjs, id: 'genara/nestjs' };
  const companion: ManifestFacts = { ...zod, dependencies: { 'genara/nestjs': '>=0.7.0' } };

  it('gets the services of that framework only', () => {
    expect(listDefaultElements(companion, elements, [installed(nest, 'service:orders'), installed(fastapi, 'service:billing')]).map(formatElement)).toEqual(['service:orders']);
    expect(listDefaultElements(companion, elements, []).map(formatElement)).toEqual(['service:orders', 'service:billing']);
  });

  it('follows it to a new service, and stays away from one another framework takes', () => {
    const service = { type: 'service' as const, id: 'reports' };
    const three = { ...elements, service: ['orders', 'billing', 'reports'] };
    const own = installed(companion, 'service:orders');
    expect(takesNewElement(own, service, three, [installed(nest, 'service:orders', 'service:reports'), installed(fastapi, 'service:billing')])).toBe(true);
    expect(takesNewElement(own, service, three, [installed(nest, 'service:orders'), installed(fastapi, 'service:billing', 'service:reports')])).toBe(false);
    expect(takesNewElement(installed(companion), service, three, [installed(nest, 'service:orders', 'service:reports')])).toBe(false);
  });
});

describe('findRival', () => {
  it('names the element whose one place is taken', () => {
    const others = [installed(nestjs, 'service:orders'), installed(zod, 'service:billing')];
    expect(findRival(fastapi, installed(fastapi, 'service:billing', 'service:orders').appliesTo, others)).toEqual({ type: 'service', id: 'orders' });
    expect(findRival(fastapi, installed(fastapi, 'service:billing').appliesTo, others)).toBeUndefined();
    expect(findRival(zod, installed(zod, 'service:orders').appliesTo, others)).toBeUndefined();
    expect([findPlace(nestjs), findPlace(kafka), findPlace(zod)]).toEqual(['service', 'event', undefined]);
  });
});

describe('takesNewElement', () => {
  const two = { ...elements, service: ['orders', 'billing'] };
  const service = { type: 'service' as const, id: 'billing' };

  it('follows a plugin that has all others of the type, and leaves one that has only some', () => {
    expect(takesNewElement(installed(nestjs, 'service:orders'), service, two, [])).toBe(true);
    expect(takesNewElement(installed(nestjs), service, two, [])).toBe(false);
    expect(takesNewElement(installed(zod, 'service:orders'), service, { ...two, service: ['orders', 'reports', 'billing'] }, [])).toBe(false);
  });

  it('gives the first of a type to every plugin of that type, unless two compete for its place', () => {
    const first = { ...elements, service: ['billing'] };
    expect(takesNewElement(installed(nestjs), service, first, [installed(zod)])).toBe(true);
    expect(takesNewElement(installed(nestjs), service, first, [installed(fastapi)])).toBe(false);
    expect(takesNewElement(installed(zod), service, first, [installed(fastapi)])).toBe(true);
    expect(takesNewElement(installed(kafka), service, first, [])).toBe(false);
  });

  it('counts a database among those of its kind', () => {
    const database = (id: string, kind: DatabaseKind) => ({ type: 'database' as const, id, kind });
    const stored = { ...elements, database: [...elements.database, { id: 'crm', kind: 'relational' as const }] };
    expect(takesNewElement(installed(postgresql, 'database:shop'), database('crm', 'relational'), stored, [])).toBe(true);
    expect(takesNewElement(installed(postgresql, 'database:shop'), database('feeds', 'collection'), stored, [])).toBe(false);
  });
});

describe('pickJoiningPlugins', () => {
  const nest = installed({ ...nestjs, id: 'genara/nestjs' }, 'service:orders');
  const python = installed({ ...fastapi, id: 'genara/fastapi' }, 'service:billing');
  const companion = installed({ ...zod, dependencies: { 'genara/nestjs': '>=0.7.0' } }, 'service:orders');
  const all = [companion, nest, python];
  const service = { type: 'service' as const, id: 'reports' };
  const three = { ...elements, service: ['orders', 'billing', 'reports'] };

  it('asks the frameworks first, whatever the order they were installed in', () => {
    expect(pickJoiningPlugins([companion, nest], service, { ...three, service: ['orders', 'reports'] })).toEqual([nest, companion]);
    expect(pickJoiningPlugins(all, service, three)).toEqual([]);
  });

  it('takes a chosen framework instead, and none for null', () => {
    expect(pickJoiningPlugins(all, service, three, nest)).toEqual([nest, companion]);
    expect(pickJoiningPlugins(all, service, three, python)).toEqual([python]);
    expect(pickJoiningPlugins(all, service, three, null)).toEqual([]);
  });
});

describe('pickEnginePlugin', () => {
  it('believes an engine, then an ORM, and nobody for a database no plugin works on', () => {
    const orm = installed({ ...postgresql, appliesTo: ['service', 'database'] }, 'database:shop');
    const engine = installed(postgresql, 'database:shop');
    expect(pickEnginePlugin([orm, engine], { id: 'shop', kind: 'relational' })).toBe(engine);
    expect(pickEnginePlugin([orm], { id: 'shop', kind: 'relational' })).toBe(orm);
    expect(pickEnginePlugin([orm, engine], { id: 'crm', kind: 'relational' })).toBeUndefined();
    expect(pickEnginePlugin([orm, engine], { id: 'shop', kind: 'collection' })).toBeUndefined();
  });
});
