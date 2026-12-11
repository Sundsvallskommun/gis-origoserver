// OpenAPI 3.0-kopiorna av dialogkartas och listornas 3.2-dokument, för verktyg som bara läser
// 3.0 (t.ex. WSO2 API Manager), ska följa OpenAPI 3.0-schemat.
//   npm run test:openapi30
const { test } = require('node:test');
const assert = require('node:assert/strict');
const OpenAPISchemaValidator = require('openapi-schema-validator').default;
const { toOpenApi30 } = require('../openapi30');

const validator = new OpenAPISchemaValidator({ version: 3 });

for (const [name, doc] of [['dialogkarta', require('../../handlers/dialogkarta/openapi')], ['lists', require('../../handlers/lists/openapi')]]) {
  test(`${name}: kopian följer OpenAPI 3.0`, () => {
    const doc30 = toOpenApi30(doc);
    assert.equal(doc30.openapi, '3.0.3');
    assert.deepEqual(validator.validate(doc30).errors, []);
    assert.equal(JSON.stringify(doc30).includes('"type":["'), false, 'inga typlistor');
    assert.deepEqual(Object.keys(doc30.paths), Object.keys(doc.paths));
  });
}

test('scheman görs om', () => {
  const doc30 = toOpenApi30({
    openapi: '3.2.0',
    jsonSchemaDialect: 'https://json-schema.org/draft/2020-12/schema',
    info: { title: 'T', summary: 'S', version: '1', license: { name: 'MIT', identifier: 'MIT' } },
    tags: [{ name: 'a', summary: 'A', kind: 'nav' }],
    paths: {
      '/x': {
        get: {
          summary: 'Hämta',
          responses: { 200: { summary: 'OK', description: 'OK', content: { 'application/json': { schema: { $ref: '#/components/schemas/X' } } } } }
        }
      }
    },
    components: {
      schemas: {
        X: {
          type: 'object',
          examples: [{ a: 'b' }],
          properties: {
            a: { type: ['string', 'null'] },
            b: { anyOf: [{ $ref: '#/components/schemas/Y' }, { type: 'null' }] },
            c: { const: 'k' },
            d: { type: 'number', exclusiveMinimum: 0 },
            e: { type: 'array', items: { type: ['integer', 'null'] } }
          }
        },
        Y: { type: 'string' }
      }
    }
  });
  assert.equal(doc30.jsonSchemaDialect, undefined);
  assert.deepEqual(doc30.info, { title: 'T', version: '1', license: { name: 'MIT' } });
  assert.deepEqual(doc30.tags, [{ name: 'a' }]);
  assert.equal(doc30.paths['/x'].get.summary, 'Hämta');
  assert.equal(doc30.paths['/x'].get.responses[200].summary, undefined);
  const x = doc30.components.schemas.X;
  assert.deepEqual(x.example, { a: 'b' });
  assert.equal(x.examples, undefined);
  assert.deepEqual(x.properties, {
    a: { type: 'string', nullable: true },
    b: { allOf: [{ $ref: '#/components/schemas/Y' }], nullable: true },
    c: { enum: ['k'] },
    d: { type: 'number', minimum: 0, exclusiveMinimum: true },
    e: { type: 'array', items: { type: 'integer', nullable: true } }
  });
  // Inte validator.validate här: openapi-schema-validator kontrollerar också scheman mot draft-07,
  // där exclusiveMinimum är ett tal, men i OpenAPI 3.0 är det true/false.
});
