// The documentation page at GET /docs (Scalar).
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { createDialogRouter } = require('../router');
const { SCALAR_URL, SCALAR_INTEGRITY } = require('../docs');

const store = { list: async () => [], get: async () => null };
let server;
let origin;

before(async () => {
  const app = express();
  app.use('/api/v1/dialogs', createDialogRouter({ store }));
  app.use('/utan-docs', createDialogRouter({ store, docs: false }));
  await new Promise((resolve) => { server = app.listen(0, resolve); });
  origin = `http://localhost:${server.address().port}`;
});

after(() => server.close());

test('the page loads a pinned Scalar with an integrity hash and points at the mounted document', async () => {
  const res = await fetch(`${origin}/api/v1/dialogs/docs`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^text\/html/);
  const html = await res.text();
  assert.match(SCALAR_URL, /@\d+\.\d+\.\d+\//, 'exact version');
  assert.ok(html.includes(`src="${SCALAR_URL}" integrity="${SCALAR_INTEGRITY}"`));
  assert.ok(html.includes('data-url="/api/v1/dialogs/openapi.json"'));
  assert.ok(html.includes('src="/api/v1/dialogs/docs.js"'));
});

test('the page has a CSP without inline scripts', async () => {
  const csp = (await fetch(`${origin}/api/v1/dialogs/docs`)).headers.get('content-security-policy');
  assert.match(csp, /script-src 'self' https:\/\/cdn\.jsdelivr\.net;/);
  assert.match(csp, /connect-src 'self'/);
  assert.match(csp, /frame-ancestors 'none'/);
});

test('the script is served and the document is still reachable', async () => {
  const js = await fetch(`${origin}/api/v1/dialogs/docs.js`);
  assert.equal(js.status, 200);
  assert.match(js.headers.get('content-type'), /javascript/);
  assert.match(await js.text(), /Scalar\.createApiReference/);
  assert.equal((await fetch(`${origin}/api/v1/dialogs/openapi.json`)).status, 200);
});

test('docs: false turns the page off, and "docs" is then an ordinary id', async () => {
  assert.equal((await fetch(`${origin}/utan-docs/docs`)).status, 404);
});
