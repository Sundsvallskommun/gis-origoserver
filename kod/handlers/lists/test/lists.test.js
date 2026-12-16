// API:t för värdelistorna med lagring i minnet och en falsk AD-kontroll. Varje svar kontrolleras
// mot OpenAPI-dokumentet (validate_responses: "strict" ger 500 vid avvikelse).
//   npm run test:lists
// pg-store testas mot en riktig databas om LISTS_TEST_PG är satt, t.ex.
//   LISTS_TEST_PG=postgres://postgres:pw@localhost:5432/postgres npm run test:lists
// Den skapar och tar bort ett eget schema.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const express = require('express');
const lists = require('..');
const { createMemoryStore } = require('../stores/memory-store');
const OpenAPISchemaValidator = require('openapi-schema-validator').default;
const { SCALAR_URL, SCALAR_INTEGRITY } = require('../../dialogkarta/docs');

const adOptions = [];

// "Bearer anna" är inloggad och med i gruppen, "Bearer bo" är inloggad men inte med.
function fakeRequireAdGroupMember({ adGroup, adUser }) {
  adOptions.push({ adGroup, adUser });
  return (req, res, next) => {
    const user = (req.get('Authorization') || '').replace(/^Bearer /, '');
    if (!user) return res.status(401).json({ error: 'Inloggning krävs' });
    if (user !== 'anna') return res.status(403).json({ error: 'Du saknar behörighet' });
    req.user = { username: user };
    return next();
  };
}

async function startServer(store) {
  const app = express();
  const { api, ui } = lists({ ad_group: 'Kartredaktorer', ad_user: ['erik01'], validate_responses: 'strict' }, { requireAdGroupMember: fakeRequireAdGroupMember, store });
  app.use('/origoserver/api/v1/lists', api);
  app.use('/origoserver/listor', ui);
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  return { server, base: `http://localhost:${server.address().port}` };
}

function client(base) {
  return (method, url, { user = 'anna', body, headers = {} } = {}) => fetch(`${base}/origoserver/api/v1/lists${url}`, {
    method,
    headers: { ...(body !== undefined && { 'Content-Type': 'application/json' }), ...(user && { Authorization: `Bearer ${user}` }), ...headers },
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
  });
}

// Samma flöde körs mot båda lagringarna.
async function apiFlow(t, store) {
  const { server, base } = await startServer(store);
  t.after(() => server.close());
  const call = client(base);

  let res = await call('POST', '', {
    body: {
      id: 'tradarter',
      name: ' Trädarter ',
      values: [{ value: 'Ek' }, { value: 'Tårpil (Salix babylonica) ' }, { value: 'Lind', label: 'Lind (Tilia)', active: false }, { value: 'Björk', src: 'img/bjork.png' }],
    },
  });
  assert.equal(res.status, 201);
  assert.equal(res.headers.get('location'), '/origoserver/api/v1/lists/tradarter');
  let list = await res.json();
  assert.equal(list.name, 'Trädarter');
  assert.equal(list.version, 1);
  assert.equal(list.createdBy, 'anna');

  // Öppen för kartorna: aktiva värden i ordning, i Origos format, mellanslag kvar.
  res = await call('GET', '/tradarter/values', { user: null });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-cache');
  assert.deepEqual(await res.json(), [{ value: 'Ek' }, { value: 'Tårpil (Salix babylonica) ' }, { value: 'Björk', src: 'img/bjork.png' }]);

  res = await call('GET', '/saknas/values', { user: null });
  assert.equal(res.status, 404);

  res = await call('GET', '');
  const all = await res.json();
  assert.equal(all.length, 1);
  assert.equal(all[0].valueCount, 4);
  assert.equal(all[0].activeCount, 3);

  // Spara med rätt version, sedan med gammal version ger 409.
  const values = [{ value: 'Lind', label: 'Lind (Tilia)' }, { value: 'Ek' }];
  res = await call('PUT', '/tradarter', { body: { name: 'Trädarter', description: 'Art', values, version: 1 } });
  assert.equal(res.status, 200);
  list = await res.json();
  assert.equal(list.version, 2);
  assert.equal(list.description, 'Art');
  assert.deepEqual(list.values, [
    { value: 'Lind', label: 'Lind (Tilia)', src: null, active: true },
    { value: 'Ek', label: null, src: null, active: true },
  ]);

  res = await call('PUT', '/tradarter', { body: { name: 'Trädarter', values: [], version: 1 } });
  assert.equal(res.status, 409);

  res = await call('GET', '/tradarter/values', { user: null });
  assert.deepEqual(await res.json(), [{ value: 'Lind', label: 'Lind (Tilia)' }, { value: 'Ek' }]);

  // En tom lista finns men har inga värden.
  res = await call('PUT', '/tradarter', { body: { name: 'Trädarter', values: [], version: 2 } });
  assert.equal(res.status, 200);
  res = await call('GET', '/tradarter/values', { user: null });
  assert.deepEqual(await res.json(), []);

  res = await call('POST', '', { body: { id: 'tradarter', name: 'Igen' } });
  assert.equal(res.status, 409);

  res = await call('DELETE', '/tradarter');
  assert.equal(res.status, 204);
  res = await call('DELETE', '/tradarter');
  assert.equal(res.status, 404);
  res = await call('GET', '/tradarter/values', { user: null });
  assert.equal(res.status, 404);
}

