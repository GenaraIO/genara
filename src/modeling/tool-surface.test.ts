import { describe, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'genara-oss-tool-surface-'));
process.env.GENARA_DATA_DIR = dir;
process.env.GENARA_DB_DATABASE_URL = `file:${join(dir, 'genara-db.db')}`;
process.env.GENARA_PROJECTS_DIR = join(dir, 'projects');

const { handleMcpRequest } = await import('../../lib/mcp/handler');
const { SERVER_INSTRUCTIONS } = await import('../../lib/mcp/server');

// Frozen surface: a refactor that loses a description or a schema field changes the snapshot.
describe('tool surface', () => {
  test('tools', async () => {
    const response = await handleMcpRequest(
      new Request('http://127.0.0.1:3000/api/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', host: '127.0.0.1:3000' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      }),
    );
    const text = await response.text();
    const data = text.startsWith('{') ? text : (text.split('\n').find((line) => line.startsWith('data:')) ?? 'data: {}').slice(5);
    const tools = (JSON.parse(data) as { result: { tools: { name: string }[] } }).result.tools;
    expect(tools.sort((left, right) => left.name.localeCompare(right.name))).toMatchSnapshot();
  });

  test('server instructions', () => {
    expect(SERVER_INSTRUCTIONS).toMatchSnapshot();
  });
});
