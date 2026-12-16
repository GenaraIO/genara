import { describe, expect, it } from 'bun:test';
import {
  formatPythonDocstring,
  formatPythonImports,
  formatPythonString,
  mergePythonRequirements,
  PYTHON_LINE_LENGTH,
  wrapPythonCall,
} from '../src/declaration/index.js';

// Every expected import block below is what `ruff check --select I --fix` 0.15.0 wrote for the same
// input; tests/python-ruff.test.ts runs the real tool where it is installed.
describe('formatPythonImports', () => {
  it('sorts sections, straight imports first, and merges a module into one line', () => {
    const lines = ['from pydantic import Field', 'from app.schemas import Invoice', 'import uuid', 'from typing import Any', 'from pydantic import BaseModel', 'from __future__ import annotations', 'from typing import Annotated'];
    expect(formatPythonImports(lines)).toBe(
      'from __future__ import annotations\n\nimport uuid\nfrom typing import Annotated, Any\n\nfrom pydantic import BaseModel, Field\n\nfrom app.schemas import Invoice',
    );
  });

  it('orders names as constants, classes, then the rest, numbers naturally, `_` after digits', () => {
    expect(formatPythonImports(['from m import Item10, Item2, Item1, item_3, ITEM, _private, _PRIVATE, Zeta, alpha, a1, a_b, ab, A1, A_B, AB'])).toBe(
      'from m import _PRIVATE, A1, A_B, AB, ITEM, Item1, Item2, Item10, Zeta, _private, a1, a_b, ab, alpha, item_3',
    );
    expect(formatPythonImports(['from fastapi import status, HTTPException, Header, APIRouter, TOKEN'])).toBe('from fastapi import TOKEN, APIRouter, Header, HTTPException, status');
  });

  it('orders modules ignoring case first, then by case, digits before `_`', () => {
    const lines = ['import app.models_v2', 'import app.models2', 'import app.models', 'import app.Models', 'from app.models_v2 import x', 'from app.Models import y', 'from app.models import z', 'from app.models2 import w'];
    expect(formatPythonImports(lines)).toBe(
      [
        'import app.Models',
        'import app.models',
        'import app.models2',
        'import app.models_v2',
        'from app.Models import y',
        'from app.models import z',
        'from app.models2 import w',
        'from app.models_v2 import x',
      ].join('\n'),
    );
  });

  it('compares digit runs by value, a leading zero left-aligned', () => {
    expect(formatPythonImports(['import a10', 'import a9', 'import a09', 'import a010', 'import A9', 'import a_9', 'from b import x01, x1, x001, x10, x2'])).toBe(
      'import a010\nimport a09\nimport A9\nimport a9\nimport a10\nimport a_9\nfrom b import x001, x01, x1, x2, x10',
    );
  });

  it('reads aliased and comma-separated straight imports, parenthesised names and relative imports', () => {
    const lines = ['import numpy as np', 'import os, sys', 'from x import (a, b)', 'from . import sibling', 'from .models import Item', 'from ..core import Base', 'from .. import pkg', 'import os', 'import os.path', 'import numpy'];
    expect(formatPythonImports(lines)).toBe(
      [
        'import os',
        'import os.path',
        'import sys',
        '',
        'import numpy',
        'import numpy as np',
        'from x import a, b',
        '',
        'from .. import pkg',
        'from ..core import Base',
        'from . import sibling',
        'from .models import Item',
      ].join('\n'),
    );
  });

  it('puts the furthest relative level first and `from .` before `from .module`', () => {
    const lines = ['from .a import x', 'from .A import y', 'from ...deep import z', 'from . import B, a', 'from .a2 import w', 'from .a_b import v'];
    expect(formatPythonImports(lines)).toBe(
      'from ...deep import z\nfrom . import B, a\nfrom .A import y\nfrom .a import x\nfrom .a2 import w\nfrom .a_b import v',
    );
  });

  it('reads a parenthesised import over several lines, with a trailing comma', () => {
    expect(formatPythonImports(['from module import (\n    Name10,\n    Name2,\n)', 'from module import (', '    Name1', ')'])).toBe('from module import Name1, Name2, Name10');
  });

  it('gives each `as` import its own line, ordered by the imported name', () => {
    const lines = [
      'from fastapi import status as status_2, APIRouter, Depends as Depends_2, HTTPException, HTTP_X as HTTP_Y, status',
      'from app.schemas import Zed as Zed2, Invoice as Invoice2, Customer, Alpha as Alpha2, InvoiceFilter',
      'from typing import Annotated as Ann',
    ];
    expect(formatPythonImports(lines)).toBe(
      [
        'from typing import Annotated as Ann',
        '',
        'from fastapi import HTTP_X as HTTP_Y',
        'from fastapi import APIRouter, HTTPException, status',
        'from fastapi import Depends as Depends_2',
        'from fastapi import status as status_2',
        '',
        'from app.schemas import Alpha as Alpha2',
        'from app.schemas import Customer, InvoiceFilter',
        'from app.schemas import Invoice as Invoice2',
        'from app.schemas import Zed as Zed2',
      ].join('\n'),
    );
  });

  it('keeps a plain and every aliased import of the same name apart, and each once', () => {
    const lines = ['from x import a as b', 'from x import a', 'from x import a as c', 'from x import B as a', 'import x as y', 'import x', 'import x as a', 'from x import a as b', 'from x import a'];
    expect(formatPythonImports(lines)).toBe(
      'import x\nimport x as a\nimport x as y\nfrom x import B as a\nfrom x import a\nfrom x import a as b\nfrom x import a as c',
    );
    expect(formatPythonImports(['from m import A as Z, B', 'from m import a as y', 'from m import _x', 'from n import CONST as c', 'from n import Cls'])).toBe(
      'from m import A as Z\nfrom m import B, _x\nfrom m import a as y\nfrom n import CONST as c\nfrom n import Cls',
    );
  });

  it('sorts Unicode names by code point after case folding', () => {
    expect(formatPythonImports(['from m import éclair, Éclair, zed, Ärger, über'])).toBe('from m import Ärger, Éclair, zed, éclair, über');
  });

  it('knows the standard library beyond what the generator imports', () => {
    expect(formatPythonImports(['import typing_extensions', 'import secrets', 'import logging', 'import sqlalchemy as sa'])).toBe(
      'import logging\nimport secrets\n\nimport sqlalchemy as sa\nimport typing_extensions',
    );
  });

  it('wraps a from-import longer than the line into one name per line, in natural order', () => {
    const names = Array.from({ length: 30 }, (_, index) => `Name${index}`);
    const wrapped = formatPythonImports([`from module import ${names.join(', ')}`]);
    expect(wrapped.startsWith('from module import (\n    Name0,\n    Name1,\n    Name2,\n')).toBe(true);
    expect(wrapped.endsWith('    Name28,\n    Name29,\n)')).toBe(true);
    expect(formatPythonImports([`from . import ${names.join(', ')}`])).toStartWith('from . import (\n    Name0,\n');
  });

  it('skips blank lines and formats nothing for no imports', () => {
    expect(formatPythonImports(['', '  ', 'import os', ''])).toBe('import os');
    expect(formatPythonImports([])).toBe('');
  });

  it('refuses comments, continuations and forms it cannot read instead of dropping them', () => {
    expect(() => formatPythonImports(['# note', 'import os'])).toThrow('Cannot sort the import line "# note"');
    expect(() => formatPythonImports(['import os  # noqa'])).toThrow('comments');
    expect(() => formatPythonImports(['import os; import sys'])).toThrow('Cannot sort');
    expect(() => formatPythonImports(['from x import \\'])).toThrow('Cannot sort');
    expect(() => formatPythonImports(['from x import *'])).toThrow('Cannot read the import "from x import *".');
    expect(() => formatPythonImports(['from x import a.b'])).toThrow('Cannot read');
    expect(() => formatPythonImports(['from x import a,'])).toThrow('Cannot read');
    expect(() => formatPythonImports(['from x import ()'])).toThrow('Cannot read');
    expect(() => formatPythonImports(['import (os)'])).toThrow('Cannot read');
    expect(() => formatPythonImports(['print(1)'])).toThrow('Cannot read the import "print(1)".');
    expect(() => formatPythonImports(['from  import x'])).toThrow('Cannot read');
    expect(() => formatPythonImports(['from x import (', '    a,'])).toThrow('Unclosed import "from x import ( a,".');
  });
});

