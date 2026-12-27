// Not NEXT_PUBLIC_*: those are baked in at build time and could no longer come from a ConfigMap.

export type PublicEnv = {
  PROJECT_SERVICE_URL: string;
  PROJECT_LOCAL_URL: string;
  CODE_GENERATOR_URL: string;
  HISTORY_SERVICE_URL: string;
  PLUGIN_SERVICE_URL: string;
  USE_MOCK: boolean;
  // Empty skips Sentry.init() entirely: init without a DSN only stops sending, not instrumenting.
  SENTRY_DSN: string;
  SENTRY_ENVIRONMENT: string;
  SENTRY_TRACES_SAMPLE_RATE: number;
};

// One program, one origin: every service is a route of this app.
const LOCAL_FALLBACKS = {
  PROJECT_SERVICE_URL: "/api/project",
  PROJECT_LOCAL_URL: "/api/project-local",
  CODE_GENERATOR_URL: "/api/generator",
  HISTORY_SERVICE_URL: "/api/history",
  PLUGIN_SERVICE_URL: "/api/plugin",
} as const;

// Without these a mock-mode request reaches a real port and answers with login HTML.
const MOCK_FALLBACKS: Record<keyof typeof LOCAL_FALLBACKS, string> = {
  PROJECT_SERVICE_URL: "/mock-api/project",
  PROJECT_LOCAL_URL: "/mock-api/project-local",
  CODE_GENERATOR_URL: "/mock-api/generator",
  HISTORY_SERVICE_URL: "/mock-api/history",
  PLUGIN_SERVICE_URL: "/mock-api/plugin",
};

// Dev only, plus `next build`, whose prerender pass has no runtime env yet. Never mock mode itself.
function fallbackAllowed(): boolean {
  return true;
}

function resolve(source: string, raw: Partial<Record<string, unknown>>): PublicEnv {
  const USE_MOCK = raw.USE_MOCK === true || raw.USE_MOCK === "true";
  // Mock mode hands out a fixed session, so a production process refuses to start with it.
  if (USE_MOCK && process.env.NODE_ENV === "production") {
    throw new Error(
      `[runtimeEnv] USE_MOCK is set in ${source}. Mock mode is for \`bun run dev:mock\` only, never for a production build.`,
    );
  }

  const url = (key: keyof typeof LOCAL_FALLBACKS): string => {
    const value = raw[key];
    if (typeof value === "string" && value) return value;
    if (!fallbackAllowed()) {
      throw new Error(
        `[runtimeEnv] ${key} is missing from ${source}. It must be injected at runtime ` +
          `(container env / ConfigMap) — there is no production fallback.`,
      );
    }
    return USE_MOCK ? MOCK_FALLBACKS[key] : LOCAL_FALLBACKS[key];
  };

  return {
    PROJECT_SERVICE_URL: url("PROJECT_SERVICE_URL"),
    PROJECT_LOCAL_URL: url("PROJECT_LOCAL_URL"),
    CODE_GENERATOR_URL: url("CODE_GENERATOR_URL"),
    HISTORY_SERVICE_URL: url("HISTORY_SERVICE_URL"),
    PLUGIN_SERVICE_URL: url("PLUGIN_SERVICE_URL"),
    USE_MOCK,
    ...resolveSentry(raw),
  };
}

type SentryEnv = Pick<
  PublicEnv,
  "SENTRY_DSN" | "SENTRY_ENVIRONMENT" | "SENTRY_TRACES_SAMPLE_RATE"
>;

function resolveSentry(raw: Partial<Record<string, unknown>>): SentryEnv {
  const rawRate = raw.SENTRY_TRACES_SAMPLE_RATE;
  // Number("") is 0 — an empty env var must not silently switch tracing off.
  const blank = rawRate == null || (typeof rawRate === "string" && !rawRate.trim());
  const rate = blank ? NaN : Number(rawRate);
  const inRange = Number.isFinite(rate) && rate >= 0 && rate <= 1;
  const isProd = process.env.NODE_ENV === "production";

  return {
    SENTRY_DSN: typeof raw.SENTRY_DSN === "string" ? raw.SENTRY_DSN : "",
    SENTRY_ENVIRONMENT:
      typeof raw.SENTRY_ENVIRONMENT === "string" && raw.SENTRY_ENVIRONMENT
        ? raw.SENTRY_ENVIRONMENT
        : (process.env.NODE_ENV ?? "development"),
    // Out-of-range is a config typo, not a reason to sample everything.
    SENTRY_TRACES_SAMPLE_RATE: inRange ? rate : isProd ? 0.1 : 1.0,
  };
}

function rawEnv(): Partial<Record<string, unknown>> {
  return typeof window === "undefined"
    ? process.env
    : ((window as { __ENV__?: Partial<PublicEnv> }).__ENV__ ?? {});
}

export function getPublicEnv(): PublicEnv {
  return typeof window === "undefined"
    ? resolve("process.env", process.env)
    : resolve("window.__ENV__", rawEnv());
}

// Separate entrance: telemetry must survive a missing service URL, the very thing worth reporting.
export function getSentryEnv(): SentryEnv {
  return resolveSentry(rawEnv());
}

// Derived, not hardcoded: one edge-proxy origin in prod, one localhost port per service in dev.
export function getTracePropagationTargets(): string[] {
  const env = getPublicEnv();
  const urls = [
    env.PROJECT_SERVICE_URL,
    env.PROJECT_LOCAL_URL,
    env.CODE_GENERATOR_URL,
    env.HISTORY_SERVICE_URL,
    env.PLUGIN_SERVICE_URL,
  ];
  const origins = new Set<string>();
  for (const url of urls) {
    if (/^https?:\/\//.test(url)) origins.add(new URL(url).origin);
  }
  return [...origins];
}

// Always the server view — this is what <RuntimeEnvScript/> injects into the page.
export function serializePublicEnv(): string {
  // Every "<" as \u003c, so no value can close the inline script with "</script>".
  return JSON.stringify(resolve("process.env", process.env)).replace(/</g, "\\u003c");
}
