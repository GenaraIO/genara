import { PYTHON } from '@genara-io/plugin-sdk/declaration';

/** pip lines: SQLAlchemy 2 with its asyncio extra, asyncpg as the driver. */
export const REQUIREMENTS = ['sqlalchemy[asyncio]>=2.0,<3', 'asyncpg>=0.30,<1'];

export type DatabaseKeys = { name: string; module: string; envKey: string };

// Every dash of a database name: compose and the chart write each as `_` in the env key.
const DASH = /-/g;

/**
 * Module and env key per database, both from one key: "order-db" → `order_db` and ORDER_DB_DATABASE_URL.
 * One database reads DATABASE_URL, as compose and the chart set it. A module name taken twice gets a number.
 */
export function planDatabaseKeys(databases: string[]): DatabaseKeys[] {
  const several = databases.length > 1;
  const modules = new Set<string>();
  const owners = new Map<string, string>();
  return databases.map((name) => {
    const key = name.replace(DASH, '_');
    const envKey = several ? `${key.toUpperCase()}_DATABASE_URL` : 'DATABASE_URL';
    const owner = owners.get(envKey);
    if (owner !== undefined) throw new Error(`the databases ${owner} and ${name} both read ${envKey}; rename one of them in Genara`);
    owners.set(envKey, name);
    return { name, module: PYTHON.uniqueName(PYTHON.moduleName(key, 'db'), modules), envKey };
  });
}

/** `app/db/__init__.py`: an async engine per database, created on first use, and one FastAPI dependency each. */
export function renderSession(databases: DatabaseKeys[]): string {
  const keys = databases.map((database) => `    ${JSON.stringify(database.module)}: ${JSON.stringify(database.envKey)},`);
  const dependencies = databases.map(
    ({ module }) => `

async def get_${module}_session() -> AsyncIterator[AsyncSession]:
    """Use as \`session: Annotated[AsyncSession, Depends(get_${module}_session)]\`; tables are in \`app.db.${module}\`."""
    async with get_sessionmaker(${JSON.stringify(module)})() as session:
        yield session`,
  );
  return `"""Database access. The engine is created on first use: importing the app needs no database.

Call \`await dispose_engines()\` when the app shuts down, e.g. at the end of its lifespan.
"""

import os
from collections.abc import AsyncIterator
from functools import cache

from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession, async_sessionmaker, create_async_engine

URL_KEYS = {
${keys.join('\n')}
}


def build_async_url(url: str) -> str:
    """postgresql://… as compose and the cluster set it, with the asyncpg driver SQLAlchemy needs."""
    scheme, separator, rest = url.partition("://")
    return f"postgresql+asyncpg://{rest}" if separator and scheme in ("postgres", "postgresql") else url


_engines: dict[str, AsyncEngine] = {}


def get_engine(database: str) -> AsyncEngine:
    if database not in _engines:
        _engines[database] = create_async_engine(build_async_url(os.environ[URL_KEYS[database]]), pool_pre_ping=True)
    return _engines[database]


@cache
def get_sessionmaker(database: str) -> async_sessionmaker[AsyncSession]:
    return async_sessionmaker(get_engine(database), expire_on_commit=False)


async def dispose_engines() -> None:
    """Closes the pooled connections of every engine created so far; only an awaited dispose can."""
    get_sessionmaker.cache_clear()
    while _engines:
        await _engines.popitem()[1].dispose()
${dependencies.join('\n')}
`;
}
