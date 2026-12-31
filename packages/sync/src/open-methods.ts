import { readElements } from '@genara-io/plugin-sdk';

/** The methods of one file a person has work with after a sync. */
export type OpenMethods = {
  path: string;
  /** New from this sync and without an answer: their logic is still to be written. */
  added: string[];
  /** Written by hand earlier, and the model now takes, returns or calls something else there. */
  changed: string[];
};

type Method = { name: string; text: string; isOpen: boolean };

// What a finished method of genara/prisma has, and one with nothing but the calls of the model lacks: an answer, or the client.
const FINISHED = /\b(?:return|throw)\b|\bthis\.\w*[pP]risma\b/;
// `  async onModuleInit() {` in the render of a NestJS class: a client that starts and stops with the app, finished as it is.
const CLIENT = /^ {2}(?:async )?on(?:Module|Application)\w+\(/m;
// The end of a method without a line in it: `{}` or `{ }`.
const EMPTY_BODY = /\{\s*\}\s*$/;
// The end of a Python signature, `):` or `) -> None:`, with the line break.
const PYTHON_SIGNATURE = /\)[^\n]*:\n/;
// A docstring, or a line that only fills an empty body: `pass` or `...`.
const PYTHON_FILLER = /"""[\s\S]*?"""|^\s*(?:pass|\.\.\.)\s*$/gm;

const isEmpty = (text: string): boolean => EMPTY_BODY.test(text);

function isEmptyPython(text: string): boolean {
  const signature = PYTHON_SIGNATURE.exec(text);
  return signature !== null && text.slice(signature.index + signature[0].length).replace(PYTHON_FILLER, '').trim() === '';
}

/** The methods of a source whose declarations each start on a line `head` finds, its first group the name; one ends where `end` does. */
const splitMethods = (source: string, head: RegExp, end: RegExp, isOpen: (text: string) => boolean): Method[] =>
  [...source.matchAll(head)].map((match) => {
    const rest = source.slice(match.index);
    const stop = end.exec(rest);
    const text = stop === null ? rest : rest.slice(0, stop.index + stop[0].length);
    return { name: match[1]!, text, isOpen: isOpen(text) };
  });

type Reader = { file: RegExp; read: (source: string) => Method[] };

const readClasses = (isOpen: (text: string) => boolean) => (source: string): Method[] =>
  readElements(source)
    .flatMap((element) => (element.kind === 'class' ? element.members : []))
    .filter((member) => member.kind === 'method')
    .map(({ name, text }) => ({ name, text, isOpen: isOpen(text) }));

const readPython = (isOpen: (text: string) => boolean) => (source: string): Method[] => [
  // `def name(` or `async def name(` at the top, no name with a leading underscore; it ends before the next line that is not deeper.
  ...splitMethods(source, /^(?:async )?def ([a-zA-Z]\w*)\(/gm, /\n(?=[^\s)])/, isOpen),
  // The same in a class.
  ...splitMethods(source, /^ {4}(?:async )?def ([a-zA-Z]\w*)\(/gm, /\n(?= {0,4}[^\s)])/, isOpen),
];

// `func (h *Handler) Name(`, up to the brace that closes it at the start of a line.
const readGo = (isOpen: (text: string) => boolean) => (source: string): Method[] => splitMethods(source, /^func \(\w+ \*?\w+\) ([A-Z]\w*)\(/gm, /\n\}/, isOpen);

// The `return null;` in front of the closing brace of a method: it stands for logic to come and says nothing about the model.
const NULL_ANSWER = /\n\s*return null;(?=\n {2}\}$)/;

// `  public Type name(…) {` or `  void name(…) {` with an indent of two and no constructor, `  public Name(…) {`, up to the closing brace of that indent.
const readJava = (isOpen: (text: string) => boolean) => (source: string): Method[] =>
  splitMethods(source, /^ {2}(?!public \w+\()(?:public )?[\w.<>[\], ?]+ (\w+)\(.*\) \{$/gm, /\n {2}\}/, isOpen).map((method) => ({ ...method, text: method.text.replace(NULL_ANSWER, '') }));

const always = (): boolean => true;

/**
 * Where the plugins of each framework leave the logic to a person; a file of any other kind names no methods. Only
 * genara/prisma writes finished ones, into the services of NestJS. A handler of events hands on: open is one that does nothing.
 */
const READERS: Reader[] = [
  // NestJS: src/<name>.service.ts or src/<name>/<name>.service.ts, not a client such as prisma.service.ts or shop.prisma.service.ts.
  { file: /^services\/[^/]+\/src\/(?!prisma\.service\.ts$)(?:([^/.]+)\/\1|[^/.]+)\.service\.ts$/, read: readClasses((text) => !FINISHED.test(text)) },
  // NestJS: src/<broker>/<broker>-handlers.ts.
  { file: /^services\/[^/]+\/src\/([^/.]+)\/\1-handlers\.ts$/, read: readClasses(isEmpty) },
  // FastAPI: app/routes.py and app/functions.py.
  { file: /^services\/[^/]+\/app\/(?:routes|functions)\.py$/, read: readPython(always) },
  // FastAPI: app/consumers.py.
  { file: /^services\/[^/]+\/app\/consumers\.py$/, read: readPython(isEmptyPython) },
  // Gin: internal/api/handlers.go and internal/api/functions.go.
  { file: /^services\/[^/]+\/internal\/api\/(?:handlers|functions)\.go$/, read: readGo(always) },
  // Gin: internal/api/<broker>_handlers.go.
  { file: /^services\/[^/]+\/internal\/api\/\w+_handlers\.go$/, read: readGo(isEmpty) },
  // Spring Boot: web/<Name>Controller.java and service/<Name>Service.java, below the package.
  { file: /^services\/[^/]+\/src\/main\/java\/.+\/(?:web\/\w+Controller|service\/\w+Service)\.java$/, read: readJava(always) },
  // Spring Boot: <broker>/<Broker>Handlers.java, below the package.
  { file: /^services\/[^/]+\/src\/main\/java\/.+\/\w+Handlers\.java$/, read: readJava(isEmpty) },
];

// Whitespace of any kind and length: a formatter may have moved it.
const squeeze = (text: string): string => text.replace(/\s+/g, '');

/** The renders of one file, `before` missing where it is new, and the file itself before and after the sync. */
export type SyncedFile = { path: string; before?: string; after: string; own?: string | null; now: string | null };

/** What a sync left to do in the files that hold the logic, by the names of their methods. */
export function findOpenMethods(files: SyncedFile[]): OpenMethods[] {
  return files.flatMap(({ path, before = '', after, own, now }) => {
    const reader = READERS.find(({ file }) => file.test(path));
    if (reader === undefined || now === null || CLIENT.test(after)) return [];
    const index = (source: string): Map<string, Method> => new Map(reader.read(source).map((method) => [method.name, method]));
    const [old, next, mine, present] = [index(before), index(after), index(own ?? ''), index(now)];
    const names = [...next.values()].filter(({ name }) => present.has(name));
    const added = names.filter(({ name, isOpen }) => isOpen && !old.has(name) && !mine.has(name)).map(({ name }) => name);
    const changed = names
      .filter(({ name, text }) => {
        const [rendered, written] = [old.get(name), mine.get(name)];
        // Nobody touched it: the sync took the change over as a whole.
        return rendered !== undefined && written !== undefined && squeeze(rendered.text) !== squeeze(text) && squeeze(rendered.text) !== squeeze(written.text);
      })
      .map(({ name }) => name);
    return added.length + changed.length === 0 ? [] : [{ path, added, changed }];
  });
}
