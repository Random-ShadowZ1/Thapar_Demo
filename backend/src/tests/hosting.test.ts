import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createApp } from '../app.js';

test('Single-service production routes serve the SPA without swallowing API or asset errors', async t => {
  const directory = await mkdtemp(path.join(tmpdir(), 'relaynova-hosting-'));
  await mkdir(path.join(directory, 'assets'));
  await writeFile(path.join(directory, 'index.html'), '<!doctype html><div id="root">hosting-test</div>');
  await writeFile(path.join(directory, 'assets', 'app-abc.js'), 'window.test = true;');
  await writeFile(path.join(directory, 'sw.js'), '// worker');
  const server = createApp({ serveFrontend: true, frontendDist: directory }).listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  t.after(async () => {
    await new Promise<void>(resolve => server.close(() => resolve()));
    assert.ok(path.resolve(directory).startsWith(path.resolve(tmpdir()) + path.sep));
    await rm(directory, { recursive: true, force: true });
  });
  for (const route of ['/', '/patients', '/sync-lab', '/conflicts', '/metrics', '/settings']) {
    const response = await fetch(base + route, { headers: { Accept: 'text/html' } });
    assert.equal(response.status, 200, route);
    assert.match(await response.text(), /hosting-test/);
    assert.match(response.headers.get('cache-control') || '', /no-cache/);
  }
  for (const route of ['/api/unknown', '/api', '/health/unknown', '/assets/missing.js', '/missing.png']) {
    assert.equal((await fetch(base + route, { headers: { Accept: 'text/html' } })).status, 404, route);
  }
  const health = await fetch(base + '/health').then(response => response.json());
  assert.equal(health.data.status, 'healthy');
  assert.match((await fetch(base + '/assets/app-abc.js')).headers.get('cache-control') || '', /immutable/);
  assert.match((await fetch(base + '/sw.js')).headers.get('cache-control') || '', /no-cache/);
});
