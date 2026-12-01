const test = require('node:test');
const assert = require('node:assert');
const xml2js = require('xml2js');
const chart = require('../chart');

async function parse(markup) {
  return xml2js.parseStringPromise(markup);
}

test('line chart: well-formed SVG with points, axis titles and legend', async () => {
  const markup = chart.line(
    { width: 1200, height: 200, axisX: { title: 'Tid' }, axisY: { title: 'Temp' } },
    { labels: ['10:00', '', '', '', ''], series: [{ name: 's1', value: [1.5, 2, -1, 3, 2.2] }] }
  );
  await parse(markup);
  assert.match(markup, /class="ct-chart-line"/);
  assert.strictEqual((markup.match(/class="ct-point"/g) || []).length, 5);
  assert.match(markup, /<path d="M[^"]+" class="ct-line">/);
  assert.match(markup, />Tid</);
  assert.match(markup, />Temp</);
  assert.match(markup, /ct-swatch"><\/span>s1</);
});

test('line chart: missing values split the line and are not drawn as points', async () => {
  const markup = chart.line({ width: 400, height: 200 }, { labels: [], series: [{ value: [1, null, 3, 4] }] });
  await parse(markup);
  assert.strictEqual((markup.match(/class="ct-point"/g) || []).length, 3);
  assert.strictEqual((markup.match(/M/g) || []).length, 2);
});

test('bar chart: one bar per value, scale starts at zero', async () => {
  const markup = chart.bar({ width: 1000, height: 500 }, { labels: ['0-5', '6-15'], series: [[10, 20]] });
  await parse(markup);
  assert.strictEqual((markup.match(/class="ct-bar"/g) || []).length, 2);
  assert.match(markup, /class="ct-label ct-vertical ct-start">0</);
  assert.match(markup, />0-5</);
});

test('pie chart: string values from the database, one slice per series', async () => {
  const markup = chart.pie({ width: 400, height: 200 }, { series: [{ value: '120 ' }, { value: '100 ' }] });
  await parse(markup);
  assert.match(markup, /ct-series-a"><path [^>]*ct:value="120"/);
  assert.match(markup, /ct-series-b"><path [^>]*ct:value="100"/);
});

test('pie chart: a single non-zero value is a whole circle', async () => {
  const markup = chart.pie({ width: 400, height: 200 }, { series: [{ value: 0 }, { value: 5 }] });
  await parse(markup);
  assert.strictEqual((markup.match(/class="ct-slice-pie"/g) || []).length, 1);
  assert.strictEqual((markup.match(/A95,95/g) || []).length, 2);
});

test('labels and names are escaped', async () => {
  const markup = chart.line(
    { width: 400, height: 200, axisX: { title: '<b>' } },
    { labels: ['<script>'], series: [{ name: '"x"&', value: [1] }] }
  );
  await parse(markup);
  assert.doesNotMatch(markup, /<script>|<b>/i);
  assert.match(markup, /&lt;script&gt;/);
});
