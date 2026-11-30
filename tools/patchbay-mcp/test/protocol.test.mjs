import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeRoot, rm } from './helpers.mjs';

const entry = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'index.mjs');

/** Spawn the real server, send raw lines, return parsed stdout lines and stderr text. */
async function session(lines, env = {}) {
  const child = spawn(process.execPath, [entry], { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (err += d));
  const exited = new Promise((resolve) => child.on('close', resolve));
  for (const l of lines) child.stdin.write((typeof l === 'string' ? l : JSON.stringify(l)) + '\n');
  child.stdin.end();
  await exited;
  return { stdout: out, stderr: err, messages: out.split('\n').filter(Boolean).map((l) => JSON.parse(l)) };
}

test('handshake echoes protocolVersion, ignores notifications, answers ping and tools/list', async () => {
  const { messages, stderr, stdout } = await session([
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 't', version: '1' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: 2, method: 'ping' },
    { jsonrpc: '2.0', id: 3, method: 'tools/list' },
  ]);
  assert.equal(messages.length, 3, 'notification must not get a reply');
  assert.equal(messages[0].id, 1);
  assert.equal(messages[0].result.protocolVersion, '2025-03-26');
  assert.deepEqual(messages[0].result.serverInfo.name, 'patchbay-visual-gate');
  assert.ok(messages[0].result.capabilities.tools);
  assert.deepEqual(messages[1].result, {});
  const names = messages[2].result.tools.map((t) => t.name).sort();
  assert.deepEqual(names, ['audit_animation_performance', 'check_asset_budget', 'verify_wcag_palette']);
  for (const t of messages[2].result.tools) assert.equal(t.inputSchema.type, 'object');
  assert.match(stderr, /ready/);
  assert.ok(!stdout.includes('[patchbay-visual-gate]'), 'logs must stay off stdout');
});

test('JSON-RPC errors: parse error, unknown method, unknown tool', async () => {
  const { messages } = await session([
    '{not json',
    { jsonrpc: '2.0', id: 'a', method: 'nope' },
    { jsonrpc: '2.0', id: 'b', method: 'tools/call', params: { name: 'nope', arguments: {} } },
    { jsonrpc: '2.0', id: 'c', method: 'tools/call', params: { name: 'check_asset_budget', arguments: [] } },
  ]);
  assert.equal(messages[0].error.code, -32700);
  assert.equal(messages[0].id, null);
  assert.equal(messages[1].error.code, -32601);
  assert.equal(messages[2].error.code, -32602);
  assert.equal(messages[3].error.code, -32602);
});

test('tool failures come back as isError results, not protocol errors', async () => {
  const root = await makeRoot({ 'a.css': 'a{}' });
  try {
    const { messages } = await session(
      [
        { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'audit_animation_performance', arguments: { filePath: 'missing.css' } } },
        { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'audit_animation_performance', arguments: { filePath: '../..' } } },
        { jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'audit_animation_performance', arguments: { filePath: 'a.css' } } },
      ],
      { PATCHBAY_MCP_ROOT: root },
    );
    assert.equal(messages[0].result.isError, true);
    assert.match(messages[0].result.content[0].text, /not found/i);
    assert.equal(messages[1].result.isError, true);
    assert.match(messages[1].result.content[0].text, /outside/i);
    assert.equal(messages[2].result.isError, undefined);
    assert.equal(messages[2].result.structuredContent.status, 'pass');
    assert.equal(JSON.parse(messages[2].result.content[0].text).status, 'pass');
  } finally {
    await rm(root);
  }
});
