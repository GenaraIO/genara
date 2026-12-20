import { describe, expect, it } from 'bun:test';
import { callGraphOf } from '../src/group/calls';
import { controllerTs, httpCodeOf, methodsOf } from '../src/group/render';
import { threeServiceSpec } from './fixture';

const stamps = { createdAt: new Date(0), updatedAt: new Date(0) };

describe('the status of a route', () => {
  it('writes @HttpCode for a first success status Nest would not answer with', () => {
    const spec = threeServiceSpec();
    const web = spec.services['svc-web']!;
    const controller = controllerTs(spec, callGraphOf(spec), web)!;
    expect(controller).toContain("@Get('/')\n  @HttpCode(201)");
    expect(controller).toContain("HttpCode");
  });

  it('leaves the default alone: POST 201, the rest 200', () => {
    const spec = threeServiceSpec();
    expect(httpCodeOf(spec, spec.endpoints['e-3']!)).toBeNull();
    expect(httpCodeOf(spec, { ...spec.endpoints['e-refresh']!, method: 'POST' as never })).toBeNull();
  });

  it('answers a DELETE with 204 and no body, and resolves to nothing', () => {
    const spec = threeServiceSpec();
    spec.endpoints['e-3'] = { ...spec.endpoints['e-3']!, method: 'DELETE' as never };
    spec.endpointResponseDataTypeAssociations = {
      'era-gone': { ...stamps, id: 'era-gone', endpointId: 'e-3', httpStatusCode: 204 },
    } as never;
    const api = spec.services['svc-api']!;
    expect(httpCodeOf(spec, spec.endpoints['e-3']!)).toBe(204);
    expect(methodsOf(spec, api.id!).find((method) => method.endpoint.id === 'e-3')!.returns).toBe('void');
    expect(controllerTs(spec, callGraphOf(spec), api)).toContain('@HttpCode(204)');
  });

  it('answers 204 with void even when a data type is named', () => {
    const spec = threeServiceSpec();
    spec.endpointResponseDataTypeAssociations = {
      'era-gone': { ...stamps, id: 'era-gone', endpointId: 'e-3', httpStatusCode: 204, dataTypeId: 'dt-customer' },
    } as never;
    expect(methodsOf(spec, 'svc-api').find((method) => method.endpoint.id === 'e-3')!.returns).toBe('void');
  });
});
