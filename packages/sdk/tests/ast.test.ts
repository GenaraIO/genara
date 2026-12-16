import { describe, expect, it } from 'bun:test';
import {
  elementsById,
  hashElement,
  membersById,
  readElements,
  syntaxErrors,
} from '../src/ast/elements';
import { mergeImports, readImports, withImports } from '../src/ast/imports';
import {
  applyBootstrap,
  applyDecorators,
  applyModuleImports,
  applySeams,
} from '../src/ast/seams';

const CONTROLLER = `import { Controller, Get } from '@nestjs/common';

@Controller('invoices')
export class InvoiceController {
  constructor(private readonly service: InvoiceService) {}

  @Get('/')
  findAll() {
    return this.service.findAll();
  }

  @Get('/:id')
  findOne() {
    return this.service.findOne();
  }
}
`;

describe('elements', () => {
  it('reads top-level declarations with their kind', () => {
    const elements = readElements(CONTROLLER);
    expect(elements.map((element) => element.id)).toEqual([
      'import:@nestjs/common',
      'class:InvoiceController',
    ]);
  });

  it('reads members one level down, with their decorators', () => {
    const [, controller] = readElements(CONTROLLER);
    expect(controller?.members.map((member) => member.id)).toEqual([
      'class:InvoiceController/constructor:constructor',
      'class:InvoiceController/method:findAll',
      'class:InvoiceController/method:findOne',
    ]);
    expect(controller?.members[1]?.decorators).toEqual(['Get']);
  });

  it('does not go deeper than members — statements in a body are the user\'s', () => {
    const [, controller] = readElements(CONTROLLER);
    expect(controller?.members.every((member) => !member.id.includes('return'))).toBe(true);
  });

  it('hashes line endings and trailing whitespace the same', () => {
    expect(hashElement('const a = 1;\n')).toBe(hashElement('const a = 1;\r\n'));
    expect(hashElement('const a = 1;')).toBe(hashElement('const a = 1;   '));
  });

  it('finds syntax errors so broken output never reaches disk', () => {
    expect(syntaxErrors('export class {').length).toBeGreaterThan(0);
    expect(syntaxErrors('export const a = 1;')).toEqual([]);
  });
});

describe('imports', () => {
  it('merges symbols of the same module into one statement', () => {
    const merged = mergeImports(
      ["import { Controller } from '@nestjs/common';"],
      ["import { UseGuards } from '@nestjs/common';"],
    );
    expect(merged).toEqual(["import { Controller, UseGuards } from '@nestjs/common';"]);
  });

  it('does not duplicate a symbol that is already imported', () => {
    const merged = mergeImports(
      ["import { Get } from '@nestjs/common';"],
      ["import { Get } from '@nestjs/common';"],
    );
    expect(merged).toEqual(["import { Get } from '@nestjs/common';"]);
  });

  it('keeps default and named imports apart', () => {
    const merged = mergeImports(
      ["import express from 'express';"],
      ["import { Router } from 'express';"],
    );
    expect(merged).toHaveLength(2);
  });

  it('puts packages before relative paths, stable across runs', () => {
    const merged = mergeImports(
      ["import { z } from 'zod';", "import { a } from './a';"],
      ["import { Module } from '@nestjs/common';"],
    );
    expect(merged[0]).toContain('@nestjs/common');
    expect(merged.at(-1)).toContain('./a');
    expect(mergeImports(merged, [])).toEqual(merged);
  });

  it('replaces the import block without touching the body', () => {
    const result = withImports(CONTROLLER, ["import { X } from 'y';"]);
    expect(result).toContain("import { X } from 'y';");
    expect(result).toContain('findAll()');
    expect(readImports(result)).toHaveLength(1);
  });

  it('puts the import block above a file that had none', () => {
    expect(withImports('\nexport const a = 1;\n', ["import { X } from 'y';"])).toBe("import { X } from 'y';\n\nexport const a = 1;\n");
  });
});

