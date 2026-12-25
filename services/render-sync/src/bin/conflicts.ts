#!/usr/bin/env node
import { run } from '../program.js';

await run(["conflicts", ...process.argv.slice(2)]);