describe('formatPythonString', () => {
  it('writes double quotes unless the text holds more double than single quotes', () => {
    expect(formatPythonString('plain')).toBe('"plain"');
    expect(formatPythonString(`it's`)).toBe(`"it's"`);
    expect(formatPythonString('say "hi"')).toBe(`'say "hi"'`);
    expect(formatPythonString(`a "b" 'c'`)).toBe(`"a \\"b\\" 'c'"`);
    expect(formatPythonString(`"a" "b" 'c'`)).toBe(`'"a" "b" \\'c\\''`);
  });

  it('escapes backslashes and control characters in lower-case hex', () => {
    expect(formatPythonString('a\\b\n\t\r\0\x1b\x7f\x85')).toBe('"a\\\\b\\n\\t\\r\\x00\\x1b\\x7f\\x85"');
    expect(formatPythonString('lone \ud800, pair 😀')).toBe('"lone \\ud800, pair 😀"');
    expect(formatPythonString('\udc00')).toBe('"\\udc00"');
  });
});

describe('formatPythonDocstring', () => {
  it('keeps one line on the opening quotes and escapes every quote and backslash', () => {
    expect(formatPythonDocstring('One invoice.', '    ')).toBe('    """One invoice."""');
    expect(formatPythonDocstring('ends with quote"', '    ')).toBe('    """ends with quote\\""""');
    expect(formatPythonDocstring('"""', '')).toBe('"""\\"\\"\\""""');
    expect(formatPythonDocstring('back\\', '')).toBe('"""back\\\\"""');
  });

  it('writes control characters as escapes, keeps tabs and turns a lone surrogate into U+FFFD', () => {
    expect(formatPythonDocstring('nul\0 esc\x1b tab\there', '')).toBe('"""nul\\x00 esc\\x1b tab\there"""');
    expect(formatPythonDocstring('lone \ud800', '')).toBe('"""lone �"""');
  });

  it('indents continuation lines at the docstring, keeps their relative depth and closes on its own line', () => {
    expect(formatPythonDocstring('line1\n  indented\n    deeper\n', '    ')).toBe('    """line1\n    indented\n      deeper\n    """');
    expect(formatPythonDocstring('a\r\n\r\nb\rc', '')).toBe('"""a\n\nb\nc\n"""');
  });

  it('expands leading tabs to eight columns and other leading whitespace to one space', () => {
    expect(formatPythonDocstring('x\n\t\ty\n        z', '    ')).toBe('    """x\n            y\n    z\n    """');
    expect(formatPythonDocstring('x\n nbsp\n　ideo', '')).toBe('"""x\nnbsp\nideo\n"""');
  });

  it('trims blank lines around the text and trailing whitespace on every line', () => {
    expect(formatPythonDocstring('\n\n  first  \n\n  second\n\n', '')).toBe('"""first\n\nsecond\n"""');
    expect(formatPythonDocstring('   ', '    ')).toBe('    """ """');
    expect(formatPythonDocstring('', '')).toBe('""" """');
  });
});

