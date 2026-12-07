// Delad karta (/mapstate): det som sparas lämnas tillbaka som JSON, aldrig som HTML, och ett
// kartläge utan ritade objekt får inte stoppa servern.
//   npm run test:mapstate
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const conf = require('../../conf/config');

let server;
let base;
let dir;
let savedMapState;

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mapstate-'));
  savedMapState = conf.mapState;
  conf.mapState = { storagePath: dir };
  const app = express();
  app.use(express.json());
  app.use('/mapstate', require('../mapstate'));
  server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  base = `http://localhost:${server.address().port}/mapstate`;
});

after(() => {
  server.close();
  conf.mapState = savedMapState;
  fs.rmSync(dir, { recursive: true, force: true });
});

async function save(state) {
  const res = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(state) });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^application\/json/);
  return (await res.json()).mapStateId;
}

function assertJson(res) {
  assert.match(res.headers.get('content-type'), /^application\/json/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
}

test('kartläget och de ritade objekten hämtas som JSON', async () => {
  const features = [{ type: 'Feature', geometry: { type: 'Point', coordinates: [1, 2] }, properties: {} }];
  const state = { layers: ['a'], controls: { draw: { features } } };
  const id = await save(state);

  let res = await fetch(`${base}/${id}`);
  assert.equal(res.status, 200);
  assertJson(res);
  assert.deepEqual(await res.json(), state);

  res = await fetch(`${base}/drawGeojson/${id}`);
  assert.equal(res.status, 200);
  assertJson(res);
  assert.deepEqual(await res.json(), features);
});

test('en sparad sträng skickas inte som HTML', async () => {
  const script = '<script>alert(document.domain)</script>';
  const id = await save({ controls: { draw: { features: script } } });
  const res = await fetch(`${base}/drawGeojson/${id}`);
  assertJson(res);
  assert.equal(await res.json(), script);
});

test('kartläge utan ritade objekt stoppar inte servern', async () => {
  const id = await save({});
  let res = await fetch(`${base}/drawGeojson/${id}`);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), []);

  // Servern svarar fortfarande.
  res = await fetch(`${base}/${id}`);
  assert.deepEqual(await res.json(), {});
});

test('ogiltiga och saknade id', async () => {
  for (const url of ['/drawGeojson/..%2F..%2Fpackage', '/drawGeojson/abc', '/abc']) {
    assert.equal((await fetch(`${base}${url}`)).status, 400, url);
  }
  const missing = '7f1c2a54-3b9e-4d1a-9c6e-2f8b5a0d4e31';
  assert.equal((await fetch(`${base}/${missing}`)).status, 404);
  assert.equal((await fetch(`${base}/drawGeojson/${missing}`)).status, 404);

  // En skadad fil ger 500, inte en krasch.
  const broken = 'a3d5e6f7-1b2c-4d3e-8f90-1a2b3c4d5e6f';
  fs.writeFileSync(path.join(dir, `mapstate-${broken}.json`), '{inte json');
  assert.equal((await fetch(`${base}/drawGeojson/${broken}`)).status, 500);
  assert.equal((await fetch(`${base}/${broken}`)).status, 500);
});
