// Gives every plugin under plugins/ its picture as PNG files, which genara plugin publish and the catalog workflow send to the
// registry with the bundle (packages/core/src/plugins/icons.ts):
//   bun scripts/plugin-icons.ts [plugin ...]   (default: every plugin whose manifest still names a built-in icon)
// A plugin whose manifest.icon is a built-in name (a simple-icons slug or a lucide name) gets assets/icon.png and
// assets/icon-dark.png drawn from that mark, and its manifest (plugin.json, and src/manifest.ts where it has one) names
// the two files instead. A plugin that names files already is left alone.
//
// The colours are those the studio draws the built-in marks with: a brand mark in its brand colour, on dark backgrounds
// a light grey when the brand colour is too dark to see (PluginIcon.tsx, DARK_MARK_LUMINANCE); a lucide symbol in the
// neutral pair of plugins/prisma/assets.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import { checkIconBytes, isIconPath } from '../packages/core/src/plugins/icons';

const root = path.resolve(import.meta.dir, '..');
const SIDE = 256;
const ICON = 'assets/icon.png';
const ICON_DARK = 'assets/icon-dark.png';
const NEUTRAL = { light: '#2d3748', dark: '#e6edf3' };
const DARK_MARK_LUMINANCE = 0.12;

type SimpleIcon = { slug: string; hex: string; path: string };
const BRANDS = new Map((Object.values(simpleIcons) as SimpleIcon[]).filter((icon) => typeof icon?.slug === 'string').map((icon) => [icon.slug, icon]));

function luminance(hex: string): number {
  const [red, green, blue] = [0, 2, 4].map((offset) => {
    const channel = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
}

const escape = (value: string): string => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** The two SVGs of a mark, light and dark: a brand fills a 24 box edge to edge, so it gets more margin than a lucide symbol. */
async function drawMark(name: string): Promise<{ light: string; dark: string }> {
  const brand = BRANDS.get(name);
  if (brand) {
    const svg = (fill: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-3 -3 30 30"><path fill="${fill}" d="${escape(brand.path)}"/></svg>`;
    const color = `#${brand.hex.toLowerCase()}`;
    return { light: svg(color), dark: svg(luminance(brand.hex) < DARK_MARK_LUMINANCE ? NEUTRAL.dark : color) };
  }
  const file = path.join(root, 'node_modules', 'lucide-react', 'dist', 'esm', 'icons', `${name}.js`);
  if (!existsSync(file)) throw new Error(`${name} is neither a simple-icons slug nor a lucide name`);
  const { __iconNode: nodes } = (await import(file)) as { __iconNode: [string, Record<string, string>][] };
  const body = nodes.map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).filter(([key]) => key !== 'key').map(([key, value]) => `${key}="${escape(String(value))}"`).join(' ')}/>`).join('');
  const svg = (stroke: string) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-1 -1 26 26" fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  return { light: svg(NEUTRAL.light), dark: svg(NEUTRAL.dark) };
}

const render = async (svg: string): Promise<Buffer> => sharp(Buffer.from(svg), { density: 1200 }).resize(SIDE, SIDE).png({ compressionLevel: 9 }).toBuffer();

/**
 * manifest.icon becomes the light file and iconDark the dark one, in plugin.json and in src/manifest.ts: the icon line is
 * replaced in place, so a hand-formatted manifest keeps its layout.
 */
function pointManifests(dir: string): void {
  const files: [string, RegExp][] = [
    [path.join(dir, 'plugin.json'), /^(\s*)"(icon)": (")[^"]+",$/m],
    [path.join(dir, 'src', 'manifest.ts'), /^(\s*)(icon): (['"])[^'"]+\3,$/m],
  ];
  for (const [file, pattern] of files) {
    if (!existsSync(file)) continue;
    const text = readFileSync(file, 'utf8');
    if (!pattern.test(text)) throw new Error(`${path.relative(root, file)} has no icon line to point at the files`);
    const key = (name: string, quoted: boolean) => (quoted ? `"${name}"` : name);
    writeFileSync(
      file,
      text.replace(pattern, (line, indent: string, _icon: string, quote: string) => {
        const quoted = line.trimStart().startsWith('"');
        return `${indent}${key('icon', quoted)}: ${quote}${ICON}${quote},\n${indent}${key('iconDark', quoted)}: ${quote}${ICON_DARK}${quote},`;
      }),
    );
  }
}

const plugins = path.join(root, 'plugins');
const named = process.argv.slice(2);
const dirs = (named.length > 0 ? named : readdirSync(plugins)).map((name) => path.join(plugins, name)).filter((dir) => existsSync(path.join(dir, 'plugin.json')));
for (const dir of dirs) {
  const { icon } = JSON.parse(readFileSync(path.join(dir, 'plugin.json'), 'utf8')) as { icon?: string };
  if (icon === undefined || isIconPath(icon)) continue;
  const mark = await drawMark(icon);
  mkdirSync(path.join(dir, 'assets'), { recursive: true });
  for (const [file, svg] of [[ICON, mark.light], [ICON_DARK, mark.dark]] as const) {
    const bytes = await render(svg);
    // Checked as the registry checks it, so a file it would refuse never lands in a plugin.
    checkIconBytes(new Uint8Array(bytes), file);
    writeFileSync(path.join(dir, file), bytes);
  }
  pointManifests(dir);
  console.log(`${path.basename(dir)}: ${icon} → ${ICON}, ${ICON_DARK}`);
}
