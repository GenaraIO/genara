export const PATTERN_MAX_LENGTH = 500;

/** A date as `format: date` checks it where a library has no builder: 2024-02-29; 02-30 passes. */
export const DATE_PATTERN = '^\\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])$';
/** A time of day: hours 00-23, minutes, optional seconds with optional fraction; no offset. */
export const TIME_PATTERN = '^([01]\\d|2[0-3]):[0-5]\\d(:[0-5]\\d(\\.\\d+)?)?$';

export type PatternIssueCode =
  | 'empty'
  | 'line-break'
  | 'too-long'
  | 'invalid'
  | 'syntax'
  | 'lookaround'
  | 'backreference'
  | 'named-group'
  | 'group-modifier'
  | 'lazy-quantifier'
  | 'anchor'
  | 'word-boundary'
  | 'shorthand'
  | 'escape'
  | 'category'
  | 'surrogate'
  | 'nested-repeat'
  | 'overlapping-alternatives'
  | 'empty-repeat'
  | 'too-large';

/** Why a pattern leaves the subset every target language runs alike: RFC 9485 (I-Regexp) plus `\d`, `\uXXXX`, `(?:…)`, `^` and `$`. */
export type PatternIssue = { code: PatternIssueCode; message: string };

/** Issues that break the pattern in every engine; the others only leave the interoperable subset. */
export const BROKEN_PATTERN_CODES: ReadonlySet<PatternIssueCode> = new Set(['empty', 'line-break', 'too-long', 'invalid']);

type CharItem = { from: number; to: number } | { category: string; negated: boolean };

type CharSet = {
  negated: boolean;
  items: CharItem[];
  spelling: 'char' | 'dot' | 'digit' | 'category' | 'class';
};

type PatternNode =
  | { kind: 'set'; set: CharSet }
  | { kind: 'group'; capturing: boolean; branches: PatternNode[][] }
  | { kind: 'repeat'; node: PatternNode; min: number; max: number | undefined }
  | { kind: 'anchor'; text: '^' | '$' };

class PatternError extends Error {
  constructor(
    readonly code: PatternIssueCode,
    message: string,
  ) {
    super(message);
  }
}

// RFC 9485 IsCategory: the general categories, one or two letters.
const CATEGORIES: ReadonlySet<string> = new Set(
  'L Lu Ll Lt Lm Lo M Mn Mc Me N Nd Nl No P Pc Pd Ps Pe Pi Pf Po Z Zs Zl Zp S Sm Sc Sk So C Cc Cf Cn Co'.split(' '),
);

// SingleCharEsc of RFC 9485, plus `$` (an anchor here) and `/` (escaped in JS literals people paste).
const ESCAPABLE: ReadonlySet<string> = new Set([...'()*+-.?[\\]^{|}$/']);

const SHORTHANDS: Readonly<Record<string, string>> = {
  w: '[A-Za-z0-9_]',
  W: '[^A-Za-z0-9_]',
  s: '[ \\t\\n\\r]',
  S: '[^ \\t\\n\\r]',
  D: '[^0-9]',
};

const MAX_REPEAT = 100_000;
const MAX_DEPTH = 50;
// Rust's regex (pydantic's engine) refuses a program over its size limit; \p{..} fits only about 205 times.
const SIZE_BUDGET = 100_000;
const WEIGHT_PLAIN = 2;
const WEIGHT_WIDE = 20;
const WEIGHT_CATEGORY = 600;
const ENUMERABLE_LIMIT = 256;

const fail = (code: PatternIssueCode, message: string): never => {
  throw new PatternError(code, message);
};

const single = (code: number): CharSet => ({ negated: false, items: [{ from: code, to: code }], spelling: 'char' });

const isSurrogate = (code: number): boolean => code >= 0xd800 && code <= 0xdfff;

class PatternParser {
  private index = 0;
  private depth = 0;
  private readonly chars: number[];

  constructor(pattern: string) {
    this.chars = [...pattern].map((char) => char.codePointAt(0)!);
    if (this.chars.some(isSurrogate)) fail('surrogate', 'pattern contains a lone surrogate');
  }

  parse(): PatternNode[][] {
    const branches = this.parseBranches(true);
    if (this.index < this.chars.length) fail('syntax', 'pattern has a ")" without a matching "("');
    return branches;
  }

  private peek(offset = 0): string | undefined {
    const code = this.chars[this.index + offset];
    return code === undefined ? undefined : String.fromCodePoint(code);
  }

