import { describe, expect, it } from 'bun:test';
import { PYTHON, TYPESCRIPT } from '../src/index.js';

describe('Python naming (PEP 8)', () => {
  it('writes classes in CapWords and keeps an acronym upper-case', () => {
    expect(PYTHON.className('order_line')).toBe('OrderLine');
    expect(PYTHON.className('invoice line')).toBe('InvoiceLine');
    expect(PYTHON.className('HTTPServerError')).toBe('HTTPServerError');
    expect(PYTHON.className('ORDER_LINE')).toBe('OrderLine');
    expect(PYTHON.className('URL')).toBe('URL');
    expect(PYTHON.className('café-item')).toBe('CafeItem');
  });

  it('writes functions, methods, variables and modules in snake_case', () => {
    expect(PYTHON.functionName('listInvoices')).toBe('list_invoices');
    expect(PYTHON.methodName('getHTTPStatus')).toBe('get_http_status');
    expect(PYTHON.variableName('customer-id')).toBe('customer_id');
    expect(PYTHON.moduleName('order-db')).toBe('order_db');
  });

  it('escapes a keyword with one trailing underscore', () => {
    expect(PYTHON.functionName('import')).toBe('import_');
    expect(PYTHON.variableName('class')).toBe('class_');
    expect(PYTHON.className('none')).toBe('None_');
  });

  it('escapes a builtin where a declared name would shadow it, but not in a parameter or module', () => {
    expect(PYTHON.functionName('list')).toBe('list_');
    expect(PYTHON.functionName('ID')).toBe('id_');
    expect(PYTHON.methodName('filter')).toBe('filter_');
    expect(PYTHON.variableName('type')).toBe('type_');
    expect(PYTHON.variableName('copyright')).toBe('copyright_');
    expect(PYTHON.className('exception')).toBe('Exception_');
    expect(PYTHON.className('timeout error')).toBe('TimeoutError_');
    expect(PYTHON.className('list')).toBe('List');
    expect(PYTHON.parameterName('id')).toBe('id');
    expect(PYTHON.parameterName('customer-id')).toBe('customer_id');
    expect(PYTHON.parameterName('class')).toBe('class_');
    expect(PYTHON.moduleName('list')).toBe('list');
    expect(PYTHON.moduleName('import')).toBe('import_');
  });

  it('leads a name that starts with a digit or has no word with the prefix, else with `_`', () => {
    expect(PYTHON.functionName('2fa', 'route')).toBe('route_2fa');
    expect(PYTHON.moduleName('2nd-db', 'db')).toBe('db_2nd_db');
    expect(PYTHON.className('2nd thing', 'model')).toBe('Model2ndThing');
    expect(PYTHON.variableName('2fa')).toBe('_2fa');
    expect(PYTHON.functionName('???', 'route')).toBe('route');
    expect(PYTHON.functionName('???')).toBe('_');
  });

  it('keeps a valid type name as typed and names an invalid one as a class', () => {
    expect(PYTHON.typeName('order_line')).toBe('order_line');
    expect(PYTHON.typeName('class')).toBe('class_');
    expect(PYTHON.typeName('Exception')).toBe('Exception');
    expect(PYTHON.typeName('id')).toBe('id');
    expect(PYTHON.typeName('invoice line')).toBe('InvoiceLine');
  });

  it('escapes only the builtin types an annotation names in a type name', () => {
    expect(PYTHON.typeName('list')).toBe('list_');
    expect(PYTHON.typeName('str')).toBe('str_');
    expect(PYTHON.typeName('bytes')).toBe('bytes_');
  });

  it('numbers a repeat from 2 and records every name it hands out', () => {
    const taken = new Set(['import_']);
    expect(PYTHON.uniqueName('import_', taken)).toBe('import__2');
    expect(PYTHON.uniqueName('import_', taken)).toBe('import__3');
    expect(PYTHON.uniqueName('body', taken)).toBe('body');
    expect([...taken]).toEqual(['import_', 'import__2', 'import__3', 'body']);
  });
});

describe('TypeScript naming', () => {
  it('writes types in PascalCase and the rest in camelCase, an abbreviation as a word', () => {
    expect(TYPESCRIPT.className('order_line')).toBe('OrderLine');
    expect(TYPESCRIPT.className('HTTPServerError')).toBe('HttpServerError');
    expect(TYPESCRIPT.functionName('get_HTTP_status')).toBe('getHttpStatus');
    expect(TYPESCRIPT.variableName('customer-id')).toBe('customerId');
    expect(TYPESCRIPT.methodName('list invoices!')).toBe('listInvoices');
  });

  it('escapes a keyword, except where a class member may take it', () => {
    expect(TYPESCRIPT.functionName('delete')).toBe('delete_');
    expect(TYPESCRIPT.variableName('class')).toBe('class_');
    expect(TYPESCRIPT.parameterName('class')).toBe('class_');
    expect(TYPESCRIPT.methodName('delete')).toBe('delete');
  });

  it('reserves `constructor` for a method, which would declare a second constructor', () => {
    expect(TYPESCRIPT.methodName('constructor')).toBe('constructor_');
    expect(TYPESCRIPT.methodName('Constructor')).toBe('constructor_');
    expect(TYPESCRIPT.functionName('constructor')).toBe('constructor');
  });

  it('renames a field every object already has, and keeps a keyword', () => {
    expect(['constructor', 'toString', '__proto__', 'prototype'].map((name) => TYPESCRIPT.renameProperty!(name))).toEqual(['constructor_', 'toString_', '__proto___', 'prototype_']);
    expect(['class', 'name', 'construct'].map((name) => TYPESCRIPT.renameProperty!(name))).toEqual([undefined, undefined, undefined]);
  });

  it('leads a name that starts with a digit with the prefix, else with `_`', () => {
    expect(TYPESCRIPT.methodName('2fa', 'handle')).toBe('handle2fa');
    expect(TYPESCRIPT.methodName('???', 'handle')).toBe('handle');
    expect(TYPESCRIPT.className('2nd thing')).toBe('_2ndThing');
  });

  it('writes files in kebab-case, a leading digit included', () => {
    expect(TYPESCRIPT.moduleName('UserProfile')).toBe('user-profile');
    expect(TYPESCRIPT.moduleName('2fa codes')).toBe('2fa-codes');
    expect(TYPESCRIPT.moduleName('???', 'index')).toBe('index');
    expect(TYPESCRIPT.moduleName('???')).toBe('_');
  });

  it('numbers a repeat from 2 without a separator', () => {
    const taken = new Set<string>();
    expect([TYPESCRIPT.uniqueName('import', taken), TYPESCRIPT.uniqueName('import', taken)]).toEqual(['import', 'import2']);
  });
});
