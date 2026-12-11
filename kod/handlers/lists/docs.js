// Dokumentationssidan för API:t: Scalar visar OpenAPI-dokumentet på GET /openapi.json. Sidan
// ligger på GET /docs och dess skript på GET /docs.js, så sidan behöver inget inline-skript.
//
// Samma sida som i dialogkarta (dialogkarta/docs.js), men med listornas titel. Scalars version
// och integritetshash hämtas därifrån, så en uppgradering görs bara där.

const { SCALAR_URL, SCALAR_INTEGRITY } = require('../dialogkarta/docs');

// Scalar får bara prata med den här servern: inga typsnitt, ingen telemetri och ingen proxy från
// scalar.com. "Test request" går direkt till API:t, som ligger på samma origin.
const CSP = [
  "default-src 'none'",
  "script-src 'self' https://cdn.jsdelivr.net",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'"
].join('; ');

const escapeHtml = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function page(base, title) {
  return `<!doctype html>
<html lang="sv">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
</head>
<body>
  <div id="app" data-url="${escapeHtml(`${base}/openapi.json`)}"></div>
  <script src="${SCALAR_URL}" integrity="${SCALAR_INTEGRITY}" crossorigin="anonymous"></script>
  <script src="${escapeHtml(`${base}/docs.js`)}"></script>
</body>
</html>
`;
}

const script = `(function () {
  var app = document.getElementById('app');
  Scalar.createApiReference(app, {
    url: app.dataset.url,
    withDefaultFonts: false,
    telemetry: false,
    hideClientButton: true,
    showDeveloperTools: 'never',
    agent: { disabled: true },
    // Scalars knapp för deras egna tjänster (SDK, MCP) hör inte hemma här
    customCss: '.explore-scalar-cta { display: none !important; }'
  });
}());
`;

// Lägger till GET /docs och GET /docs.js. Måste komma före /{id}, annars tas "docs" för ett id.
function addDocsRoutes(router, title) {
  router.get('/docs', (req, res) => {
    res.set({ 'Content-Security-Policy': CSP, 'Cache-Control': 'no-cache' })
      .type('html')
      .send(page(req.baseUrl, title));
  });
  router.get('/docs.js', (req, res) => {
    res.set('Cache-Control', 'no-cache').type('js').send(script);
  });
}

module.exports = { addDocsRoutes };
