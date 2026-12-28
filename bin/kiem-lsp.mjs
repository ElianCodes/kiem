#!/usr/bin/env node
import { main } from '../lib/cli.js'
await main(['lsp', ...process.argv.slice(2)])
