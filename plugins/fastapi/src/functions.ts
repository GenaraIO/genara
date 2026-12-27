import { type PluginContext, resolveDataType, type ResolvedDataType, sha256 } from '@genara-io/plugin-sdk';
import { formatPythonDocstring, PYTHON } from '@genara-io/plugin-sdk/declaration';
import { createPythonWriter, type PythonWriter } from '@genara-io/plugin-sdk/writer';
import { sortByCreation } from './call-plan.js';
import { type Calls, type Dependency, listNeeds, writeCalls } from './calls.js';
import { writeDataType } from './routes.js';
import { describeWhole, type Typing, type Value } from './values.js';

type ModelSpec = PluginContext['specData'];

/** A function of the model as a method: without an input it takes nothing, without an output it returns nothing. */
export type ServiceFunction = { id: string; name: string; description?: string; method: string; input?: ResolvedDataType; output?: ResolvedDataType };

/** The class with the functions of a service, and its module below app. */
export const FUNCTIONS_CLASS = 'Functions';
export const FUNCTIONS_MODULE = 'app.functions';

/** The one parameter of a function with an input. */
export const INPUT = 'data';

// A name in letters the SDK cannot spell, such as Cyrillic ones, is told by the id of the function.
const nameMethod = (id: string, name: string): string => {
  const method = PYTHON.methodName(name, 'run');
  return method === 'run' ? PYTHON.methodName(`run ${sha256(id).slice(0, 6)}`) : method;
};

/** The functions of a service, the oldest first, each with a method name of its own. */
export function listFunctions(spec: ModelSpec, serviceId: string): ServiceFunction[] {
  const taken = new Set<string>();
  return sortByCreation(spec.functions)
    .filter(([, entry]) => entry.serviceId === serviceId)
    .map(([id, { name, description, inputDataTypeId, outputDataTypeId }]) => ({
      id,
      name,
      ...(description ? { description } : {}),
      method: PYTHON.uniqueName(nameMethod(id, name), taken),
      input: resolveDataType(spec, inputDataTypeId),
      output: resolveDataType(spec, outputDataTypeId),
    }));
}

/** The values a function holds while it runs: the fields of its input, or the input where that is one value. */
export function listFunctionValues(typing: Typing, { input }: ServiceFunction): Value[] {
  if (!input) return [];
  const fields = typing.listFields(input);
  return fields?.map(({ attribute, ...field }) => ({ ...field, expression: typing.readField(INPUT, input, attribute) })) ?? [{ ...describeWhole(typing, 'input', input), expression: INPUT }];
}

const describeHead = ({ input, output }: ServiceFunction, write: (type: ResolvedDataType) => string): { parameters: string[]; returns: string } => ({
  parameters: input ? [`${INPUT}: ${write(input)}`] : [],
  returns: output ? write(output) : 'None',
});

/** What the functions take from the app to make their calls; one function calls another one on the same object. */
const listFunctionNeeds = (calls: Calls): Dependency[] => {
  const needed = new Set(calls.functions.flatMap(({ id }) => listNeeds(calls, `function:${id}`)));
  return calls.dependencies.filter((dependency) => needed.has(dependency) && dependency !== calls.functionsDependency);
};

/** The arguments that make the class where FastAPI does not, `fields` with the code that reads each dependency. */
export const buildFunctionsArguments = (calls: Calls, fields: ReadonlyMap<Dependency, string>): { dependency: Dependency; argument: string }[] =>
  listFunctionNeeds(calls).map((dependency) => ({ dependency, argument: `${dependency.name}=${fields.get(dependency)}` }));

/** `app/functions.py`: a class FastAPI builds per request, with a method per function; only its constructor knows what the calls need. */
export function renderFunctions(calls: Calls): string {
  const { functions, typing } = calls;
  const needs = listFunctionNeeds(calls);
  const file: PythonWriter = createPythonWriter().declare(FUNCTIONS_CLASS, ...calls.dependencies.map(({ name }) => name), INPUT);
  const methods = new Set(functions.map(({ method }) => method));
  const fields = new Map(calls.dependencies.map((dependency) => [dependency, dependency === calls.functionsDependency ? 'self' : `self.${PYTHON.uniqueName(`_${dependency.name}`, methods)}`]));

  file.line().line(`class ${FUNCTIONS_CLASS}:`);
  file.indent(() => {
    file.line('"""The functions of this service in the model, a method each."""');
    if (needs.length > 0) {
      file.line();
      file.wrap('def __init__(', ['self', ...needs.map((dependency) => `${dependency.name}: ${dependency.write(file)}`)], ') -> None:');
      file.indent(() => needs.forEach((dependency) => file.line(`${fields.get(dependency)} = ${dependency.name}`)));
    }
    for (const entry of functions) {
      const { parameters, returns } = describeHead(entry, (type) => writeDataType(type, file) ?? file.use('typing', 'Any'));
      file.line();
      file.wrap(`async def ${entry.method}(`, ['self', ...parameters], `) -> ${returns}:`);
      file.indent(() => {
        file.line(formatPythonDocstring(entry.description || `Runs ${entry.name}.`, ''));
        writeCalls(file, calls, `function:${entry.id}`, listFunctionValues(typing, entry), {
          depth: 2,
          fields,
          bound: new Set(['self', INPUT]),
          ...(entry.input ? { whole: { type: typing.describeType(entry.input), expression: INPUT } } : {}),
        });
      });
    }
  });
  return file.toString();
}

/** One line of the README: the function by its name in the model, the method, what it returns and the description. */
export function describeFunction(entry: ServiceFunction): string {
  const { parameters, returns } = describeHead(entry, (type) => (type.isPredefined ? (writeDataType(type, createPythonWriter()) ?? 'Any') : PYTHON.typeName(type.name)));
  return `- function "${entry.name}": \`${entry.method}(${parameters.join(', ')})\` returns ${entry.output ? `\`${returns}\`` : 'nothing'}${entry.description ? `. ${entry.description}` : ''}`;
}
