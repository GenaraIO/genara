import { describe, expect, it } from 'bun:test';
import { terminalWidth, wrapText } from '../src/wrap';

describe('wrapText', () => {
  it('keeps lines that fit and text without a width', () => {
    expect(wrapText('short line\n  --json  print', 40)).toBe('short line\n  --json  print');
    expect(wrapText('a '.repeat(100), undefined)).toBe('a '.repeat(100));
  });

  it('breaks a paragraph at spaces, no piece wider than the width', () => {
    const text = 'Builds the plugin of the folder, the one its plugin.json names, and uploads its version unless the catalog has it already.';
    const lines = wrapText(text, 40).split('\n');
    expect(lines.length).toBeGreaterThan(2);
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(40);
    expect(lines.join(' ')).toBe(text);
  });

  it('continues a two-column line below its second column and keeps the gap', () => {
    const lines = wrapText('  --json        print the result as JSON on stdout; errors become JSON on stderr', 50).split('\n');
    expect(lines[0]).toStartWith('  --json        print');
    for (const line of lines.slice(1)) expect(line).toMatch(/^ {16}\S/);
  });

  it('continues a list item below its text and keeps a word longer than the line whole', () => {
    expect(wrapText('  - alpha beta gamma delta epsilon', 30)).toBe('  - alpha beta gamma delta\n    epsilon');
    expect(wrapText('x https://example.com/a/very/long/path', 10)).toBe('x\nhttps://example.com/a/very/long/path');
  });

  it('breaks only on a terminal', () => {
    expect(terminalWidth({ isTTY: true, columns: 60 })).toBe(60);
    expect(terminalWidth({ isTTY: false, columns: 60 })).toBeUndefined();
    expect(terminalWidth({})).toBeUndefined();
  });
});

describe('wrapText of a label', () => {
  it('continues a hint below its text', () => {
    expect(wrapText('hint: Did you mean `genara link`? Run `genara help`', 30)).toBe('hint: Did you mean `genara\n      link`? Run `genara help`');
  });
});
