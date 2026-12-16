export type Requester = { request<T>(method: string, path: string, body?: unknown): Promise<T> };

// The one seam between the tools and Genara: the SaaS answers over HTTP, Genara OSS in its own process.
export type Backend = Requester & {
  readonly who: {
    apiBase: string;
    userId?: string;
    email?: string;
    scope?: string;
    /** The PAT's name; with userId it is the subject permission-service stores grants against. */
    personalAccessToken?: string;
    auth?: 'session' | 'personal-access-token';
  };
  /** A sub-service the deployment may lack; a tool that needs a missing one is not registered. */
  codegen?: Requester;
  pluginService?: Requester;
  history?: Requester;
  workspace?: Requester;
};
