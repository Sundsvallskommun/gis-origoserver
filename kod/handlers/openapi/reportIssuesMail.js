// E-post till handläggaren när ett ärende i report-issues tilldelas, med notify_assignee: true i
// conf.reportIssues. Adressen tas från AD (mail) för användaren i handläggargruppen, samma lista som
// /report-issues/assignees ger. Skickas efter att svaret har gått till klienten; går det inte att
// skicka loggas det, och tilldelningen gäller ändå.
//
//   notify_assignee       - true skickar e-post. Standard false.
//   assignee_mail_subject - ämnesraden före ärendenumret. Standard 'Ärende tilldelat dig'.
//   case_url              - länk till ärendet i e-posten, {id} och {caseNumber} byts mot ärendets
//                           id och ärendenummer, t.ex. 'https://internkarta.example.se/arenden/#/arende/{id}'.
//   smtp_host, smtp_port, mail_from - som för e-posten om nya ärenden.

const nodemailer = require('nodemailer');
const conf = require('../../conf/config');
const adGroups = require('../auth/adGroups');

const issuesConf = () => conf['reportIssues'] || {};
const group = () => issuesConf().ad_group || (conf.auth && conf.auth.ad_group);

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[c]));

// En rad i e-posten bara när ärendet har ett värde.
function details(row, assignedBy) {
  return [
    ['Ärendenummer', row.arende_nummer],
    ['Status', row.status],
    ['Prioritet', row.priority],
    ['Kategori', row.kategori],
    ['Tilldelat av', assignedBy],
    ['Problem', row.rapport],
    ['Kartlänk', row.kartalank],
    ['Anmälare', [row.anmalares_namn, row.anmalares_epost].filter(Boolean).join(', ')]
  ].filter(([, value]) => value !== null && value !== undefined && value !== '');
}

function caseLink(row) {
  const template = issuesConf().case_url;
  if (!template) return null;
  return template
    .replace(/\{id\}/g, encodeURIComponent(row.id))
    .replace(/\{caseNumber\}/g, encodeURIComponent(row.arende_nummer || ''));
}

// http(s)-länkar blir klickbara, allt annat text.
const isHttpUrl = (value) => /^https?:\/\//i.test(String(value));
const htmlValue = (label, value) => (label === 'Kartlänk' && isHttpUrl(value)
  ? `<a href="${escapeHtml(value)}">${escapeHtml(value)}</a>`
  : escapeHtml(value).replace(/\r?\n/g, '<br>'));

function buildMail(row, member, assignedBy) {
  const lines = details(row, assignedBy);
  const link = caseLink(row);
  const subjectStart = issuesConf().assignee_mail_subject || 'Ärende tilldelat dig';
  const text = [
    `Hej ${member.name || member.username},`,
    '',
    `Ärende ${row.arende_nummer} har tilldelats dig.`,
    '',
    ...lines.map(([label, value]) => `${label}: ${value}`),
    ...(link ? ['', `Öppna ärendet: ${link}`] : [])
  ].join('\r\n');
  const html = [
    `<p>Hej ${escapeHtml(member.name || member.username)},</p>`,
    `<p>Ärende ${escapeHtml(row.arende_nummer)} har tilldelats dig.</p>`,
    '<p>',
    lines.map(([label, value]) => `${escapeHtml(label)}: ${htmlValue(label, value)}`).join('<br>'),
    '</p>',
    ...(link ? [`<p><a href="${escapeHtml(link)}">Öppna ärendet</a></p>`] : [])
  ].join('');
  return {
    from: issuesConf().mail_from,
    to: member.name ? { name: member.name, address: member.email } : member.email,
    subject: `${subjectStart} (${row.arende_nummer})`,
    text,
    html
  };
}

// Handläggaren i AD-gruppen med användarnamnet, eller null.
async function findMember(username, getGroupMembers) {
  const members = await getGroupMembers(group());
  const wanted = String(username).toLowerCase();
  return members.find((member) => member.username.toLowerCase() === wanted) || null;
}

function createTransport() {
  return nodemailer.createTransport({
    host: issuesConf().smtp_host,
    port: issuesConf().smtp_port,
    secure: false
  });
}

// row: ärendet efter tilldelningen, assignedBy: den som tilldelade. Kastar aldrig; returnerar vad
// som hände ('sent', 'disabled', 'not-found', 'no-email' eller 'failed'), för loggen och testerna.
async function notifyAssignee(row, assignedBy, {
  transport = null,
  getGroupMembers = adGroups.getGroupMembers
} = {}) {
  if (issuesConf().notify_assignee !== true || !row || !row.tilldelad_till) return 'disabled';
  const username = row.tilldelad_till;
  try {
    if (!adGroups.isConfigured() || !group()) {
      console.warn(`report-issues: ingen e-post till ${JSON.stringify(username)}, AD-uppslag är inte konfigurerat`);
      return 'failed';
    }
    const member = await findMember(username, getGroupMembers);
    if (!member) {
      console.warn(`report-issues: ingen e-post, ${JSON.stringify(username)} finns inte i ${group()}`);
      return 'not-found';
    }
    if (!member.email) {
      console.warn(`report-issues: ingen e-post, ${JSON.stringify(username)} saknar e-postadress i AD`);
      return 'no-email';
    }
    const info = await (transport || createTransport()).sendMail(buildMail(row, member, assignedBy));
    console.log(`report-issues: e-post om ärende ${row.arende_nummer} skickad till ${member.username}`, info && info.messageId);
    return 'sent';
  } catch (err) {
    console.error(`report-issues: kunde inte skicka e-post till ${JSON.stringify(username)}:`, err.message || err);
    return 'failed';
  }
}

module.exports = { notifyAssignee, buildMail };
