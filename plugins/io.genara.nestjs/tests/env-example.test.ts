import { describe, expect, it } from 'bun:test';
import { envExample } from '../src/env-example';

describe('.env-example: was dieses Plugin schreibt', () => {
  it('ein Kopfblock, ein Kommentar pro beschriebener Variable, kein Absturz ohne Beschreibung', () => {
    expect(
      envExample([
        { name: 'databaseUrl', description: 'Postgres connection string' },
        { name: 'apiKey' },
      ]),
    ).toBe(
      [
        'PORT=',
        '',
        '# Postgres connection string',
        'DATABASE_URL=',
        '',
        'API_KEY=',
        '',
      ].join('\n'),
    );
  });

  it('ohne Variablen bleiben die festen Schluessel stehen', () => {
    expect(envExample([])).toBe('PORT=\n\nDATABASE_URL=\n');
  });

  it('eine Spec-Variable auf einem festen Schluessel steht einmal da, mit ihrer Beschreibung', () => {
    // `databaseUrl` maps to the fixed key `DATABASE_URL`. Without deduplication the key would
    // appear twice in the file, and dotenv takes the last one.
    const rendered = envExample([{ name: 'databaseUrl', description: 'Postgres connection string' }]);
    expect(rendered.split('DATABASE_URL=').length - 1).toBe(1);
    expect(rendered).toBe('PORT=\n\n# Postgres connection string\nDATABASE_URL=\n');
  });

  it('a description over several lines stays a comment on every line', () => {
    const rendered = envExample([{ name: 'apiKey', kind: 'secret', description: 'Where the key lives.\nRotate monthly.' }]);
    expect(rendered).toContain(
      '# Where the key lives.\n# Rotate monthly.\n# Secret: supplied by the deployment, not set in Genara.\nAPI_KEY=\n',
    );
  });

  it('eine Plaintext-Variable bringt ihren Wert mit, ein Wert mit Leerzeichen oder # steht in Anfuehrungszeichen', () => {
    expect(
      envExample([
        { name: 'logLevel', kind: 'plaintext', value: 'info' },
        { name: 'greeting', kind: 'plaintext', value: 'hello world' },
        { name: 'comment', kind: 'plaintext', value: 'a#b' },
      ]),
    ).toBe(['PORT=', '', 'DATABASE_URL=', '', 'COMMENT="a#b"', '', 'GREETING="hello world"', '', 'LOG_LEVEL=info', ''].join('\n'));
  });

  it('ein Secret steht ohne Wert da, auch wenn einer mitkommt, und sagt, woher er kommt', () => {
    const rendered = envExample([{ name: 'apiKey', description: 'Upstream key', kind: 'secret', value: 'sk_live_x' }]);
    expect(rendered).toContain('# Upstream key\n# Secret: supplied by the deployment, not set in Genara.\nAPI_KEY=\n');
    expect(rendered).not.toContain('sk_live_x');
  });

  it('eine Datei steht ohne Wert da und sagt, dass die Variable ihren Pfad traegt', () => {
    const rendered = envExample([{ name: 'appKeyPath', kind: 'file', value: 'pem' }]);
    expect(rendered).toContain('# File: the deployment mounts it and sets this variable to its path.\nAPP_KEY_PATH=\n');
    expect(rendered).not.toContain('pem');
  });

  it('ein Secret ohne Beschreibung traegt nur den Hinweis', () => {
    expect(envExample([{ name: 'apiKey', kind: 'secret' }])).toContain(
      '# Secret: supplied by the deployment, not set in Genara.\nAPI_KEY=\n',
    );
  });

  it('die Schluessel folgen der Konstantenschreibweise der Variablennamen', () => {
    // HELPERS.constant turns databaseUrl into DATABASE_URL; the port must not rename env variables.
    const text = envExample([{ name: 'databaseUrl' }, { name: 'apiKey' }]);
    for (const key of ['DATABASE_URL', 'API_KEY']) expect(text).toContain(`${key}=`);
  });
});
