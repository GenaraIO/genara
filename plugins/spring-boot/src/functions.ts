import { sha256 } from '@genara-io/plugin-sdk';
import { sortByCreation } from './call-plan.js';
import { type ClassCalls, useClass } from './class-calls.js';
import { buildComponentName } from './java';
import { buildTypeReference, javaDoc, listUsed, renderAnswer, type Spec } from './render';

/** A function of the model as a method: without an input it takes nothing, without an output it returns nothing. */
export type ServiceFunction = { id: string; description?: string; method: string; inputId?: string; outputId?: string };

// Combining marks, which NFD splits off a letter: "ü" -> "u" plus U+0308.
const COMBINING_MARKS = /[\u0300-\u036f]/g;

// A name without a single ASCII letter, such as a Cyrillic one, is told by the id of the function.
const nameMethod = (id: string, name: string): string => {
  const method = buildComponentName(name.normalize('NFD').replace(COMBINING_MARKS, ''), 'run');
  return method === 'run' ? buildComponentName(`run ${sha256(id).slice(0, 6)}`) : method;
};

/** The functions of a service, the oldest first: a new one renames none. */
export function listFunctions(spec: Spec, serviceId: string): ServiceFunction[] {
  const taken = new Set<string>();
  const findType = (id: string | undefined): string | undefined => (id !== undefined && spec.dataTypes[id] !== undefined ? id : undefined);
  return sortByCreation(spec.functions)
    .filter(([, entry]) => entry.serviceId === serviceId)
    .map(([id, { name, description, inputDataTypeId, outputDataTypeId }]) => {
      const base = nameMethod(id, name);
      let method = base;
      for (let count = 2; taken.has(method); count++) method = `${base}${count}`;
      taken.add(method);
      return { id, description, method, inputId: findType(inputDataTypeId), outputId: findType(outputDataTypeId) };
    });
}

/** The name of the one parameter of a function. */
export const INPUT = 'input';

const SIGNATURE_IMPORTS = ['java.math.BigDecimal', 'java.time.LocalDate'];

/** `service/<Name>Service.java`: a method per function, with a line per connection to something else, and `return null` where it answers. */
export function renderService(spec: Spec, serviceName: string, functions: ServiceFunction[], packageName: string, className: string, calls: ClassCalls): string {
  const methods = functions.map(({ id, description, method, inputId, outputId }) => {
    const returned = outputId === undefined ? 'void' : buildTypeReference(spec, outputId);
    return [
      `${javaDoc('  ', description)}  public ${returned} ${method}(${inputId === undefined ? '' : `${buildTypeReference(spec, inputId)} ${INPUT}`}) {`,
      ...(calls.lines.get(`function:${id}`) ?? []).map((line) => `    ${line}`),
      ...renderAnswer(returned),
      '  }',
    ].join('\n');
  });
  const body = methods.join('\n\n');
  const hasModels = calls.usesModels || functions.some(({ inputId, outputId }) => [inputId, outputId].some((id) => id !== undefined && spec.dataTypes[id]!.isPredefined !== true));
  const imports = [...listUsed(SIGNATURE_IMPORTS, body), ...calls.imports];
  const mark = useClass(spec, 'org.springframework.stereotype.Service', imports);
  return [
    `package ${packageName}.service;`,
    '',
    ...(hasModels ? [`import ${packageName}.model.*;`] : []),
    ...imports.sort().map((name) => `import ${name};`),
    '',
    `${javaDoc('', `The functions of ${serviceName}.`)}@${mark}`,
    `public class ${className} {`,
    ...calls.head,
    body,
    '}',
    '',
  ].join('\n');
}
