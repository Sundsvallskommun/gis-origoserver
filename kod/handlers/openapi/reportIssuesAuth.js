const conf = require('../../conf/config');
const requireAdGroupMember = require('../auth/requireAdGroupMember');

const issuesConf = conf['reportIssues'];

// The case officers are the group in reportIssues (ad_group), otherwise conf.auth.ad_group.
const requireCaseOfficer = requireAdGroupMember({
  name: 'report-issues',
  forbidden: 'Du saknar behörighet till felrapporterna',
  adGroup: issuesConf.ad_group,
});

// Protects /report-issues: everything except PUT /report-issues (reports from the map) requires
// a valid access token (Authorization: Bearer …) from a user in the case officer group.
// require_login: false turns off the check, e.g. for local development.
module.exports = function reportIssuesAuth(req, res, next) {
  if (issuesConf.require_login === false) return next();
  if (req.method === 'OPTIONS') return next();
  if (req.method === 'PUT' && req.path === '/') return next();
  return requireCaseOfficer(req, res, next);
};
