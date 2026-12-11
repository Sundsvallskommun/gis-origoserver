// OpenAPI 3.2-beskrivning av API:t för värdelistor. Den styr servern: index.js skapar routerna
// från `paths`, kontrollerar varje anrop mot schemana och, med validate_responses, varje svar.
// Ändra API:t här först.
//
// En JS-modul i stället för JSON så att den kan ha kommentarer; GET /openapi.json serverar den
// som JSON. Schemana är JSON Schema 2020-12 och valideras med Ajv (dialogkarta/openapi-validator.js).
//
// Det som inte går att uttrycka i JSON Schema kontrolleras i index.js: att ett värde bara finns
// en gång i listan, och att den som sparar utgår från den senaste versionen.

const ID_PATTERN = '^[a-z0-9][a-z0-9_-]{0,62}$';
const MAX_VALUES = 10000;
const MAX_TEXT = 500;

const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const response = (name) => ({ $ref: `#/components/responses/${name}` });
const json = (schema) => ({ 'application/json': { schema } });
const loginSecurity = [{ bearerAuth: [] }];

const errorResponse = (summary, description) => ({
  summary,
  description,
  content: json(ref('Error'))
});

// Svar som alla operationer med inloggning kan ge.
const loginResponses = {
  401: response('Unauthorized'),
  403: response('Forbidden'),
  503: response('ServiceUnavailable'),
  500: response('ServerError')
};

const text = (description, extra = {}) => ({
  type: 'string', maxLength: MAX_TEXT, description, ...extra
});
const optionalText = (description, maxLength = MAX_TEXT) => ({ type: ['string', 'null'], maxLength, description });

