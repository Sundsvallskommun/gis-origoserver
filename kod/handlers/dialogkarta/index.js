// Medborgardialoger i kartan: API för Origo-pluginet Dialogkarta, monterat på
// /origoserver/api/v1/dialogs i app.js. Beskrivs av OpenAPI 3.2-dokumentet i openapi.js, som
// också styr routing och validering (se router.js), och serveras på .../dialogs/openapi.json.
//
// Dokumentationssidan (Scalar) finns på .../dialogs/docs, se docs.js.
//
// router.js, openapi.js, openapi-validator.js, docs.js och stores/ kommer från dialog-karta (server/).
// Ändra där först och kopiera hit, så att de inte glider isär.

const path = require('path');

const MB = 1024 * 1024;

function createStore(dialogConf) {
  if (dialogConf.storage === 'file') {
    const { createFileStore } = require('./stores/file-store');
    return createFileStore({ dir: path.resolve(__dirname, '../..', dialogConf.data_dir || 'dialogkarta-data') });
  }
  const { Pool } = require('pg');
  const { createPgStore } = require('./stores/pg-store');
  const pool = new Pool({
    host: dialogConf.db_host,
    port: dialogConf.db_port,
    database: dialogConf.db_database,
    user: dialogConf.db_username,
    password: dialogConf.db_password,
    ssl: false,
  });
  pool.on('error', (err) => console.error('dialogkarta: fel i databasanslutningen:', err.message));
  return createPgStore({ pool, schema: dialogConf.db_schema || 'dialog', srid: dialogConf.srid || 3014 });
}

// requireAdGroupMember kan bytas ut i tester.
module.exports = function dialogkarta(dialogConf, {
  requireAdGroupMember = require('../auth/requireAdGroupMember'),
} = {}) {
  const { createDialogRouter } = require('./router');

  // Reading is open. Changes require login by a user in ad_group (a group or a list of groups)
  // or named in ad_user (a username or a list), unless require_login is false. If neither is
  // set, conf.auth.ad_group is used.
  const requireWrite = dialogConf.require_login === false
    ? (req, res, next) => next()
    : requireAdGroupMember({
      name: 'dialogkarta',
      forbidden: 'Du saknar behörighet att ändra medborgardialoger',
      adGroup: dialogConf.ad_group,
      adUser: dialogConf.ad_user,
    });

  // Dialogs whose unpublish date has passed are only shown to those who may change dialogs. The
  // same check as for writing, but a refusal just means "no" instead of an error response.
  // Without an Authorization header there is no one to check, so AD isn't asked.
  const canSeeUnpublished = dialogConf.require_login === false
    ? () => true
    : (req) => {
      if (!req.get('Authorization')) return false;
      return new Promise((resolve) => {
        const refused = {
          status: () => refused, set: () => refused, json: () => resolve(false), send: () => resolve(false), end: () => resolve(false)
        };
        Promise.resolve(requireWrite(req, refused, () => resolve(true))).catch(() => resolve(false));
      });
    };

  return createDialogRouter({
    store: createStore(dialogConf),
    requireWrite,
    canSeeUnpublished,
    getUser: (req) => req.user?.username,
    maxAttachmentSize: (dialogConf.max_attachment_mb || 25) * MB,
    validateResponses: dialogConf.validate_responses || false,
    docs: dialogConf.docs !== false,
  });
};