test('API:t med lagring i minnet', async (t) => {
  await apiFlow(t, createMemoryStore());
  assert.deepEqual(adOptions.at(-1), { adGroup: 'Kartredaktorer', adUser: ['erik01'] });
});

test('API:t med PostgreSQL', { skip: !process.env.LISTS_TEST_PG && 'LISTS_TEST_PG är inte satt' }, async (t) => {
  const { Pool } = require('pg');
  const { createPgStore } = require('../stores/pg-store');
  const pool = new Pool({ connectionString: process.env.LISTS_TEST_PG });
  const schema = `listor_test_${process.pid}`;
  const sql = fs.readFileSync(path.join(__dirname, '../../../sql/lists/schema.sql'), 'utf8').replaceAll('listor.', `${schema}.`).replace('SCHEMA IF NOT EXISTS listor', `SCHEMA IF NOT EXISTS ${schema}`);
  await pool.query(sql);
  t.after(async () => {
    await pool.query(`DROP SCHEMA ${schema} CASCADE`);
    await pool.end();
  });
  await apiFlow(t, createPgStore({ pool, schema }));

  // Importen av trädinventeringens listor går att köra, även två gånger.
  const seed = fs.readFileSync(path.join(__dirname, '../../../sql/lists/tradinventering.sql'), 'utf8').replaceAll('listor.', `${schema}.`);
  await pool.query(seed);
  await pool.query(seed);
  const store = createPgStore({ pool, schema });
  const punkt = await store.getActiveValues('tradinventering-art-punkt');
  const yta = await store.getActiveValues('tradinventering-art-yta');
  assert.equal(punkt.length, 341);
  assert.equal(yta.length, 340);
  assert.equal(punkt[0].value, 'Oidentifierad');
  assert.ok(yta.some((v) => v.value === 'Päronsläktet (Pyrus) '));
});

test('behörighet och validering', async (t) => {
  const { server, base } = await startServer(createMemoryStore());
  t.after(() => server.close());
  const call = client(base);

  assert.equal((await call('GET', '', { user: null })).status, 401);
  assert.equal((await call('GET', '', { user: 'bo' })).status, 403);
  assert.equal((await call('POST', '', { user: 'bo', body: { id: 'x', name: 'X' } })).status, 403);

  const bad = async (body, message) => {
    const res = await call('POST', '', { body });
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, message);
  };
  await bad({ id: 'Stora', name: 'X' }, /body\/id must match pattern/);
  await bad({ id: 'x', name: '  ' }, /body\/name must match pattern/);
  await bad({ id: 'x', name: 'X', values: [{ value: 'a' }, { value: 'a' }] }, /Rad 2: .*finns redan/);
  await bad({ id: 'x', name: 'X', values: [{ value: ' ' }] }, /body\/values\/0\/value must match pattern/);
  await bad({ id: 'x', name: 'X', values: ['a'] }, /body\/values\/0 must be object/);
  await bad({ id: 'x', name: 'X', values: [{ value: 'a', active: 'ja' }] }, /body\/values\/0\/active must be boolean/);
  await bad({ id: 'x', name: 'X', values: [{ value: 'a', farg: 'röd' }] }, /must NOT have additional properties/);
  await bad('{"id":', /Ogiltig JSON/);

  assert.equal((await call('POST', '', { body: { id: 'x', name: 'X' } })).status, 201);
  const res = await call('PUT', '/x', { body: { name: 'X', values: [] } });
  assert.equal(res.status, 400);
  assert.match((await res.json()).error, /required property 'version'/);

  const text = await call('POST', '', { body: 'id=x', headers: { 'Content-Type': 'text/plain' } });
  assert.equal(text.status, 415);

  // Ogiltigt id i adressen avvisas av schemat.
  assert.equal((await call('GET', '/..%2Fx/values', { user: null })).status, 400);
  assert.equal((await call('GET', '/Stora/values', { user: null })).status, 400);
});

test('sidan och dess inställningar', async (t) => {
  const { server, base } = await startServer(createMemoryStore());
  t.after(() => server.close());

  let res = await fetch(`${base}/origoserver/listor?code=abc&state=lists.x`, { redirect: 'manual' });
  assert.equal(res.status, 301);
  assert.equal(res.headers.get('location'), 'listor/?code=abc&state=lists.x');

  res = await fetch(`${base}/origoserver/listor/config.json`);
  assert.deepEqual(await res.json(), { title: 'Värdelistor', api: '../api/v1/lists/', auth: { url: '../auth', client: 'lists' } });

  res = await fetch(`${base}/origoserver/listor/`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /<script type="module" src="app.js">/);
});

