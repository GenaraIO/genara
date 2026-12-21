import { afterEach, describe, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { checkIconBytes, readPluginIcons } from '../src/plugins/icons';

/** The start of a PNG: the signature and the IHDR chunk with the sides; the checks read no further. */
const png = (width: number, height = width, size = 64): Uint8Array => {
  const bytes = new Uint8Array(Math.max(size, 33));
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
  const view = new DataView(bytes.buffer);
  view.setUint32(16, width);
  view.setUint32(20, height);
  return bytes;
};

const code = (run: () => unknown): string | undefined => {
  try {
    run();
    return undefined;
  } catch (error) {
    return (error as { code?: string }).code;
  }
};

describe('an icon file, checked as the registry checks it', () => {
  it('takes a square PNG of 128 to 1024 px up to 100 KB', () => {
    expect(code(() => checkIconBytes(png(128), 'a.png'))).toBeUndefined();
    expect(code(() => checkIconBytes(png(1024, 1024, 100 * 1024), 'a.png'))).toBeUndefined();
  });

  it('refuses what is no PNG, SVG bytes behind a .png name included', () => {
    expect(code(() => checkIconBytes(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'a.png'))).toBe('ERR_ICON_TYPE');
  });

  it('refuses a picture that is not square, too small, too big or too heavy', () => {
    expect(code(() => checkIconBytes(png(256, 128), 'a.png'))).toBe('ERR_ICON_NOT_SQUARE');
    expect(code(() => checkIconBytes(png(64), 'a.png'))).toBe('ERR_ICON_TOO_SMALL');
    expect(code(() => checkIconBytes(png(2048), 'a.png'))).toBe('ERR_ICON_TOO_LARGE');
    expect(code(() => checkIconBytes(png(256, 256, 100 * 1024 + 1), 'a.png'))).toBe('ERR_ICON_TOO_LARGE');
    expect(code(() => checkIconBytes(png(256).subarray(0, 20), 'a.png'))).toBe('ERR_ICON_MALFORMED');
  });
});

describe('the icon files of a plugin for /publish', () => {
  let dir = '';
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const plugin = (): string => {
    dir = mkdtempSync(path.join(tmpdir(), 'genara-icons-'));
    mkdirSync(path.join(dir, 'assets'));
    writeFileSync(path.join(dir, 'assets', 'icon.png'), png(256));
    return dir;
  };

  it('sends a named file as base64 PNG, and nothing for a built-in name', () => {
    const root = plugin();
    const icons = readPluginIcons(root, { icon: 'assets/icon.png', iconDark: 'assets/icon.png' });
    expect(icons.icon?.mediaType).toBe('image/png');
    expect(Buffer.from(icons.icon!.data, 'base64')).toEqual(Buffer.from(png(256)));
    expect(icons.iconDark).toEqual(icons.icon);
    expect(readPluginIcons(root, { icon: 'nestjs' })).toEqual({});
    expect(readPluginIcons(root, {})).toEqual({});
  });

  it('refuses a missing file, an SVG and a link out of the plugin folder', () => {
    const root = plugin();
    expect(code(() => readPluginIcons(root, { icon: 'assets/nope.png' }))).toBe('ERR_ICON_MISSING');
    expect(code(() => readPluginIcons(root, { icon: 'assets/icon.svg' }))).toBe('ERR_ICON_TYPE');
    const outside = mkdtempSync(path.join(tmpdir(), 'genara-outside-'));
    writeFileSync(path.join(outside, 'x.png'), png(256));
    symlinkSync(path.join(outside, 'x.png'), path.join(root, 'link.png'));
    expect(code(() => readPluginIcons(root, { iconDark: 'link.png' }))).toBe('ERR_ICON_MISSING');
    rmSync(outside, { recursive: true, force: true });
  });
});
