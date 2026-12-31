import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { MemoryStore } from '@genara-io/engine';
import { parseManifestV2 } from '@genara-io/plugin-sdk';
import { runStack, stubSpec } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { FIELD_NAMES_PATH } from '../src/field-names';
import { type RunningApp, startApp } from './running-app';

const FILE = `services/billing-api/${FIELD_NAMES_PATH}`;
const SERVICE = 'src/invoices/invoices.service.ts';
const ENV = { API_KEY: 'x', DATABASE_URL: 'x', GREETING: 'x' };

/** The app of the small spec; `field` is one more, optional field of its invoice, which is also the query of the list. */
async function render(field?: string): Promise<MemoryStore> {
  const parsed = parseManifestV2(manifestJson);
  if (!parsed.ok) throw new Error(parsed.errors.join('\n'));
  const more = field === undefined ? {} : { 'f-own': { ...MINI_SPEC.fields['f-1'], id: 'f-own', name: field, isRequired: false } };
  const optional = Object.fromEntries(Object.entries(MINI_SPEC.fields).map(([id, each]) => [id, { ...each, isRequired: false }]));
  const endpoints = { ...MINI_SPEC.endpoints, 'e-1': { ...MINI_SPEC.endpoints['e-1'], queryParamDatatypeId: 'dt-invoice' } };
  const store = new MemoryStore();
  const specData = { ...MINI_SPEC, endpoints, fields: { ...optional, ...more } } as never;
  const result = await runStack(store, { plugins: [{ manifest: parsed.manifest, module }], services: [{ id: 'svc-api' }], spec: stubSpec(), specData });
  expect(result.errors).toEqual([]);
  return store;
}

/** Starts an app that answers what its methods got, as they got it and as JSON. */
function startEcho(store: MemoryStore): Promise<RunningApp> {
  // The empty body of a method behind its parameter, whose name it answers.
  const source = store.read(`services/billing-api/${SERVICE}`)!.replace(/(\((\w+): \w+\): Promise<.*?>) \{\}/g, '$1 { return { names: Object.keys($2), got: $2 } as never; }');
  return startApp(store, 'billing-api', ENV, { [SERVICE]: source });
}

const call = async (app: RunningApp, text: string, type?: string): Promise<{ status: number; answer: { message?: unknown; names?: string[]; got?: unknown } }> => {
  const answer = await fetch(`${app.base}/invoices${type ? '' : `?${text}`}`, type ? { method: 'POST', headers: { 'content-type': type }, body: text } : {});
  return { status: answer.status, answer: (await answer.json()) as never };
};
const JSON_TYPE = 'application/json';
const FORM_TYPE = 'application/x-www-form-urlencoded';

describe('an app whose model has no field named like a member of every object', () => {
  let app: RunningApp;
  beforeAll(async () => {
    const store = await render();
    expect(store.read(FILE)).toBeNull();
    app = await startEcho(store);
  }, 30_000);
  afterAll(() => app?.stop());

  it.each(['constructor', '__proto__', 'toString', 'prototype'])('refuses %s in JSON like any other unknown field', async (name) => {
    expect(await call(app, `{"${name}":1}`, JSON_TYPE)).toMatchObject({ status: 400, answer: { message: [`property ${name} should not exist`] } });
    expect(await call(app, `{"tags":[{"${name}":{}}]}`, JSON_TYPE)).toMatchObject({ status: 400 });
    expect(await call(app, '{"other":"constructor"}', JSON_TYPE)).toMatchObject({ status: 400, answer: { message: ['property other should not exist'] } });
  });

  it.each(['constructor', '__proto__', 'toString', 'prototype'])('refuses %s in a query and a form too', async (name) => {
    const refused = { status: 400, answer: { message: [`property ${name} should not exist`] } };
    expect(await call(app, `${name}=1`)).toMatchObject(refused);
    // The parser of Express takes __proto__ out of a form before the app sees it.
    if (name !== '__proto__') expect(await call(app, `${name}=1`, FORM_TYPE)).toMatchObject(refused);
    expect(await call(app, 'other=constructor')).toMatchObject({ status: 400, answer: { message: ['property other should not exist'] } });
  });
});

describe('an app whose model has one', () => {
  let app: RunningApp;
  beforeAll(async () => {
    const store = await render('constructor');
    expect(store.read('services/billing-api/src/dto/invoice.dto.ts')).toContain('constructor_?: string;');
    app = await startEcho(store);
  }, 30_000);
  afterAll(() => app?.stop());

  it.each([
    ['a body', '{"constructor":"Bau AG"}', JSON_TYPE],
    ['a form', 'constructor=Bau+AG', FORM_TYPE],
    ['a query', 'constructor=Bau+AG', undefined],
  ])('takes it in %s and answers it under the name of the model, the code has its own', async (_place, text, type) => {
    const { status, answer } = await call(app, text, type);
    expect(status).toBeLessThan(300);
    expect(answer.names).toContain('constructor_');
    expect(Object.entries(answer.got as object)).toContainEqual(['constructor', 'Bau AG']);
  });

  it('checks its value, and refuses the names the model does not have', async () => {
    expect(await call(app, '{"constructor":5}', JSON_TYPE)).toMatchObject({ status: 400, answer: { message: ['constructor must be a string'] } });
    expect(await call(app, '{"valueOf":"x"}', JSON_TYPE)).toMatchObject({ status: 400, answer: { message: ['property valueOf should not exist'] } });
    expect(await call(app, 'valueOf=x')).toMatchObject({ status: 400, answer: { message: ['property valueOf should not exist'] } });
  });
});
