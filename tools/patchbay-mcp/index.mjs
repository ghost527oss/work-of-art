#!/usr/bin/env node
// patchbay-visual-gate: stdio MCP server (newline-delimited JSON-RPC 2.0).
// Protocol messages go to stdout only. Logs go to stderr.
import readline from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from './lib/server.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
// Default root is the repo root (two levels up), independent of the client's working directory.
const root = process.env.PATCHBAY_MCP_ROOT ? path.resolve(process.env.PATCHBAY_MCP_ROOT) : path.resolve(here, '..', '..');
const log = (m) => process.stderr.write(`[patchbay-visual-gate] ${m}\n`);

const server = createServer({ root, log });
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

// Process messages one at a time so replies keep the order of requests.
let queue = Promise.resolve();
rl.on('line', (line) => {
  queue = queue.then(async () => {
    try {
      const out = await server.handleLine(line);
      if (out) process.stdout.write(out + '\n');
    } catch (err) {
      log(`unhandled: ${err?.stack ?? err}`);
    }
  });
});
rl.on('close', () => {
  void queue.then(() => process.exit(0));
});
process.on('uncaughtException', (err) => log(`uncaught: ${err?.stack ?? err}`));

log(`ready (root=${root})`);
