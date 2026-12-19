import { emitKeypressEvents, type Key } from 'node:readline';
import { CliError } from '../../core/src/errors';

export type PromptItem<T> = { label: string; hint?: string; value: T };

export type PromptInput = NodeJS.ReadableStream & { isTTY?: boolean; setRawMode?: (mode: boolean) => unknown };
export type PromptOutput = NodeJS.WritableStream & { isTTY?: boolean };

export type SelectOptions<T> = {
  message: string;
  items: PromptItem<T>[];
  input?: PromptInput;
  output?: PromptOutput;
  /** Rows shown at once; the list scrolls with the cursor. */
  pageSize?: number;
  color?: boolean;
};

/** True when a person can answer: both ends are a terminal. */
export const hasTerminal = (input: PromptInput = process.stdin, output: PromptOutput = process.stdout): boolean => input.isTTY === true && output.isTTY === true;

/** Stops with a usage error instead of waiting for input nobody can type. */
export function assertTerminal(hint: string, input?: PromptInput, output?: PromptOutput): void {
  if (!hasTerminal(input, output)) throw new CliError('no_terminal', 'this needs a terminal to ask a question, and there is none', hint);
}

/** Items whose label or hint contains every word of the query, ignoring case. */
export function filterItems<T>(items: PromptItem<T>[], query: string): PromptItem<T>[] {
  // Splits the query at any run of whitespace, so "a  b" means the two words a and b.
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return items.filter((item) => {
    const text = `${item.label} ${item.hint ?? ''}`.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

type MenuState<T> = { message: string; items: PromptItem<T>[]; query: string; cursor: number; pageSize: number; color: boolean };

/** The menu as text lines: question, filter, a window of rows, key help. */
export function formatMenu<T>(state: MenuState<T>): string[] {
  const shown = filterItems(state.items, state.query);
  const first = Math.max(0, Math.min(state.cursor - Math.floor(state.pageSize / 2), shown.length - state.pageSize));
  const rows = shown.slice(first, first + state.pageSize).map((item, offset) => {
    const selected = first + offset === state.cursor;
    const text = `${selected ? '> ' : '  '}${item.label}${item.hint ? `  ${item.hint}` : ''}`;
    return selected && state.color ? `\x1b[7m${text}\x1b[0m` : text;
  });
  return [
    state.message,
    `filter: ${state.query}`,
    ...(rows.length > 0 ? rows : ['  (no match)']),
    `${shown.length}/${state.items.length}  up/down move, enter select, type to filter, esc or q quits`,
  ];
}

/** Arrow-key picker on raw stdin; resolves the chosen value, or null when cancelled. */
export function promptSelect<T>(options: SelectOptions<T>): Promise<T | null> {
  const input = options.input ?? process.stdin;
  const output = options.output ?? process.stdout;
  const state: MenuState<T> = { message: options.message, items: options.items, query: '', cursor: 0, pageSize: options.pageSize ?? 10, color: options.color ?? false };
  let drawn = 0;

  const draw = (): void => {
    const lines = formatMenu(state);
    output.write(`${drawn > 0 ? `\x1b[${drawn}A\r\x1b[0J` : ''}${lines.join('\n')}\n`);
    drawn = lines.length;
  };

  return new Promise((resolve) => {
    emitKeypressEvents(input);
    input.setRawMode?.(true);
    input.resume();

    const finish = (chosen: PromptItem<T> | null): void => {
      input.off('keypress', onKey);
      input.off('end', onEnd);
      input.setRawMode?.(false);
      input.pause();
      output.write(`\x1b[${drawn}A\r\x1b[0J`);
      if (chosen) output.write(`${state.message} ${chosen.label}\n`);
      resolve(chosen ? chosen.value : null);
    };

    const onEnd = (): void => finish(null);

    const onKey = (text: string | undefined, key: Key | undefined): void => {
      const shown = filterItems(state.items, state.query);
      if (key?.ctrl && key.name === 'c') return finish(null);
      if (key?.name === 'escape') return finish(null);
      if (key?.name === 'return' || key?.name === 'enter') {
        if (shown[state.cursor]) finish(shown[state.cursor]!);
        return;
      }
      if (key?.name === 'up') state.cursor = Math.max(0, state.cursor - 1);
      else if (key?.name === 'down') state.cursor = Math.min(Math.max(0, shown.length - 1), state.cursor + 1);
      else if (key?.name === 'backspace') {
        state.query = state.query.slice(0, -1);
        state.cursor = 0;
      }
      // Accepts one printable character; rejects control characters, DEL and longer escape sequences.
      else if (text && /^[^\x00-\x1f\x7f]$/u.test(text) && !key?.ctrl && !key?.meta) {
        if (text === 'q' && state.query === '') return finish(null);
        state.query += text;
        state.cursor = 0;
      } else return;
      state.cursor = Math.min(state.cursor, Math.max(0, filterItems(state.items, state.query).length - 1));
      draw();
    };

    input.on('keypress', onKey);
    input.on('end', onEnd);
    draw();
  });
}
