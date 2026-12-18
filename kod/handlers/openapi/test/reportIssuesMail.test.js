// E-post till handläggaren när ett ärende tilldelas. AD och SMTP byts ut, så testet behöver
// varken AD eller e-postserver.
//   npm run test:reportissues
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const config = {
  auth: { ad_url: 'ldaps://ad.example', ad_password: 'x' },
  reportIssues: {
    notify_assignee: true,
    ad_group: 'Handlaggare',
    mail_from: '"Geodata" <geodata@example.se>',
    smtp_host: 'smtp.example',
    case_url: 'https://karta.example/arenden/?id={id}&nr={caseNumber}',
  },
};
const configFile = require.resolve(path.resolve(__dirname, '../../../conf/config'));
require.cache[configFile] = { id: configFile, filename: configFile, loaded: true, exports: config };

const { notifyAssignee } = require('../reportIssuesMail');

const members = [
  { username: 'anna01', name: 'Anna Andersson', email: 'anna.andersson@example.se' },
  { username: 'bo02', name: 'Bo Berg', email: null },
];
const groupsAsked = [];
const getGroupMembers = async (group) => { groupsAsked.push(group); return members; };

function fakeTransport(error) {
  const sent = [];
  return { sent, sendMail: async (mail) => { if (error) throw error; sent.push(mail); return { messageId: '<1@x>' }; } };
}

const row = {
  id: 42,
  arende_nummer: 'K-2026-0042',
  status: 'ny',
  priority: 'hög',
  kategori: null,
  rapport: 'Vägen saknas <b>här</b>\nvid bron',
  kartalank: 'https://karta.example/#map=1',
  anmalares_namn: 'Cecilia',
  anmalares_epost: 'c@example.se',
  tilldelad_till: 'ANNA01',
};

const quiet = (fn) => async () => {
  const { log, warn, error } = console;
  console.log = () => {}; console.warn = () => {}; console.error = () => {};
  try { await fn(); } finally { Object.assign(console, { log, warn, error }); }
};

beforeEach(() => {
  config.reportIssues.notify_assignee = true;
  groupsAsked.length = 0;
});

test('the assignee gets an e-mail to the address in AD', quiet(async () => {
  const transport = fakeTransport();
  assert.equal(await notifyAssignee(row, 'erik03', { transport, getGroupMembers }), 'sent');
  assert.deepEqual(groupsAsked, ['Handlaggare']);
  assert.equal(transport.sent.length, 1);
  const mail = transport.sent[0];
  assert.deepEqual(mail.to, { name: 'Anna Andersson', address: 'anna.andersson@example.se' });
  assert.equal(mail.from, '"Geodata" <geodata@example.se>');
  assert.equal(mail.subject, 'Ärende tilldelat dig (K-2026-0042)');
  assert.match(mail.text, /^Hej Anna Andersson,/);
  assert.match(mail.text, /Tilldelat av: erik03/);
  assert.match(mail.text, /Prioritet: hög/);
  assert.doesNotMatch(mail.text, /Kategori/, 'empty values are left out');
  assert.match(mail.text, /Öppna ärendet: https:\/\/karta\.example\/arenden\/\?id=42&nr=K-2026-0042/);
  // The report is text in the HTML part, and the map link a link.
  assert.match(mail.html, /Vägen saknas &lt;b&gt;här&lt;\/b&gt;<br>vid bron/);
  assert.match(mail.html, /<a href="https:\/\/karta\.example\/#map=1">/);
}));

test('nothing is sent without notify_assignee, or when the assignment is removed', quiet(async () => {
  const transport = fakeTransport();
  config.reportIssues.notify_assignee = false;
  assert.equal(await notifyAssignee(row, 'erik03', { transport, getGroupMembers }), 'disabled');
  config.reportIssues.notify_assignee = true;
  assert.equal(await notifyAssignee({ ...row, tilldelad_till: null }, 'erik03', { transport, getGroupMembers }), 'disabled');
  assert.equal(transport.sent.length, 0);
  assert.deepEqual(groupsAsked, []);
}));

test('an assignee outside the group or without an address in AD gets no e-mail', quiet(async () => {
  const transport = fakeTransport();
  assert.equal(await notifyAssignee({ ...row, tilldelad_till: 'okand' }, 'erik03', { transport, getGroupMembers }), 'not-found');
  assert.equal(await notifyAssignee({ ...row, tilldelad_till: 'bo02' }, 'erik03', { transport, getGroupMembers }), 'no-email');
  assert.equal(transport.sent.length, 0);
}));

test('errors from AD or the mail server are logged, never thrown', quiet(async () => {
  assert.equal(await notifyAssignee(row, 'erik03', {
    transport: fakeTransport(new Error('connection refused')), getGroupMembers,
  }), 'failed');
  assert.equal(await notifyAssignee(row, 'erik03', {
    transport: fakeTransport(), getGroupMembers: async () => { throw new Error('AD timeout'); },
  }), 'failed');
}));

const { notifyReporter, isValidEmail } = require('../reportIssuesMail');

test('valid e-mail addresses', () => {
  for (const ok of ['anna@example.se', ' anna.a+karta@sub.example.se ', 'Å.Ö@exempel.se']) {
    assert.equal(isValidEmail(ok), true, ok);
  }
  for (const bad of [undefined, null, '', '   ', 'anna', 'anna@', '@example.se', 'anna@example', 'anna@example.s',
    'a b@example.se', 'anna@example.se\r\nBcc: x@y.se', 'Anna <anna@example.se>', 'a@b@example.se',
    'anna@example.se,bo@example.se', `${'a'.repeat(250)}@example.se`]) {
    assert.equal(isValidEmail(bad), false, JSON.stringify(bad));
  }
});

test('the reporter gets a receipt with only fixed text and the case number', quiet(async () => {
  config.reportIssues.notify_reporter = true;
  const transport = fakeTransport();
  assert.equal(await notifyReporter('FA-20261014-K7QM2X', ' cecilia@example.se ', { transport }), 'sent');
  const mail = transport.sent[0];
  assert.equal(mail.to, 'cecilia@example.se');
  assert.equal(mail.from, '"Geodata" <geodata@example.se>');
  assert.equal(mail.subject, 'Tack för din anmälan (FA-20261014-K7QM2X)');
  assert.match(mail.text, /ärendenummer FA-20261014-K7QM2X\./);
  assert.match(mail.html, /ärendenummer FA-20261014-K7QM2X\./);
}));

test('no receipt without notify_reporter, a valid address or a plain case number', quiet(async () => {
  const transport = fakeTransport();
  config.reportIssues.notify_reporter = false;
  assert.equal(await notifyReporter('K-1', 'c@example.se', { transport }), 'disabled');
  config.reportIssues.notify_reporter = true;
  assert.equal(await notifyReporter('K-1', '', { transport }), 'no-email');
  assert.equal(await notifyReporter('K-1', 'inte en adress', { transport }), 'no-email');
  assert.equal(await notifyReporter('Köp billigt på http://x', 'c@example.se', { transport }), 'invalid-case-number');
  assert.equal(await notifyReporter('K-1\r\nBcc: x@y.se', 'c@example.se', { transport }), 'invalid-case-number');
  assert.equal(transport.sent.length, 0);
  assert.equal(await notifyReporter('K-1', 'c@example.se', { transport: fakeTransport(new Error('down')) }), 'failed');
}));
