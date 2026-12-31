#!/usr/bin/env node
import { main } from './main.js';
process.removeAllListeners('warning');
process.exit(await main(process.argv.slice(2)));
