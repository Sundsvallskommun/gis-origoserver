const conf = require('../../../../conf/config');
const { isConfigured, getGroupMembers, cachedGroupMembers } = require('../../../auth/adGroups');

// The case officer group in reportIssues, otherwise the default group in conf.auth. The AD account is set in conf.auth.
const group = conf['reportIssues'].ad_group || (conf.auth && conf.auth.ad_group);

module.exports = {
  get: async function (req, res) {
    if (!isConfigured() || !group) {
      return res.status(500).json({ error: 'AD-uppslag är inte konfigurerat' });
    }
    try {
      res.status(200).json({ group, items: await getGroupMembers(group) });
    } catch (err) {
      console.error('Error fetching assignees from AD:', err.message || err);
      // Better a somewhat old list than none at all when AD doesn't answer
      if (cachedGroupMembers(group)) {
        return res.status(200).json({ group, items: cachedGroupMembers(group), stale: true });
      }
      res.status(502).json({ error: 'Kunde inte hämta handläggare från AD' });
    }
  },
};

module.exports.get.apiDoc = {
  description: 'List case officers (members of the configured AD group) that issues can be assigned to.',
  operationId: 'listAssignees',
  parameters: [],
  responses: {
    200: {
      description: 'Handläggarna, sorterade på namn. items: [{ username, name, email }]',
      schema: { type: 'object' },
    },
    500: { description: 'Server error', schema: { type: 'object' } },
    502: { description: 'AD svarade inte', schema: { type: 'object' } },
  },
};