module.exports = {
  openapi: '3.2.0',
  jsonSchemaDialect: 'https://json-schema.org/draft/2020-12/schema',
  info: {
    title: 'Värdelistor API',
    summary: 'Listor med tillåtna värden, t.ex. till searchList i Origos redigering.',
    description: 'Värdelistor som kartorna hämtar i stället för att ha listan i konfigurationen. '
      + 'En searchList i Origo pekar på en lista med `config.url`:\n\n'
      + '```json\n'
      + '{ "name": "art", "type": "searchList",\n'
      + '  "config": { "url": "https://karta.example.se/origoserver/api/v1/lists/tradinventering-art-punkt/values", "allowOnlyFromList": true } }\n'
      + '```\n\n'
      + 'Att hämta värdena är öppet. Allt annat kräver en access-token från inloggningen i origo-server '
      + '(`/origoserver/auth`) för en användare med behörighet. Listorna hanteras på sidan `/origoserver/listor/`.',
    version: '1.0.0',
    contact: { name: 'Sundsvalls kommun' }
  },
  // Fylls i från monteringspunkten när dokumentet serveras, se index.js.
  servers: [{ url: '/origoserver/api/v1/lists' }],
  tags: [
    {
      name: 'values', summary: 'Värden till kartan', description: 'Det kartorna hämtar. Öppet.', kind: 'nav'
    },
    {
      name: 'lists', summary: 'Listor', description: 'Skapa, läsa, ändra och ta bort listor. Kräver inloggning.', kind: 'nav'
    },
    {
      name: 'meta', summary: 'API-beskrivning', description: 'Det här dokumentet.', kind: 'nav'
    }
  ],
  paths: {
    '/openapi.json': {
      get: {
        tags: ['meta'],
        operationId: 'getOpenApiDocument',
        summary: 'Hämta API-beskrivningen',
        security: [],
        responses: {
          200: {
            summary: 'OpenAPI-dokumentet',
            description: 'Det här dokumentet som JSON.',
            content: json({ type: 'object' })
          }
        }
      }
    },
    '/{id}/values': {
      parameters: [{ $ref: '#/components/parameters/ListId' }],
      get: {
        tags: ['values'],
        operationId: 'getListValues',
        summary: 'Hämta listans värden till kartan',
        description: 'De aktiva värdena i listans ordning, i formatet som Origos searchList läser från `config.url`. '
          + '`label` och `src` finns bara med när de har ett värde. Inaktiva värden skickas inte.\n\n'
          + 'Svaret har `Cache-Control: no-cache` och en ETag, så en ändring syns direkt nästa gång kartan hämtar listan.',
        security: [],
        responses: {
          200: {
            summary: 'Värdena',
            description: 'Värdena i ordning.',
            content: json({ type: 'array', items: ref('OrigoValue') })
          },
          400: response('BadRequest'),
          404: response('NotFound'),
          500: response('ServerError')
        }
      }
    },
    '/': {
      get: {
        tags: ['lists'],
        operationId: 'listLists',
        summary: 'Lista alla listor',
        description: 'Alla listor, sorterade på namn, med antal värden men utan värdena.',
        security: loginSecurity,
        responses: {
          200: {
            summary: 'Listorna',
            description: 'Alla listor.',
            content: json({ type: 'array', items: ref('ListSummary') })
          },
          ...loginResponses
        }
      },
      post: {
        tags: ['lists'],
        operationId: 'createList',
        summary: 'Skapa en lista',
        description: 'Utan `values` blir listan tom.',
        security: loginSecurity,
        requestBody: {
          required: true,
          description: 'Den nya listan.',
          content: json(ref('NewList'))
        },
        responses: {
          201: {
            summary: 'Skapad',
            description: 'Listan som den sparades.',
            headers: { Location: { description: 'Adress till den nya listan.', schema: { type: 'string' } } },
            content: json(ref('List'))
          },
          400: response('BadRequest'),
          409: errorResponse('Finns redan', 'Det finns redan en lista med det id:t.'),
          413: response('PayloadTooLarge'),
          415: response('UnsupportedMediaType'),
          ...loginResponses
        }
      }
    },
    '/{id}': {
      parameters: [{ $ref: '#/components/parameters/ListId' }],
      get: {
        tags: ['lists'],
        operationId: 'getList',
        summary: 'Hämta en lista',
        description: 'Listan med alla värden, även inaktiva, och den version som ska skickas med när den sparas.',
        security: loginSecurity,
        responses: {
          200: { summary: 'Listan', description: 'Listan.', content: json(ref('List')) },
          400: response('BadRequest'),
          404: response('NotFound'),
          ...loginResponses
        }
      },
      put: {
        tags: ['lists'],
        operationId: 'updateList',
        summary: 'Spara en lista',
        description: 'Ersätter namn, beskrivning och alla värden. `version` är den version ändringen utgår från. '
          + 'Har någon annan sparat listan sedan dess blir svaret 409 och ingenting ändras.',
        security: loginSecurity,
        requestBody: {
          required: true,
          description: 'Listan som den ska bli.',
          content: json(ref('ListUpdate'))
        },
        responses: {
          200: { summary: 'Sparad', description: 'Listan som den sparades, med ny version.', content: json(ref('List')) },
          400: response('BadRequest'),
          404: response('NotFound'),
          409: errorResponse('Ändrad av någon annan', 'Listan har sparats av någon annan sedan `version`. Hämta den igen och gör om ändringen.'),
          413: response('PayloadTooLarge'),
          415: response('UnsupportedMediaType'),
          ...loginResponses
        }
      },
      delete: {
        tags: ['lists'],
        operationId: 'deleteList',
        summary: 'Ta bort en lista',
        description: 'Kartor som hämtar listan får 404 efteråt.',
        security: loginSecurity,
        responses: {
          204: { summary: 'Borttagen', description: 'Listan är borttagen.' },
          400: response('BadRequest'),
          404: response('NotFound'),
          ...loginResponses
        }
      }
    }
  },
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        description: 'Access-token från inloggningen i origo-server (`/origoserver/auth`), för en användare i '
          + '`ad_group` eller `ad_user` i `conf.lists`.'
      }
    },
    parameters: {
      ListId: {
        name: 'id', in: 'path', required: true, description: 'Listans id.', schema: ref('ListId')
      }
    },
    responses: {
      BadRequest: errorResponse('Ogiltigt anrop', 'Anropet följer inte API-beskrivningen, eller ett värde finns flera gånger; `error` säger vad som är fel.'),
      Unauthorized: {
        ...errorResponse('Inte inloggad', 'Kräver inloggning.'),
        headers: { 'WWW-Authenticate': { description: 'Hur man loggar in, `Bearer`.', schema: { type: 'string' } } }
      },
      Forbidden: errorResponse('Saknar behörighet', 'Användaren får inte ändra listorna.'),
      NotFound: errorResponse('Finns inte', 'Listan finns inte.'),
      PayloadTooLarge: errorResponse('För stort', 'Anropet är större än 5 MB.'),
      UnsupportedMediaType: errorResponse('Fel innehållstyp', 'Listor skickas som application/json.'),
      ServerError: errorResponse('Serverfel', 'Något gick fel på servern.'),
      ServiceUnavailable: errorResponse('Tillfälligt otillgänglig', 'Behörigheten kunde inte kontrolleras just nu, t.ex. för att inloggningstjänsten eller AD inte svarar.')
    },
    schemas: {
      ListId: {
        type: 'string',
        pattern: ID_PATTERN,
        description: '1–63 tecken: a–z, 0–9, - och _. Börjar med en bokstav eller siffra. Används i adressen.',
        examples: ['tradinventering-art-punkt']
      },
      Error: {
        type: 'object',
        required: ['error'],
        properties: { error: { type: 'string', description: 'Vad som gick fel.' } }
      },
      OrigoValue: {
        type: 'object',
        description: 'Ett värde i searchLists format (Origos "list object").',
        required: ['value'],
        additionalProperties: false,
        properties: {
          value: text('Värdet som sparas i lagret.'),
          label: text('Visas och söks i stället för värdet när searchList har `useBackingValue`.'),
          src: text('Adress till en bild som visas bredvid värdet.')
        },
        examples: [{ value: 'Skogslönn (Acer platanoides)' }]
      },
      ValueInput: {
        type: 'object',
        required: ['value'],
        additionalProperties: false,
        properties: {
          value: text('Värdet som sparas i lagret. Trimmas inte, eftersom objekt i lagren kan ha sparats med mellanslag i värdet. Får bara finnas en gång i listan.', { minLength: 1, pattern: '\\S' }),
          label: optionalText('Visas i stället för värdet när searchList har `useBackingValue`. Tom blir null.'),
          src: optionalText('Adress till en bild bredvid värdet. Tom blir null.'),
          active: { type: 'boolean', default: true, description: 'false: värdet finns kvar i listan men skickas inte till kartan.' }
        }
      },
      Value: {
        type: 'object',
        required: ['value', 'label', 'src', 'active'],
        properties: {
          value: { type: 'string' },
          label: { type: ['string', 'null'] },
          src: { type: ['string', 'null'] },
          active: { type: 'boolean' }
        }
      },
      Values: {
        type: 'array',
        maxItems: MAX_VALUES,
        items: ref('ValueInput'),
        description: `Värdena i ordning, högst ${MAX_VALUES}.`
      },
      Name: text('Listans namn. Trimmas.', { minLength: 1, pattern: '\\S' }),
      Description: optionalText('Vad listan används till, t.ex. vilken karta och vilket attribut. Tom blir null.', 2000),
      NewList: {
        type: 'object',
        required: ['id', 'name'],
        properties: {
          id: ref('ListId'),
          name: ref('Name'),
          description: ref('Description'),
          values: ref('Values')
        },
        examples: [{
          id: 'tradinventering-art-punkt',
          name: 'Trädinventering, art (punkter)',
          description: 'Attributet art i lagret PARK_Tradinventering_punkt',
          values: [{ value: 'Oidentifierad' }, { value: 'Skogslönn (Acer platanoides)' }]
        }]
      },
      ListUpdate: {
        type: 'object',
        required: ['name', 'values', 'version'],
        properties: {
          name: ref('Name'),
          description: ref('Description'),
          values: ref('Values'),
          version: { type: 'integer', minimum: 1, description: 'Versionen som ändringen utgår från, från GET /{id}.' }
        }
      },
      ListSummary: {
        type: 'object',
        required: ['id', 'name', 'description', 'version', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'valueCount', 'activeCount'],
        properties: {
          id: ref('ListId'),
          name: { type: 'string' },
          description: { type: ['string', 'null'] },
          version: { type: 'integer', minimum: 1, description: 'Ökas varje gång listan sparas.' },
          createdAt: { type: 'string', format: 'date-time' },
          createdBy: { type: ['string', 'null'], description: 'AD-användarnamnet.' },
          updatedAt: { type: 'string', format: 'date-time' },
          updatedBy: { type: ['string', 'null'], description: 'AD-användarnamnet.' },
          valueCount: { type: 'integer', minimum: 0, description: 'Antal värden.' },
          activeCount: { type: 'integer', minimum: 0, description: 'Antal aktiva värden.' }
        }
      },
      List: {
        type: 'object',
        required: ['id', 'name', 'description', 'version', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'values'],
        properties: {
          id: ref('ListId'),
          name: { type: 'string' },
          description: { type: ['string', 'null'] },
          version: { type: 'integer', minimum: 1, description: 'Skickas med när listan sparas.' },
          createdAt: { type: 'string', format: 'date-time' },
          createdBy: { type: ['string', 'null'] },
          updatedAt: { type: 'string', format: 'date-time' },
          updatedBy: { type: ['string', 'null'] },
          values: { type: 'array', items: ref('Value'), description: 'Alla värden i ordning, även inaktiva.' }
        }
      }
    }
  }
};
