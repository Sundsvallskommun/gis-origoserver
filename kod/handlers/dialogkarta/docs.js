// Documentation page for the API: Scalar (https://scalar.com) renders the OpenAPI document at
// GET /openapi.json. Served by the router at GET /docs, with the page's script at GET /docs.js
// so the page needs no inline script.
//
// Scalar is loaded from jsDelivr with a pinned version and a Subresource Integrity hash, so a
// changed file on the CDN is refused by the browser. To upgrade: change the version, download
// the file and set the hash to
//   echo "sha384-$(curl -sL <url> | openssl dgst -sha384 -binary | base64 -w0)"

const SCALAR_VERSION = '1.75.1';
const SCALAR_URL = `https://cdn.jsdelivr.net/npm/@scalar/api-reference@${SCALAR_VERSION}/dist/browser/standalone.js`;
const SCALAR_INTEGRITY = 'sha384-G+2Q2i9l3PPfmYkk0b4BAIUrs7xb/DNaTL1wCYYab4c9dIKlCyiqzC0Qx3eq9Wf6';

// Scalar is only allowed to talk to this server: no fonts, telemetry or proxy from scalar.com.
// Requests from "Test request" go straight to the API, which is on the same origin.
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

function page(base) {
  return `<!doctype html>
<html lang="sv">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Dialogkarta API</title>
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

// Adds GET /docs and GET /docs.js. Must come before the /{id} routes, or "docs" is taken for an id.
function addDocsRoutes(router) {
  router.get('/docs', (req, res) => {
    res.set({ 'Content-Security-Policy': CSP, 'Cache-Control': 'no-cache' })
      .type('html')
      .send(page(req.baseUrl));
  });
  router.get('/docs.js', (req, res) => {
    res.set('Cache-Control', 'no-cache').type('js').send(script);
  });
}

module.exports = { addDocsRoutes, SCALAR_URL, SCALAR_INTEGRITY };
