import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-api-rule-sets-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { prepareData } = await import('../../src/server/data');
const { call, createTestProject, bodyOf } = await import('./api-call');
const { getDb } = await import('../../src/db');

type Usage = { fieldId: string; fieldName: string; dataTypeId: string; dataTypeName: string };
type RuleSet = { id: string; name: string; fieldType: string; description: string | null; constraints: Record<string, unknown>; suggestFor: string[]; usedBy: Usage[] };
type DataType = { id: string; name: string; fields: { id: string; name: string; ruleSetId: string | null; constraints: Record<string, unknown> | null }[] };
type Feed = { entityType: string; action: string; version: number }[];

let projectId = '';
let slug = '';

const base = () => `project/${slug}/rule-sets`;
const field = (name: string, type: string, extra: Record<string, unknown> = {}) => ({ name, type, isRequired: false, isArray: false, ...extra });
const makeType = async (name: string, fields: ReturnType<typeof field>[]) => bodyOf<DataType>(await call('POST', `project/${slug}/data-types`, { name, fields }));

beforeAll(async () => {
  await prepareData(['genara-db']);
  const project = await createTestProject('Rules');
  projectId = project.id;
  slug = project.slug;
});

describe('rule set routes', () => {
  it('creates, lists, reads, updates and clears a rule set; names compare without case and field names are stored once in lower case', async () => {
    const made = await call('POST', base(), { name: 'Email', fieldType: 'STRING', description: 'Mail address', constraints: { maxLength: 120 }, suggestFor: ['Email', 'email', 'Mail'] });
    expect(made.status).toBe(201);
    const set = bodyOf<RuleSet>(made);
    expect(set).toMatchObject({ name: 'Email', fieldType: 'STRING', description: 'Mail address', constraints: { maxLength: 120 }, suggestFor: ['email', 'mail'], usedBy: [] });
    expect(bodyOf<RuleSet[]>(await call('GET', base())).map((row) => row.name)).toContain('Email');
    expect(bodyOf<RuleSet>(await call('GET', `${base()}/${set.id}`)).id).toBe(set.id);

    const changed = bodyOf<RuleSet>(await call('PATCH', `${base()}/${set.id}`, { constraints: { maxLength: 60 }, description: null }));
    expect(changed).toMatchObject({ constraints: { maxLength: 60 }, description: null, name: 'Email' });

    expect((await call('POST', base(), { name: 'EMAIL', fieldType: 'STRING', constraints: {} })).body).toMatchObject({ code: 'ERR_RULE_SET_NAME_TAKEN' });
    const other = bodyOf<RuleSet>(await call('POST', base(), { name: 'Other', fieldType: 'STRING', constraints: {} }));
    expect((await call('PATCH', `${base()}/${other.id}`, { name: 'email' })).status).toBe(409);
    expect((await call('PATCH', `${base()}/${other.id}`, { name: 'Other' })).status).toBe(200);
  });

  it('refuses a bad body and an unknown rule set', async () => {
    expect((await call('POST', base(), { name: '', fieldType: 'STRING', constraints: {} })).status).toBe(400);
    expect((await call('POST', base(), { name: 'NoType', constraints: {} })).status).toBe(400);
    expect((await call('POST', base(), { name: 'Strict', fieldType: 'STRING', constraints: {}, extra: 1 })).status).toBe(400);
    expect((await call('GET', `${base()}/missing`)).body).toEqual({ code: 'ERR_RULE_SET_NOT_FOUND' });
    expect((await call('PATCH', `${base()}/missing`, { name: 'x' })).status).toBe(404);
    expect((await call('DELETE', `${base()}/missing`)).status).toBe(404);
    expect((await call('GET', 'project/none/rule-sets')).body).toEqual({ code: 'ERR_PROJECT_NOT_FOUND' });
  });

  it('attaches fields of the matching type, lists them as usage and refuses a field of another type', async () => {
    const set = bodyOf<RuleSet>(await call('POST', base(), { name: 'Short text', fieldType: 'STRING', constraints: { maxLength: 10 } }));
    const person = await makeType('Person', [field('name', 'string'), field('age', 'integer')]);
    const name = person.fields.find((row) => row.name === 'name')!;
    const age = person.fields.find((row) => row.name === 'age')!;

    const attached = bodyOf<RuleSet>(await call('POST', `${base()}/${set.id}/fields`, { fieldIds: [name.id] }));
    expect(attached.usedBy).toEqual([{ fieldId: name.id, fieldName: 'name', dataTypeId: person.id, dataTypeName: 'Person' }]);
    expect(bodyOf<DataType>(await call('GET', `project/${slug}/data-types/${person.id}`)).fields.find((row) => row.name === 'name')?.ruleSetId).toBe(set.id);

    expect((await call('POST', `${base()}/${set.id}/fields`, { fieldIds: [age.id] })).body).toMatchObject({ code: 'ERR_RULE_SET_TYPE_MISMATCH' });
    expect((await call('POST', `${base()}/${set.id}/fields`, { fieldIds: ['nope'] })).body).toMatchObject({ code: 'ERR_RULE_SET_FIELDS_INVALID' });
    expect((await call('POST', `${base()}/${set.id}/fields`, { fieldIds: [] })).status).toBe(400);

    const feed = bodyOf<Feed>(await call('GET', 'history/feed', {}, `projectId=${projectId}&entityType=DATA_TYPE&entityId=${person.id}`));
    expect(feed.map((entry) => entry.action)).toContain('UPDATED');

    const detached = bodyOf<RuleSet>(await call('DELETE', `${base()}/${set.id}/fields/${name.id}`));
    expect(detached.usedBy).toEqual([]);
    expect((await call('DELETE', `${base()}/${set.id}/fields/nope`)).body).toMatchObject({ code: 'ERR_RULE_SET_FIELDS_INVALID' });
  });

  it('keeps a type that fits by the name of a project type, and refuses a new type while fields follow the set', async () => {
    const address = await makeType('Address', [field('street', 'string')]);
    const holder = await makeType('Holder', [field('home', 'Address')]);
    const set = bodyOf<RuleSet>(await call('POST', base(), { name: 'Addresses', fieldType: 'Address', constraints: {} }));
    expect((await call('POST', `${base()}/${set.id}/fields`, { fieldIds: [holder.fields[0]!.id] })).status).toBe(200);
    expect(address.id).not.toBe(holder.id);
    expect((await call('PATCH', `${base()}/${set.id}`, { fieldType: 'INTEGER' })).body).toMatchObject({ code: 'ERR_RULE_SET_IN_USE' });
    expect((await call('PATCH', `${base()}/${set.id}`, { fieldType: 'address' })).status).toBe(200);
  });

  it('never blocks a delete: the followers keep the rules as their own, and the can-delete plan lists them as kept', async () => {
    const set = bodyOf<RuleSet>(await call('POST', base(), { name: 'Bounded', fieldType: 'STRING', constraints: { maxLength: 5, minLength: 1 } }));
    const note = await makeType('Note', [field('title', 'string', { constraints: { maxLength: 9 } }), field('body', 'string')]);
    await call('POST', `${base()}/${set.id}/fields`, { fieldIds: note.fields.map((row) => row.id) });

    const check = bodyOf<{ canDelete: boolean; references: unknown[]; kept: { type: string; items: { label: string }[] }[] }>(await call('GET', `${base()}/${set.id}/can-delete`));
    expect(check.canDelete).toBe(true);
    expect(check.references).toEqual([]);
    expect(check.kept[0]?.items.map((item) => item.label).sort()).toEqual(['Note.body', 'Note.title']);

    expect((await call('DELETE', `${base()}/${set.id}`)).status).toBe(204);
    const after = bodyOf<DataType>(await call('GET', `project/${slug}/data-types/${note.id}`));
    expect(after.fields.every((row) => row.ruleSetId === null)).toBe(true);
    expect(after.fields.find((row) => row.name === 'title')?.constraints).toEqual({ maxLength: 9, minLength: 1 });
    expect(after.fields.find((row) => row.name === 'body')?.constraints).toEqual({ maxLength: 5, minLength: 1 });
    expect((await call('GET', `${base()}/${set.id}`)).status).toBe(404);
  });

  it('writes history for each change and restores a rule set, also one that was deleted', async () => {
    const set = bodyOf<RuleSet>(await call('POST', base(), { name: 'Audited', fieldType: 'STRING', constraints: { maxLength: 1 } }));
    await call('PATCH', `${base()}/${set.id}`, { constraints: { maxLength: 2 } });
    await call('PATCH', `${base()}/${set.id}`, { constraints: { maxLength: 2 } });
    const restore = (version: number) => call('POST', `history/${projectId}/history/RULE_SET/${set.id}/restore`, { version });
    expect((await restore(1)).status).toBe(200);
    expect(bodyOf<RuleSet>(await call('GET', `${base()}/${set.id}`)).constraints).toEqual({ maxLength: 1 });
    await call('DELETE', `${base()}/${set.id}`);
    const feed = bodyOf<Feed>(await call('GET', 'history/feed', {}, `projectId=${projectId}&entityType=RULE_SET&entityId=${set.id}`));
    expect(feed.map((entry) => `${entry.version}:${entry.action}`).sort()).toEqual(['1:CREATED', '2:UPDATED', '3:REVERTED', '4:DELETED']);
    expect((await restore(2)).status).toBe(200);
    expect(bodyOf<RuleSet>(await call('GET', `${base()}/${set.id}`))).toMatchObject({ name: 'Audited', constraints: { maxLength: 2 } });
    await call('PATCH', `${base()}/${set.id}`, { name: 'Moved' });
    await call('POST', base(), { name: 'Audited', fieldType: 'STRING', constraints: {} });
    expect((await restore(1)).body).toMatchObject({ code: 'ERR_RULE_SET_NAME_TAKEN' });
  });

  it('answers a data type delete by cutting its fields out of the usage', async () => {
    const set = bodyOf<RuleSet>(await call('POST', base(), { name: 'Usage', fieldType: 'STRING', constraints: {} }));
    const doomed = await makeType('Doomed', [field('label', 'string')]);
    await call('POST', `${base()}/${set.id}/fields`, { fieldIds: [doomed.fields[0]!.id] });
    expect(await getDb().field.count({ where: { rule_set_id: set.id } })).toBe(1);
    await call('DELETE', `project/${slug}/data-types/${doomed.id}`);
    expect(bodyOf<RuleSet>(await call('GET', `${base()}/${set.id}`)).usedBy).toEqual([]);
  });
});
