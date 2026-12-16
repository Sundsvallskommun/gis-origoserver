// Värdelistor, t.ex. listorna till searchList i Origos redigering, som annars ligger direkt i
// kartans konfiguration. Listorna sparas i PostgreSQL (sql/lists/schema.sql) och hanteras på
// sidan /origoserver/listor/.
//
// API:t på /origoserver/api/v1/lists beskrivs av OpenAPI 3.2-dokumentet i openapi.js, som också
// styr routing och validering som i dialogkarta: varje operation där blir en route, varje anrop
// kontrolleras mot schemana innan handlern körs, och handlarna nedan slås upp på operationId.
// Dokumentet serveras på .../lists/openapi.json och dokumentationssidan (Scalar) på .../lists/docs.
// För verktyg som bara läser OpenAPI 3.0 (t.ex. WSO2 API Manager) finns en omgjord kopia på
// .../lists/openapi-3.0.json.
//
// Att hämta värdena (GET /{id}/values) är öppet. Operationer med security i dokumentet kräver
// inloggning (access token från /origoserver/auth) av en användare i ad_group eller ad_user.
//
// Med values_only: true finns bara GET /{id}/values (och API-beskrivningen), t.ex. på en server
// som nås utifrån medan listorna ändras på en intern. Sidan och inloggningen används då inte.

const express = require('express');
const path = require('path');
const apiDoc = require('./openapi');
const { createOpenApi } = require('../dialogkarta/openapi-validator');
const { addDocsRoutes } = require('./docs');
const { toOpenApi30 } = require('../../lib/openapi30');
const { httpError } = require('./stores/pg-store');

function createStore(listsConf) {
  if (listsConf.storage === 'memory') {
    const { createMemoryStore } = require('./stores/memory-store');
    return createMemoryStore();
  }
  const { Pool } = require('pg');
  const { createPgStore } = require('./stores/pg-store');
  const pool = new Pool({
    host: listsConf.db_host,
    port: listsConf.db_port,
    database: listsConf.db_database,
    user: listsConf.db_username,
    password: listsConf.db_password,
    ssl: false,
  });
  pool.on('error', (err) => console.error('lists: fel i databasanslutningen:', err.message));
  return createPgStore({ pool, schema: listsConf.db_schema || 'listor' });
}

// Värdet i Origos searchList-format: bara de egenskaper som har ett värde.
function toOrigo({ value, label, src }) {
  return { value, ...(label && { label }), ...(src && { src }) };
}

const emptyToNull = (text) => (typeof text === 'string' && text.trim() ? text.trim() : null);

// Anropet följer redan schemat. Här trimmas namn, beskrivning, etikett och bild (värdet trimmas
// inte), och dubbletter avvisas, eftersom det inte går att uttrycka i JSON Schema.
function cleanList(body) {
  const seen = new Set();
  const values = (body.values || []).map(({
    value, label, src, active
  }, i) => {
    if (seen.has(value)) throw httpError(400, `Rad ${i + 1}: värdet ${JSON.stringify(value)} finns redan i listan`);
    seen.add(value);
    return {
      value, label: emptyToNull(label), src: emptyToNull(src), active: active !== false
    };
  });
  return { name: body.name.trim(), description: emptyToNull(body.description), values };
}

function createHandlers({ store, getUser, document }) {
  return {
    getOpenApiDocument(req, res) {
      // servers pekar på där routern är monterad.
      res.json({ ...document, servers: [{ url: req.baseUrl || '/' }] });
    },

    // Öppen, för kartorna. no-cache med ETag (Express sätter den) så att ändringar syns direkt.
    async getListValues(req, res) {
      const values = await store.getActiveValues(req.params.id);
      if (!values) throw httpError(404, `Listan ${req.params.id} finns inte`);
      res.set('Cache-Control', 'no-cache').json(values.map(toOrigo));
    },

    async listLists(req, res) {
      res.json(await store.listLists());
    },

    async createList(req, res) {
      const list = await store.createList({ id: req.body.id, ...cleanList(req.body) }, getUser(req));
      res.status(201).location(`${req.baseUrl}/${list.id}`).json(list);
    },

    async getList(req, res) {
      const list = await store.getList(req.params.id);
      if (!list) throw httpError(404, `Listan ${req.params.id} finns inte`);
      res.json(list);
    },

    async updateList(req, res) {
      res.json(await store.updateList(req.params.id, { ...cleanList(req.body), version: req.body.version }, getUser(req)));
    },

    async deleteList(req, res) {
      await store.deleteList(req.params.id);
      res.status(204).end();
    }
  };
}

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// "/{id}/values" -> "/:id/values"
const expressPath = (p) => p.replace(/\{(\w+)\}/g, ':$1');

// Taggarna för det som finns kvar med values_only.
const VALUES_ONLY_TAGS = ['values', 'meta'];
const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace', 'query'];

// Dokumentet med bara operationerna som har någon av taggarna, så att både routerna och det som
// serveras (openapi.json, openapi-3.0.json, docs) bara visar dem.
function withOnlyTags(document, tags) {
  const keep = (op) => (op.tags || []).some((tag) => tags.includes(tag));
  const paths = {};
  Object.entries(document.paths).forEach(([p, item]) => {
    const kept = Object.fromEntries(Object.entries(item)
      .filter(([key, op]) => !METHODS.includes(key) || keep(op)));
    if (METHODS.some((m) => kept[m])) paths[p] = kept;
  });
  return {
    ...document,
    tags: (document.tags || []).filter((tag) => tags.includes(tag.name)),
    paths
  };
}