  private parseBranches(top: boolean): PatternNode[][] {
    const branches = [this.parseBranch(top)];
    while (this.peek() === '|') {
      this.index++;
      branches.push(this.parseBranch(top));
    }
    return branches;
  }

  private parseBranch(top: boolean): PatternNode[] {
    const nodes: PatternNode[] = [];
    if (top && this.peek() === '^') {
      nodes.push({ kind: 'anchor', text: '^' });
      this.index++;
    }
    for (let char = this.peek(); char !== undefined && char !== '|' && char !== ')'; char = this.peek()) {
      if (char === '$' && top && (this.peek(1) === undefined || this.peek(1) === '|')) {
        nodes.push({ kind: 'anchor', text: '$' });
        this.index++;
        continue;
      }
      if (char === '^' || char === '$') fail('anchor', `${char} is only allowed at the start (^) or end ($) of the pattern; write \\${char} for the character`);
      nodes.push(this.parseQuantifier(this.parseAtom()));
    }
    return nodes;
  }

  private parseAtom(): PatternNode {
    const char = this.peek()!;
    this.index++;
    switch (char) {
      case '(':
        return this.parseGroup();
      case '[':
        return { kind: 'set', set: this.parseClass() };
      case '.':
        return { kind: 'set', set: { negated: true, items: [{ from: 0x0a, to: 0x0a }, { from: 0x0d, to: 0x0d }], spelling: 'dot' } };
      case '\\':
        return { kind: 'set', set: this.parseEscape(false) };
      case '*':
      case '+':
      case '?':
        return fail('syntax', `${char} has nothing to repeat`);
      case '{':
      case '}':
      case ']':
        return fail('syntax', `write \\${char} for the character ${char}`);
      default:
        return { kind: 'set', set: single(char.codePointAt(0)!) };
    }
  }

  private parseGroup(): PatternNode {
    let capturing = true;
    if (this.peek() === '?') {
      const next = this.peek(1);
      const after = this.peek(2);
      if (next === '=' || next === '!' || (next === '<' && (after === '=' || after === '!'))) {
        fail('lookaround', 'lookahead and lookbehind such as (?=…) or (?<=…) do not run in every target language');
      }
      if (next === '<') fail('named-group', 'named groups such as (?<name>…) are not supported; write (…)');
      if (next !== ':') fail('group-modifier', 'inline flags and special groups such as (?i) or (?>…) are not supported');
      capturing = false;
      this.index += 2;
    }
    if (++this.depth > MAX_DEPTH) fail('too-large', `pattern nests groups deeper than ${MAX_DEPTH} levels`);
    const branches = this.parseBranches(false);
    this.depth--;
    if (this.peek() !== ')') fail('syntax', 'pattern has a "(" without a matching ")"');
    this.index++;
    return { kind: 'group', capturing, branches };
  }

  private readNumber(): number | undefined {
    let digits = '';
    for (let char = this.peek(); char !== undefined && char >= '0' && char <= '9'; char = this.peek()) {
      digits += char;
      this.index++;
    }
    if (digits === '') return undefined;
    const value = Number(digits);
    return value > MAX_REPEAT ? fail('too-large', `a repeat count is larger than ${MAX_REPEAT}`) : value;
  }

  private parseQuantifier(node: PatternNode): PatternNode {
    const char = this.peek();
    let min: number;
    let max: number | undefined;
    if (char === '*' || char === '+' || char === '?') {
      this.index++;
      min = char === '+' ? 1 : 0;
      max = char === '?' ? 1 : undefined;
    } else if (char === '{') {
      this.index++;
      min = this.readNumber() ?? fail('syntax', 'write a repeat as {n}, {n,} or {n,m}, or \\{ for the character');
      max = min;
      if (this.peek() === ',') {
        this.index++;
        max = this.readNumber();
      }
      if (this.peek() !== '}') fail('syntax', 'write a repeat as {n}, {n,} or {n,m}, or \\{ for the character');
      this.index++;
      if (max !== undefined && max < min) fail('syntax', `repeat {${min},${max}} has its numbers out of order`);
    } else {
      return node;
    }
    if (this.peek() === '?') fail('lazy-quantifier', 'lazy repeats such as *? or +? are not supported');
    return { kind: 'repeat', node, min, max };
  }