// A side-effect import carries no symbols at all (`import './polyfill';`). It has to survive
// a merge untouched -- dropping it removes the very effect it was there for.
describe('side-effect imports', () => {
  it('keeps a bare import through a merge', () => {
    const merged = mergeImports(["import './polyfill';"], ["import { A } from './a';"]);

    expect(merged).toContain("import './polyfill';");
    expect(merged).toContain("import { A } from './a';");
  });

  it('does not duplicate it on a second merge', () => {
    const once = mergeImports(["import './polyfill';"], ["import './polyfill';"]);

    expect(once.filter((line) => line.includes('polyfill'))).toHaveLength(1);
  });

  // A namespace import binds ONE local name, and there is nothing to fold into it.
  // Until 2026-09-11 the merge read it as a named import, lost the name, and wrote it back as a bare side-effect line.
  // Every `path.join(...)` below it then stopped compiling.
  // This hit EVERY file that touches a seam, because applyDecorators and applyModuleImports read and rewrite the whole import block.
  it('keeps the binding of a namespace import', () => {
    const merged = mergeImports(["import * as path from 'node:path';"], [
      "import { A } from './a';",
    ]);

    expect(merged).toEqual(["import * as path from 'node:path';", "import { A } from './a';"]);
  });

  it('is idempotent for a namespace import', () => {
    const once = mergeImports(["import * as path from 'node:path';"], []);
    const twice = mergeImports(once, ["import * as path from 'node:path';"]);

    expect(twice).toEqual(["import * as path from 'node:path';"]);
  });

  // Two namespace imports of the same module under DIFFERENT names are two statements.
  // Merging them would silently drop one binding.
  it('keeps two namespace imports of one module apart', () => {
    const merged = mergeImports(
      ["import * as path from 'node:path';"],
      ["import * as p from 'node:path';"],
    );

    expect(merged).toHaveLength(2);
    expect(merged).toContain("import * as path from 'node:path';");
    expect(merged).toContain("import * as p from 'node:path';");
  });

  // A namespace import and a named import of the same module also stay separate.
  it('keeps a namespace and a named import of one module apart', () => {
    const merged = mergeImports(
      ["import * as path from 'node:path';"],
      ["import { join } from 'node:path';"],
    );

    expect(merged).toEqual([
      "import * as path from 'node:path';",
      "import { join } from 'node:path';",
    ]);
  });

  it('keeps a type-only namespace import type-only', () => {
    expect(mergeImports(["import type * as ts from 'typescript';"], [])).toEqual([
      "import type * as ts from 'typescript';",
    ]);
  });
});

describe('seams', () => {
  it('adds a decorator only where the condition holds', () => {
    const result = applyDecorators(
      {
        path: 'c.ts',
        source: CONTROLLER,
        memberScopes: {
          'class:InvoiceController/method:findAll': { auth: false },
          'class:InvoiceController/method:findOne': { auth: true },
        },
      },
      [{ target: 'endpoint', when: { auth: true }, decorator: '@UseGuards(JwtAuthGuard)' }],
    );

    expect(result.applied).toEqual(['class:InvoiceController/method:findOne: UseGuards']);
    const guarded = result.source.slice(result.source.indexOf('findOne') - 120);
    expect(guarded).toContain('@UseGuards');
  });

  it('decorates several members in one pass without shifting the later inserts', () => {
    const result = applyDecorators({ path: 'c.ts', source: CONTROLLER }, [
      { target: 'endpoint', decorator: '@UseGuards(JwtAuthGuard)', imports: ["import { UseGuards } from '@nestjs/common';"] },
    ]);
    expect(result.applied).toHaveLength(2);
    expect(result.source).toContain("import { Controller, Get, UseGuards } from '@nestjs/common';");
    for (const method of ['findAll() {', 'findOne() {']) {
      const before = result.source.slice(0, result.source.indexOf(method));
      expect(before.trimEnd().split('\n').slice(-2).join('\n')).toContain('@UseGuards(JwtAuthGuard)');
    }
    expect(readElements(result.source).length).toBeGreaterThan(0);
  });

  it('is idempotent — the same decorator is not added twice', () => {
    const once = applyDecorators(
      { path: 'c.ts', source: CONTROLLER, memberScopes: {} },
      [{ target: 'endpoint', decorator: '@UseGuards(JwtAuthGuard)' }],
    );
    const twice = applyDecorators(
      { path: 'c.ts', source: once.source, memberScopes: {} },
      [{ target: 'endpoint', decorator: '@UseGuards(JwtAuthGuard)' }],
    );

    expect(twice.applied).toEqual([]);
    expect(twice.skipped.length).toBe(2);
    expect(twice.source.match(/@UseGuards/g)?.length).toBe(2);
  });

  it('registers a module in the imports array and keeps existing entries', () => {
    const module = `import { Module } from '@nestjs/common';
import { OtherModule } from './other';

@Module({
  imports: [OtherModule],
  controllers: [],
  providers: [],
})
export class AppModule {}
`;

    const result = applyModuleImports({ path: 'm.ts', source: module }, [
      { symbol: 'AuthModule', from: './auth/auth.module' },
    ]);

    expect(result.source).toContain('imports: [OtherModule, AuthModule]');
    expect(result.source).toContain("import { AuthModule } from './auth/auth.module';");
  });

  it('inserts a bootstrap call above app.listen, once', () => {
    const main = `import { NestFactory } from '@nestjs/core';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
`;

    const once = applyBootstrap({ path: 'main.ts', source: main }, [
      { hook: 'beforeListen', call: 'setupSwagger(app)' },
    ]);
    expect(once.source.indexOf('setupSwagger')).toBeLessThan(once.source.indexOf('app.listen'));

    const twice = applyBootstrap({ path: 'main.ts', source: once.source }, [
      { hook: 'beforeListen', call: 'setupSwagger(app)' },
    ]);
    expect(twice.applied).toEqual([]);
  });

  it('reports instead of guessing when the anchor is missing', () => {
    const result = applyBootstrap({ path: 'main.ts', source: 'const x = 1;' }, [
      { hook: 'beforeListen', call: 'setupSwagger(app)' },
    ]);
    expect(result.skipped[0]).toContain('no app.listen');
    expect(result.source).toBe('const x = 1;');
  });
});

