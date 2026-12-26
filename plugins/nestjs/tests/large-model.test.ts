import { expect, it, spyOn } from 'bun:test';
import { MemoryStore } from '@genara-io/engine';
import { ProjectSpecificationAPI } from '@genara-io/model';
import { parseManifestV2 } from '@genara-io/plugin-sdk';
import { runStack, stubSpec, type StackInput } from '@genara-io/plugin-testing';
import manifestJson from '../plugin.json';
import module from '../src/apply';
import { threeServiceSpec } from './fixture';

const countFieldScans = async (types: number): Promise<number> => {
  const spec = threeServiceSpec() as unknown as Record<string, Record<string, Record<string, unknown>>>;
  delete spec.endpointResponseDataTypeAssociations!['era-4'];
  const body = Object.values(spec.endpoints!).find((endpoint) => endpoint.bodyDatatypeId)!.bodyDatatypeId;
  const [field, type] = [Object.values(spec.fields!)[0]!, spec.dataTypes![body as string]!];
  // A chain: the body holds link0, link0 holds link1, and so on.
  for (let i = 0; i < types; i++) {
    const id = `link${i}`;
    spec.dataTypes![id] = { ...type, id, name: `Link${i}` };
    spec.fields![id] = { ...field, id, name: 'next', parentDataTypeId: i === 0 ? body : `link${i - 1}`, dataTypeId: id, constraints: undefined };
  }
  const manifest = parseManifestV2(manifestJson);
  if (!manifest.ok) throw new Error(manifest.errors.join('\n'));
  const specData = { ...spec, plugins: [{ id: 'genara/nestjs', version: manifest.manifest.version, enabled: true, configuration: { options: {}, rules: {} }, serviceIds: [] }] } as unknown as StackInput['specData'];
  const scans = spyOn(Object.getPrototypeOf(new ProjectSpecificationAPI(specData as ConstructorParameters<typeof ProjectSpecificationAPI>[0]).fieldProvider), 'findByDataTypeId');
  const result = await runStack(new MemoryStore(), { plugins: [{ manifest: manifest.manifest, module }], services: [], spec: stubSpec(), specData });
  const count = scans.mock.calls.length;
  scans.mockRestore();
  expect(result.errors).toEqual([]);
  return count;
};

it('reads the fields of a data type a fixed number of times, however many types there are', async () => {
  const [few, many] = [await countFieldScans(20), await countFieldScans(80)];
  expect(few).toBeGreaterThan(20);
  expect(many / few).toBeLessThan(5);
});