  private parseEscape(inClass: boolean): CharSet {
    const char = this.peek() ?? fail('syntax', 'pattern ends with a backslash');
    this.index++;
    if (char === 'd') return { negated: false, items: [{ from: 0x30, to: 0x39 }], spelling: 'digit' };
    if (char === 'p' || char === 'P') return this.parseCategory(char === 'P');
    if (char === 'n') return single(0x0a);
    if (char === 'r') return single(0x0d);
    if (char === 't') return single(0x09);
    if (char === 'u') return single(this.parseUnicodeEscape());
    if (ESCAPABLE.has(char)) return single(char.codePointAt(0)!);
    if (char >= '1' && char <= '9') return fail('backreference', 'backreferences such as \\1 do not run in every target language');
    if (char === 'k') return fail('backreference', 'backreferences such as \\k<name> do not run in every target language');
    if (SHORTHANDS[char]) return fail('shorthand', `\\${char} means different characters in each language; write ${SHORTHANDS[char]}`);
    if ((char === 'b' || char === 'B') && !inClass) return fail('word-boundary', `\\${char} (word boundary) is not supported`);
    if ('AzZG'.includes(char)) return fail('anchor', `\\${char} is not supported; use ^ and $ at the start and end`);
    return fail('escape', `\\${char} is not an escape every target language reads the same way`);
  }

  private parseUnicodeEscape(): number {
    const hex = this.chars.slice(this.index, this.index + 4).map((code) => String.fromCodePoint(code)).join('');
    // Exactly four hex digits, as \uXXXX takes them in every engine.
    if (!/^[0-9A-Fa-f]{4}$/.test(hex)) fail('syntax', 'write \\u with exactly four hex digits, as in \\u00e9');
    this.index += 4;
    const code = parseInt(hex, 16);
    return isSurrogate(code) ? fail('surrogate', `\\u${hex} is a surrogate, not a character`) : code;
  }

  private parseCategory(negated: boolean): CharSet {
    const end = this.chars.indexOf(0x7d, this.index);
    const name = this.peek() === '{' && end > 0 ? String.fromCodePoint(...this.chars.slice(this.index + 1, end)) : undefined;
    if (name === undefined || !CATEGORIES.has(name)) {
      fail('category', `\\${negated ? 'P' : 'p'} takes a Unicode general category such as {L}, {Lu} or {Nd}`);
    }
    this.index = end + 1;
    return { negated: false, items: [{ category: name!, negated }], spelling: 'category' };
  }

  private parseClassAtom(): CharSet {
    const char = this.peek()!;
    this.index++;
    return char === '\\' ? this.parseEscape(true) : single(char.codePointAt(0)!);
  }

  private parseClass(): CharSet {
    const negated = this.peek() === '^';
    if (negated) this.index++;
    if (this.peek() === ']') fail('syntax', 'a character class needs at least one character');
    const items: CharItem[] = [];
    for (;;) {
      const char = this.peek() ?? fail('syntax', 'pattern has a "[" without a matching "]"');
      if (char === ']') break;
      const start = this.parseClassAtom();
      const isRange = this.peek() === '-' && this.peek(1) !== undefined && this.peek(1) !== ']';
      if (!isRange) {
        items.push(...start.items);
        continue;
      }
      this.index++;
      const end = this.parseClassAtom();
      const from = start.spelling === 'char' ? (start.items[0] as { from: number }).from : undefined;
      const to = end.spelling === 'char' ? (end.items[0] as { from: number }).from : undefined;
      if (from === undefined || to === undefined) fail('syntax', 'a range in [...] must run from one character to another; write \\- for a dash');
      if (to! < from!) fail('syntax', 'a range in [...] has its ends out of order');
      items.push({ from: from!, to: to! });
    }
    this.index++;
    return { negated, items, spelling: 'class' };
  }
}

const categoryMatchers = new Map<string, RegExp>();

function testCategory(category: string, code: number): boolean {
  let matcher = categoryMatchers.get(category);
  if (!matcher) {
    // One general category, matched against a single code point.
    matcher = new RegExp(`^\\p{${category}}$`, 'u');
    categoryMatchers.set(category, matcher);
  }
  return matcher.test(String.fromCodePoint(code));
}

function hasChar(set: CharSet, code: number): boolean {
  const inItems = set.items.some((item) =>
    'from' in item ? code >= item.from && code <= item.to : testCategory(item.category, code) !== item.negated,
  );
  return inItems !== set.negated;
}

function listChars(set: CharSet): number[] | undefined {
  if (set.negated) return undefined;
  const codes: number[] = [];
  for (const item of set.items) {
    if (!('from' in item) || codes.length + item.to - item.from >= ENUMERABLE_LIMIT) return undefined;
    for (let code = item.from; code <= item.to; code++) codes.push(code);
  }
  return codes;
}

