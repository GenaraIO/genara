import { describe, expect, it } from 'bun:test';
import { explainRefusal, resourceOf } from '../src/refusals';

const path = '/project-service/p-1/services/s-1';

describe('explainRefusal', () => {
  it('reads the resource and id of a project path', () => {
    expect(resourceOf(path)).toEqual({ resource: 'services', id: 's-1' });
    expect(resourceOf('/project-service/p-1/data-types')).toEqual({ resource: 'data-types', id: undefined });
  });

  it('says a name exists already, also when the code sits on the field', () => {
    const explained = explainRefusal({ method: 'POST', path: '/project-service/p-1/services', status: 409, body: { details: [{ field: 'name', code: 'ERR_SERVICE_NAME_EXISTS' }] }, sent: { name: 'orders' } });
    expect(explained?.message).toBe('the service "orders" exists already');
    expect(explained?.hint).toContain('genara model services update <id>');
  });

  it('names what to run when an entry is still used', () => {
    expect(explainRefusal({ method: 'DELETE', path, status: 409, body: { code: 'ERR_SERVICE_IN_USE' } })?.hint).toContain('genara model services can-delete s-1');
  });

  it('suggests the built-in type a typo meant', () => {
    expect(explainRefusal({ method: 'POST', path: '/project-service/p-1/data-types', status: 400, body: { code: 'ERR_FIELD_TYPE_UNKNOWN' }, sent: { fields: [{ type: 'STRNG' }] } })).toEqual({ message: 'unknown field type "STRNG"', hint: 'Did you mean STRING?' });
  });

  it('names the refused fields of a validation error', () => {
    expect(explainRefusal({ method: 'GET', path, status: 400, body: { code: 'ERR_VALIDATION', details: [{ field: 'entityId' }] } })?.message).toBe('the input was refused: entityId');
  });

  it('leaves an unknown refusal to the raw answer', () => {
    expect(explainRefusal({ method: 'GET', path, status: 500, body: { code: 'ERR_BOOM' } })).toBeNull();
  });
});
