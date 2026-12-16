const url = require('url');
const axios = require('axios');
const describeAxiosError = require('../../../lib/describeaxioserror');
var querystring = require("querystring");

// The token for the FME workspace KollaDetaljplan.fmw. Without it the zoning check is turned off
// and answers 503, without calling FME.
const fmeToken = () => process.env.FME_ZONING_TOKEN;

function doGet(req, res, estate) {
  // Setup the search call and wait for result
  const options = {
      url: `http://fme.sundsvall.se/fmedatastreaming/API/KollaDetaljplan.fmw?SourceDataset_ORACLE_SPATIAL_3=GIS%40sbk_orcl&Fastighet=${querystring.escape(estate.toUpperCase())}`,
      method: 'GET',
      // As a parameter and not in the url string above, so that the token isn't part of the
      // url that is logged on errors
      params: { token: fmeToken() }
  }

  axios(options)
  .then(function ({ data: parsedBody }) {
    if (typeof parsedBody !== 'undefined') {
      let status = false;
      const zoning = [];

      parsedBody.forEach((zone) => {
        if (zone.Detaljplan) {
          status = true;
        }
        if (zone.FF_EXTID) {
          zoning.indexOf(zone.FF_EXTID) === -1 ? zoning.push(zone.FF_EXTID) : console.log("This item already exists");
        }
      });

      const result = {
        status,
        zoning
      };
      res.send(result);
    } else {
      res.send({status: 'not found'});
    }
  })
  .catch(function (err) {
    // Not the whole err: err.config holds the token.
    console.error('ERROR doGet! zoning:', describeAxiosError(err));
    res.send({});
  });
}

module.exports = {
  get: function (req, res, next) {
    const parsedUrl = url.parse(decodeURI(req.url), true);
    let estate = '';
    if ('estate' in parsedUrl.query) {
      estate = parsedUrl.query.estate;
    } else {
      return res.status(400).json({error: 'Missing required parameter estate'});
    }
    if (!fmeToken()) {
      return res.status(503).json({error: 'The zoning check is not configured (FME_ZONING_TOKEN)'});
    }
    doGet(req, res, estate);
    // res.status(200).json({detaljplan: false});
  },
};

module.exports.get.apiDoc = {
  description: 'Check to see if a estate is within zoned area.',
  operationId: 'checkZoning',
  parameters: [
    {
        in: 'query',
        name: 'estate',
        required: true,
        type: 'string'
      }
    ],
  responses: {
    200: {
      description: 'Gives a answer if a estate is within zoned area',
      schema: {
        type: 'string',
      },
    },
    400: {
      description: 'Bad request',
      schema: {
        type: 'string',
      },
    },
    503: {
      description: 'The zoning check is not configured',
      schema: {
        type: 'string',
      },
    },
    500: {
      description: 'Server error',
      schema: {
        type: 'string',
      },
    },
  },
};
