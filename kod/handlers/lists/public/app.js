// Sidan för att hantera värdelistorna. Hämtar config.json från origo-server, loggar in med
// OpenID Connect (oidc.js) och läser och sparar listorna med API:t /origoserver/api/v1/lists.
import * as oidc from './oidc.js';

const $ = (selector) => document.querySelector(selector);

const state = {
  apiBase: null,
  lists: [],
  current: null, // listan som den är sparad på servern
  draft: null, // { name, description, values: [{ key, value, label, src, active }] }
  listFilter: '',
  valueFilter: ''
};
let nextKey = 1;

// ---------- Hjälpfunktioner ----------

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  Object.entries(props).forEach(([key, value]) => {
    if (key === 'class') node.className = value;
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  });
  node.append(...children.filter((child) => child !== null && child !== undefined));
  return node;
}

// type: 'error', 'info' (försvinner efter en stund) eller 'notice' (ser ut som info men ligger kvar)
function showMessage(text, type = 'error') {
  const box = $('#message');
  box.textContent = text;
  box.className = `message ${type === 'info' || type === 'notice' ? 'info' : ''}`;
  box.hidden = !text;
  if (text && type === 'info') setTimeout(() => { if (box.textContent === text) box.hidden = true; }, 4000);
}

const formatTime = (iso) => (iso ? new Date(iso).toLocaleString('sv-SE', { dateStyle: 'short', timeStyle: 'short' }) : '');
const valuesUrl = (id) => new URL(`${encodeURIComponent(id)}/values`, state.apiBase).href;
const hasEdgeSpace = (text) => text !== text.trim() || /\s{2,}/.test(text);

function slugify(text) {
  return text.toLowerCase()
    .replace(/[åä]/g, 'a').replace(/ö/g, 'o')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63);
}

// ---------- API ----------

