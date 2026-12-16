import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pluginManifestJsonSchema } from '../src/json-schema';

const dir = new URL('../schema/', import.meta.url);
const target = fileURLToPath(new URL('plugin-manifest.schema.json', dir));
mkdirSync(dir, { recursive: true });
writeFileSync(target, `${JSON.stringify(pluginManifestJsonSchema(), null, 2)}\n`);
console.log(`wrote ${target}`);
