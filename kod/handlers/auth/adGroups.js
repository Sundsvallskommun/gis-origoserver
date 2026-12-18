const conf = require('../../conf/config');
const fs = require('fs');
const path = require('path');
const { Client, AndFilter, EqualityFilter, ExtensibleFilter, NoSuchObjectError } = require('ldapts');

// Members of AD groups, looked up with the AD account in conf.auth (ad_url, ad_base_dn,
// ad_username, ad_password, ad_ca_file, ad_cache_minutes). Used by requireAdGroupMember and by
// report-issues for the list of case officers.

// conf.auth may be missing; the lookups then fail instead of the server not starting.
const adConf = () => conf.auth || {};
const cacheMs = () => (adConf().ad_cache_minutes || 15) * 60 * 1000;

// userAccountControl flag for a disabled account
const ACCOUNTDISABLE = 0x2;

// LDAP_MATCHING_RULE_IN_CHAIN: membership through nested groups counts
const IN_CHAIN = '1.2.840.113556.1.4.1941';
const USER_ATTRIBUTES = ['sAMAccountName', 'displayName', 'givenName', 'sn', 'mail', 'userAccountControl'];
const CONNECT_TIMEOUT_MS = 10 * 1000;
const TIMEOUT_MS = 30 * 1000;

// Per group: { at, users }
const caches = new Map();

// The AD server has a certificate from the municipality's internal CA, which Node doesn't trust
// by default. A relative path is resolved from the server's root folder. Read on the first call,
// so a missing file only breaks the AD lookups and not the whole server.
let tlsOptions;
function getTlsOptions() {
  const { ad_ca_file: caFile } = adConf();
  if (!caFile) return undefined;
  if (!tlsOptions) {
    const caPath = path.resolve(__dirname, '../..', caFile);
    tlsOptions = { ca: fs.readFileSync(caPath) };
  }
  return tlsOptions;
}

// true if the AD account for the lookups is set in conf.auth
function isConfigured() {
  const { ad_url: url, ad_password: password } = adConf();
  return Boolean(url && password);
}

// The group's DN. group is the group's name (cn), as in the config, or already a DN.
async function findGroupDn(client, baseDN, group) {
  const isDn = /^cn=/i.test(group) && group.includes(',');
  const { searchEntries } = isDn
    ? await client.search(group, { scope: 'base', filter: '(objectClass=group)', attributes: ['dn'] })
      .catch((err) => (err instanceof NoSuchObjectError ? { searchEntries: [] } : Promise.reject(err)))
    : await client.search(baseDN, {
      scope: 'sub',
      filter: new AndFilter({ filters: [
        new EqualityFilter({ attribute: 'objectClass', value: 'group' }),
        new EqualityFilter({ attribute: 'cn', value: group }),
      ] }),
      attributes: ['dn'],
    });
  return searchEntries.length > 0 ? searchEntries[0].dn : null;
}

async function fetchGroupMembers(group) {
  if (!isConfigured()) {
    throw new Error('AD-uppslag är inte konfigurerat (ad_url och ad_password i conf.auth)');
  }
  const auth = adConf();
  const client = new Client({
    url: auth.ad_url,
    tlsOptions: getTlsOptions(),
    connectTimeout: CONNECT_TIMEOUT_MS,
    timeout: TIMEOUT_MS,
  });
  try {
    await client.bind(auth.ad_username, auth.ad_password);
    const groupDn = await findGroupDn(client, auth.ad_base_dn, group);
    if (!groupDn) throw new Error(`AD-gruppen ${group} hittades inte`);
    // The matching rule LDAP_MATCHING_RULE_IN_CHAIN makes AD include members of nested groups.
    // Paged, since AD answers at most 1000 entries per page.
    const { searchEntries } = await client.search(auth.ad_base_dn, {
      scope: 'sub',
      filter: new AndFilter({ filters: [
        new EqualityFilter({ attribute: 'objectCategory', value: 'person' }),
        new EqualityFilter({ attribute: 'objectClass', value: 'user' }),
        new ExtensibleFilter({ matchType: 'memberOf', rule: IN_CHAIN, value: groupDn }),
      ] }),
      attributes: USER_ATTRIBUTES,
      paged: { pageSize: 500 },
    });
    return searchEntries;
  } finally {
    await client.unbind().catch(() => {});
  }
}

function toMember(user) {
  const name = user.displayName || [user.givenName, user.sn].filter(Boolean).join(' ') || user.sAMAccountName;
  return { username: user.sAMAccountName, name, email: user.mail || null };
}

// Active members of the AD group: [{ username, name, email }], sorted by name.
async function getGroupMembers(group) {
  const cache = caches.get(group);
  if (cache && Date.now() - cache.at < cacheMs()) return cache.users;

  const users = (await fetchGroupMembers(group))
    .filter((user) => user.sAMAccountName && !(Number(user.userAccountControl) & ACCOUNTDISABLE))
    .map(toMember)
    .sort((a, b) => a.name.localeCompare(b.name, 'sv'));

  caches.set(group, { at: Date.now(), users });
  return users;
}

// The last fetched list for the group, even if it is old. null if AD has never answered.
function cachedGroupMembers(group) {
  return caches.get(group)?.users || null;
}

module.exports = {
  isConfigured,
  getGroupMembers,
  cachedGroupMembers,
};
