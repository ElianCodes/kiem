#!/usr/bin/env node
import { main } from 'kiem/cli'
const args = process.argv.slice(2)
const wizard = async input => (await import('./wizard.mjs')).wizard(input)
await main(args[0] === '--version' || args[0] === '-v' ? args : ['create', ...args], wizard)
