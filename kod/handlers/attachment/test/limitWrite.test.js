// Bara lager med bilagor får ändras, och utan inloggning är uppladdningen begränsad per IP-adress.
//   npm run test:attachment
const { test } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { allowedLayers, createLayerCheck, createUploadLimiter } = require('../limitWrite');

async function start(attachmentConf) {
  const app = express();
  app.post('/:layer/:object/addAttachment', createLayerCheck(attachmentConf), createUploadLimiter(attachmentConf), (req, res) => res.json({ ok: true }));
  app.post('/:layer/:object/deleteAttachments/', createLayerCheck(attachmentConf), (req, res) => res.json({ ok: true }));
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  return { server, base: `http://localhost:${server.address().port}` };
}

test('lagren tas från layers, annars från groups', () => {
  assert.deepEqual(allowedLayers({ layers: ['a'], groups: [{ name: 'b' }] }), ['a']);
  assert.deepEqual(allowedLayers({ groups: [{ name: 'b' }, { name: 'c' }, {}] }), ['b', 'c']);
  assert.equal(allowedLayers({}), null);
});

test('andra lager får 404', async (t) => {
  const { server, base } = await start({ groups: [{ name: 'PARK_Tradinventering_punkt' }] });
  t.after(() => server.close());
  assert.equal((await fetch(`${base}/PARK_Tradinventering_punkt/12/addAttachment`, { method: 'POST' })).status, 200);
  assert.equal((await fetch(`${base}/PARK_Tradinventering_punkt/12/deleteAttachments/`, { method: 'POST' })).status, 200);
  let res = await fetch(`${base}/lagring/fil1/addAttachment`, { method: 'POST' });
  assert.equal(res.status, 404);
  assert.match((await res.json()).error, /inga bilagor/);
  res = await fetch(`${base}/lagring/fil1/deleteAttachments/`, { method: 'POST' });
  assert.equal(res.status, 404);
  // Skiftläget räknas, som i katalognamnen.
  assert.equal((await fetch(`${base}/park_tradinventering_punkt/12/addAttachment`, { method: 'POST' })).status, 404);
});

test('utan layers och groups är alla lager tillåtna', async (t) => {
  const { server, base } = await start({});
  t.after(() => server.close());
  assert.equal((await fetch(`${base}/vilket/som/addAttachment`, { method: 'POST' })).status, 200);
});

test('uppladdningen är begränsad per IP-adress utan inloggning', async (t) => {
  const { server, base } = await start({ uploadLimit: { max: 2, windowMinutes: 1 } });
  t.after(() => server.close());
  const upload = () => fetch(`${base}/a/1/addAttachment`, { method: 'POST' });
  assert.equal((await upload()).status, 200);
  assert.equal((await upload()).status, 200);
  const res = await upload();
  assert.equal(res.status, 429);
  const body = await res.json();
  assert.equal(body.addAttachmentResult.success, false);
  assert.match(body.addAttachmentResult.error.description, /För många/);
});

test('med inloggning är uppladdningen inte begränsad', async (t) => {
  const { server, base } = await start({ require_login: true, uploadLimit: { max: 1, windowMinutes: 1 } });
  t.after(() => server.close());
  for (let i = 0; i < 3; i += 1) {
    assert.equal((await fetch(`${base}/a/1/addAttachment`, { method: 'POST' })).status, 200);
  }
});
