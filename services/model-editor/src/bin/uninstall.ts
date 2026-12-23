#!/usr/bin/env node
// The word `uninstall` of this package: the plugins of the project (src/install.ts).
import { run } from '../program.js';

await run(["uninstall", ...process.argv.slice(2)]);
