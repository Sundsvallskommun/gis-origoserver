// Simple server-side SVG charts (line, bar and pie).
//
// Replaces node-chartist, which rendered Chartist in an old jsdom (and so pulled in the deprecated
// request package). The markup uses the same structure and ct-* class names as Chartist, so the
// pages' chartist.css styles the charts as before.

const CHART_PADDING = { top: 15, right: 15, bottom: 5, left: 10 };
const AXIS_X_OFFSET = 30;
const AXIS_Y_OFFSET = 40;
const SCALE_MIN_SPACE_Y = 20;
const SERIES_LETTERS = 'abcdefghijklmnopqrstuvwxyz';

function escapeXml(value) {
  if (value === undefined || value === null) {
    return '';
  }
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Rounds away floating point noise such as 0.30000000000000004.
function round(value) {
  return Math.round(value * 1000) / 1000;
}

function toNumber(value) {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const number = Number(typeof value === 'string' ? value.trim() : value);
  return Number.isFinite(number) ? number : null;
}

function seriesClass(i) {
  return `ct-series ct-series-${SERIES_LETTERS[i % SERIES_LETTERS.length]}`;
}

// A series is either an array of values or { name, value: [...] } (or { value } for pie charts).
function normalizeSeries(series) {
  return (series || []).map((s) => {
    if (Array.isArray(s)) {
      return { name: undefined, values: s.map(toNumber) };
    }
    if (s !== null && typeof s === 'object') {
      const values = Array.isArray(s.value) ? s.value : [s.value];
      return { name: s.name, values: values.map(toNumber) };
    }
    return { name: undefined, values: [toNumber(s)] };
  });
}

// Picks a step of 1, 2 or 5 times a power of ten, the smallest that keeps the grid lines at least
// minSpace pixels apart, and widens low and high to whole steps.
function niceScale(low, high, pixels, minSpace) {
  if (low === high) {
    if (low === 0) {
      high = 1;
    } else if (low > 0) {
      low = 0;
    } else {
      high = 0;
    }
  }
  const range = high - low;
  let magnitude = Math.pow(10, Math.floor(Math.log10(range)) - 1);
  for (;;) {
    for (const factor of [1, 2, 5]) {
      const step = factor * magnitude;
      const niceLow = Math.floor(low / step) * step;
      const niceHigh = Math.ceil(high / step) * step;
      if ((pixels * step) / (niceHigh - niceLow) >= minSpace) {
        const ticks = [];
        for (let v = niceLow; v <= niceHigh + step / 2; v += step) {
          ticks.push(round(v));
        }
        return { low: niceLow, high: niceHigh, ticks };
      }
    }
    magnitude *= 10;
  }
}

function legend(series) {
  const items = series
    .filter((s) => s.name !== undefined && s.name !== null && s.name !== '')
    .map((s, i) => `<div class="ct-variable ct-label ${seriesClass(i)}"><span class="ct-swatch"></span>${escapeXml(s.name)}</div>`)
    .join('');
  return `<div class="ct-legend">${items}</div>`;
}

function wrap(type, width, height, content, series) {
  return `<div class="ct-chart"><svg xmlns="http://www.w3.org/2000/svg" xmlns:ct="http://gionkunz.github.com/chartist-js/ct" width="${width}" height="${height}" class="ct-chart-${type}">${content}</svg>${legend(series)}</div>`;
}

// The chart area, the axes, grid and labels that line and bar charts share.
function axes(options, labels, series, includeZero) {
  const width = options.width;
  const height = options.height;
  const axisX = options.axisX || {};
  const axisY = options.axisY || {};
  const x1 = CHART_PADDING.left + (axisY.offset !== undefined ? axisY.offset : AXIS_Y_OFFSET);
  const x2 = width - CHART_PADDING.right;
  const y1 = CHART_PADDING.top;
  const y2 = height - CHART_PADDING.bottom - (axisX.offset !== undefined ? axisX.offset : AXIS_X_OFFSET);

  const values = series.flatMap((s) => s.values).filter((v) => v !== null);
  if (includeZero) {
    values.push(0);
  }
  const low = values.length ? Math.min(...values) : 0;
  const high = values.length ? Math.max(...values) : 1;
  const scale = niceScale(low, high, y2 - y1, axisY.scaleMinSpace || SCALE_MIN_SPACE_Y);
  const yOf = (v) => round(y2 - ((v - scale.low) / (scale.high - scale.low)) * (y2 - y1));

  const count = Math.max(labels.length, ...series.map((s) => s.values.length), 1);
  const step = (x2 - x1) / count;
  const xOf = (i) => round(x1 + i * step);

  const grids = [];
  const texts = [];
  for (let i = 0; i < count; i++) {
    const x = xOf(i);
    if (axisX.showGrid !== false) {
      grids.push(`<line x1="${x}" x2="${x}" y1="${y1}" y2="${y2}" class="ct-grid ct-horizontal"></line>`);
    }
    if (axisX.showLabel !== false) {
      texts.push(`<text x="${x}" y="${y2 + 20}" class="ct-label ct-horizontal ct-end">${escapeXml(labels[i])}</text>`);
    }
  }
  scale.ticks.forEach((tick) => {
    const y = yOf(tick);
    if (axisY.showGrid !== false) {
      grids.push(`<line y1="${y}" y2="${y}" x1="${x1}" x2="${x2}" class="ct-grid ct-vertical"></line>`);
    }
    if (axisY.showLabel !== false) {
      texts.push(`<text y="${y}" x="${x1 - 10}" text-anchor="end" dominant-baseline="middle" class="ct-label ct-vertical ct-start">${tick}</text>`);
    }
  });

  let titles = '';
  if (axisX.title) {
    titles += `<text class="ct-axis-title ct-label" x="${round((x1 + x2) / 2)}" y="${height - CHART_PADDING.bottom}" text-anchor="middle">${escapeXml(axisX.title)}</text>`;
  }
  if (axisY.title) {
    const y = round((y1 + y2) / 2);
    titles += `<text class="ct-axis-title ct-label" x="10" y="${y}" transform="rotate(-90, 10, ${y})" dominant-baseline="hanging" text-anchor="middle">${escapeXml(axisY.title)}</text>`;
  }

  return {
    xOf, yOf, step,
    grids: `<g class="ct-grids">${grids.join('')}</g>`,
    labels: `<g class="ct-labels">${texts.join('')}</g>${titles}`
  };
}

// Smooth path through the points (Catmull-Rom as cubic Béziers, like Chartist's default
// interpolation). Missing values split the line.
function linePath(points) {
  const parts = [];
  let run = [];
  const flush = () => {
    if (run.length === 1) {
      parts.push(`M${run[0][0]},${run[0][1]}`);
    } else if (run.length > 1) {
      let d = `M${run[0][0]},${run[0][1]}`;
      for (let i = 0; i < run.length - 1; i++) {
        const p0 = run[Math.max(i - 1, 0)];
        const p1 = run[i];
        const p2 = run[i + 1];
        const p3 = run[Math.min(i + 2, run.length - 1)];
        const c1 = [round(p1[0] + (p2[0] - p0[0]) / 6), round(p1[1] + (p2[1] - p0[1]) / 6)];
        const c2 = [round(p2[0] - (p3[0] - p1[0]) / 6), round(p2[1] - (p3[1] - p1[1]) / 6)];
        d += `C${c1[0]},${c1[1]},${c2[0]},${c2[1]},${p2[0]},${p2[1]}`;
      }
      parts.push(d);
    }
    run = [];
  };
  points.forEach((p) => (p ? run.push(p) : flush()));
  flush();
  return parts.join('');
}

function line(options, data) {
  const labels = data.labels || [];
  const series = normalizeSeries(data.series);
  const a = axes(options, labels, series, false);

  const groups = series.map((s, i) => {
    const points = s.values.map((v, j) => (v === null ? null : [a.xOf(j), a.yOf(v)]));
    const dots = points
      .map((p, j) => (p ? `<line x1="${p[0]}" y1="${p[1]}" x2="${round(p[0] + 0.01)}" y2="${p[1]}" class="ct-point" ct:value="${s.values[j]}"></line>` : ''))
      .join('');
    const path = linePath(points);
    const nameAttr = s.name !== undefined ? ` ct:series-name="${escapeXml(s.name)}"` : '';
    return `<g${nameAttr} class="${seriesClass(i)}">${path ? `<path d="${path}" class="ct-line"></path>` : ''}${dots}</g>`;
  });

  return wrap('line', options.width, options.height, `${a.grids}<g>${groups.join('')}</g>${a.labels}`, series);
}

function bar(options, data) {
  const labels = data.labels || [];
  const series = normalizeSeries(data.series);
  const a = axes(options, labels, series, true);
  const zero = a.yOf(0);
  // Several series are placed side by side within each step.
  const seriesOffset = (i) => (series.length > 1 ? (i - (series.length - 1) / 2) * 15 : 0);

  const groups = series.map((s, i) => {
    const bars = s.values
      .map((v, j) => {
        if (v === null) {
          return '';
        }
        const x = round(a.xOf(j) + a.step / 2 + seriesOffset(i));
        return `<line x1="${x}" x2="${x}" y1="${zero}" y2="${a.yOf(v)}" class="ct-bar" ct:value="${v}"></line>`;
      })
      .join('');
    return `<g class="${seriesClass(i)}">${bars}</g>`;
  });

  return wrap('bar', options.width, options.height, `${a.grids}<g>${groups.join('')}</g>${a.labels}`, series);
}

function pie(options, data) {
  const width = options.width;
  const height = options.height;
  const series = normalizeSeries(data.series);
  const values = series.map((s) => Math.max(s.values[0] || 0, 0));
  const total = values.reduce((sum, v) => sum + v, 0);
  const cx = width / 2;
  const cy = height / 2;
  const radius = Math.min(width, height) / 2 - 5;
  // Angle 0 is straight up and the slices go clockwise, as in Chartist.
  const pointAt = (angle, r) => [round(cx + r * Math.sin(angle)), round(cy - r * Math.cos(angle))];

  const slices = [];
  const texts = [];
  let start = 0;
  values.forEach((v, i) => {
    if (total === 0 || v === 0) {
      return;
    }
    const sweep = (v / total) * 2 * Math.PI;
    const end = start + sweep;
    let d;
    if (v === total) {
      // A whole circle cannot be one arc, so it is drawn as two halves.
      const [tx, ty] = pointAt(0, radius);
      const [bx, by] = pointAt(Math.PI, radius);
      d = `M${tx},${ty}A${radius},${radius},0,1,1,${bx},${by}A${radius},${radius},0,1,1,${tx},${ty}Z`;
    } else {
      const [sx, sy] = pointAt(start, radius);
      const [ex, ey] = pointAt(end, radius);
      d = `M${sx},${sy}A${radius},${radius},0,${sweep > Math.PI ? 1 : 0},1,${ex},${ey}L${cx},${cy}Z`;
    }
    slices.push(`<g class="${seriesClass(i)}"><path d="${d}" class="ct-slice-pie" ct:value="${v}"></path></g>`);
    const [lx, ly] = pointAt(start + sweep / 2, radius / 2);
    texts.push(`<text dx="${lx}" dy="${ly}" text-anchor="middle" class="ct-label">${v}</text>`);
    start = end;
  });

  return wrap('pie', width, height, `${slices.join('')}<g>${texts.join('')}</g>`, series);
}

module.exports = { line, bar, pie, escapeXml };
