# genarajs

State reconciliation system aber für Code.

Terraform aber für Text und Code mit editierbarkeit.

Also eher:
Stateful Incremental Code Generation System mit patch-basierter Output-Reconciliation

## Goal

This package is a template engine. It rerenders only those parts of the output that a model change affects.

## Use Cases

### Codegenaration

Codegenaration is the main use case for this engine.
A developer wants to save time. He does not want to copy files and adjust them across many projects.
A microservice architecture often has many similar projects. Their config files differ only in small things.

The developer may change a config in some parts, or add something to it.
If he then changes the model of the template engine, a normal engine overwrites those changes. They are lost.
An engine that finds and rerenders only the parts that need to change keeps the developer's additions.

A developer can do that by hand. No known template engine does it.

## Approach

### General Thoughts

The engine outputs folders and files. The files contain text.
The standard way to select and find text is regular expressions.
A templating framework has two inputs:

- Templates. These are the strings in which the engine inserts custom text.
- The model. It holds the information that makes the output unique, for example a service name or a repo URL for a config file.

When the model changes, the engine must do four things:

1. Find out which parts of the model changed.
2. Find out which parts of the template these changes affect.
3. Find the exact location of the old rendered part in the file.
4. Replace that part with the newly rendered template.

A template part could wrap a modification by the user. This is a possible problem.

Some template parts become complex and get many if branches.
Then it helps to create template components or snippets. The developer can use and implement them independently.

Versioned outputs are crucial. This approach is new and experimental. It must be safe to use, and a developer must be able to revert it on errors.

We want to include AI. So the template carries invisible markers for AI models.
The markers show which parts an AI may write. They also show the structure of the template, so the AI does not break things by accident.

### Output of the engine

The output depends on four inputs: the model, the template, the old model and, new here, the old files and folders.

If the folders and files do not exist yet, the engine generates them. This is the main output.

If they exist, the engine creates instructions that say how to change each file. These instructions can be stored efficiently for versioning.

The approach looks like this:

{
find: RegEx which identifies the position of change [1]
replace: New rendered Component
}

The engine also generates hints for AI that say where to put and edit things.

The template engine produces the regex internally. It does not need to store the regex permanently.

[1] A check should confirm that the regex identifies the position and that the `find` has no more than 1 possible match.

### Writing Template

JavaScript/TypeScript offers good features for regex and template strings.
We do not write our own compiler. The `templateString` function detects the position and content of the templates.
A user can write

```js
t`Bla blub ${data} hi`;
```

By defining the function `t(...)`, we track the usage of `data` in each template string component.

The user can define JavaScript functions that modify data. Examples: apply lowercase or CamelCase to strings in the template.

### Model

The template engine accepts any form of model. So the model type is `Any`.
For good IDE suggestions and autofill, the framework accepts an interface that the user defines.

A proxy object tracks which nested fields were used, and when. It also tracks the context.
The proxy tells the engine where, when and what was rendered.

```ts
// === Hilfsfunktion: Proxy zum Tracken von Zugriffen ===
export function createTrackedProps(
  path: (string | number)[] = [],
  accessed: AccessPath[] = [],
) {
  return new Proxy(
    {
      toString() {
        //genaraContext.propsAccessed(new AccessPath(path));
        return `proxy_${path.join("_")}`;
      },
    },
    {
      get(target: any, prop) {
        if (typeof prop !== "string") {
          return target[prop];
        }

        if (!(prop in target)) {
          const newPath = [...path, /^\d+$/.test(prop) ? Number(prop) : prop];

          target[prop] = createTrackedProps(newPath, accessed);
          accessed.push(new AccessPath(newPath));
        }

        return target[prop];
      },
    },
  );
}
```

### Template Engine

The template engine for this approach is JavaScript itself.

Later this can be generalized. For now this is enough.

### Weeknisses:

CRDT = Conflict-free Replicated Data Type
Schlecht geeignet für:
stark manuell bearbeitete Dateien
komplexe interleaving edits
große evolvierende Codebases (cascadierende Fehler)
anything where ordering matters semantically

//

Ich wills jetzt so machen:

In dem Projekt das generiert wird gibt es ein ordner:

.genara/

und darin befinden sich alle Dateien die nötig sind um code zu generieren. Oder besser gesagt, das template.

Die Template Engine selbst ist wie ein CLI programm, dass den ordner sucht und das Template rendert.

Allerdings Fehlt dazu noch das Datenmodel

my-project/

- .genara/
  - componentA.tmplify.ts
  - componentB.tmplify.ts
  - index.genara.ts
  - package.json
  - ...
- rendered.ts
- ...

wenn nicht die projekt spezifikation genutzt wird, sondern unterschiedliche Datentypen supportet werden sollen,
dan muss genara cli das IModel erhalten von irgendwo und das template muss mit IModel kompatibel sein.

Wie kann man das Datenmodel mit Genara Synchen.

Template Engine funktioniert so:

BUN CLI oder Libary:

lade index.genara.ts aus .genara
injecte model in rendering.

erhalt regex und alles weitere,

schau nach differenz,

verändere oder generiere..

## Known limitations

### `renderTemplateInProjectFolder` changes the working directory for a moment

`renderTemplateInProjectFolder` renders into `process.cwd()`. If the rendered
root folder name does not match the template's expected name and
`renameRootFolder: true` is set, `ensureFolderName` (`src/engine/ensure-folder-name.ts`)
renames that directory.

Windows refuses to rename a directory that is (or contains) a running process's
working directory: `fs.rename()` fails with `EBUSY: resource busy or locked`
(reproduced 2026-08-09 and 2026-08-11, Windows 11, node v24.18.1). This is an
operating-system rule, no library lifts it (Microsoft, `SetCurrentDirectory`:
https://learn.microsoft.com/windows/win32/api/winbase/nf-winbase-setcurrentdirectory).

Since 2026-11-15 `ensureFolderName` steps out: when `process.cwd()` is inside the
folder, it calls `process.chdir()` to the parent, renames, and changes back to the
same position in the renamed folder. If the rename fails, it changes back first and
rethrows. The rename stays atomic.

**Side effect:** `process.chdir()` is process-wide. Anything running at the same
time in the same process with relative paths sees the other directory for the
duration of the rename. Do not render in parallel in one process when the working
directory is the folder being renamed.

**Not measured on Windows since the change:** the test emulates the `EBUSY`
rule on POSIX. Another open handle inside the folder (for example a file watcher)
can still block the rename on Windows.
