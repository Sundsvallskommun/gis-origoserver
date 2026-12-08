// Excel-exporten: filen skapas i minnet och skickas direkt, inget sparas i public/.
//   npm run test:excelcreator
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const express = require('express');
const excel = require('exceljs');

const tempFile = path.join(__dirname, '../../public/temp.xlsx');

test('exporten skickas som xlsx utan att sparas', async (t) => {
  // En kvarlämnad fil från den gamla versionen tas bort.
  fs.writeFileSync(tempFile, 'gammal export');
  const app = express();
  app.use(express.json());
  app.use('/excelcreator', require('../excelcreator'));
  const server = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)); });
  t.after(() => server.close());
  const url = `http://localhost:${server.address().port}/excelcreator`;
  const post = (body) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  const res = await post({
    Adresser: [{ namn: 'Storgatan 1', nr: 1 }, { namn: 'Torget', extra: true, nr: 2 }],
    Tomt: [],
    Formler: [{ text: '=HYPERLINK("http://example.com")', objekt: { a: 1 } }]
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.match(res.headers.get('content-disposition'), /attachment; filename="ExportedFeatures.xlsx"/);
  assert.equal(res.headers.get('cache-control'), 'no-store');

  const workbook = new excel.Workbook();
  await workbook.xlsx.load(Buffer.from(await res.arrayBuffer()));
  const rows = [];
  workbook.getWorksheet('MySheet').eachRow({ includeEmpty: true }, (row) => rows.push(row.values.slice(1)));
  assert.deepEqual(rows, [
    ['Adresser'],
    ['namn', 'nr', 'extra'],
    ['Storgatan 1', 1],
    ['Torget', 2, true],
    [],
    ['Tomt'],
    [],
    [],
    ['Formler'],
    ['text', 'objekt'],
    // Text som börjar med = blir text, inte en formel.
    ['=HYPERLINK("http://example.com")', '{"a":1}'],
  ]);

  assert.equal(fs.existsSync(tempFile), false, 'public/temp.xlsx finns inte');

  for (const body of [[1, 2], { lager: 'inte en lista' }, { lager: [1, 2] }, { lager: [null] }]) {
    assert.equal((await post(body)).status, 400, JSON.stringify(body));
  }
});
