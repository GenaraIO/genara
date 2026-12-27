import { afterEach, describe, expect, it } from 'bun:test';
import { HttpException, ServiceUnavailableException } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from './app.module';
import { callCore, useCore, type Core } from './call-core';
import { ArtifactsService } from './plugin-service/artifacts/artifacts.service';
import { PluginsService } from './project-service/plugins/plugins.service';

type Request = Parameters<Core>[0];

const answerWith = (answer: Awaited<ReturnType<Core>>): Request[] => {
  const requests: Request[] = [];
  useCore(async (request) => {
    requests.push(request);
    return answer;
  });
  return requests;
};

afterEach(() => useCore(undefined as unknown as Core));

describe('callCore', () => {
  it('says how to start the services when nobody handed in the core', async () => {
    await expect(callCore('GET', ['project-service'])).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('passes the body and the query fields that are set', async () => {
    const requests = answerWith({ status: 200, body: { ok: true } });
    expect(await callCore<unknown>('POST', ['a', 'b'], { body: { name: 'x' }, query: { limit: 5, before: undefined } })).toEqual({ ok: true });
    expect(requests[0]).toMatchObject({ method: 'POST', segments: ['a', 'b'], body: { name: 'x' } });
    expect(requests[0]!.query.toString()).toBe('limit=5');
  });

  it('turns a refusal into the answer of the route', async () => {
    answerWith({ status: 404, body: { code: 'ERR_PROJECT_NOT_FOUND' } });
    const refusal = await callCore('GET', ['project-service', 'x']).catch((error: unknown) => error);
    expect(refusal).toBeInstanceOf(HttpException);
    expect((refusal as HttpException).getStatus()).toBe(404);
    expect((refusal as HttpException).getResponse()).toEqual({ code: 'ERR_PROJECT_NOT_FOUND' });
  });
});

describe('the services', () => {
  it('reach the core with the path of their route', async () => {
    const app = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const requests = answerWith({ status: 200, body: {} });
    await app.get(PluginsService).removePlugin({ projectId: 'p', namespace: 'genara', name: 'zod' }, { keep: ['genara/openapi', 'genara/prisma'] });
    await app.get(ArtifactsService).artifact({ namespaceId: 'genara', name: 'zod', version: '1.0.0' });
    expect(requests.map(({ method, segments }) => [method, ...segments].join(' '))).toEqual([
      'DELETE project-service p plugins genara zod',
      'GET plugin-service artifacts genara zod 1.0.0',
    ]);
    // A list is given once per entry.
    expect(requests[0]!.query.getAll('keep')).toEqual(['genara/openapi', 'genara/prisma']);
  });
});
