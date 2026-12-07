// Delad karta (/mapstate): bara Origos kartlägen tas emot, det som sparas lämnas tillbaka som JSON
// och aldrig som HTML, och ett kartläge utan ritade objekt får inte stoppa servern.
//   npm run test:mapstate
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const conf = require('../../conf/config');

let dir;
let savedMapState;
const servers = [];

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mapstate-'));
  savedMapState = conf.mapState;
  conf.mapState = { storagePath: dir };
});

after(() => {
  servers.forEach((s) => s.close());
  conf.mapState = savedMapState;
  fs.rmSync(dir, { recursive: true, force: true });
});

async function start(options = {}) {
  const { createMapstateRouter, getOptions } = require('../mapstate');
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/mapstate', createMapstateRouter({ ...getOptions({}), saveLimit: { max: 1000, windowMinutes: 1 }, ...options }));
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  servers.push(server);
  return `http://localhost:${server.address().port}/mapstate`;
}

let base;
before(async () => { base = await start(); });

const post = (url, body, headers = { 'Content-Type': 'application/json; charset=utf-8' }) => fetch(url, {
  method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body)
});

async function save(state, url = base) {
  const res = await post(url, state);
  assert.equal(res.status, 200, await res.clone().text());
  assert.match(res.headers.get('content-type'), /^application\/json/);
  return (await res.json()).mapStateId;
}

async function rejected(state, status, message, url = base) {
  const res = await post(url, state);
  assert.equal(res.status, status, JSON.stringify(state).slice(0, 200));
  if (message) assert.match((await res.json()).error, message);
}

function assertJson(res) {
  assert.match(res.headers.get('content-type'), /^application\/json/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
}

const featureCollection = JSON.stringify({
  type: 'FeatureCollection',
  features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [1, 2] }, properties: { style: 'x', text: 'Här' } }]
});

// Som Origo sparar ett kartläge med ritade objekt och mätningar.
const origoState = {
  layers: ['karta_bakgrund,v=1,s=0,o=100', 'adresser,v=1,s=1,o=80,th=a~b'],
  center: '617000,6920000',
  zoom: '7.5',
  legend: 'expanded,visibleLayersViewActive',
  feature: 'adresser.42',
  pin: '617010,6920010',
  map: 'index',
  controls: {
    draw: { layers: [{ id: 'draw-1', title: 'Ritlager', visible: true, features: featureCollection }] },
    measure: {
      length: [[[1, 2], [3, 4]]], area: [[[[1, 2], [3, 4], [5, 6], [1, 2]]]], buffer: [[1, 2]], bufferRadius: [10], showSegmentLabels: false, isActive: true
    }
  },
  origofilteretuna: { layer: 'adresser', filter: "namn = 'a'" }
};

test('kartläget och de ritade objekten hämtas som JSON', async () => {
  const id = await save(origoState);
  let res = await fetch(`${base}/${id}`);
  assert.equal(res.status, 200);
  assertJson(res);
  assert.deepEqual(await res.json(), origoState);

  // Äldre Origo: de ritade objekten direkt under controls.draw.features.
  const features = [{ type: 'Feature', geometry: { type: 'Point', coordinates: [1, 2] }, properties: {} }];
  const old = await save({ layers: ['a'], controls: { draw: { features } } });
  res = await fetch(`${base}/drawGeojson/${old}`);
  assert.equal(res.status, 200);
  assertJson(res);
  assert.deepEqual(await res.json(), features);
});

test('annat än ett kartläge tas inte emot', async () => {
  await rejected({ hemlig: 'godtycklig data' }, 400, /must NOT have additional properties: hemlig/);
  await rejected({ layers: 'a' }, 400, /\/layers must be array/);
  await rejected({ center: 'inte koordinater' }, 400, /\/center must match pattern/);
  await rejected({ zoom: 7 }, 400, /\/zoom must be string/);
  await rejected({ controls: { annat: {} } }, 400, /additional properties: annat/);
  await rejected({ controls: { measure: { length: ['text'] } } }, 400);
  await rejected({ controls: { draw: { features: '<script>alert(1)</script>' } } }, 400, /\/controls\/draw\/features must be array/);
  await rejected({ controls: { draw: { layers: [{ features: 'inte json' }] } } }, 400, /is not JSON/);
  await rejected({ controls: { draw: { layers: [{ features: '{"data":"x"}' }] } } }, 400, /not a GeoJSON FeatureCollection/);
  await rejected({ layers: ['x'.repeat(2000)] }, 400, /must NOT have more than 1000 characters/);
  await rejected([1, 2], 400, /JSON object/);
  await rejected('layers=a', 400);
  const text = await post(base, 'a', { 'Content-Type': 'text/plain' });
  assert.equal(text.status, 400);
  assert.equal(fs.readdirSync(dir).length, 2, 'bara de två kartlägena från förra testet');
});

test('nycklar från plugin styrs av extraKeys', async () => {
  const url = await start({ extraKeys: ['swiper'] });
  await save({ swiper: { layer: 'a' } }, url);
  await rejected({ origofilteretuna: {} }, 400, /additional properties: origofilteretuna/, url);
});

test('storleken och antalet sparningar är begränsade', async () => {
  const url = await start({ maxSize: 2000, saveLimit: { max: 3, windowMinutes: 1 } });
  const big = { layers: Array.from({ length: 100 }, (_, i) => `lager${i},v=1,s=0,o=100`) };
  await rejected(big, 413, /at most 2000 bytes/, url);
  await save({ zoom: '1' }, url);
  await save({ zoom: '2' }, url);
  const res = await post(url, { zoom: '3' });
  assert.equal(res.status, 429);
  assert.match((await res.json()).error, /Too many/);
  // Att öppna kartlägen räknas inte.
  const id = await save(origoState);
  assert.equal((await fetch(`${url}/${id}`)).status, 200);
});

test('en sparad sträng skickas inte som HTML', async () => {
  // Sparad innan kontrollen fanns.
  const id = 'b1d2c3e4-5f60-4a7b-8c9d-0e1f2a3b4c5d';
  const script = '<script>alert(document.domain)</script>';
  fs.writeFileSync(path.join(dir, `mapstate-${id}.json`), JSON.stringify({ controls: { draw: { features: script } } }));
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

test('kartlägen som inte har öppnats på maxAgeDays dagar tas bort', async () => {
  const { removeOldMapstates } = require('../mapstate');
  const oldId = await save({ zoom: '1' });
  const usedId = await save({ zoom: '2' });
  const longAgo = new Date(Date.now() - 400 * 24 * 60 * 60 * 1000);
  fs.utimesSync(path.join(dir, `mapstate-${oldId}.json`), longAgo, longAgo);
  fs.utimesSync(path.join(dir, `mapstate-${usedId}.json`), longAgo, longAgo);
  fs.writeFileSync(path.join(dir, 'annan-fil.txt'), 'rörs inte');
  fs.utimesSync(path.join(dir, 'annan-fil.txt'), longAgo, longAgo);

  // Att öppna länken gör den ny igen.
  assert.equal((await fetch(`${base}/${usedId}`)).status, 200);
  await new Promise((resolve) => { setTimeout(resolve, 100); });

  const removed = await removeOldMapstates(365);
  assert.deepEqual(removed, [`mapstate-${oldId}.json`]);
  assert.equal((await fetch(`${base}/${oldId}`)).status, 404);
  assert.equal((await fetch(`${base}/${usedId}`)).status, 200);
  assert.ok(fs.existsSync(path.join(dir, 'annan-fil.txt')));
});
