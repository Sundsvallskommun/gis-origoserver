// adGroups against a fake AD: the ldapts client is replaced, so the test needs no AD. Checks the
// searches that are sent (group by cn or DN, members through nested groups, paged), that disabled
// accounts are left out and that the connection is always closed.
//   npm run test:auth
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const ldapts = require('ldapts');

const handlers = path.resolve(__dirname, '../..');
const configFile = require.resolve(path.join(handlers, '../conf/config'));
const conf = {
  auth: {
    ad_url: 'ldaps://ad.example.se',
    ad_base_dn: 'dc=example,dc=se',
    ad_username: 'svc@example.se',
    ad_password: 'secret',
  },
};
require.cache[configFile] = { id: configFile, filename: configFile, loaded: true, exports: conf };

// The fake AD: groups by cn and DN, and the users that are members of each group DN, nested
// groups included, as AD answers the matching rule in chain.
const GROUP_DN = 'CN=Planerare,OU=Grupper,DC=example,DC=se';
let ad;
let clients;

class FakeClient {
  constructor(options) {
    this.options = options;
    this.searches = [];
    this.unbound = false;
    clients.push(this);
  }

  async bind(dn, password) {
    this.bound = { dn, password };
    if (ad.bindError) throw ad.bindError;
  }

  async search(base, options) {
    const filter = String(options.filter);
    this.searches.push({ base, ...options, filter });
    if (ad.searchError) throw ad.searchError;
    if (options.scope === 'base') {
      if (!ad.groups.includes(base)) throw new ldapts.NoSuchObjectError('no such object');
      return { searchEntries: [{ dn: base }] };
    }
    const byCn = filter.match(/\(cn=(.*?)\)/);
    if (byCn) {
      const dn = ad.groups.find((g) => g.startsWith(`CN=${byCn[1]},`));
      return { searchEntries: dn ? [{ dn }] : [] };
    }
    return { searchEntries: ad.members };
  }

  async unbind() {
    this.unbound = true;
  }
}
const ldaptsFile = require.resolve('ldapts');
require.cache[ldaptsFile].exports = { ...ldapts, Client: FakeClient };

const { getGroupMembers, cachedGroupMembers, isConfigured } = require('../adGroups');

const user = (sAMAccountName, displayName, userAccountControl = '512', more = {}) => ({
  dn: `CN=${displayName},OU=Users,DC=example,DC=se`, sAMAccountName, displayName, userAccountControl, ...more,
});

let groupNo = 0;
let group;
beforeEach(() => {
  clients = [];
  ad = {
    groups: [GROUP_DN],
    members: [
      user('erik01', 'Östen Erik', '512', { mail: 'erik@example.se' }),
      user('anna02', 'Anna Berg'),
      user('stangd', 'Avslutad Användare', '514'),
      { dn: 'CN=x', displayName: 'Utan kontonamn' },
    ],
  };
  // A new name each test, so the cache in adGroups doesn't carry over
  groupNo += 1;
  group = `Planerare${groupNo}`;
  ad.groups.push(`CN=${group},OU=Grupper,DC=example,DC=se`);
});

test('the members of the group, nested included, without disabled accounts', async () => {
  assert.equal(isConfigured(), true);
  const members = await getGroupMembers(group);
  assert.deepEqual(members, [
    { username: 'anna02', name: 'Anna Berg', email: null },
    { username: 'erik01', name: 'Östen Erik', email: 'erik@example.se' },
  ]);

  const [client] = clients;
  assert.equal(client.options.url, 'ldaps://ad.example.se');
  assert.deepEqual(client.bound, { dn: 'svc@example.se', password: 'secret' });
  const [findGroup, findMembers] = client.searches;
  assert.equal(findGroup.base, 'dc=example,dc=se');
  assert.equal(findGroup.filter, `(&(objectClass=group)(cn=${group}))`);
  assert.equal(findMembers.base, 'dc=example,dc=se');
  assert.equal(findMembers.filter,
    `(&(objectCategory=person)(objectClass=user)(memberOf:1.2.840.113556.1.4.1941:=CN=${group},OU=Grupper,DC=example,DC=se))`);
  assert.ok(findMembers.paged);
  assert.deepEqual(findMembers.attributes, ['sAMAccountName', 'displayName', 'givenName', 'sn', 'mail', 'userAccountControl']);
  assert.equal(client.unbound, true);
});

test('the list is cached per group', async () => {
  await getGroupMembers(group);
  await getGroupMembers(group);
  assert.equal(clients.length, 1);
  assert.equal(cachedGroupMembers(group).length, 2);
});

test('special characters in the group name are escaped in the filter', async () => {
  await assert.rejects(getGroupMembers('a*)(cn=b'), /hittades inte/);
  assert.equal(clients[0].searches[0].filter, '(&(objectClass=group)(cn=a\\2a\\29\\28cn=b))');
});

test('a group can be given as a DN', async () => {
  const members = await getGroupMembers(GROUP_DN);
  assert.equal(members.length, 2);
  assert.equal(clients[0].searches[0].scope, 'base');
  assert.match(clients[0].searches[1].filter, /memberOf:1\.2\.840\.113556\.1\.4\.1941:=CN=Planerare,OU=Grupper/);
  await assert.rejects(getGroupMembers('CN=Saknas,OU=Grupper,DC=example,DC=se'), /hittades inte/);
});

test('a group that is missing gives an error and no member search', async () => {
  await assert.rejects(getGroupMembers('Saknas'), /AD-gruppen Saknas hittades inte/);
  assert.equal(clients[0].searches.length, 1);
  assert.equal(clients[0].unbound, true);
  assert.equal(cachedGroupMembers('Saknas'), null);
});

test('errors from AD are passed on and the connection is closed', async () => {
  ad.bindError = new ldapts.InvalidCredentialsError('invalid credentials');
  await assert.rejects(getGroupMembers(group), ldapts.InvalidCredentialsError);
  assert.equal(clients[0].unbound, true);
  delete ad.bindError;

  ad.searchError = new Error('timeout');
  await assert.rejects(getGroupMembers(group), /timeout/);
  assert.equal(clients[1].unbound, true);
});

test('without ad_url and ad_password nothing is looked up', async () => {
  const saved = conf.auth;
  conf.auth = { ad_url: 'ldaps://ad.example.se' };
  try {
    assert.equal(isConfigured(), false);
    await assert.rejects(getGroupMembers('Annan'), /inte konfigurerat/);
    assert.equal(clients.length, 0);
  } finally {
    conf.auth = saved;
  }
});
