import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';

// A plugin's picture as a file: manifest.icon names a PNG in the plugin folder (or a built-in name), iconDark always a
// file. genara plugin publish checks them as the registry does (plugin-service, registry-store/icon.ts) and sends them along,
// so a wrong file fails here with the registry's own code, before anything is built or uploaded. PNG only: an SVG can
// carry script (Open VSX, CVE-2026-4983).

/** One icon file as POST /publish takes it, next to version, manifest and bundle. */
export type IconUpload = { mediaType: 'image/png'; data: string };
export type PluginIcons = { icon?: IconUpload; iconDark?: IconUpload };

/** The registry's limits: at most 100 KB, square, 128 to 1024 px a side. */
export const ICON_LIMITS = { maxBytes: 100 * 1024, minSide: 128, maxSide: 1024 } as const;

export type IconCode = 'ERR_ICON_TYPE' | 'ERR_ICON_TOO_LARGE' | 'ERR_ICON_TOO_SMALL' | 'ERR_ICON_NOT_SQUARE' | 'ERR_ICON_MALFORMED' | 'ERR_ICON_MISSING';

export class PluginIconError extends Error {
  constructor(
    readonly code: IconCode,
    message: string,
  ) {
    super(`${code}: ${message}`);
    this.name = 'PluginIconError';
  }
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** A manifest icon ending in .png or .svg names a file; anything else is a built-in name (the registry reads it so). */
export const isIconPath = (value: unknown): value is string => typeof value === 'string' && /\.(png|svg)$/i.test(value);

/**
 * Checks the bytes of an icon as the registry does, in its order: size, type by the bytes, then the picture's sides from
 * the PNG header (IHDR, the first chunk). Throws with the registry's code.
 */
export function checkIconBytes(bytes: Uint8Array, name: string): void {
  if (bytes.length === 0) throw new PluginIconError('ERR_ICON_MALFORMED', `${name} is empty`);
  if (bytes.length > ICON_LIMITS.maxBytes) throw new PluginIconError('ERR_ICON_TOO_LARGE', `${name} has ${Math.ceil(bytes.length / 1024)} KB, at most ${ICON_LIMITS.maxBytes / 1024} KB are allowed`);
  if (!PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)) throw new PluginIconError('ERR_ICON_TYPE', `${name} is no PNG; an icon file must be a PNG (SVG is refused)`);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 24 || String.fromCharCode(...bytes.subarray(12, 16)) !== 'IHDR') throw new PluginIconError('ERR_ICON_MALFORMED', `${name} has no PNG header`);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  if (width !== height) throw new PluginIconError('ERR_ICON_NOT_SQUARE', `${name} is ${width}×${height} px, an icon must be square`);
  if (width < ICON_LIMITS.minSide) throw new PluginIconError('ERR_ICON_TOO_SMALL', `${name} is ${width}×${height} px, at least ${ICON_LIMITS.minSide} px are needed`);
  if (width > ICON_LIMITS.maxSide) throw new PluginIconError('ERR_ICON_TOO_LARGE', `${name} is ${width}×${height} px, at most ${ICON_LIMITS.maxSide} px are allowed`);
}

/** The bytes of an icon file the manifest names, which must stay inside the plugin folder, links included. */
function readIconFile(pluginDir: string, file: string): Uint8Array {
  const full = path.resolve(pluginDir, file);
  if (!existsSync(full) || !statSync(full).isFile()) throw new PluginIconError('ERR_ICON_MISSING', `plugin.json names ${file}, but the plugin folder has no such file`);
  const root = realpathSync(pluginDir);
  const real = realpathSync(full);
  if (real !== root && !real.startsWith(root + path.sep)) throw new PluginIconError('ERR_ICON_MISSING', `${file} points outside the plugin folder`);
  return new Uint8Array(readFileSync(real));
}

/** The icon files a manifest names, checked and ready for /publish; a built-in icon name sends none. */
export function readPluginIcons(pluginDir: string, manifest: { icon?: string; iconDark?: string }): PluginIcons {
  const icons: PluginIcons = {};
  for (const key of ['icon', 'iconDark'] as const) {
    const file = manifest[key];
    if (file === undefined || (key === 'icon' && !isIconPath(file))) continue;
    if (/\.svg$/i.test(file)) throw new PluginIconError('ERR_ICON_TYPE', `${key} names ${file}; an icon file must be a PNG (SVG is refused)`);
    const bytes = readIconFile(pluginDir, file);
    checkIconBytes(bytes, file);
    icons[key] = { mediaType: 'image/png', data: Buffer.from(bytes).toString('base64') };
  }
  return icons;
}