const listCategories = (set: CharSet): string[] | undefined =>
  !set.negated && set.items.every((item) => 'category' in item && !item.negated)
    ? set.items.map((item) => (item as { category: string }).category)
    : undefined;

// General categories partition Unicode: L and N share nothing, L and Lu do.
function isOverlapping(a: CharSet, b: CharSet): boolean {
  const listed = listChars(a);
  if (listed) return listed.some((code) => hasChar(b, code));
  const other = listChars(b);
  if (other) return other.some((code) => hasChar(a, code));
  const left = listCategories(a);
  const right = listCategories(b);
  if (!left || !right) return true;
  return left.some((one) => right.some((two) => one.startsWith(two) || two.startsWith(one)));
}

function isNullable(node: PatternNode): boolean {
  switch (node.kind) {
    case 'set':
      return false;
    case 'anchor':
      return true;
    case 'group':
      return node.branches.some((branch) => branch.every(isNullable));
    case 'repeat':
      return node.min === 0 || isNullable(node.node);
  }
}

function collectFirstSets(nodes: PatternNode[]): CharSet[] {
  const sets: CharSet[] = [];
  for (const node of nodes) {
    if (node.kind === 'set') sets.push(node.set);
    if (node.kind === 'group') sets.push(...node.branches.flatMap(collectFirstSets));
    if (node.kind === 'repeat') sets.push(...collectFirstSets([node.node]));
    if (!isNullable(node)) break;
  }
  return sets;
}

function collectNodes(node: PatternNode): PatternNode[] {
  if (node.kind === 'group') return [node, ...node.branches.flat().flatMap(collectNodes)];
  if (node.kind === 'repeat') return [node, ...collectNodes(node.node)];
  return [node];
}

// A set every iteration must pass, whose characters appear nowhere else in the group: it fixes where an iteration ends.
function hasSeparator(branch: PatternNode[], group: PatternNode): boolean {
  const others = collectNodes(group);
  return branch.some((candidate) => {
    if (candidate.kind !== 'set') return false;
    const codes = listChars(candidate.set);
    if (!codes) return false;
    return others.every(
      (other) => other === candidate || other.kind !== 'set' || codes.every((code) => !hasChar(other.set, code)),
    );
  });
}

// OWASP's evil regex: a repeated group that holds a repeat, or alternatives that overlap, or that can match nothing.
function checkRepeat(node: Extract<PatternNode, { kind: 'repeat' }>): void {
  const group = node.node;
  if (group.kind !== 'group' || (node.max !== undefined && node.max <= 1)) return;
  if (node.max === undefined && isNullable(group)) {
    fail('empty-repeat', 'a repeated group must not match empty text, as (a?)+ does; it can take exponential time');
  }
  const firsts = group.branches.map(collectFirstSets);
  firsts.forEach((sets, index) => {
    const later = firsts.slice(index + 1).flat();
    if (sets.some((set) => later.some((other) => isOverlapping(set, other)))) {
      fail('overlapping-alternatives', 'the alternatives of a repeated group must start differently, unlike (a|ab)+; it can take exponential time');
    }
  });
  const varies = collectNodes(group).some((inner) => inner.kind === 'repeat' && inner.min !== inner.max);
  if (varies && !group.branches.every((branch) => hasSeparator(branch, group))) {
    fail('nested-repeat', 'a repeat inside a repeated group needs a separator, as in ([a-z]+,)*; (a+)+ can take exponential time');
  }
}

function weighSet(set: CharSet): number {
  if (set.items.some((item) => 'category' in item)) return WEIGHT_CATEGORY;
  if (set.negated || set.items.some((item) => 'to' in item && item.to > 0x7f && item.from !== item.to)) return WEIGHT_WIDE;
  return WEIGHT_PLAIN;
}

function measureCost(nodes: PatternNode[], copies: number): number {
  let cost = 0;
  for (const node of nodes) {
    if (node.kind === 'set') cost += weighSet(node.set) * copies;
    if (node.kind === 'group') cost += node.branches.reduce((sum, branch) => sum + measureCost(branch, copies), 0);
    if (node.kind === 'repeat') {
      checkRepeat(node);
      cost += measureCost([node.node], Math.min(copies * (node.max ?? Math.max(node.min, 1)), SIZE_BUDGET + 1));
    }
    if (cost > SIZE_BUDGET) fail('too-large', 'pattern is too large for every target language; lower its repeat counts');
  }
  return cost;
}

