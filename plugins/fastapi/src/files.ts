import { HELPERS } from '@genara-io/plugin-sdk';
import { formatPythonString, wrapPythonCall } from '@genara-io/plugin-sdk/declaration';
import { describeTokens } from './access-control';
import { describeAccess } from './route-access.js';
import type { CheckVariable, ServiceCheck } from './service-check.js';
import type { Spec } from './spec';

/** `[standard]` brings uvicorn and python-multipart; parameter models need 0.115. */
export const REQUIREMENT = 'fastapi[standard]>=0.115,<1';

/** A header model that keeps the underscores of its names: before 0.115.12 only a single header could. */
export const HEADER_REQUIREMENT = 'fastapi[standard]>=0.115.12,<1';

/** Before 0.122 a request without a token got 403 instead of 401. */
export const CHECKED_REQUIREMENT = 'fastapi[standard]>=0.122,<1';

/**
 * Do not tidy this away: fastapi 0.165 with opentelemetry-api 1.46 fails every request (TestClient, get_logger()
 * signature), measured 2026-12-04. Lift it, in the same lines of tests/python.ts, the fastapi-auth-guard test and
 * utils/plugin-werkzeuge.sh, only when fastapi works with 1.46.
 */
export const OTEL_REQUIREMENT = 'opentelemetry-api<1.46';

const DEFAULT_PORT = '3020';

/** A line of its own, so a plugin that serves the document replaces it without touching the call. FastAPI serves none of the three without this URL. */
export const NO_DOCUMENT = `# Without it there is no /openapi.json, /docs or /redoc: they show every route to whoever reaches the app.
OPENAPI_URL: str | None = None`;

export const renderInit = (serviceName: string): string => `"""${serviceName}."""\n`;

/** What loads at startup, the settings, the issuer of the tokens and the consumer of events: the CI import check runs without the service's variables. */
export const renderMain = (serviceName: string, description: string | undefined, withConfig = false, isChecked = false, isConsumer = false): string => {
  const hasLifespan = withConfig || isChecked;
  const args = [`title=${formatPythonString(serviceName)}`, `description=${formatPythonString(description ?? '')}`, 'openapi_url=OPENAPI_URL', ...(isConsumer ? ['dependencies=[Depends(consume_events, scope="lifespan")]'] : []), ...(hasLifespan ? ['lifespan=lifespan'] : [])];
  const app = `${NO_DOCUMENT}\n\n${wrapPythonCall('', 'app = FastAPI(', args, ')')}`;
  const framework = `from fastapi import ${isConsumer ? 'Depends, ' : ''}FastAPI`;
  const consumers = isConsumer ? 'from app.consumers import consume_events\n' : '';
  const head = hasLifespan
    ? `import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

${framework}

${isChecked ? 'from app.access_control import load_issuer\n' : ''}${withConfig ? 'from app.config import load_settings\n' : ''}${consumers}from app.routes import router


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
${withConfig ? '    app.state.settings = load_settings()\n' : ''}${isChecked ? '    load_issuer()\n' : ''}    yield


${app}`
    : `import os

${framework}

${consumers}from app.routes import router

${app}`;
  return `${head}
app.include_router(router)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app.main:app", host="0.0.0.0", port=int(os.environ.get("PORT", "${DEFAULT_PORT}")))
`;
};

export const GITIGNORE = `__pycache__/
*.py[cod]
.venv/
venv/
.env
.pytest_cache/
.ruff_cache/
.mypy_cache/
`;

const CALLS = `
A method the model connects with another one starts with a line per call. Where the caller has no value of the type a call
asks for, the argument is missing and a type checker names it. The lines are yours: move them, use what they return, or
take them out.
`;

const EVENTS = `
\`app/consumers.py\` hands each event this app receives to the methods the model connects it with. One whose
method fails is logged and comes again, and the ones behind it wait. A message that is no JSON or does not fit its data
type would fail each time: it is logged once, with its place and the names of the fields, and the next one follows.
`;

const describeFunctions = (functions: string[]): string => `
## Functions

The functions of the model are methods of the class \`Functions\` in \`app/functions.py\`. A handler takes it as a parameter:
\`functions: Annotated[Functions, Depends()]\`. What a function needs itself goes into the constructor of the class.

${functions.join('\n')}
`;

/** What else the app has: its functions, a line each, whether its methods call others, and whether events reach it. */
export type AppNotes = { check?: ServiceCheck; clients?: string; functions?: string[]; hasCalls?: boolean; receivesEvents?: boolean };

export function renderReadme(spec: Spec, serviceId: string, { check, clients = '', functions = [], hasCalls = false, receivesEvents = false }: AppNotes = {}): string {
  const service = spec.services[serviceId]!;
  const endpoints = Object.entries(spec.endpoints)
    .filter(([, endpoint]) => endpoint.serviceId === serviceId)
    .map(([id, endpoint]) => {
      const access = check?.routes.get(id);
      const head = `### ${endpoint.name}\n${endpoint.method} ${endpoint.path}${access ? `, ${describeAccess(access)}` : ''}`;
      return endpoint.description ? `${head}\n\n${endpoint.description}` : head;
    });

  return `# ${service.name}
${service.description ?? ''}

## Run

- \`pip install -r requirements.txt\`
- \`fastapi dev app/main.py\` — with reload
- \`python -m app.main\` — on \`PORT\` (default ${DEFAULT_PORT})
${hasCalls ? CALLS : ''}${receivesEvents ? EVENTS : ''}${check ? describeTokens(check) : ''}${clients}${functions.length > 0 ? describeFunctions(functions) : ''}
## Endpoints

${endpoints.join('\n\n')}
`;
}

// A value dotenv reads back as written: letters, digits and the punctuation of paths and URLs, no spaces, quotes or #.
const PLAIN_VALUE = /^[A-Za-z0-9_./:@%+,=-]*$/;

/** `.env-example`: PORT first, then the service's variables by key, `missing` ones too; a secret has no value. */
export function renderEnvExample(spec: Spec, serviceId: string, missing: CheckVariable[] = []): string {
  const entries = new Map<string, { description?: string; value: string }>([['PORT', { value: '' }]]);

  const fromModel = Object.values(spec.variableServiceAssociations)
    .filter((association) => association.serviceId === serviceId)
    .flatMap((association) => {
      const variable = spec.variables[association.variableId];
      if (variable === undefined) return [];
      const raw = variable.kind === 'secret' || variable.kind === 'file' ? '' : (association.overrideValue ?? variable.value ?? '');
      return [{ key: HELPERS.constant(variable.name), description: variable.description, value: PLAIN_VALUE.test(raw) ? raw : JSON.stringify(raw) }];
    });
  const own = [...fromModel, ...missing.map((variable) => ({ ...variable, value: '' }))].sort((left, right) => left.key.localeCompare(right.key));

  for (const { key, description, value } of own) entries.set(key, { ...(description ? { description } : {}), value });

  const blocks = [...entries].map(([key, { description, value }]) =>
    description ? `# ${description.split('\n').join('\n# ')}\n${key}=${value}` : `${key}=${value}`,
  );
  return `${blocks.join('\n\n')}\n`;
}