test('API-beskrivningen och dokumentationssidan', async (t) => {
  const { server, base } = await startServer(createMemoryStore());
  t.after(() => server.close());
  const api = `${base}/origoserver/api/v1/lists`;

  let res = await fetch(`${api}/openapi.json`);
  assert.equal(res.status, 200);
  const doc = await res.json();
  assert.equal(doc.openapi, '3.2.0');
  assert.deepEqual(doc.servers, [{ url: '/origoserver/api/v1/lists' }]);
  const operations = Object.values(doc.paths).flatMap((item) => Object.values(item).map((op) => op.operationId).filter(Boolean));
  assert.deepEqual(operations.sort(), ['createList', 'deleteList', 'getList', 'getListValues', 'getOpenApiDocument', 'listLists', 'updateList']);
  assert.deepEqual(doc.paths['/{id}/values'].get.security, [], 'värdena är öppna');
  assert.deepEqual(doc.paths['/{id}'].put.security, [{ bearerAuth: [] }]);

  // OpenAPI 3.0-kopian följer 3.0-schemat (för t.ex. WSO2 API Manager).
  res = await fetch(`${api}/openapi-3.0.json`);
  assert.equal(res.status, 200);
  const doc30 = await res.json();
  assert.equal(doc30.openapi, '3.0.3');
  const { errors } = new OpenAPISchemaValidator({ version: 3 }).validate(doc30);
  assert.deepEqual(errors, []);
  assert.deepEqual(doc30.servers, doc.servers);
  assert.deepEqual(doc30.components.schemas.Value.properties.label, { type: 'string', nullable: true });
  assert.equal(doc30.components.schemas.ListId.example, 'tradinventering-art-punkt');
  assert.equal(doc30.paths['/{id}'].put.summary, 'Spara en lista');
  assert.equal(JSON.stringify(doc30).includes('"examples"'), false);

  // /docs är inget id: sidan kräver ingen inloggning.
  res = await fetch(`${api}/docs`);
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes('<title>Värdelistor API</title>'));
  assert.ok(html.includes(`src="${SCALAR_URL}" integrity="${SCALAR_INTEGRITY}"`));
  assert.ok(html.includes('data-url="/origoserver/api/v1/lists/openapi.json"'));
  assert.match(res.headers.get('content-security-policy'), /script-src 'self' https:\/\/cdn\.jsdelivr\.net;/);
  res = await fetch(`${api}/docs.js`);
  assert.match(await res.text(), /Scalar\.createApiReference/);
});

test('values_only: bara värdena och API-beskrivningen', async (t) => {
  const store = createMemoryStore();
  await store.createList({ id: 'tradarter', name: 'Trädarter', description: null, values: [{ value: 'Ek', label: null, src: null, active: true }] }, 'anna');
  const adCalls = adOptions.length;
  const { api, ui } = lists({ values_only: true, validate_responses: 'strict' }, { requireAdGroupMember: fakeRequireAdGroupMember, store });
  assert.equal(ui, null, 'ingen sida');
  assert.equal(adOptions.length, adCalls, 'ingen inloggning skapas');

  const app = express();
  app.use('/origoserver/api/v1/lists', api);
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  t.after(() => server.close());
  const call = client(`http://localhost:${server.address().port}`);

  let res = await call('GET', '/tradarter/values', { user: null });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), [{ value: 'Ek' }]);
  res = await call('GET', '/saknas/values', { user: null });
  assert.equal(res.status, 404);

  // Resten finns inte, inte ens för en inloggad användare.
  for (const [method, url, body] of [['GET', ''], ['GET', '/tradarter'], ['POST', '', { id: 'ny', name: 'Ny', values: [] }],
    ['PUT', '/tradarter', { name: 'X', values: [], version: 1 }], ['DELETE', '/tradarter']]) {
    res = await call(method, url, { body });
    assert.equal(res.status, 404, `${method} ${url}`);
  }
  assert.equal((await store.getList('tradarter')).name, 'Trädarter');

  res = await call('GET', '/openapi.json', { user: null });
  const doc = await res.json();
  assert.deepEqual(Object.keys(doc.paths).sort(), ['/openapi.json', '/{id}/values']);
  assert.deepEqual(doc.tags.map((tag) => tag.name), ['values', 'meta']);
  res = await call('GET', '/openapi-3.0.json', { user: null });
  const doc30 = await res.json();
  assert.deepEqual(Object.keys(doc30.paths).sort(), ['/openapi.json', '/{id}/values']);
  assert.deepEqual(new OpenAPISchemaValidator({ version: 3 }).validate(doc30).errors, []);
  res = await call('GET', '/docs', { user: null });
  assert.equal(res.status, 200);
});
