/**
 * OpenID Connect-inloggning via origo-server (/origoserver/auth), på samma sätt som i
 * report-issues-frontend. Origo-server håller klienthemligheten och växlar in koden;
 * sidan skapar och verifierar state. Token sparas i sessionStorage och försvinner när fliken stängs.
 *
 * Inloggningen ställs in av origo-server i config.json: auth = { url, client }, där client är
 * sidans namn i origo-servers conf.auth.clients.
 */

const sessionKey = 'listor.oidc.session';
const pendingKey = 'listor.oidc.pending';
const loggedOutKey = 'listor.oidc.loggedOut';
const expiryMargin = 60 * 1000; // förnya token en minut innan den går ut
const freshLogin = 30 * 1000; // 401 direkt efter inloggning ska inte ge en inloggningsloop

let auth = null;
let refreshing;
let beforeLogin = () => {};

function authUrl(path) {
  return `${auth.url.replace(/\/$/, '')}${path}`;
}

function readSession() {
  try {
    return JSON.parse(sessionStorage.getItem(sessionKey));
  } catch {
    return null;
  }
}

function randomString(bytes = 32) {
  const value = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(bytes))));
  return value.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Användarnamnet (sub) ur id-token. Token kommer direkt från origo-server, så den behöver inte verifieras här.
function subject(idToken) {
  try {
    const payload = idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(payload), (c) => c.charCodeAt(0)))).sub;
  } catch {
    return undefined;
  }
}

// Origo-server svarar { access_token, refresh_token, id_token, expires_at, displayname }
async function tokenRequest(params) {
  let response;
  try {
    response = await fetch(authUrl('/access_token'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params)
    });
  } catch {
    throw new Error('Kunde inte nå inloggningstjänsten.');
  }
  if (!response.ok) throw new Error(`Inloggningen misslyckades (HTTP ${response.status}).`);
  return response.json();
}

function saveSession(tokens, previous = {}) {
  const session = {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token || previous.refreshToken,
    idToken: tokens.id_token || previous.idToken,
    username: (tokens.id_token && subject(tokens.id_token)) || previous.username,
    displayName: tokens.displayname || previous.displayName,
    expiresAt: tokens.expires_at ? tokens.expires_at * 1000 : Date.now() + 300 * 1000,
    obtainedAt: Date.now()
  };
  sessionStorage.setItem(sessionKey, JSON.stringify(session));
  return session;
}

function refresh(session) {
  refreshing ??= tokenRequest({ refresh_token: session.refreshToken })
    .then((tokens) => saveSession(tokens, session))
    .finally(() => { refreshing = null; });
  return refreshing;
}

// Tar hand om tillbakaskicket från origo-server (?code=…&state=…)
async function handleCallback() {
  const params = new URLSearchParams(window.location.search);
  if (!params.has('code') && !params.has('error')) return;

  let pending = null;
  try {
    pending = JSON.parse(sessionStorage.getItem(pendingKey));
  } catch {
    // Ogiltigt innehåll behandlas som saknat
  }
  sessionStorage.removeItem(pendingKey);
  window.history.replaceState(null, '', window.location.pathname + ((pending && pending.returnTo) || ''));

  if (params.has('error')) {
    throw new Error(`Inloggningen misslyckades: ${params.get('error_description') || params.get('error')}`);
  }
  if (!pending || params.get('state') !== pending.state) {
    throw new Error('Inloggningen kunde inte verifieras. Försök igen.');
  }
  saveSession(await tokenRequest({ code: params.get('code') }));
}

export function enabled() {
  return Boolean(auth && auth.url && auth.client);
}

// Anropas precis innan sidan lämnas för inloggningen, så att sidan kan spara undan det som inte är sparat
export function onBeforeLogin(fn) {
  beforeLogin = fn;
}

// Skickar användaren till inloggningen. Promisen löses aldrig eftersom sidan lämnas.
// state = "<klientnamn>.<slumpvärde>": origo-server använder klientnamnet för att hitta
// tillbaka hit och skickar med hela state, som jämförs med det sparade.
export function login() {
  const state = `${auth.client}.${randomString()}`;
  sessionStorage.removeItem(loggedOutKey);
  sessionStorage.setItem(pendingKey, JSON.stringify({ state, returnTo: window.location.hash }));
  beforeLogin();
  window.location.assign(`${authUrl('/authorize')}?${new URLSearchParams({ state })}`);
  return new Promise(() => {});
}

// Origo-server har ingen utloggning, så sessionen rensas bara här
export function logout() {
  sessionStorage.removeItem(sessionKey);
  sessionStorage.setItem(loggedOutKey, '1');
  window.location.assign(window.location.pathname);
}

// Körs vid start med auth från config.json. Returnerar { status, user } där status är
// 'disabled' (ingen inloggning), 'signed-in' eller 'signed-out' (användaren loggade ut).
// Saknas inloggning skickas användaren vidare till inloggningen.
export async function init(config) {
  auth = config || null;
  if (!enabled()) return { status: 'disabled', user: null };
  await handleCallback();
  const session = readSession();
  if (session) {
    return {
      status: 'signed-in',
      user: { username: session.username, name: session.displayName || session.username || 'Inloggad' }
    };
  }
  if (sessionStorage.getItem(loggedOutKey)) return { status: 'signed-out', user: null };
  return login();
}

// Giltig access-token, förnyas vid behov. Utan inloggning returneras null.
export async function getAccessToken() {
  if (!enabled()) return null;
  const session = readSession();
  if (session && session.expiresAt - expiryMargin > Date.now()) return session.accessToken;
  if (session && session.refreshToken) {
    try {
      return (await refresh(session)).accessToken;
    } catch {
      // Refresh-token ogiltig, logga in på nytt
    }
  }
  return login();
}

// Anropas när API:t svarat 401. Returnerar en ny token att försöka igen med,
// eller null om användaren just loggat in (då är det behörighet, inte inloggning, som saknas).
export async function renewAfterUnauthorized() {
  if (!enabled()) return null;
  const session = readSession();
  if (session && Date.now() - session.obtainedAt < freshLogin) return null;
  if (session && session.refreshToken) {
    try {
      return (await refresh(session)).accessToken;
    } catch {
      // Faller igenom till ny inloggning
    }
  }
  sessionStorage.removeItem(sessionKey);
  return login();
}
