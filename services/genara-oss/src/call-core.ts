import { HttpException, ServiceUnavailableException } from '@nestjs/common';

type CoreRequest = { method: string; segments: string[]; query: URLSearchParams; body: Record<string, unknown> };
type CoreAnswer = { status: number; body?: unknown; redirect?: string; bytes?: Uint8Array };
export type Core = (request: CoreRequest) => Promise<CoreAnswer>;

type Input = { body?: object; query?: object };

let core: Core | undefined;

/** Whoever starts these services hands in the entrance of packages/core, which holds their logic; so they build without it. */
export const useCore = (entrance: Core): void => {
  core = entrance;
};

/** Asks the core; a refusal of it becomes the answer of the route. */
export async function callCore<T>(method: string, segments: string[], input: Input = {}): Promise<T> {
  if (!core) throw new ServiceUnavailableException('These services run inside the web app: start them with `genara studio`.');
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(input.query ?? {})) for (const one of [value].flat()) if (one !== undefined) query.append(name, String(one));
  const answer = await core({ method, segments, query, body: { ...input.body } });
  if (answer.status >= 400) throw new HttpException((answer.body ?? {}) as Record<string, unknown>, answer.status);
  return (answer.bytes ?? answer.redirect ?? answer.body) as T;
}
