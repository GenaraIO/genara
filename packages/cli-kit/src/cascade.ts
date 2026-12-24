import { CliError } from '../../core/src/errors';
import { resourceOf } from './refusals';

// `delete` of an entry that others use: the API refuses it, its can-delete check lists what goes with it and a plan hash,
// and `delete --cascade --plan <hash>` deletes them together. People get one question instead of three commands; the
// hash stays for scripts, and --yes answers the question.

type Request = { method: string; path: string; query?: Record<string, unknown>; body?: unknown };
type Send = (request: Request) => Promise<unknown>;
type Check = { canDelete?: boolean; planHash?: string; references?: { label?: string; items?: { label?: string }[] }[] };

export type CascadeDeps = { yes: boolean; interactive: boolean; ask: (question: string) => Promise<boolean>; say: (line: string) => void };

const SHOWN = 5;

/** What goes with the entry, one line per kind: "Endpoints: GET /pets (listPets), GET /pets/:id". */
export function describeCascade(check: Check): string[] {
  return (check.references ?? [])
    .filter((group) => (group.items ?? []).length > 0)
    .map((group) => {
      const labels = (group.items ?? []).map((item) => item.label ?? '?');
      const more = labels.length > SHOWN ? ` and ${labels.length - SHOWN} more` : '';
      return `  ${group.label ?? 'Other'}: ${labels.slice(0, SHOWN).join(', ')}${more}`;
    });
}

const isInUse = (error: unknown): boolean => error instanceof CliError && error.code === 'conflict' && /_IN_USE|_IN_FLOWS|_REFERENCED|_HAS_DEPENDENTS/.test(error.message);

/** A delete that asks before it takes what uses the entry along; every other request goes out as it is. */
export async function deleteAskingFirst(request: Request, send: Send, deps: CascadeDeps): Promise<unknown> {
  if (request.method !== 'DELETE' || request.query?.cascade === true || request.query?.plan !== undefined) return send(request);
  try {
    return await send(request);
  } catch (error) {
    if (!isInUse(error)) throw error;
    const check = (await send({ method: 'GET', path: `${request.path.split('?')[0]}/can-delete` }).catch(() => null)) as Check | null;
    if (!check?.planHash) throw error;
    const { resource } = resourceOf(request.path);
    const noun = (resource ?? 'entry').replace(/-/g, ' ').replace(/ies$/, 'y').replace(/s$/, '');
    const lines = describeCascade(check);
    if (!deps.yes && !deps.interactive) throw error;
    deps.say(`Deleting the ${noun} also deletes or changes what uses it:`);
    for (const line of lines) deps.say(line);
    if (!deps.yes && !(await deps.ask('Delete them together? [y/N] '))) throw new CliError('usage', 'nothing deleted');
    const answer = await send({ ...request, query: { ...request.query, cascade: true, plan: check.planHash } });
    deps.say(`Deleted the ${noun} and what used it.`);
    return answer;
  }
}

/**
 * A write the API refuses with what goes with it and a plan in the answer (revoke-all, while flows draw the
 * connections): asks as a delete does, then sends it again with cascade and that plan.
 */
export async function sendAskingFirst(request: Request, send: Send, deps: CascadeDeps, what: { doing: string; done: string }): Promise<unknown> {
  try {
    return await send(request);
  } catch (error) {
    // The plan comes in the refusal: under params locally, at the top on the platform.
    const body = error instanceof CliError ? (error.body as (Check & { params?: Check }) | undefined) : undefined;
    const check = body?.params ?? body;
    if (!isInUse(error) || !check?.planHash || (!deps.yes && !deps.interactive)) throw error;
    deps.say(`${what.doing}:`);
    for (const line of describeCascade(check)) deps.say(line);
    if (!deps.yes && !(await deps.ask('Go on? [y/N] '))) throw new CliError('usage', 'nothing changed');
    const answer = await send({ ...request, query: { ...request.query, cascade: true, plan: check.planHash } });
    deps.say(what.done);
    return answer;
  }
}
