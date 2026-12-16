import { describe, expect, it } from 'bun:test';
import {
  createPythonWriter,
  createTypeScriptWriter,
  createWriter,
  formatTypeScriptImports,
  TYPESCRIPT_LINE_LENGTH,
  wrapTypeScript,
  type ImportEntry,
  type WriterLanguage,
} from '../src/writer/index.js';
import { TYPESCRIPT } from '../src/declaration/index.js';

// A language that prints entries verbatim, so the core is tested without any formatting rules.
const RAW: WriterLanguage = {
  indent: '    ',
  formatImports: (entries) => entries.map((entry) => `${entry.form} ${entry.module}:${entry.name}=${entry.local}`).join('\n'),
  wrap: (indent, head, items, tail) => `${indent}${head}${items.join('|')}${tail}`,
  pickModuleReference: (module) => `ref:${module}`,
  uniqueName: TYPESCRIPT.uniqueName,
};

describe('CodeWriter core', () => {
  it('returns the name and records the import in the same call', () => {
    const file = createWriter(RAW);
    expect(file.use('fastapi', 'Depends')).toBe('Depends');
    expect(file.formatImports()).toBe('named fastapi:Depends=Depends');
  });

  it('returns the same name for a repeated use and records it once', () => {
    const file = createWriter(RAW);
    file.use('fastapi', 'Query');
    expect(file.use('fastapi', 'Query')).toBe('Query');
    expect(file.formatImports().split('\n')).toHaveLength(1);
  });

  it('numbers a clash by the language rule and never hands out a declared or numbered name twice', () => {
    const file = createWriter({ ...RAW, uniqueName: (name, taken) => (taken.has(name) ? `${name}_x` : (taken.add(name), name)) });
    file.declare('A');
    expect(file.use('m', 'A')).toBe('A_x');
  });

  it('numbers a name that another module already took', () => {
    const file = createWriter(RAW);
    expect(file.use('fastapi', 'Query')).toBe('Query');
    expect(file.use('app.schemas', 'Query')).toBe('Query2');
    expect(file.use('other', 'Query')).toBe('Query3');
    expect(file.formatImports()).toContain('named app.schemas:Query=Query2');
  });

  it('keeps declared names free and refuses to declare an imported one', () => {
    const file = createWriter(RAW).declare('Invoice');
    expect(file.use('app.schemas', 'Invoice')).toBe('Invoice2');
    file.declare('Invoice');
    expect(() => file.declare('Invoice2')).toThrow('"Invoice2" is already imported in this file.');
  });

  it('honours a wanted alias and treats an alias equal to the name as no alias', () => {
    const file = createWriter(RAW);
    expect(file.use('m', 'A', { as: 'B' })).toBe('B');
    expect(file.use('m', 'A', { as: 'B' })).toBe('B');
    expect(file.use('m', 'A', { as: 'A' })).toBe('A');
    expect(file.use('m', 'A')).toBe('A');
    expect(file.formatImports()).toBe('named m:A=B\nnamed m:A=A');
  });

  it('lets the language name a module import', () => {
    const file = createWriter(RAW);
    expect(file.use('uuid')).toBe('ref:uuid');
    expect(file.formatImports()).toBe('module uuid:=ref:uuid');
  });

  it('binds no name for a module import the language leaves unnamed', () => {
    const file = createWriter({ ...RAW, pickModuleReference: () => '' });
    expect(file.use('reflect-metadata')).toBe('');
    expect(file.use('zone.js')).toBe('');
    expect(file.use('m', 'X')).toBe('X');
    expect(file.formatImports().split('\n')).toHaveLength(3);
  });

  it('upgrades a type-only import once the same name is used as a value', () => {
    const file = createWriter(RAW);
    expect(file.use('m', 'T', { form: 'type' })).toBe('T');
    expect(file.formatImports()).toBe('type m:T=T');
    expect(file.use('m', 'T')).toBe('T');
    expect(file.use('m', 'T', { form: 'type' })).toBe('T');
    expect(file.formatImports()).toBe('named m:T=T');
  });

  it('indents lines, nested blocks and every line of a multi-line text', () => {
    const file = createWriter(RAW);
    file.line('class A:');
    file.indent(() => {
      file.line('x = 1\n\ny = 2');
      file.indent(() => file.line('deep'));
    });
    file.line().line('end');
    expect(file.toString()).toBe('class A:\n    x = 1\n\n    y = 2\n        deep\n\nend\n');
  });

  it('restores the indentation when the block throws', () => {
    const file = createWriter(RAW);
    expect(() =>
      file.indent(() => {
        throw new Error('boom');
      }),
    ).toThrow('boom');
    file.line('flat');
    expect(file.toString()).toBe('flat\n');
  });

  it('hands wrapping to the language at the current indentation', () => {
    const file = createWriter(RAW);
    file.indent(() => file.wrap('f(', ['a', 'b'], ')'));
    expect(file.toString()).toBe('    f(a|b)\n');
  });

  it('lists the imports of one module as copies', () => {
    const file = createWriter(RAW);
    file.use('fastapi', 'Query');
    file.use('typing', 'Annotated');
    const listed = file.listImports('fastapi');
    expect(listed).toEqual([{ module: 'fastapi', name: 'Query', local: 'Query', form: 'named' }]);
    listed[0]!.local = 'changed';
    expect(file.use('fastapi', 'Query')).toBe('Query');
    expect(file.listImports('missing')).toEqual([]);
  });

  it('puts the imports above the body with one blank line between', () => {
    const file = createWriter(RAW);
    expect(file.toString()).toBe('');
    file.use('m', 'A');
    expect(file.toString()).toBe('named m:A=A\n');
    file.line('body');
    expect(file.toString()).toBe('named m:A=A\n\nbody\n');
  });
});

