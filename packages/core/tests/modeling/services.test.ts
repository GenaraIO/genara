import { beforeAll, describe, expect, it } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-test-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;

const { prepareData } = await import('../../src/server/data');
const { createProject } = await import('../../src/projects');
const { createService, deleteService, readService, ModelingError } = await import('../../src/modeling/services');

let projectId = '';

beforeAll(async () => {
  await prepareData(['genara-db']);
  projectId = (await createProject({ name: 'Demo', folder: join(dir, 'demo') })).id;
});

describe('service modeling', () => {
  it('creates a service and keeps the name and a set base URL unique', async () => {
    const service = await createService(projectId, { name: 'api', baseUrl: 'http://api' });
    expect(service.name).toBe('api');
    await expect(createService(projectId, { name: 'api' })).rejects.toThrow('name exists');
    await expect(createService(projectId, { name: 'other', baseUrl: 'http://api' })).rejects.toThrow('base URL exists');
    await expect(createService(projectId, { name: '  ' })).rejects.toBeInstanceOf(ModelingError);
    expect((await createService(projectId, { name: 'free-1' })).base_url).toBeNull();
    expect((await createService(projectId, { name: 'free-2' })).base_url).toBeNull();
  });

  it('refuses a service in a project that does not exist', async () => {
    await expect(createService('nope', { name: 'x' })).rejects.toThrow('Project not found');
  });

  it('reads and deletes a service with the counts of what goes with it', async () => {
    const service = await createService(projectId, { name: 'to-delete' });
    expect((await readService(projectId, service.id))?._count.endpoint).toBe(0);
    await deleteService(projectId, service.id);
    expect(await readService(projectId, service.id)).toBeNull();
    await expect(deleteService(projectId, service.id)).rejects.toThrow('Service not found');
  });
});
