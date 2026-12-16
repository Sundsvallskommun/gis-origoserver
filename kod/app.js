var express = require('express');
const session = require('express-session');
var path = require('path');
var cors = require('cors');
const rateLimit = require('express-rate-limit');
var openapi = require('express-openapi');
var path = require('path');

var routes = require('./routes/index');
const lmApiProxy = require('./routes/lmapiproxy');
var mapStateRouter = require('./routes/mapstate');
var errors = require('./routes/errors');
var conf = require('./conf/config');
const bodyParser = require('body-parser');

var app = express();
app.set('trust proxy', 1);

const limiter = rateLimit({
	windowMs: 5 * 60 * 1000, // 5 minutes
	max: 10000, // Limit each IP to 10000 requests per `window` (here, per 15 minutes)
	standardHeaders: true, // Return rate limit info in the `RateLimit-*` headers
	legacyHeaders: false, // Disable the `X-RateLimit-*` headers
  ...(conf['behindProxy']?.trimForwardedPorts && { keyGenerator: (req, res) => {
    return req.ip.match(/\[?((\d+\.?){4}|((:?[a-z0-9]{0,8}){2,8}))\]?/i, "$1")[1]; // Client ip without port
  }})
})

// apply rate limiter to all requests
app.use(limiter);

if (conf['session']) {
  var configOptions = Object.assign({}, conf['session']);
  var isProduction = process.env.NODE_ENV === 'production';
  
  // Build cookie options in a way that always enforces Secure in production
  var cookieOptions = {
    httpOnly: true,
    secure: true,
    sameSite: 'none'
  };

  if (configOptions.cookie) {
    // Start from configured cookie options
    cookieOptions = Object.assign({}, cookieOptions, configOptions.cookie);
  }

  if (isProduction) {
    // Never allow disabling Secure cookies in production
    cookieOptions.secure = true;
  }

  // Sessions are kept in PostgreSQL when session.store is configured, otherwise in memory
  // (MemoryStore, only for development: it is lost on restart and never cleans up).
  var sessionStore;
  if (configOptions.store) {
    const { Pool } = require('pg');
    const PgSession = require('connect-pg-simple')(session);
    const storeConf = configOptions.store;
    const sessionPool = new Pool({
      host: storeConf.db_host,
      port: storeConf.db_port,
      database: storeConf.db_database,
      user: storeConf.db_username,
      password: storeConf.db_password,
      ssl: false
    });
    sessionPool.on('error', (err) => console.error('session: fel i databasanslutningen:', err.message));
    sessionStore = new PgSession({
      pool: sessionPool,
      schemaName: storeConf.db_schema || 'public',
      tableName: storeConf.table || 'session',
      createTableIfMissing: storeConf.create_table === true,
      pruneSessionInterval: storeConf.prune_interval ?? 15 * 60,
      errorLog: (...args) => console.error('session:', ...args)
    });
  } else if (isProduction) {
    console.warn('session: session.store saknas i config, sessionerna ligger i minnet (MemoryStore)');
  }

  app.use(session({
    secret: configOptions.secret,
    store: sessionStore,
    resave: false,
    // Only save sessions that hold something (e.g. a login), not one per anonymous request.
    saveUninitialized: false,
    cookie: cookieOptions
  }));
}


// Dialogkarta tolkar själv sina anrop: större dialoger än bodyParsers 100 kB, och bilagor som
// rå body, även .json-filer som annars skulle tolkas här.
const DIALOGKARTA_PATH = '/origoserver/api/v1/dialogs';
// Gemener, eftersom Express routing inte skiljer på stora och små bokstäver.
const isDialogkarta = (req) => {
  const p = req.path.toLowerCase();
  return p === DIALOGKARTA_PATH || p.startsWith(`${DIALOGKARTA_PATH}/`);
};
// Värdelistorna tolkar också själva, eftersom en lista kan vara större än 100 kB.
const LISTS_PATH = '/origoserver/api/v1/lists';
const isLists = (req) => {
  const p = req.path.toLowerCase();
  return p === LISTS_PATH || p.startsWith(`${LISTS_PATH}/`);
};
const jsonParser = bodyParser.json();
app.use((req, res, next) => ((conf['dialogkarta'] && isDialogkarta(req)) || (conf['lists'] && isLists(req))
  ? next()
  : jsonParser(req, res, next)));

if (conf['cors']) {
  var configOptions = Object.assign({}, conf['cors']);
  var corsOptions = {};
  // Configures the Access-Control-Allow-Origin CORS header.
  if ('origin' in configOptions) {
    corsOptions['origin'] = configOptions.origin;
  }
  // Configures the Access-Control-Allow-Methods CORS header.
  if ('methods' in configOptions) {
    corsOptions['methods'] = configOptions.methods;
  }
  // Configures the Access-Control-Allow-Headers CORS header.
  if ('headers' in configOptions) {
    corsOptions['allowedHeaders'] = configOptions.headers;
  }
  // Configures the Access-Control-Allow-Credentials CORS header.
  if ('credentials' in configOptions) {
    corsOptions['credentials'] = configOptions.credentials;
  }
  // Some legacy browsers (IE11, various SmartTVs) choke on 204
  if ('optionsSuccessStatus' in configOptions) {
    corsOptions['optionsSuccessStatus'] = configOptions.optionsSuccessStatus;
  }
  app.use(cors(corsOptions));
}

if (conf['reportIssues']) {
  app.use('/origoserver/api/v1/report-issues', require('./handlers/openapi/reportIssuesAuth'));
}

