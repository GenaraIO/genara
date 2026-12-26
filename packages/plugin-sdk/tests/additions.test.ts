import { describe, expect, it } from 'bun:test';
import { addToEdited } from '../src/ast/additions';

const render = (imports: string, ...methods: string[]): string => `${imports}

@Injectable()
export class CartsService {
  constructor(private readonly db: Db) {}
${methods.map((method) => `\n  ${method}\n`).join('')}}
`;

const BASE = "import { Injectable } from '@nestjs/common';\nimport type { Cart } from './cart';\nimport { Db } from './db';";
const stub = (name: string, answer = 'Cart') => `async ${name}(id: string): Promise<${answer}> {\n    throw new Error('${name}');\n  }`;
const before = render(BASE, stub('getCart'), stub('dropCart'));

describe('addToEdited', () => {
  it('puts a new method behind the one it follows, whatever was written around it', () => {
    const edited = `import { Injectable, NotFoundException } from '@nestjs/common';
import { Db } from './db';
import type { Cart } from './cart';

@Injectable()
export class CartsService {
  constructor(private readonly db: Db, private readonly log: Log) {}

  async getCart(cartId: string): Promise<Cart> {
    if (!cartId) {
      throw new NotFoundException();
    }
    return this.db.find(cartId);
  }

  async dropCart(id: string): Promise<Cart> {
    return this.db.drop(id);
  }

  private check(id: string) {}
}

function view(row: Row) {
  if (!row) {
    return null;
  }
}
`;
    const after = render(BASE, stub('getCart'), stub('countCarts'), stub('dropCart'), stub('payCart'));
    const merged = addToEdited(edited, before, after)!;
    expect(merged.replace(`\n\n  ${stub('countCarts')}`, '').replace(`\n\n  ${stub('payCart')}`, '')).toBe(edited);
    // The order of the methods, by the name behind `async` or `private`.
    expect([...merged.matchAll(/^ {2}(?:async|private) (\w+)/gm)].map((match) => match[1])).toEqual(['getCart', 'countCarts', 'dropCart', 'payCart', 'check']);
  });

  it('adds the imports a new method needs, also one that was taken out, and no name twice', () => {
    const edited = before.replace("import type { Cart } from './cart';\n", '').replaceAll('Promise<Cart>', 'Promise<unknown>');
    const after = render(`${BASE}\nimport type { Bill } from './bill';`, stub('getCart'), stub('dropCart'), stub('payCart', 'Bill'), stub('copyCart'));
    const merged = addToEdited(edited, before, after)!;
    expect(merged.match(/import type \{ Bill \} from '.\/bill';/g)).toHaveLength(1);
    expect(merged.match(/import type \{ Cart \} from '.\/cart';/g)).toHaveLength(1);
    expect(merged.match(/import \{ Db \}/g)).toHaveLength(1);
  });

  it('puts the first method of a class at its end', () => {
    const merged = addToEdited('export class A {\n  own = 1;\n}\n', 'export class A {\n}\n', `export class A {\n  ${stub('run')}\n}\n`);
    expect(merged).toBe(`export class A {\n  own = 1;\n\n  ${stub('run')}\n}\n`);
  });

  it('gives a method written by hand the parameter the render adds, with its import (festival benchmark)', () => {
    const scan = (parameters: string) => `async scanCart(${parameters}): Promise<Cart> {\n    throw new Error('scanCart');\n  }`;
    const old = render(BASE, stub('getCart'), scan('id: string'));
    const edited = old.replace("async scanCart(id: string): Promise<Cart> {\n    throw new Error('scanCart');", 'scanCart(id: string): Promise<Cart> {\n    return this.db.scan(id, (row) => row);');
    const after = render(`${BASE}\nimport type { ScanInput } from './scan';`, stub('getCart'), scan('\n    id: string,\n    body: ScanInput,\n  '), stub('payCart'));
    const merged = addToEdited(edited, old, after)!;
    expect(merged).toContain('  scanCart(\n    id: string,\n    body: ScanInput,\n  ): Promise<Cart> {\n    return this.db.scan(id, (row) => row);');
    expect(merged).toContain("import type { ScanInput } from './scan';");
    expect(merged).toContain(stub('payCart'));
    // A constructor grows the same way.
    expect(addToEdited(edited, old, old.replace('private readonly db: Db', 'private readonly db: Db, private readonly mail: Mail'))).toBe(edited.replace('private readonly db: Db', 'private readonly db: Db, private readonly mail: Mail'));
    // Parameters that were edited, and a render that changes, drops or swaps one, are for a person.
    expect(addToEdited(edited.replace('scanCart(id: string)', 'scanCart(cartId: string)'), old, after)).toBeNull();
    for (const parameters of ['id: number', '', 'body: ScanInput']) expect(addToEdited(edited, old, render(BASE, stub('getCart'), scan(parameters)))).toBeNull();
    const two = render(BASE, scan('id: string, day: string'));
    expect(addToEdited(two, two, render(BASE, scan('day: string, id: string')))).toBeNull();
  });

  it('leaves everything else to a person', () => {
    const grown = render(BASE, stub('getCart'), stub('dropCart'), stub('payCart'));
    // The render also changed a method, or took one away.
    expect(addToEdited(before, before, render(BASE, stub('getCart', 'Cart[]'), stub('dropCart'), stub('payCart')))).toBeNull();
    expect(addToEdited(before, before, render(BASE, stub('getCart'), stub('payCart')))).toBeNull();
    // The method is there already, the class is gone, or the file does not parse.
    expect(addToEdited(render(BASE, stub('payCart', 'number')), before, grown)).toBeNull();
    expect(addToEdited(before.replace('class CartsService', 'class Baskets'), before, grown)).toBeNull();
    expect(addToEdited(`${before}}`, before, grown)).toBeNull();
    // The name of a new import means something else in the file.
    const withBill = render(`${BASE}\nimport type { Bill } from './bill';`, stub('getCart'), stub('dropCart'), stub('payCart', 'Bill'));
    expect(addToEdited(`${before}\ntype Bill = number;\n`, before, withBill)).toBeNull();
    expect(addToEdited(`import Bill from 'bill';\n${before}`, before, withBill)).toBeNull();
  });
});
