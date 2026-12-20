export const PGVECTOR = 'genara/pgvector';

export type VectorSettings = { dimension: number; vectorType: 'vector' | 'halfvec'; metric: 'cosine' | 'l2' | 'ip' | 'l1' };

const METRICS = ['cosine', 'l2', 'ip', 'l1'] as const;

/** The three options the client needs; settingsOf already validated them. */
export function readVectorSettings(options: Record<string, unknown>): VectorSettings {
  const { dimension, vectorType, metric } = options;
  if (typeof dimension !== 'number') throw new Error('genara/pgvector left no numeric dimension');
  if (vectorType !== 'vector' && vectorType !== 'halfvec') throw new Error(`genara/pgvector left an unknown vectorType ${JSON.stringify(vectorType)}`);
  const known = METRICS.find((candidate) => candidate === metric);
  if (known === undefined) throw new Error(`genara/pgvector left an unknown metric ${JSON.stringify(metric)}`);
  return { dimension, vectorType, metric: known };
}

export const PG_VERSION = '^8.23.1';
export const ENV_MARKER = '# pgvector (io.genara.pgvector)';

// "search-index" becomes "SEARCH_INDEX": a tool name is lowercase letters, digits and dashes, and the regex turns every dash into an underscore.
export const envPrefix = (tool: string): string => tool.toUpperCase().replace(/-/g, '_');

// pgvector's distance operators; the inner product one returns the NEGATIVE inner product, so a smaller distance is still a better match.
export const OPERATORS = { cosine: '<=>', l2: '<->', ip: '<#>', l1: '<+>' } as const;

export const envBlock = (tool: string): string => `
${ENV_MARKER} ${tool}
${envPrefix(tool)}_URL=postgresql://postgres@${tool}:5432/postgres
${envPrefix(tool)}_PASSWORD=
`;

export const clientService = (className: string, tool: string, settings: VectorSettings): string => `import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { Pool } from 'pg';

const DIMENSION = ${settings.dimension};

export type VectorMatch = { id: string; distance: number; payload: Record<string, unknown> };

@Injectable()
export class ${className} implements OnModuleDestroy {
  // pg drops a password passed beside connectionString (the parsed URL wins even without one), so it goes into the URL.
  private readonly pool = new Pool({ connectionString: ${className}.buildConnectionString() });

  private static buildConnectionString(): string {
    const url = new URL(process.env.${envPrefix(tool)}_URL ?? 'postgresql://postgres@${tool}:5432/postgres');
    if (process.env.${envPrefix(tool)}_PASSWORD) url.password = process.env.${envPrefix(tool)}_PASSWORD;
    return url.toString();
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  // The vector as a literal: only finite numbers reach the query text, so nothing else can.
  private toLiteral(embedding: number[]): string {
    if (embedding.length !== DIMENSION) throw new Error(\`embedding has \${embedding.length} dimensions, the tool holds \${DIMENSION}\`);
    if (!embedding.every((value) => Number.isFinite(value))) throw new Error('embedding holds a value that is not a finite number');
    return \`[\${embedding.join(',')}]\`;
  }

  async upsert(id: string, embedding: number[], payload: Record<string, unknown> = {}): Promise<void> {
    await this.pool.query(
      'INSERT INTO items (id, embedding, payload) VALUES ($1, $2::${settings.vectorType}, $3::jsonb) ON CONFLICT (id) DO UPDATE SET embedding = EXCLUDED.embedding, payload = EXCLUDED.payload',
      [id, this.toLiteral(embedding), JSON.stringify(payload)],
    );
  }

  /** The nearest items first; distance is the ${settings.metric} distance (${OPERATORS[settings.metric]}). */
  async search(embedding: number[], limit = 10, filter?: Record<string, unknown>): Promise<VectorMatch[]> {
    const values: unknown[] = [this.toLiteral(embedding), limit];
    if (filter) values.push(JSON.stringify(filter));
    const result = await this.pool.query(
      \`SELECT id, embedding ${OPERATORS[settings.metric]} $1::${settings.vectorType} AS distance, payload FROM items \${filter ? 'WHERE payload @> $3::jsonb ' : ''}ORDER BY distance LIMIT $2\`,
      values,
    );
    return result.rows as VectorMatch[];
  }

  async remove(id: string): Promise<void> {
    await this.pool.query('DELETE FROM items WHERE id = $1', [id]);
  }
}
`;