// Medborgardialoger (Dialogkarta-pluginet). Beskrivs av OpenAPI 3.2 på .../dialogs/openapi.json.
// För verktyg som bara läser OpenAPI 3.0 (t.ex. WSO2 API Manager) finns en omgjord kopia på
// .../dialogs/openapi-3.0.json. Den läggs till här och inte i handlers/dialogkarta, som hålls i
// synk med dialog-karta-repot.
if (conf['dialogkarta']) {
  const { toOpenApi30 } = require('./lib/openapi30');
  const dialogsDoc30 = toOpenApi30(require('./handlers/dialogkarta/openapi'));
  app.get(`${DIALOGKARTA_PATH}/openapi-3.0.json`, (req, res) => {
    res.json({ ...dialogsDoc30, servers: [{ url: DIALOGKARTA_PATH }] });
  });
  app.use(DIALOGKARTA_PATH, require('./handlers/dialogkarta')(conf['dialogkarta']));
}

// Värdelistor, t.ex. till searchList i Origos redigering, och sidan där de hanteras.
if (conf['lists']) {
  const lists = require('./handlers/lists')(conf['lists']);
  app.use(LISTS_PATH, lists.api);
  if (lists.ui) app.use('/origoserver/listor', lists.ui);
}

openapi.initialize({
  apiDoc: require('./handlers/openapi/api-doc.js'),
  app: app,
  paths: [
    path.resolve(__dirname, 'handlers/openapi/api-zoning'),
		path.resolve(__dirname, 'handlers/openapi/api-nyko'),
		path.resolve(__dirname, 'handlers/openapi/api-precheck'),
    // Handlers för report-issues läser conf.reportIssues när de laddas
    ...(conf['reportIssues'] ? [path.resolve(__dirname, 'handlers/openapi/api-report-issues')] : []),
  ],
});

openapi.initialize({
  apiDoc: require('./handlers/openapi/api-estate/api-doc.js'),
  app: app,
  paths: [
		path.resolve(__dirname, 'handlers/openapi/api-estate'),
  ],
});

openapi.initialize({
  apiDoc: require('./handlers/openapi/api-estate-v2/api-doc.js'),
  app: app,
  paths: [
		path.resolve(__dirname, 'handlers/openapi/api-estate-v2/'),
  ],
});

openapi.initialize({
  apiDoc: require('./handlers/openapitest/api-estate/api-doc.js'),
  app: app,
  paths: [
		path.resolve(__dirname, 'handlers/openapitest/api-estate'),
  ],
});

openapi.initialize({
  apiDoc: require('./handlers/openapitest/api-association/api-doc.js'),
  app: app,
  paths: [
		path.resolve(__dirname, 'handlers/openapitest/api-association/'),
  ],
});

openapi.initialize({
  apiDoc: require('./handlers/openapi/api-geometry-query/api-doc.js'),
  app: app,
  paths: [
		path.resolve(__dirname, 'handlers/openapi/api-geometry-query/'),
  ],
});

var server = app.listen(3001, function () {
  var host = server.address().address
  var port = server.address().port

  console.log('Origo server listening at http://%s:%s', host, port)
});

// Relative paths (views, config) resolve from the kod folder, wherever the server is started from
process.chdir(__dirname);

var handlebars = require('express-handlebars')
    .create({ defaultLayout: 'main', helpers: {
      eq: function (v1, v2) { return v1 === v2; },
      ne: function (v1, v2) { return v1 !== v2; },
      lt: function (v1, v2) { return v1 < v2; },
      gt: function (v1, v2) { return v1 > v2; },
      lte: function (v1, v2) { return v1 <= v2; },
      gte: function (v1, v2) { return v1 >= v2; },
      and: function () { return Array.prototype.every.call(arguments, Boolean); },
      or: function () { return Array.prototype.slice.call(arguments, 0, -1).some(Boolean); },
      dateFormat: require('handlebars-dateformat')
    }});
app.engine('handlebars', handlebars.engine);
app.set('view engine', 'handlebars');
app.set('views', path.join(__dirname, 'views'));
app.set('trust proxy', 1)
app.get('/origoserver/ip', (request, response) => response.send(request.ip))
app.get('/origoserver/x-forwarded-for', (request, response) => response.send(request.headers['x-forwarded-for']));

// uncomment after placing your favicon in /public
//app.use(favicon(__dirname + '/public/favicon.ico'));
app.use(express.urlencoded({ extended: true }));
app.use(express.json({limit: "50mb"}));
app.use(express.urlencoded({limit: "50mb", extended: true, parameterLimit:50000}));
app.use(express.json({limit: '50mb'}));
app.use(express.urlencoded({limit: '50mb', extended: true, parameterLimit:50000}));
app.use(express.static(path.join(__dirname, 'public')));

app.use('/origoserver/', routes);
// The admin interface is only enabled if conf.adminDataBase exists, since it opens that database.
if (conf["adminDataBase"]) {
  app.use("/admin", require("./routes/admin"));
}
app.use('/mapstate', mapStateRouter);
if (conf['lmapiproxy']) {
  conf['lmapiproxy'].forEach(proxyAppConfig => app.use(`/origoserver/lmapiproxy/${proxyAppConfig.id}`, lmApiProxy(proxyAppConfig)));
}
// SAML login is only enabled if conf.authsaml exists, since the handler reads it when it is loaded.
if (conf['authsaml']) {
  app.use('/origoserver/auth/saml', require('./handlers/authsaml'));
}
// Sundsvall special felhanterare
app.use((err, req, res, next) => {
  if (err !== null && typeof err === 'object' && 'status' in err) {
    res.status(err.status).json({ error: err.errors }); // Returnera fel i JSON-format
  } else {
    next(err);
  }
});
app.use(errors);

module.exports = app;
