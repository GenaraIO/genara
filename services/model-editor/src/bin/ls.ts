#!/usr/bin/env node
// The word `ls` of this package: the plugins of the project (src/install.ts).
import { run } from '../program.js';

await run(["ls", ...process.argv.slice(2)]);
