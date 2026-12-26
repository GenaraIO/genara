#!/usr/bin/env node
import { run } from '../program.js';

await run(["resolve", ...process.argv.slice(2)]);
