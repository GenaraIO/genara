/** One call of the local project API: what `genara studio api` reads per line. */
export type ResourceCall = {
  method: string;
  segments: string[];
  query?: Record<string, string>;
  body?: unknown;
};

/** Its answer: the status and the body, as the router gives them. */
export type ResourceAnswer = { status: number; body: unknown };
