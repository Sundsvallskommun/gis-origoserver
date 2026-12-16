// Begränsar uppladdning och borttagning av bilagor, så att tjänsten inte kan användas som lagring
// för annat när den inte kräver inloggning (require_login).
//
//   layers      - lagren som får ha bilagor, t.ex. ['PARK_Tradinventering_punkt']. Utan layers
//                 används namnen i groups. Andra lager får 404 vid uppladdning och borttagning.
//                 Finns varken layers eller groups är alla lager tillåtna, som tidigare.
//   uploadLimit - hur många filer en IP-adress får ladda upp, { max, windowMinutes }. Standard
//                 { max: 100, windowMinutes: 15 }. Gäller bara när require_login inte är true,
//                 alltså också med basic_auth.

const rateLimit = require('express-rate-limit');

const DEFAULT_UPLOAD_LIMIT = { max: 100, windowMinutes: 15 };

function allowedLayers(attachmentConf = {}) {
  if (Array.isArray(attachmentConf.layers)) return attachmentConf.layers.map(String);
  if (Array.isArray(attachmentConf.groups)) return attachmentConf.groups.map((g) => g && g.name).filter(Boolean).map(String);
  return null;
}

function createLayerCheck(attachmentConf = {}) {
  const layers = allowedLayers(attachmentConf);
  if (!layers) return (req, res, next) => next();
  const allowed = new Set(layers);
  return function requireAllowedLayer(req, res, next) {
    if (allowed.has(req.params.layer)) return next();
    return res.status(404).json({ error: 'Lagret har inga bilagor' });
  };
}

function createUploadLimiter(attachmentConf = {}, conf = {}) {
  if (attachmentConf.require_login === true) return (req, res, next) => next();
  const { max, windowMinutes } = { ...DEFAULT_UPLOAD_LIMIT, ...(attachmentConf.uploadLimit || {}) };
  return rateLimit({
    windowMs: windowMinutes * 60 * 1000,
    limit: max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res) => res.status(429).json({
      addAttachmentResult: {
        objectId: null, globalId: null, success: false, error: { description: 'För många uppladdade filer, försök igen senare' }
      }
    }),
    // Samma nyckel som den gemensamma gränsen i app.js.
    ...(conf.behindProxy?.trimForwardedPorts && {
      keyGenerator: (req) => req.ip.match(/\[?((\d+\.?){4}|((:?[a-z0-9]{0,8}){2,8}))\]?/i, '$1')[1]
    })
  });
}

module.exports = { allowedLayers, createLayerCheck, createUploadLimiter };