function createApiRouter({
  store,
  requireLogin,
  getUser,
  // false, 'warn' (logga avvikelser) eller 'strict' (svara 500 vid avvikelse, för tester)
  validateResponses = false,
  docs = true,
  valuesOnly = false,
  document: fullDocument = apiDoc
}) {
  // Handlarna jämförs med hela dokumentet, också med values_only.
  const allOperations = createOpenApi(fullDocument).operations();
  const documented = new Set(allOperations.map((o) => o.op.operationId));
  const allHandlers = createHandlers({ store, getUser, document: fullDocument });
  const missing = [...documented].filter((id) => !allHandlers[id]);
  const extra = Object.keys(allHandlers).filter((id) => !documented.has(id));
  if (missing.length || extra.length) {
    throw new Error(`Handlers and openapi.js differ. Missing handlers: ${missing.join(', ') || '-'}; not documented: ${extra.join(', ') || '-'}`);
  }

  const document = valuesOnly ? withOnlyTags(fullDocument, VALUES_ONLY_TAGS) : fullDocument;
  const openapi = createOpenApi(document);
  const operations = openapi.operations();
  const handlers = createHandlers({ store, getUser, document });
  const router = express.Router();
  // Större än den gemensamma bodyParser-gränsen på 100 kB; app.js låter listorna tolka själva.
  const jsonBody = express.json({ limit: '5mb' });

  // Inte en del av API:t och därför inte i dokumentet. Före /{id}, som de fasta sökvägarna nedan.
  const document30 = toOpenApi30(document);
  router.get('/openapi-3.0.json', (req, res) => {
    res.json({ ...document30, servers: [{ url: req.baseUrl || '/' }] });
  });
  if (docs) addDocsRoutes(router, document.info.title);

  // Fasta sökvägar före sökvägar med parametrar, så att /openapi.json inte tas för ett /{id}.
  operations
    .sort((a, b) => Number(a.path.includes('{')) - Number(b.path.includes('{')))
    .forEach((operation) => {
      const { op, method, path: opPath } = operation;
      const middleware = [];
      if (validateResponses) middleware.push(openapi.responseValidator(operation, validateResponses));
      if (operation.security.length > 0) {
        middleware.push(requireLogin, (req, res, next) => {
          res.set('Cache-Control', 'no-store');
          next();
        });
      }
      if (op.requestBody) middleware.push(jsonBody);
      middleware.push(openapi.requestValidator(operation));
      router[method](expressPath(opPath), ...middleware, wrap(handlers[op.operationId]));
    });

  // Fel från valideringen (400, 415), lagringen (404, 409) och express.json (400, 413) går till
  // klienten, annat loggas.
  // eslint-disable-next-line no-unused-vars
  router.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) {
      console.error('lists:', err);
      return res.status(500).json({ error: 'Något gick fel när listan skulle läsas eller sparas' });
    }
    const message = err.type === 'entity.parse.failed' ? 'Ogiltig JSON' : err.message;
    return res.status(status).json({ error: message });
  });

  return router;
}

// Sidan för att hantera listorna. Använder relativa sökvägar till API:t och inloggningen, så
// den måste ligga under /origoserver/ (som /origoserver/listor/) och ha ett avslutande snedstreck.
function createUiRouter({ loginRequired, authClient, title }) {
  const router = express.Router();
  router.get('/', (req, res, next) => {
    if (req.originalUrl.split('?')[0].endsWith('/')) return next();
    // Relativ omdirigering (/origoserver/listor -> listor/), så den kan aldrig leda till en
    // annan webbplats. Frågan behålls för inloggningens ?code=…&state=….
    const mountName = req.baseUrl.split('/').pop();
    const query = new URLSearchParams();
    Object.entries(req.query).forEach(([key, value]) => {
      if (typeof value === 'string') query.set(key, value);
    });
    return res.redirect(301, `${mountName}/${query.size ? `?${query}` : ''}`);
  });
  router.get('/config.json', (req, res) => {
    res.set('Cache-Control', 'no-cache').json({
      title,
      api: '../api/v1/lists/',
      auth: loginRequired ? { url: '../auth', client: authClient } : null
    });
  });
  router.use(express.static(path.join(__dirname, 'public'), {
    setHeaders: (res) => res.set('Cache-Control', 'no-cache')
  }));
  return router;
}

// requireAdGroupMember och store kan bytas ut i tester.
module.exports = function lists(listsConf, {
  requireAdGroupMember = require('../auth/requireAdGroupMember'),
  store = createStore(listsConf),
} = {}) {
  const valuesOnly = listsConf.values_only === true;
  const loginRequired = !valuesOnly && listsConf.require_login !== false;
  const requireLogin = loginRequired
    ? requireAdGroupMember({
      name: 'lists',
      forbidden: 'Du saknar behörighet att ändra listorna',
      adGroup: listsConf.ad_group,
      adUser: listsConf.ad_user,
    })
    : (req, res, next) => next();

  return {
    api: createApiRouter({
      store,
      requireLogin,
      getUser: (req) => req.user?.username || null,
      validateResponses: listsConf.validate_responses || false,
      docs: listsConf.docs !== false,
      valuesOnly,
    }),
    // Med values_only finns ingen sida.
    ui: valuesOnly ? null : createUiRouter({
      loginRequired,
      authClient: listsConf.auth_client || 'lists',
      title: listsConf.title || 'Värdelistor'
    })
  };
};

module.exports.apiDoc = apiDoc;
