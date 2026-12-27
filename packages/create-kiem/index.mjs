#!/usr/bin/env node
import { main } from 'kiem/cli'
const args = process.argv.slice(2)
await main(args[0] === '--version' || args[0] === '-v' ? args : ['create', ...args])
