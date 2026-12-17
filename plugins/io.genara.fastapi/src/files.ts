import { HELPERS } from '@genara-io/plugin-sdk';
import { formatPythonString, wrapPythonCall } from '@genara-io/plugin-sdk/declaration';
import type { Spec } from './spec';

/** `[standard]` brings uvicorn and python-multipart; parameter models need 0.115. */
export const REQUIREMENT = 'fastapi[standard]>=0.115,<1';

/**
 * Do not tidy this away: fastapi 0.165 with opentelemetry-api 1.46 fails every request (TestClient, get_logger()
 * signature), measured 2026-12-04. Lift it, in the same lines of tests/python.ts, the fastapi-auth-guard test and
 * utils/plugin-werkzeuge.sh, only when fastapi works with 1.46.
 */
export const OTEL_REQUIREMENT = 'opentelemetry-api<1.46';

const DEFAULT_PORT = '3020';

export const renderInit = (serviceName: string): string => `"""${serviceName}."""\n`;

/** With variables, the settings load at startup: the CI import check runs without the service's variables. */
export const renderMain = (serviceName: string, description: string | undefined, withConfig = false): string => {
  const args = [`title=${formatPythonString(serviceName)}`, `description=${formatPythonString(description ?? '')}`, ...(withConfig ? ['lifespan=lifespan'] : [])];
  const app = wrapPythonCall('', 'app = FastAPI(', args, ')');
  const head = withConfig
    ? `import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.config import load_settings
from app.routes import router


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    app.state.settings = load_settings()
    yield


${app}`
    : `import os

from fastapi import FastAPI

from app.routes import router

${app}`;
  return `${head}
# No prefix: the gateway routes /api/<service>/* and strips it before the request arrives.
app.include_router(router)


if __name__ == "__main__":
    import uvicorn

    uvicorn.run("app.main:app", host="0.0.0.0", port=int(os.environ.get("PORT", "${DEFAULT_PORT}")))
`;
};

export const AUTH_PY = `from fastapi import HTTPException, status


async def require_auth() -> None:
    """Add as a dependency to a route or the router to protect it.

    Fails closed until implemented: a check that lets everything through looks like
    authorization but grants everything.
    """
    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED)
`;

export const GITIGNORE = `__pycache__/
*.py[cod]
.venv/
venv/
.env
.pytest_cache/
.ruff_cache/
.mypy_cache/
`;

export const CLAUDE_MD = `# Service rules

- \`app/routes.py\` holds one handler per endpoint of the specification. Keep handlers thin.
- Business logic goes into its own module under \`app/\`, called from the handler.
- \`app/schemas.py\` is generated from the data types. Change the type in Genara, not here.
- Handlers answer 501 until implemented. Replace the \`raise\`, never leave a stub returning data.
- \`app/auth.py\` fails closed. Wire \`Depends(require_auth)\` where a route needs a caller.
`;

export function renderReadme(spec: Spec, serviceId: string): string {
  const service = spec.services[serviceId]!;
  const endpoints = Object.values(spec.endpoints)
    .filter((endpoint) => endpoint.serviceId === serviceId)
    .map((endpoint) => {
      const head = `### ${endpoint.name}\n${endpoint.method} ${endpoint.path}`;
      return endpoint.description ? `${head}\n\n${endpoint.description}` : head;
    });

  return `# ${service.name}
${service.description ?? ''}

## Run

- \`pip install -r requirements.txt\`
- \`fastapi dev app/main.py\` — with reload
- \`python -m app.main\` — on \`PORT\` (default ${DEFAULT_PORT})

## Endpoints

${endpoints.join('\n\n')}
`;
}

// A value dotenv reads back as written: letters, digits and the punctuation of paths and URLs, no spaces, quotes or #.
const PLAIN_VALUE = /^[A-Za-z0-9_./:@%+,=-]*$/;

/** `.env-example`: PORT first, then the service's variables by key; a secret has no value. */
export function renderEnvExample(spec: Spec, serviceId: string): string {
  const entries = new Map<string, { description?: string; value: string }>([['PORT', { value: '' }]]);

  const own = Object.values(spec.variableServiceAssociations)
    .filter((association) => association.serviceId === serviceId)
    .flatMap((association) => {
      const variable = spec.variables[association.variableId];
      if (variable === undefined) return [];
      const raw = variable.kind === 'secret' || variable.kind === 'file' ? '' : (association.overrideValue ?? variable.value ?? '');
      return [{ key: HELPERS.constant(variable.name), description: variable.description, value: PLAIN_VALUE.test(raw) ? raw : JSON.stringify(raw) }];
    })
    .sort((left, right) => left.key.localeCompare(right.key));

  for (const { key, description, value } of own) entries.set(key, { ...(description ? { description } : {}), value });

  const blocks = [...entries].map(([key, { description, value }]) =>
    description ? `# ${description.split('\n').join('\n# ')}\n${key}=${value}` : `${key}=${value}`,
  );
  return `${blocks.join('\n\n')}\n`;
}
