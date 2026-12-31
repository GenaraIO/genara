import { linesOf } from '@genara-io/engine';
import type { RenderPair } from './format-sync';

// The line a Java render ends a method with that answers, since javac builds none without a return.
const ANSWER = /^\s*return null;\s*$/;
// The first line of a method, `  public Order getOrder(…) {`; its groups are the indent and the name.
const HEAD = /^(\s+)[\w.<>[\], ?]+ (\w+)\(.*\{\s*$/;

type Method = { body: string[]; end: number };

/** The methods of a class by name, with the lines of the body and the line that closes it; a name there twice is left out. */
function readMethods(lines: string[]): Map<string, Method> {
  const methods = new Map<string, Method | null>();
  lines.forEach((line, at) => {
    const [, indent, name] = HEAD.exec(line) ?? [];
    if (indent === undefined || name === undefined) return;
    const end = lines.findIndex((each, index) => index > at && each.trimEnd() === `${indent}}`);
    methods.set(name, methods.has(name) || end === -1 ? null : { body: lines.slice(at + 1, end), end });
  });
  return new Map([...methods].filter((entry): entry is [string, Method] => entry[1] !== null));
}

/**
 * A render that newly ends its methods with `return null;`: the old one is read as if it had done so before, and so is
 * each method nobody wrote into. A written one then counts as logic in place of that line, and is not given it on top.
 */
export function fillAnswers(render: RenderPair, own: string): { render: RenderPair; own: string } {
  const after = linesOf(render.after);
  const [base, mine] = [linesOf(render.before), linesOf(own)];
  const [rendered, written] = [readMethods(base), readMethods(mine)];
  const [inBase, inMine] = [new Map<number, string>(), new Map<number, string>()];
  for (const [name, { body }] of readMethods(after)) {
    const answer = body.at(-1);
    const old = rendered.get(name);
    if (answer === undefined || !ANSWER.test(answer) || old === undefined || ANSWER.test(old.body.at(-1) ?? '')) continue;
    inBase.set(old.end, answer);
    const present = written.get(name);
    if (present !== undefined && present.body.join('') === old.body.join('')) inMine.set(present.end, answer);
  }
  const insert = (lines: string[], added: Map<number, string>): string => lines.flatMap((line, at) => (added.has(at) ? [added.get(at)!, line] : [line])).join('');
  return { render: { ...render, before: insert(base, inBase) }, own: insert(mine, inMine) };
}
