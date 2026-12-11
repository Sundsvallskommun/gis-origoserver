// Gör om ett OpenAPI 3.1/3.2-dokument till OpenAPI 3.0.3, för verktyg som bara läser 3.0, t.ex.
// WSO2 API Manager. Servern styrs fortfarande av originalet; det här är bara en kopia att läsa.
//
// Det som görs om:
//   - jsonSchemaDialect, webhooks, info.summary, info.license.identifier, summary/kind/parent på taggar och summary på svar
//     tas bort (finns inte i 3.0). summary på operationer och sökvägar finns i 3.0 och behålls.
//   - I scheman: type: ['string', 'null'] -> type: 'string', nullable: true; anyOf/oneOf med
//     { type: 'null' } -> nullable; examples: [x] -> example: x; const -> enum; numeriska
//     exclusiveMinimum/exclusiveMaximum -> minimum/maximum med exclusive*: true; nyckelord som
//     bara finns i 2020-12 tas bort.

const DROP_KEYWORDS = ['$schema', '$id', '$anchor', '$defs', '$comment', 'contentEncoding', 'contentMediaType',
  'contentSchema', 'dependentRequired', 'dependentSchemas', 'prefixItems', 'unevaluatedItems',
  'unevaluatedProperties', 'propertyNames', 'if', 'then', 'else', 'minContains', 'maxContains', 'contains'];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNullSchema = (s) => isObject(s) && s.type === 'null' && Object.keys(s).length === 1;

function convertSchema(input) {
  if (!isObject(input)) return input;
  const schema = { ...input };

  if (schema.$ref) {
    // I 3.0 ignoreras allt bredvid $ref.
    return { $ref: schema.$ref };
  }

  DROP_KEYWORDS.forEach((k) => delete schema[k]);

  if (Array.isArray(schema.type)) {
    const types = schema.type.filter((t) => t !== 'null');
    if (types.length < schema.type.length) schema.nullable = true;
    if (types.length === 1) [schema.type] = types;
    else if (types.length === 0) delete schema.type;
    else {
      delete schema.type;
      schema.anyOf = types.map((type) => ({ type }));
    }
  } else if (schema.type === 'null') {
    delete schema.type;
    schema.nullable = true;
  }

  ['anyOf', 'oneOf'].forEach((key) => {
    if (!Array.isArray(schema[key])) return;
    const rest = schema[key].filter((s) => !isNullSchema(s));
    if (rest.length === schema[key].length) return;
    schema.nullable = true;
    if (rest.length === 1 && rest[0].$ref) {
      delete schema[key];
      schema.allOf = [rest[0]];
    } else if (rest.length === 1) {
      delete schema[key];
      Object.assign(schema, rest[0], { nullable: true });
    } else {
      schema[key] = rest;
    }
  });

  if (Array.isArray(schema.examples)) {
    if (schema.examples.length && schema.example === undefined) [schema.example] = schema.examples;
    delete schema.examples;
  }
  if ('const' in schema) {
    schema.enum = [schema.const];
    delete schema.const;
  }
  if (typeof schema.exclusiveMinimum === 'number') {
    schema.minimum = schema.exclusiveMinimum;
    schema.exclusiveMinimum = true;
  }
  if (typeof schema.exclusiveMaximum === 'number') {
    schema.maximum = schema.exclusiveMaximum;
    schema.exclusiveMaximum = true;
  }

  ['items', 'not', 'additionalProperties'].forEach((key) => {
    if (isObject(schema[key])) schema[key] = convertSchema(schema[key]);
  });
  ['allOf', 'anyOf', 'oneOf'].forEach((key) => {
    if (Array.isArray(schema[key])) schema[key] = schema[key].map(convertSchema);
  });
  if (isObject(schema.properties)) {
    schema.properties = Object.fromEntries(Object.entries(schema.properties).map(([k, v]) => [k, convertSchema(v)]));
  }
  if (isObject(schema.patternProperties)) {
    schema.patternProperties = Object.fromEntries(Object.entries(schema.patternProperties).map(([k, v]) => [k, convertSchema(v)]));
  }
  return schema;
}

const mapValues = (obj, fn) => (isObject(obj) ? Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, fn(v)])) : obj);

function convertContent(content) {
  return mapValues(content, (media) => ({ ...media, ...(media.schema && { schema: convertSchema(media.schema) }) }));
}

// Parametrar och huvuden har schema eller content.
function convertParameter(param) {
  if (!isObject(param) || param.$ref) return param;
  const out = { ...param };
  if (out.schema) out.schema = convertSchema(out.schema);
  if (out.content) out.content = convertContent(out.content);
  return out;
}

function convertResponse(response) {
  if (!isObject(response) || response.$ref) return response;
  const { summary, ...out } = response;
  if (out.headers) out.headers = mapValues(out.headers, convertParameter);
  if (out.content) out.content = convertContent(out.content);
  return out;
}

function convertRequestBody(body) {
  if (!isObject(body) || body.$ref) return body;
  return { ...body, ...(body.content && { content: convertContent(body.content) }) };
}

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];

function convertOperation(op) {
  const out = { ...op };
  if (out.parameters) out.parameters = out.parameters.map(convertParameter);
  if (out.requestBody) out.requestBody = convertRequestBody(out.requestBody);
  if (out.responses) out.responses = mapValues(out.responses, convertResponse);
  delete out.callbacks;
  return out;
}

function convertPathItem(item) {
  const out = {};
  Object.entries(item).forEach(([key, value]) => {
    if (METHODS.includes(key)) out[key] = convertOperation(value);
    else if (key === 'parameters') out.parameters = value.map(convertParameter);
    // query och additionalOperations (3.2) finns inte i 3.0.
    else if (key !== 'query' && key !== 'additionalOperations') out[key] = value;
  });
  return out;
}

function toOpenApi30(doc) {
  const {
    jsonSchemaDialect, webhooks, info, tags, paths, components, ...rest
  } = doc;
  const { summary, ...info30 } = info;
  // license.identifier (SPDX) finns inte i 3.0, där krävs name och valfri url.
  if (info30.license) {
    const { identifier, ...license } = info30.license;
    info30.license = license;
  }
  const out = { ...rest, openapi: '3.0.3', info: info30 };
  if (tags) {
    out.tags = tags.map(({
      summary: tagSummary, kind, parent, ...tag
    }) => tag);
  }
  out.paths = mapValues(paths || {}, convertPathItem);
  if (components) {
    const { pathItems, ...c } = components;
    out.components = {
      ...c,
      ...(c.schemas && { schemas: mapValues(c.schemas, convertSchema) }),
      ...(c.parameters && { parameters: mapValues(c.parameters, convertParameter) }),
      ...(c.headers && { headers: mapValues(c.headers, convertParameter) }),
      ...(c.responses && { responses: mapValues(c.responses, convertResponse) }),
      ...(c.requestBodies && { requestBodies: mapValues(c.requestBodies, convertRequestBody) }),
    };
  }
  return out;
}

module.exports = { toOpenApi30 };
