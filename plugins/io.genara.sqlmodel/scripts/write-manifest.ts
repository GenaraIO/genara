import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { manifestSource } from '../src/manifest';

const target = fileURLToPath(new URL('../plugin.json', import.meta.url));
writeFileSync(target, `${JSON.stringify(manifestSource, null, 2)}\n`);
console.log(`wrote ${target}`);
