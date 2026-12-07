// Det Origos dela karta (storeMethod: 'saveStateToServer') sparar, se permalinkstore.js i Origo:
//   { layers, center, zoom, legend, feature, pin, map, controls: { draw, measure } }
// plus nycklar som plugin lägger till med sharemap.addParamsToGetMapState (extraKeys).
//
// Schemat är snävt så att /mapstate inte kan användas för att lagra annat. Det som inte går att
// begränsa är innehållet i ritade objekt (GeoJSON med egenskaper och text); det begränsas av
// storleken och antalet sparningar, se mapstate.js.

const text = (maxLength) => ({ type: 'string', maxLength });

// Koordinater från mätverktyget: tal eller listor av koordinater, några nivåer ner.
const coordinates = {
  $id: 'coordinates',
  anyOf: [
    { type: 'number' },
    { type: 'array', maxItems: 10000, items: { $ref: 'coordinates' } }
  ]
};

function createSchema(extraKeys = []) {
  return {
    type: 'object',
    additionalProperties: false,
    properties: {
      // "namn,v=1,s=0,o=100" per synligt lager
      layers: { type: 'array', maxItems: 1000, items: text(1000) },
      center: { type: 'string', maxLength: 100, pattern: '^-?\\d+(\\.\\d+)?,-?\\d+(\\.\\d+)?$' },
      zoom: { type: 'string', maxLength: 30, pattern: '^-?\\d+(\\.\\d+)?$' },
      legend: text(200),
      feature: text(1000),
      pin: { type: 'string', maxLength: 100, pattern: '^-?\\d+(\\.\\d+)?,-?\\d+(\\.\\d+)?$' },
      map: text(500),
      controls: {
        type: 'object',
        additionalProperties: false,
        properties: {
          draw: {
            type: 'object',
            additionalProperties: false,
            properties: {
              layers: {
                type: 'array',
                maxItems: 100,
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['features'],
                  properties: {
                    id: text(200),
                    title: text(500),
                    visible: { type: 'boolean' },
                    // GeoJSON FeatureCollection som text, kontrolleras i mapstate.js
                    features: { type: 'string' }
                  }
                }
              },
              // Äldre Origo: de ritade objekten som GeoJSON direkt (läses av /drawGeojson)
              features: {
                type: 'array',
                items: { type: 'object', required: ['type'], properties: { type: { const: 'Feature' } } }
              }
            }
          },
          measure: {
            type: 'object',
            additionalProperties: false,
            properties: {
              length: { $ref: 'coordinates' },
              area: { $ref: 'coordinates' },
              elevation: { $ref: 'coordinates' },
              buffer: { $ref: 'coordinates' },
              bufferRadius: { type: 'array', maxItems: 10000, items: { type: 'number' } },
              showSegmentLabels: { type: 'boolean' },
              isActive: { type: 'boolean' }
            }
          }
        }
      },
      // Plugin bestämmer själva vad de sparar under sin nyckel.
      ...Object.fromEntries(extraKeys.map((key) => [key, {}]))
    }
  };
}

module.exports = { createSchema, coordinates };