describe('TypeScript writer', () => {
  it('writes the sketch: decorator imported where it is used, imports on top', () => {
    const file = createTypeScriptWriter();
    const Controller = file.use('@nestjs/common', 'Controller');
    const Get = file.use('@nestjs/common', 'Get');
    const Service = file.use('./invoice.service', 'InvoiceService');
    file.line(`@${Controller}()`);
    file.line('export class InvoiceController {');
    file.indent(() => {
      file.line(`constructor(private readonly invoice: ${Service}) {}`);
      file.line();
      file.line(`@${Get}('invoices/:id')`);
      file.line('findInvoice() {');
      file.indent(() => file.line('// Your code comes here'));
      file.line('}');
    });
    file.line('}');

    expect(file.toString()).toBe(`import { Controller, Get } from '@nestjs/common';

import { InvoiceService } from './invoice.service';

@Controller()
export class InvoiceController {
  constructor(private readonly invoice: InvoiceService) {}

  @Get('invoices/:id')
  findInvoice() {
    // Your code comes here
  }
}
`);
  });

  it('breaks a named import over lines once it exceeds the line length', () => {
    const file = createTypeScriptWriter();
    for (const name of ['Query', 'Body', 'Controller', 'Get', 'Headers', 'Param', 'Post', 'Put']) file.use('@nestjs/common', name);
    expect(file.formatImports()).toBe(`import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';`);
  });

  it('honours a custom line length', () => {
    const file = createTypeScriptWriter({ lineLength: 20 });
    file.use('@nestjs/common', 'Get');
    expect(file.formatImports()).toBe(`import {\n  Get,\n} from '@nestjs/common';`);
    file.wrap('f(', ['alpha', 'beta', 'gamma'], ');');
    expect(file.toString()).toEndWith('f(\n  alpha,\n  beta,\n  gamma,\n);\n');
  });

  it('orders side effects, packages, then relative paths, each kind of import per module', () => {
    const file = createTypeScriptWriter();
    file.use('./pipes/schema-validation.pipe', 'SchemaValidationPipe');
    file.use('@nestjs/swagger', 'ApiResponse');
    file.use('@nestjs/swagger', 'ApiOperation');
    file.use('express', 'Request', { form: 'type' });
    file.use('express', 'express', { form: 'default' });
    file.use('node:path', 'path', { form: 'namespace' });
    file.use('reflect-metadata');
    file.use('./dto/invoice.dto', 'Invoice', { as: 'InvoiceDto' });

    expect(file.formatImports()).toBe(`import 'reflect-metadata';
import { ApiOperation, ApiResponse } from '@nestjs/swagger';
import express from 'express';
import type { Request } from 'express';
import * as path from 'node:path';

import { Invoice as InvoiceDto } from './dto/invoice.dto';
import { SchemaValidationPipe } from './pipes/schema-validation.pipe';`);
  });

  it('escapes quotes and backslashes in a module path', () => {
    expect(formatTypeScriptImports([{ module: "it's\\x", name: 'A', local: 'A', form: 'named' }])).toBe(
      "import { A } from 'it\\'s\\\\x';",
    );
  });

  it('formats nothing for no imports and keeps an empty item list on one line', () => {
    const none: ImportEntry[] = [];
    expect(formatTypeScriptImports(none)).toBe('');
    expect(wrapTypeScript(TYPESCRIPT_LINE_LENGTH, '  ', 'f(', [], ')')).toBe('  f()');
    expect(wrapTypeScript(5, '', 'call(', [], ');')).toBe('call();');
  });
});

describe('Python writer', () => {
  it('sorts imports as ruff does and qualifies names through a module import', () => {
    const file = createPythonWriter().declare('Invoice');
    const Annotated = file.use('typing', 'Annotated');
    const APIRouter = file.use('fastapi', 'APIRouter');
    const Query = file.use('fastapi', 'Query');
    const Filter = file.use('app.schemas', 'InvoiceFilter');
    const uuid = file.use('uuid');
    const Invoice = file.use('app.schemas', 'Invoice');
    file.line(`router = ${APIRouter}()`);
    file.line();
    file.line();
    file.wrap('async def list_invoices(', [`query: ${Annotated}[${Filter}, ${Query}()]`, `owner: ${uuid}.UUID`], `) -> ${Invoice}:`);
    file.indent(() => file.line('raise NotImplementedError'));

    expect(file.toString()).toBe(`import uuid
from typing import Annotated

from fastapi import APIRouter, Query

from app.schemas import Invoice as Invoice_2
from app.schemas import InvoiceFilter

router = APIRouter()


async def list_invoices(query: Annotated[InvoiceFilter, Query()], owner: uuid.UUID) -> Invoice_2:
    raise NotImplementedError
`);
  });

  it('wraps a long call the way ruff format does', () => {
    const file = createPythonWriter();
    const args = Array.from({ length: 12 }, (_, index) => `argument_number_${index}=None`);
    file.indent(() => file.wrap('result = call(', args, ')'));
    expect(file.toString()).toStartWith('    result = call(\n        argument_number_0=None,\n');
  });

  it('aliases a clashing module import by PEP 8 numbering, but not a dotted one', () => {
    const file = createPythonWriter().declare('uuid', 'collections.abc');
    expect(file.use('uuid')).toBe('uuid_2');
    expect(file.formatImports()).toBe('import uuid as uuid_2');
    file.use('collections.abc');
    expect(() => file.toString()).toThrow('"import collections.abc" cannot be aliased to "collections.abc_2".');
  });
});
