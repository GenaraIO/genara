import { describe, expect, it } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { formatPythonDocstring, formatPythonImports, formatPythonString, PYTHON_LINE_LENGTH } from '../src/declaration/index.js';

// The real ruff, pinned like io.genara.ruff; the SDK pipeline image has neither ruff nor uv, so it skips there.
const RUFF_VERSION = '0.15.0';
const pickRuff = (): string[] | undefined => {
  if (Bun.which('uv') !== null) return ['uv', 'tool', 'run', `ruff@${RUFF_VERSION}`];
  const ruff = Bun.which('ruff');
  if (ruff === null) return undefined;
  return Bun.spawnSync([ruff, '--version']).stdout.toString().trim() === `ruff ${RUFF_VERSION}` ? [ruff] : undefined;
};
const ruff = pickRuff();

const CONFIG = `line-length = ${PYTHON_LINE_LENGTH}\ntarget-version = "py313"\n\n[lint]\nselect = ["E4", "E7", "E9", "F", "I", "UP", "B"]\n\n[lint.isort]\nknown-first-party = ["app"]\n\n[format]\nquote-style = "double"\n`;

/** Runs `ruff check --no-fix` (only the `select`ed rules) and `ruff format --check` on `source`; answers the output when either fails. */
function runRuff(source: string, select = 'ALL'): string {
  const root = mkdtempSync(join(tmpdir(), 'sdk-ruff-'));
  writeFileSync(join(root, 'ruff.toml'), CONFIG);
  writeFileSync(join(root, 'generated.py'), source);
  const check = Bun.spawnSync([...ruff!, 'check', '--no-fix', '--no-cache', ...(select === 'ALL' ? [] : ['--select', select]), 'generated.py'], { cwd: root });
  const format = Bun.spawnSync([...ruff!, 'format', '--check', '--diff', '--no-cache', 'generated.py'], { cwd: root });
  if (check.exitCode === 0 && format.exitCode === 0) return 'clean';
  return `${check.stdout.toString()}${format.stdout.toString()}${format.stderr.toString()}`;
}

const TEXTS = [
  'ends with quote"', 'say "hi"', '"', '"""', 'back\\', 'nul\0 and \x1b esc', 'line1\n  indented\n    deeper\n',
  '\n\n  first after blanks\n\n  second\n\n', '\tleading tab\n\tcont tab\n\t  more', 'a\r\nb\rc', 'trailing   \n   ', '   ',
  'x\n nbsp lead\n　ideo', 'lone \ud800 surrogate', `it's`, `mix 'a' "b"`, `"a" "b" 'c'`, 'del\x7f c1\x85', 'x\n\t\ty\n        z',
];

describe.skipIf(ruff === undefined)(`ruff ${RUFF_VERSION} on generated Python`, () => {
  it('keeps every docstring and string literal as written', () => {
    const source = TEXTS.map((text, index) => `def f${index}():\n${formatPythonDocstring(text, '    ')}\n\n\ns${index} = ${formatPythonString(text)}\n`).join('\n\n');
    expect(runRuff(source)).toBe('clean');
  });

  it('accepts the import order formatPythonImports writes', () => {
    const imports = formatPythonImports([
      'from m import Item10, Item2, Item1, item_3, ITEM, _private, _PRIVATE, Zeta, alpha, a1, a_b, ab, A1, A_B, AB',
      'import app.models_v2', 'import app.models2', 'import app.models', 'import app.Models', 'from app.models_v2 import x', 'from app.Models import y',
      'import numpy as np', 'import os, sys', 'from x import (a, b)', 'from . import sibling', 'from .models import Item', 'from ..core import Base',
      'from fastapi import status as status_2, APIRouter, Depends as Depends_2, HTTPException', 'from __future__ import annotations',
      `from module import ${Array.from({ length: 30 }, (_, index) => `Name${index}`).join(', ')}`, 'import a10', 'import a9', 'import a09', 'import A9',
      'from m import éclair, Éclair, zed, Ärger, über',
    ]);
    expect(runRuff(`${imports}\n`, 'I')).toBe('clean');
  });
});