// The seams are how one plugin weaves into another's output without owning the file. What must
// hold: never twice, never silently, and never a guess when the anchor is not there.
describe('module registration', () => {
  const module = `import { Module } from '@nestjs/common';

@Module({
  imports: [],
  controllers: [],
  providers: [],
})
export class AppModule {}
`;

  // The decorator carries the import too, otherwise the registration compiles to nothing.
  it('adds the import statement alongside the array entry', () => {
    const result = applyModuleImports({ path: 'm.ts', source: module }, [
      { symbol: 'AuthModule', from: './auth/auth.module' },
    ]);

    expect(result.applied).toEqual(['AuthModule']);
    expect(result.source).toContain("import { AuthModule } from './auth/auth.module';");
  });

  // A second run is a no-op, because a plugin runs again on every generation and the file it
  // weaves into is regenerated around it.
  it('skips a module that is already registered', () => {
    const once = applyModuleImports({ path: 'm.ts', source: module }, [
      { symbol: 'AuthModule', from: './auth/auth.module' },
    ]);
    const twice = applyModuleImports({ path: 'm.ts', source: once.source }, [
      { symbol: 'AuthModule', from: './auth/auth.module' },
    ]);

    expect(twice.applied).toEqual([]);
    expect(twice.skipped[0]).toContain('already registered');
    expect(twice.source.match(/AuthModule/g)?.length).toBe(once.source.match(/AuthModule/g)?.length);
  });

  // `register` lets a module enter as a call (`AuthModule.forRoot()`), while the SYMBOL is what
  // the duplicate check looks at -- otherwise a second pass with different arguments would add
  // it again.
  it('registers a call form and still recognises it next time', () => {
    const once = applyModuleImports({ path: 'm.ts', source: module }, [
      { symbol: 'AuthModule', from: './auth/auth.module', register: 'AuthModule.forRoot()' },
    ]);
    const twice = applyModuleImports({ path: 'm.ts', source: once.source }, [
      { symbol: 'AuthModule', from: './auth/auth.module', register: 'AuthModule.forRoot()' },
    ]);

    expect(once.source).toContain('imports: [AuthModule.forRoot()]');
    expect(twice.applied).toEqual([]);
  });

  // No @Module array at all: reported, not invented. Writing one would put a plugin in charge
  // of a file it does not own.
  it('reports a file without a @Module imports array instead of creating one', () => {
    const result = applyModuleImports({ path: 'm.ts', source: 'export class Plain {}' }, [
      { symbol: 'AuthModule', from: './auth/auth.module' },
    ]);

    expect(result.applied).toEqual([]);
    expect(result.skipped[0]).toContain('no @Module');
    expect(result.source).toBe('export class Plain {}');
  });
});