function parsePattern(pattern: string): PatternNode[][] {
  if (pattern.length === 0) fail('empty', 'pattern is empty');
  if (pattern.length > PATTERN_MAX_LENGTH) fail('too-long', `pattern is longer than ${PATTERN_MAX_LENGTH} characters`);
  // U+000A, U+000D, U+2028 and U+2029: each ends a line, and with it a literal, in both languages.
  if (/[\n\r\u2028\u2029]/.test(pattern)) fail('line-break', 'pattern contains a line break');
  try {
    new RegExp(pattern);
  } catch (error) {
    fail('invalid', `pattern does not compile: ${(error as Error).message}`);
  }
  const branches = new PatternParser(pattern).parse();
  measureCost(branches.flat(), 1);
  return branches;
}

/** Why a stored pattern does not run alike in every target language, or undefined when it does. */
export function findPatternIssue(pattern: string): PatternIssue | undefined {
  try {
    parsePattern(pattern);
    return undefined;
  } catch (error) {
    if (error instanceof PatternError) return { code: error.code, message: error.message };
    throw error;
  }
}

const hex = (code: number, width: number): string => code.toString(16).padStart(width, '0');

function formatControl(code: number): string | undefined {
  if (code === 0x0a) return '\\n';
  if (code === 0x0d) return '\\r';
  if (code === 0x09) return '\\t';
  if (code < 0x20 || code === 0x7f) return `\\x${hex(code, 2)}`;
  if (code === 0x2028 || code === 0x2029) return `\\u${hex(code, 4)}`;
  return undefined;
}

// Outside a class these mean something in some engine; ECMAScript's u flag refuses a bare ] or }.
const SYNTAX_OUTSIDE: ReadonlySet<string> = new Set([...'\\^$.|?*+()[]{}']);
// Inside a class: Rust reads [ as a nested class and &&, ~~, -- as set operations; JS's u flag refuses \& and \~.
const SYNTAX_INSIDE: ReadonlySet<string> = new Set([...'\\[]^-']);

function formatChar(code: number, inClass: boolean): string {
  const control = formatControl(code);
  if (control) return control;
  const char = String.fromCodePoint(code);
  if ((inClass ? SYNTAX_INSIDE : SYNTAX_OUTSIDE).has(char)) return `\\${char}`;
  if (inClass && (char === '&' || char === '~')) return `\\x${hex(code, 2)}`;
  return char;
}

function formatItem(item: CharItem): string {
  if ('category' in item) return `\\${item.negated ? 'P' : 'p'}{${item.category}}`;
  const from = formatChar(item.from, true);
  return item.from === item.to ? from : `${from}-${formatChar(item.to, true)}`;
}

function formatSet(set: CharSet): string {
  switch (set.spelling) {
    case 'char':
      return formatChar((set.items[0] as { from: number }).from, false);
    case 'dot':
      return '[^\\n\\r]';
    case 'digit':
      return '[0-9]';
    case 'category':
      return formatItem(set.items[0]!);
    case 'class':
      return `[${set.negated ? '^' : ''}${set.items.map(formatItem).join('')}]`;
  }
}

const formatBranches = (branches: PatternNode[][]): string =>
  branches.map((branch) => branch.map(formatNode).join('')).join('|');

function formatNode(node: PatternNode): string {
  switch (node.kind) {
    case 'anchor':
      return node.text;
    case 'set':
      return formatSet(node.set);
    case 'group':
      return `${node.capturing ? '(' : '(?:'}${formatBranches(node.branches)})`;
    case 'repeat': {
      const { min, max } = node;
      const body = formatNode(node.node);
      if (min === 0 && max === undefined) return `${body}*`;
      if (min === 1 && max === undefined) return `${body}+`;
      if (min === 0 && max === 1) return `${body}?`;
      if (max === undefined) return `${body}{${min},}`;
      return min === max ? `${body}{${min}}` : `${body}{${min},${max}}`;
    }
  }
}

/**
 * The pattern as ECMAScript (with the u flag) and Rust's regex read it alike: `\d` becomes [0-9]
 * and `.` becomes [^\n\r], as RFC 9485 section 5 maps them. Throws for a pattern with an issue.
 */
export function translatePattern(pattern: string): string {
  try {
    return formatBranches(parsePattern(pattern));
  } catch (error) {
    if (error instanceof PatternError) throw new Error(`Pattern ${JSON.stringify(pattern)}: ${error.message}`);
    throw error;
  }
}