describe('mergePythonRequirements', () => {
  it('writes the additions into an empty file and sorts a plain file', () => {
    expect(mergePythonRequirements(null, ['fastapi[standard]>=0.115,<1'])).toBe('fastapi[standard]>=0.115,<1\n');
    expect(mergePythonRequirements('pydantic>=2\n\n', ['fastapi>=1', 'pydantic-settings>=2.6,<3'])).toBe('fastapi>=1\npydantic-settings>=2.6,<3\npydantic>=2\n');
    expect(mergePythonRequirements('', [])).toBe('');
  });

  it('replaces the line of the same distribution in place, by its PEP 503 name', () => {
    expect(mergePythonRequirements('FastAPI==0.1\npydantic_settings==1\n', ['fastapi>=1', 'pydantic.settings>=2'])).toBe('fastapi>=1\npydantic.settings>=2\n');
    expect(mergePythonRequirements('a\n', ['b>=1', 'b>=2'])).toBe('a\nb>=2\n');
  });

  it('keeps comments, options and blank lines where they are and sorts each run between them', () => {
    const existing = '--index-url https://example.invalid/simple\n# web\nzeta\nalpha\n\n# db\nSQLAlchemy==2\n-r base.txt\ngit+https://example.invalid/x.git\n';
    expect(mergePythonRequirements(existing, ['sqlalchemy>=2.1', 'fastapi', 'beta ; python_version >= "3.13"'])).toBe(
      '--index-url https://example.invalid/simple\n# web\nalpha\nzeta\n\n# db\nsqlalchemy>=2.1\n-r base.txt\ngit+https://example.invalid/x.git\nbeta ; python_version >= "3.13"\nfastapi\n',
    );
  });

  it('refuses an addition that is no requirement line', () => {
    expect(() => mergePythonRequirements(null, ['-r other.txt'])).toThrow('"-r other.txt" is no requirement line.');
  });
});

describe('wrapPythonCall', () => {
  it('keeps a call on one line when it fits', () => {
    expect(wrapPythonCall('    ', 'call(', ['a', 'b'], ')')).toBe('    call(a, b)');
  });

  it('moves the arguments onto one indented line, then one per line', () => {
    // Too long for one line with the call, short enough for one indented argument line.
    const long = 'x'.repeat(PYTHON_LINE_LENGTH - 8);
    expect(wrapPythonCall('', 'call(', [long, 'b'], ')')).toBe(`call(\n    ${long}, b\n)`);
    expect(wrapPythonCall('', 'call(', [long, long], ')')).toBe(`call(\n    ${long},\n    ${long},\n)`);
  });
});