describe('applySeams', () => {
  const main = `import { Module } from '@nestjs/common';

@Module({
  imports: [],
  controllers: [],
  providers: [],
})
export class AppModule {}
`;

  it('runs only the kinds the contribution actually declares', () => {
    const result = applySeams({ path: 'm.ts', source: main }, {
      moduleImports: [{ symbol: 'AuthModule', from: './auth/auth.module' }],
    });

    expect(result.applied).toEqual(['AuthModule']);
    expect(result.source).toContain('AuthModule');
  });

  // Each kind sees the source the previous one produced -- otherwise the second would write
  // over the first.
  it('threads the source through every kind in turn', () => {
    const source = `import { Controller } from '@nestjs/common';

@Module({
  imports: [],
  controllers: [],
  providers: [],
})
export class AppModule {}

@Controller('x')
export class XController {
  @Get('/')
  list() {
    return [];
  }
}
`;

    const result = applySeams({ path: 'm.ts', source }, {
      moduleImports: [{ symbol: 'AuthModule', from: './auth/auth.module' }],
      decorators: [{ target: 'endpoint', decorator: '@UseGuards(AuthGuard)' }],
    });

    expect(result.source).toContain('AuthModule');
    expect(result.source).toContain('@UseGuards(AuthGuard)');
    expect(result.applied.length).toBe(2);
  });

  it('runs the bootstrap kind through applySeams as well', () => {
    const main = `async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  await app.listen(3000);
}
`;
    const result = applySeams({ path: 'main.ts', source: main }, { bootstrap: [{ hook: 'beforeListen', call: 'setupSwagger(app)' }] });
    expect(result.source.indexOf('setupSwagger(app)')).toBeLessThan(result.source.indexOf('app.listen'));
    expect(result.applied).toHaveLength(1);
  });

  it('does nothing at all for an empty contribution', () => {
    const result = applySeams({ path: 'm.ts', source: main }, {});

    expect(result).toEqual({ source: main, applied: [], skipped: [] });
  });
});

// readElements is what the hand-edit detection and the seam targeting both read. A declaration
// kind it does not recognise is a file region nothing can address.
describe('every declaration kind', () => {
  const SOURCE = `export interface Shape { a: string }
export type Alias = string;
export enum Colour { Red }
export class Thing {
  constructor(private readonly x: number) {}
  method() {}
  get value() { return 1; }
  set value(v: number) {}
  property = 1;
}
export function doIt() {}
export const answer = 42;
`;

  it('names each top-level declaration with its kind', () => {
    const kinds = readElements(SOURCE).map((element) => [element.kind, element.name]);

    expect(kinds).toEqual([
      ['interface', 'Shape'],
      ['type', 'Alias'],
      ['enum', 'Colour'],
      ['class', 'Thing'],
      ['function', 'doIt'],
      ['const', 'answer'],
    ]);
  });

  it('names every member kind of a class', () => {
    const thing = readElements(SOURCE).find((element) => element.name === 'Thing');

    expect(thing?.members.map((member) => member.kind)).toEqual([
      'constructor',
      'method',
      'getter',
      'setter',
      'property',
    ]);
  });

  // A declaration with no name cannot be addressed, so it is left out rather than emitted
  // under a placeholder somebody might target.
  it('skips what it cannot name', () => {
    const elements = readElements('export default class {}\nexport {};\n');

    expect(elements.map((element) => element.name)).not.toContain('<anonymous>');
  });

  it('names a decorator written without a call', () => {
    const [service] = readElements('@Injectable\nexport class Service {\n  @Input name = "";\n}\n');

    expect(service?.decorators).toEqual(['Injectable']);
    expect(service?.members[0]?.decorators).toEqual(['Input']);
  });

  it('leaves out members that are no method, accessor or property', () => {
    const [registry] = readElements('export class Registry {\n  [key: string]: unknown;\n  static {}\n  size = 0;\n}\n');

    expect(registry?.members.map((member) => member.id)).toEqual(['class:Registry/property:size']);
  });

  it('indexes elements and members by their id', () => {
    const elements = readElements(SOURCE);

    expect(elementsById(elements).get('class:Thing')?.name).toBe('Thing');
    expect(membersById(elements).get('class:Thing/method:method')?.kind).toBe('method');
  });

  // The hash is over the declaration's own TEXT, normalised: line endings and trailing
  // whitespace must not move it, or every checkout on the other platform would look edited.
  it('ignores line endings and trailing whitespace', () => {
    expect(hashElement('export const a = 1;\r\n')).toBe(hashElement('export const a = 1;'));
    expect(hashElement('export const a = 1;   ')).toBe(hashElement('export const a = 1;'));
    expect(hashElement('export const a = 2;')).not.toBe(hashElement('export const a = 1;'));
  });
});
