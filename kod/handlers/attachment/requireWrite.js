// Optional login for changing attachments (upload and delete). With require_login: true in
// conf.attachment the user must be logged in to the map and be in ad_group (a group or a list of
// groups; default conf.auth.ad_group). Reading is always open.
//
// Origo's attachment client sends no token, but the editing maps' OIDC plugin logs in through
// /origoserver/auth/access_token, which stores the user in the session. The user is therefore read
// from the session cookie, and the map must be on the same address as origoserver.
//
// The cookie is also sent with requests from other sites (sameSite 'none'), so the request must
// also come from the map's own address (Origin), otherwise another page could upload or delete
// attachments in the user's name.
//
//   allowed_origins - addresses that may make changes, e.g. ['https://karta.sundsvall.se'].
//                     Default the same address as the server (Origin is compared with
//                     Host/X-Forwarded-Host).
//
// Without AD, basic_auth gives a username and password instead, when require_login isn't true:
//
//   basic_auth: { users: { redigerare: process.env.ATTACHMENT_PASSWORD }, realm: 'Bilagor' }
//
// The server answers 401 with WWW-Authenticate: Basic, so the browser asks for the username and
// password the first time and then sends them itself; Origo needs no changes. The browser also
// sends them with requests from other sites, so the Origin check above applies here too. A user
// without a password (f.e. an unset environment variable) can't log in; with no such users at
// all, changes are refused.

const crypto = require('crypto');
const conf = require('../../conf/config');

const host = (value) => String(value || '').split(',')[0].trim().toLowerCase();

function isAllowedOrigin(origin, req, allowedOrigins) {
  if (!origin) return false;
  const normalized = origin.replace(/\/$/, '').toLowerCase();
  if (allowedOrigins.length) return allowedOrigins.includes(normalized);
  let originHost;
  try {
    originHost = new URL(normalized).host;
  } catch {
    // Among others Origin: null from a sandboxed page
    return false;
  }
  return originHost === host(req.get('x-forwarded-host') || req.get('host'));
}

// Compared byte by byte over the expected length whatever was given, so that the time doesn't
// tell how much was right.
function sameSecret(given, expected) {
  const expectedBytes = Buffer.from(expected, 'utf8');
  const givenBytes = Buffer.from(given, 'utf8');
  const padded = Buffer.alloc(expectedBytes.length);
  givenBytes.copy(padded, 0, 0, expectedBytes.length);
  const same = crypto.timingSafeEqual(padded, expectedBytes);
  return same && givenBytes.length === expectedBytes.length;
}

// "Authorization: Basic base64(username:password)" -> { username, password }, or null.
function basicCredentials(header) {
  const match = /^Basic\s+([A-Za-z0-9+/=]+)\s*$/i.exec(header || '');
  if (!match) return null;
  const decoded = Buffer.from(match[1], 'base64').toString('utf8');
  const colon = decoded.indexOf(':');
  if (colon < 0) return null;
  return { username: decoded.slice(0, colon), password: decoded.slice(colon + 1) };
}

function createBasicAuth(basicConf = {}) {
  const users = new Map(Object.entries(basicConf.users || {})
    .filter(([, password]) => typeof password === 'string' && password.length > 0));
  const realm = String(basicConf.realm || 'Bilagor').replace(/["\\]/g, '');
  if (users.size === 0) {
    console.error('attachment: basic_auth har inga användare med lösenord, så ingen kan ändra bilagor');
  }

  return function requireBasicAuth(req, res, next) {
    const given = basicCredentials(req.get('authorization'));
    const expected = given && users.get(given.username);
    if (given && expected !== undefined && sameSecret(given.password, expected)) {
      req.user = { username: given.username };
      return next();
    }
    if (given) console.warn(`attachment: nekad, fel användarnamn eller lösenord för ${JSON.stringify(given.username)}`);
    res.set('WWW-Authenticate', `Basic realm="${realm}", charset="UTF-8"`);
    return res.status(401).json({ error: 'Inloggning krävs' });
  };
}

// requireAdGroupMember can be replaced in tests.
module.exports = function createRequireWrite(attachmentConf = {}, {
  requireAdGroupMember = require('../auth/requireAdGroupMember'),
} = {}) {
  const loginRequired = attachmentConf.require_login === true;
  if (loginRequired && attachmentConf.basic_auth) {
    console.warn('attachment: basic_auth används inte när require_login är true');
  }
  if (!loginRequired && !attachmentConf.basic_auth) return (req, res, next) => next();

  if (loginRequired && !conf.session) {
    console.error('attachment: require_login kräver conf.session (sessionskakan från inloggningen)');
  }
  const allowedOrigins = [].concat(attachmentConf.allowed_origins || [])
    .map((origin) => String(origin).replace(/\/$/, '').toLowerCase());

  const requireUser = loginRequired
    ? requireAdGroupMember({
      name: 'attachment',
      forbidden: 'Du saknar behörighet att ändra bilagor',
      adGroup: attachmentConf.ad_group,
      getUserinfo: async (req) => (req.session && req.session.userinfo) || null,
    })
    : createBasicAuth(attachmentConf.basic_auth);

  return function requireWrite(req, res, next) {
    if (!isAllowedOrigin(req.get('origin'), req, allowedOrigins)) {
      console.warn(`attachment: nekad, otillåten Origin ${JSON.stringify(req.get('origin') || null)}`);
      return res.status(403).json({ error: 'Anropet kommer från en otillåten adress' });
    }
    return requireUser(req, res, next);
  };
};

module.exports.isAllowedOrigin = isAllowedOrigin;
module.exports.basicCredentials = basicCredentials;
