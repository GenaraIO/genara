import { describe, expect, it } from 'bun:test';
import { CommanderError } from 'commander';
import { usageError } from '../src/commander';
import { explainRefusal, resourceOf } from '../src/refusals';

const path = '/project-service/p-1/services/s-1';

describe('explainRefusal', () => {
  it('reads the resource and id of a project path', () => {
    expect(resourceOf(path)).toEqual({ resource: 'services', id: 's-1' });
    expect(resourceOf('/project-service/p-1/data-types')).toEqual({ resource: 'data-types', id: undefined });
    expect(resourceOf('/project-service/p-1/services/s-1/endpoints/e-1/can-delete')).toEqual({ resource: 'endpoints', id: 'e-1' });
    expect(resourceOf('/project-service/p-1/services/s-1/endpoints')).toEqual({ resource: 'endpoints', id: undefined });
    expect(resourceOf('/project-service/p-1/services/s-1/duplicate')).toEqual({ resource: 'services', id: 's-1' });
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

  it('names the missing entry, also when only the input names it (benchmark: a link to an unknown service)', () => {
    const link = { method: 'POST', path: '/project-service/p-1/databases/shop/links', status: 404, body: { code: 'ERR_SERVICE_NOT_FOUND' } };
    expect(explainRefusal({ ...link, sent: { serviceId: 'shop-db' } })).toEqual({ message: 'no service shop-db in this project', hint: '`genara model services list` shows what there is.' });
    expect(explainRefusal(link)?.message).toBe('no service in this project');
    expect(explainRefusal({ method: 'GET', path, status: 404, body: { code: 'ERR_SERVICE_NOT_FOUND' } })?.message).toBe('no service s-1 in this project');
  });

  it('says what a name may hold and suggests one the API takes (benchmark: clinic_db)', () => {
    const refuse = (name: string) => explainRefusal({ method: 'POST', path: '/project-service/p-1/databases', status: 400, body: { code: 'ERR_RESOURCE_NAME_INVALID' }, sent: { name } });
    expect(refuse('clinic_db')).toEqual({ message: '"clinic_db" is no valid name for a database', hint: 'Use 2 to 63 lower-case letters, digits and dashes, starting with a letter: clinic-db.' });
    expect(refuse('ClinicData 2!')?.hint).toEndWith(': clinic-data-2.');
    expect(refuse('42')?.hint).toEndWith('starting with a letter.');
  });

  it('names the refused fields of a validation error', () => {
    expect(explainRefusal({ method: 'GET', path, status: 400, body: { code: 'ERR_VALIDATION', details: [{ field: 'entityId' }] } })?.message).toBe('the input was refused: entityId');
  });

  it('points a refused endpoint at the schema of endpoints, not of its service (benchmark)', () => {
    const explained = explainRefusal({ method: 'POST', path: '/project-service/p-1/services/s-1/endpoints', status: 400, body: { code: 'ERR_VALIDATION', details: [{ field: 'name' }] } });
    expect(explained?.hint).toContain('`genara model schema endpoints` shows its fields and allowed values.');
  });

  it('says to create an endpoint before everything of a service is connected (benchmark)', () => {
    const explained = explainRefusal({ method: 'POST', path: '/project-service/p-1/connections/grant-all', status: 422, body: { code: 'ERR_SERVICE_HAS_NO_RECEIVER' }, sent: { from: { type: 'actor', id: 'a-1' }, serviceId: 'clinic' } });
    expect(explained?.message).toBe('service clinic has no endpoint or function yet, and --all connects to those');
    expect(explained?.hint).toContain('genara model endpoints create --service clinic');
  });

  it('lists what is missing, not what the path is about (benchmark)', () => {
    const endpoint = '/project-service/p-1/services/s-1/endpoints';
    expect(explainRefusal({ method: 'POST', path: endpoint, status: 404, body: { code: 'ERR_DATA_TYPE_NOT_FOUND' } })).toEqual({
      message: 'no data type in this project',
      hint: '`genara model data-types list` shows what there is.',
    });
    expect(explainRefusal({ method: 'GET', path: `${endpoint}/e-9`, status: 404, body: { code: 'ERR_ENDPOINT_NOT_FOUND' } })?.hint).toBe('`genara model endpoints list` shows what there is.');
    // A code that names no part of the model keeps the path's resource.
    expect(explainRefusal({ method: 'POST', path: endpoint, status: 404, body: { code: 'ERR_WIDGET_NOT_FOUND' } })?.hint).toBe('`genara model endpoints list` shows what there is.');
  });

  it('leaves an unknown refusal to the raw answer', () => {
    expect(explainRefusal({ method: 'GET', path, status: 500, body: { code: 'ERR_BOOM' } })).toBeNull();
  });
});

describe('a plugin nobody has', () => {
  it('points at the commands that list plugins', () => {
    const answer = explainRefusal({ method: 'PATCH', path: '/project-service/p-1/plugins/genara/nest', status: 404, body: { code: 'ERR_PLUGIN_NOT_FOUND' } });
    expect(JSON.stringify(answer)).toContain('genara plugin list');
  });
});

describe('an option a plugin does not have', () => {
  it('points at the command that lists its options (benchmark)', () => {
    const answer = explainRefusal({ method: 'POST', path: '/projects/shop/plugins', status: 400, body: { code: 'ERR_PLUGIN_CONFIG_INVALID' } });
    expect(answer).toEqual({ message: 'the plugin has no such option, or the option not this value', hint: '`genara plugin show <plugin>` lists its options with their values.' });
  });
});

describe('a word of an earlier version', () => {
  it('is refused with the word it has now', () => {
    const refused = (word: string) => usageError(new CommanderError(1, 'commander.unknownCommand', `error: unknown command '${word}'`), 'genara model').hint;
    expect(refused('processes')).toBe('Now: `genara model functions`.');
    expect(refused('tabels')).toBe('See `genara model --help`.');
  });
});