async function api(method, path, body) {
  const send = (token) => fetch(new URL(path, state.apiBase), {
    method,
    headers: {
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` })
    },
    body: body !== undefined ? JSON.stringify(body) : undefined
  });

  let response = await send(await oidc.getAccessToken());
  if (response.status === 401 && oidc.enabled()) {
    const token = await oidc.renewAfterUnauthorized();
    if (token) response = await send(token);
  }
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = (data && data.error) || `Servern svarade ${response.status}`;
    throw Object.assign(new Error(message), { status: response.status });
  }
  return data;
}

// ---------- Ändringar som inte är sparade ----------

const comparable = (list) => JSON.stringify({
  name: list.name.trim(),
  description: (list.description || '').trim(),
  values: list.values.map(({
    value, label, src, active
  }) => [value, (label || '').trim(), (src || '').trim(), active])
});

function isDirty() {
  return Boolean(state.current && state.draft) && comparable(state.current) !== comparable(state.draft);
}

function updateDirty() {
  const dirty = isDirty();
  $('#dirty').hidden = !dirty;
  $('#revert').disabled = !dirty;
  $('#save').disabled = !dirty;
}

function confirmDiscard() {
  return !isDirty() || window.confirm('Listan har ändringar som inte är sparade. Vill du lämna dem?');
}

// Satt när sidan lämnas för inloggningen och ändringarna är undansparade
let leavingForLogin = false;

window.addEventListener('beforeunload', (event) => {
  if (isDirty() && !leavingForLogin) event.preventDefault();
});

// Har inloggningen gått ut skickas användaren till inloggningen, ofta mitt i en sparning.
// Ändringarna sparas då undan i sessionStorage och läggs tillbaka när användaren kommer tillbaka.
const stashKey = 'listor.draft';

function stashDraft() {
  if (!isDirty()) return;
  try {
    sessionStorage.setItem(stashKey, JSON.stringify({
      id: state.current.id,
      version: state.current.version,
      draft: state.draft
    }));
    leavingForLogin = true;
  } catch {
    // Får det inte plats frågar webbläsaren som vanligt innan sidan lämnas
  }
}

// Lägger tillbaka undansparade ändringar i listan som just visats.
// Versionen är den ändringarna utgick från, så har någon annan sparat listan under tiden ger Spara 409.
function restoreDraft() {
  let stash = null;
  try {
    stash = JSON.parse(sessionStorage.getItem(stashKey));
  } catch {
    // Ogiltigt innehåll behandlas som saknat
  }
  sessionStorage.removeItem(stashKey);
  if (!stash || !stash.draft || !state.current || stash.id !== state.current.id) return false;
  state.current = { ...state.current, version: stash.version };
  state.draft = {
    name: stash.draft.name,
    description: stash.draft.description,
    values: stash.draft.values.map((v) => ({ ...v, key: nextKey++ }))
  };
  $('#list-name').value = state.draft.name;
  $('#list-description').value = state.draft.description;
  renderHeader();
  renderValues();
  updateDirty();
  return true;
}

// ---------- Listorna till vänster ----------

function renderLists() {
  const filter = state.listFilter.toLowerCase();
  const items = state.lists
    .filter((list) => !filter || list.name.toLowerCase().includes(filter) || list.id.includes(filter))
    .map((list) => el('li', {}, el('button', {
      type: 'button',
      'aria-current': String(state.current?.id === list.id),
      onclick: () => selectList(list.id)
    },
    el('span', { class: 'name', textContent: list.name }),
    el('span', { class: 'sub', textContent: `${list.id} · ${list.activeCount} av ${list.valueCount} aktiva` }))));
  $('#lists').replaceChildren(...(items.length ? items : [el('li', { class: 'empty', textContent: state.lists.length ? 'Inga träffar' : 'Inga listor än' })]));
}

async function loadLists() {
  state.lists = await api('GET', '.');
  renderLists();
}

// ---------- Vald lista ----------

function toDraft(list) {
  return {
    name: list.name,
    description: list.description || '',
    values: list.values.map((v) => ({
      key: nextKey++, value: v.value, label: v.label || '', src: v.src || '', active: v.active
    }))
  };
}

function showList(list) {
  state.current = list;
  state.draft = toDraft(list);
  state.valueFilter = '';
  $('#value-filter').value = '';
  $('#empty').hidden = true;
  $('#list-form').hidden = false;
  $('#list-name').value = state.draft.name;
  $('#list-description').value = state.draft.description;
  renderHeader();
  renderValues();
  renderLists();
  if (window.location.hash.slice(1) !== list.id) window.history.replaceState(null, '', `#${encodeURIComponent(list.id)}`);
}

function clearList() {
  state.current = null;
  state.draft = null;
  $('#empty').hidden = false;
  $('#list-form').hidden = true;
  window.history.replaceState(null, '', window.location.pathname);
  renderLists();
}

async function selectList(id) {
  if (state.current?.id === id || !confirmDiscard()) return;
  try {
    showList(await api('GET', encodeURIComponent(id)));
    showMessage('');
  } catch (err) {
    showMessage(`Kunde inte hämta listan: ${err.message}`);
  }
}

function renderHeader() {
  const { current, draft } = state;
  $('#list-heading').textContent = draft.name || current.id;
  const changed = current.updatedBy ? ` av ${current.updatedBy}` : '';
  $('#list-meta').textContent = `Id ${current.id} · senast sparad ${formatTime(current.updatedAt)}${changed} · version ${current.version}`;
  $('#values-url').value = valuesUrl(current.id);
  renderSnippet();
  updateDirty();
}

function renderSnippet() {
  const config = {
    url: valuesUrl(state.current.id),
    allowOnlyFromList: true,
    minChars: 1,
    maxItems: 10
  };
  if (state.draft.values.some((v) => v.label.trim())) config.useBackingValue = true;
  $('#snippet').textContent = JSON.stringify({
    name: 'attributnamn', title: 'Rubrik: ', type: 'searchList', config
  }, null, 2);
}

// ---------- Värdena ----------

function rowProblems() {
  const counts = new Map();
  state.draft.values.forEach((v) => counts.set(v.value, (counts.get(v.value) || 0) + 1));
  return (v) => {
    if (!v.value.trim()) return { level: 'error', text: 'Värdet saknas' };
    if (counts.get(v.value) > 1) return { level: 'error', text: 'Värdet finns flera gånger' };
    if (hasEdgeSpace(v.value)) return { level: 'warn', text: 'Värdet har mellanslag först, sist eller dubbla mellanslag. Ändra bara om objekten i lagret ändras på samma sätt.' };
    return null;
  };
}

function updateCount() {
  const { values } = state.draft;
  const active = values.filter((v) => v.active).length;
  const problem = rowProblems();
  const errors = values.filter((v) => problem(v)?.level === 'error').length;
  $('#value-count').textContent = `${values.length} värden, ${active} aktiva${errors ? ` · ${errors} med fel` : ''}`;
}

function markProblems() {
  const problem = rowProblems();
  $('#values').querySelectorAll('tr').forEach((tr) => {
    const item = state.draft.values.find((v) => v.key === Number(tr.dataset.key));
    const input = tr.querySelector('input[name="value"]');
    const found = item && problem(item);
    input.classList.toggle('error', found?.level === 'error');
    input.classList.toggle('warn', found?.level === 'warn');
    input.title = found ? found.text : '';
    tr.classList.toggle('inactive', item && !item.active);
  });
  updateCount();
}

function changed() {
  markProblems();
  renderSnippet();
  updateDirty();
}

function moveValue(index, step) {
  const { values } = state.draft;
  const target = index + step;
  if (target < 0 || target >= values.length) return;
  [values[index], values[target]] = [values[target], values[index]];
  renderValues();
  changed();
  $(`#values tr[data-key="${values[target].key}"] button[data-move="${step}"]`)?.focus();
}

function renderValues({ highlight } = {}) {
  const filter = state.valueFilter.toLowerCase();
  const { values } = state.draft;
  const rows = [];
  values.forEach((item, index) => {
    if (filter && !`${item.value} ${item.label}`.toLowerCase().includes(filter)) return;
    const input = (name, placeholder = '') => el('input', {
      name,
      value: item[name],
      placeholder,
      maxLength: 500,
      'aria-label': `${name === 'value' ? 'Värde' : name === 'label' ? 'Etikett' : 'Bild'} rad ${index + 1}`,
      oninput: (event) => {
        item[name] = event.target.value;
        changed();
      }
    });
    rows.push(el('tr', { dataset: { key: item.key }, class: highlight === item.key ? 'new' : '' },
      el('td', { class: 'num', textContent: index + 1 }),
      el('td', {}, input('value')),
      el('td', {}, input('label')),
      el('td', {}, input('src', 'https://…')),
      el('td', { class: 'center' }, el('input', {
        type: 'checkbox',
        checked: item.active,
        'aria-label': `Aktiv rad ${index + 1}`,
        onchange: (event) => {
          item.active = event.target.checked;
          changed();
        }
      })),
      el('td', { class: 'row-actions' },
        el('button', {
          type: 'button', class: 'icon', textContent: '↑', title: 'Flytta upp', disabled: Boolean(filter) || index === 0, dataset: { move: '-1' }, onclick: () => moveValue(index, -1)
        }),
        el('button', {
          type: 'button', class: 'icon', textContent: '↓', title: 'Flytta ned', disabled: Boolean(filter) || index === values.length - 1, dataset: { move: '1' }, onclick: () => moveValue(index, 1)
        }),
        el('button', {
          type: 'button',
          class: 'icon',
          textContent: '✕',
          title: 'Ta bort värdet. Vill du bara sluta erbjuda det i kartan, avmarkera Aktiv i stället.',
          onclick: () => {
            values.splice(index, 1);
            renderValues();
            changed();
          }
        }))));
  });
  $('#values').replaceChildren(...rows);
  markProblems();
}

function addValue() {
  const item = {
    key: nextKey++, value: '', label: '', src: '', active: true
  };
  state.draft.values.push(item);
  state.valueFilter = '';
  $('#value-filter').value = '';
  renderValues({ highlight: item.key });
  changed();
  const input = $(`#values tr[data-key="${item.key}"] input[name="value"]`);
  input.scrollIntoView({ block: 'center' });
  input.focus();
}

function sortValues() {
  state.draft.values.sort((a, b) => (a.label || a.value).trim().localeCompare((b.label || b.value).trim(), 'sv'));
  renderValues();
  changed();
}

function exportValues() {
  const data = state.draft.values.map(({
    value, label, src, active
  }) => ({
    value, ...(label && { label }), ...(src && { src }), ...(!active && { active })
  }));
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  el('a', { href: url, download: `${state.current.id}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---------- Import ----------

// Returnerar [{ value, label, src, active }] ur inklistrad text: JSON (Origos list, hela
// attributet med list, eller texter) eller ett värde per rad.
function parseImport(text) {
  const trimmed = text.trim();
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    let data;
    try {
      data = JSON.parse(trimmed);
    } catch (err) {
      throw new Error(`Ogiltig JSON: ${err.message}`);
    }
    if (!Array.isArray(data)) data = data.list || data.values;
    if (!Array.isArray(data)) throw new Error('Hittade ingen lista i JSON (list eller en array)');
    return data.map((item, i) => {
      if (typeof item === 'string') return { value: item };
      if (item && typeof item.value === 'string') {
        return {
          value: item.value, label: item.label, src: item.src, active: item.active
        };
      }
      throw new Error(`Post ${i + 1} saknar value`);
    });
  }
  return text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((value) => ({ value }));
}

function importValues(text, mode) {
  const items = parseImport(text);
  if (items.length === 0) throw new Error('Inga värden att importera');
  const target = mode === 'replace' ? [] : state.draft.values;
  const existing = new Set(target.map((v) => v.value));
  let added = 0;
  let skipped = 0;
  items.forEach((item) => {
    if (!item.value.trim() || existing.has(item.value)) {
      skipped += 1;
      return;
    }
    existing.add(item.value);
    target.push({
      key: nextKey++,
      value: item.value,
      label: typeof item.label === 'string' ? item.label : '',
      src: typeof item.src === 'string' ? item.src : '',
      active: item.active !== false
    });
    added += 1;
  });
  state.draft.values = target;
  state.valueFilter = '';
  $('#value-filter').value = '';
  renderValues();
  changed();
  return { added, skipped };
}

// ---------- Spara och ta bort ----------

async function save() {
  const { draft, current } = state;
  if (!draft.name.trim()) {
    showMessage('Listan måste ha ett namn.');
    $('#list-name').focus();
    return;
  }
  const problem = rowProblems();
  const firstError = draft.values.findIndex((v) => problem(v)?.level === 'error');
  if (firstError >= 0) {
    showMessage(`Rad ${firstError + 1}: ${problem(draft.values[firstError]).text.toLowerCase()}. Rätta raderna som är markerade.`);
    state.valueFilter = '';
    $('#value-filter').value = '';
    renderValues();
    $(`#values tr[data-key="${draft.values[firstError].key}"] input[name="value"]`).focus();
    return;
  }
  $('#save').disabled = true;
  try {
    const saved = await api('PUT', encodeURIComponent(current.id), {
      name: draft.name,
      description: draft.description,
      version: current.version,
      values: draft.values.map(({
        value, label, src, active
      }) => ({
        value, label, src, active
      }))
    });
    showList(saved);
    await loadLists();
    showMessage('Listan är sparad.', 'info');
  } catch (err) {
    showMessage(`Kunde inte spara: ${err.message}`);
    updateDirty();
  }
}

async function deleteList() {
  const { current } = state;
  const ok = window.confirm(`Ta bort listan "${current.name}" med ${current.values.length} värden?\n\nKartor som hämtar ${valuesUrl(current.id)} får inga värden längre.`);
  if (!ok) return;
  try {
    await api('DELETE', encodeURIComponent(current.id));
    clearList();
    await loadLists();
    showMessage('Listan är borttagen.', 'info');
  } catch (err) {
    showMessage(`Kunde inte ta bort listan: ${err.message}`);
  }
}

// ---------- Dialoger ----------

function setupDialogs() {
  document.querySelectorAll('dialog [data-close]').forEach((button) => {
    button.addEventListener('click', () => button.closest('dialog').close());
  });

  const newDialog = $('#new-dialog');
  let idTouched = false;
  $('#new-list').addEventListener('click', () => {
    if (!confirmDiscard()) return;
    $('#new-form').reset();
    $('#new-error').hidden = true;
    idTouched = false;
    newDialog.showModal();
  });
  $('#new-name').addEventListener('input', (event) => {
    if (!idTouched) $('#new-id').value = slugify(event.target.value);
  });
  $('#new-id').addEventListener('input', () => { idTouched = true; });
  $('#new-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    try {
      const list = await api('POST', '.', {
        id: $('#new-id').value.trim(),
        name: $('#new-name').value,
        description: $('#new-description').value,
        values: []
      });
      newDialog.close();
      state.current = null;
      state.draft = null;
      showList(list);
      await loadLists();
      $('#import').focus();
    } catch (err) {
      $('#new-error').textContent = err.message;
      $('#new-error').hidden = false;
    }
  });

  const importDialog = $('#import-dialog');
  $('#import').addEventListener('click', () => {
    $('#import-error').hidden = true;
    importDialog.showModal();
  });
  $('#import-form').addEventListener('submit', (event) => {
    event.preventDefault();
    const mode = new FormData(event.target).get('import-mode');
    try {
      if (mode === 'replace' && state.draft.values.length
        && !window.confirm(`Ersätta alla ${state.draft.values.length} värden?`)) return;
      const { added, skipped } = importValues($('#import-text').value, mode);
      importDialog.close();
      $('#import-text').value = '';
      showMessage(`${added} värden importerade${skipped ? `, ${skipped} hoppades över (fanns redan eller var tomma)` : ''}. Glöm inte att spara.`, 'info');
    } catch (err) {
      $('#import-error').textContent = err.message;
      $('#import-error').hidden = false;
    }
  });
}

// ---------- Start ----------

function setupEditor() {
  $('#list-filter').addEventListener('input', (event) => {
    state.listFilter = event.target.value;
    renderLists();
  });
  $('#list-name').addEventListener('input', (event) => {
    state.draft.name = event.target.value;
    $('#list-heading').textContent = event.target.value || state.current.id;
    updateDirty();
  });
  $('#list-description').addEventListener('input', (event) => {
    state.draft.description = event.target.value;
    updateDirty();
  });
  $('#value-filter').addEventListener('input', (event) => {
    state.valueFilter = event.target.value;
    renderValues();
  });
  $('#add-value').addEventListener('click', addValue);
  $('#sort').addEventListener('click', sortValues);
  $('#export').addEventListener('click', exportValues);
  $('#revert').addEventListener('click', () => {
    if (window.confirm('Ångra alla ändringar sedan listan sparades?')) {
      const { current } = state;
      state.current = null;
      showList(current);
    }
  });
  $('#delete-list').addEventListener('click', deleteList);
  $('#list-form').addEventListener('submit', (event) => {
    event.preventDefault();
    save();
  });
  document.addEventListener('keydown', (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key === 's' && state.draft) {
      event.preventDefault();
      if (isDirty()) save();
    }
  });
  document.querySelectorAll('[data-copy]').forEach((button) => {
    button.addEventListener('click', async () => {
      const source = document.getElementById(button.dataset.copy);
      const text = source.value ?? source.textContent;
      try {
        await navigator.clipboard.writeText(text);
        const label = button.textContent;
        button.textContent = 'Kopierat';
        setTimeout(() => { button.textContent = label; }, 1500);
      } catch {
        showMessage('Kunde inte kopiera. Markera texten och kopiera själv.');
      }
    });
  });
}

async function start() {
  setupEditor();
  setupDialogs();
  oidc.onBeforeLogin(stashDraft);
  $('#login').addEventListener('click', () => oidc.login());
  $('#logout').addEventListener('click', () => {
    if (confirmDiscard()) oidc.logout();
  });

  let config;
  try {
    config = await (await fetch('config.json', { cache: 'no-cache' })).json();
  } catch {
    showMessage('Kunde inte läsa sidans inställningar (config.json).');
    return;
  }
  state.apiBase = new URL(config.api, window.location.href).href;
  if (config.title) {
    document.title = config.title;
    $('#title').textContent = config.title;
  }

  let session;
  try {
    session = await oidc.init(config.auth);
  } catch (err) {
    showMessage(err.message);
    $('#login').hidden = false;
    return;
  }
  if (session.status === 'signed-out') {
    showMessage('Du är utloggad.', 'info');
    $('#login').hidden = false;
    return;
  }
  $('#user').textContent = session.status === 'disabled' ? 'Inloggning avstängd' : session.user.name;
  $('#logout').hidden = session.status === 'disabled';

  try {
    await loadLists();
  } catch (err) {
    showMessage(err.status === 403 ? `${err.message}. Kontakta förvaltaren av kartorna för att få behörighet.` : `Kunde inte hämta listorna: ${err.message}`);
    return;
  }
  $('#main').hidden = false;
  const id = decodeURIComponent(window.location.hash.slice(1));
  if (id && state.lists.some((list) => list.id === id)) await selectList(id);
  if (restoreDraft()) {
    showMessage('Inloggningen hade gått ut. Dina ändringar som inte var sparade är tillbaka: tryck Spara.', 'notice');
  }
}

start();
