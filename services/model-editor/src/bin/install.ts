#!/usr/bin/env node
// The word `install` of this package: the plugins of the project (src/install.ts).
import { run } from '../program.js';

await run(["install", ...process.argv.slice(2)]);
