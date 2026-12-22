import { describe, expect, it } from 'bun:test';
import { CliError } from '../../core/src/errors';
import { deleteAskingFirst, describeCascade } from '../src/cascade';

const IN_USE = new CliError('conflict', 'the service is still used by other parts of the model (409 ERR_SERVICE_IN_USE)');
const CHECK = { canDelete: false, planHash: 'h1', references: [{ label: 'Endpoints', items: [{ label: 'GET /ping (ping)' }] }] };

const fake = () => {
  const sent: { method: string; path: string; query?: Record<string, unknown> }[] = [];
  const send = async (request: { method: string; path: string; query?: Record<string, unknown> }) => {
    sent.push(request);
    if (request.path.endsWith('/can-delete')) return CHECK;
    if (request.method === 'DELETE' && request.query?.cascade !== true) throw IN_USE;
    return { success: true };
  };
  return { sent, send };
};
const said: string[] = [];
const deps = (over: Partial<{ yes: boolean; interactive: boolean; answer: boolean }>) => ({
  yes: over.yes ?? false,
  interactive: over.interactive ?? true,
  ask: async () => over.answer ?? false,
  say: (line: string) => said.push(line),
});
const request = { method: 'DELETE', path: '/project-service/p/services/s1', query: {} };

describe('delete asking first', () => {
  it('lists what goes with it, asks, and deletes them together with the plan of the check', async () => {
    const { sent, send } = fake();
    said.length = 0;
    expect(await deleteAskingFirst(request, send, deps({ answer: true }))).toEqual({ success: true });
    expect(sent.at(-1)).toMatchObject({ method: 'DELETE', query: { cascade: true, plan: 'h1' } });
    expect(said).toEqual(['Deleting the service also deletes or changes what uses it:', '  Endpoints: GET /ping (ping)', 'Deleted the service and what used it.']);
  });

  it('deletes nothing on no, and asks nothing with --yes', async () => {
    await expect(deleteAskingFirst(request, fake().send, deps({ answer: false }))).rejects.toMatchObject({ message: 'nothing deleted' });
    const { sent, send } = fake();
    await deleteAskingFirst(request, send, deps({ yes: true, interactive: false }));
    expect(sent.at(-1)?.query).toEqual({ cascade: true, plan: 'h1' });
  });

  it('keeps the refusal without a terminal and without --yes, and leaves a cascade with its plan alone', async () => {
    await expect(deleteAskingFirst(request, fake().send, deps({ interactive: false }))).rejects.toBe(IN_USE);
    const { sent, send } = fake();
    await deleteAskingFirst({ ...request, query: { cascade: true, plan: 'x' } }, send, deps({}));
    expect(sent).toHaveLength(1);
  });

  it('shortens a long list', () => {
    const items = Array.from({ length: 7 }, (_, index) => ({ label: `e${index}` }));
    expect(describeCascade({ references: [{ label: 'Endpoints', items }] })).toEqual(['  Endpoints: e0, e1, e2, e3, e4 and 2 more']);
  });
});
