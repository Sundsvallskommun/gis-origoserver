// Värdelistorna i minnet, med samma gränssnitt som pg-store.js. För tester och lokal
// utveckling (storage: 'memory'); allt försvinner när servern startas om.

const { httpError } = require('./pg-store');

function createMemoryStore() {
  const lists = new Map();
  const copy = (list) => list && structuredClone(list);

  return {
    async listLists() {
      return [...lists.values()]
        .sort((a, b) => a.name.localeCompare(b.name, 'sv') || a.id.localeCompare(b.id))
        .map(({ values, ...list }) => ({
          ...list, valueCount: values.length, activeCount: values.filter((v) => v.active).length
        }));
    },

    async getList(id) {
      return copy(lists.get(id)) || null;
    },

    async getActiveValues(id) {
      const list = lists.get(id);
      return list ? copy(list.values.filter((v) => v.active)) : null;
    },

    async createList({
      id, name, description, values
    }, user) {
      if (lists.has(id)) throw httpError(409, `Det finns redan en lista med id ${id}`);
      const now = new Date().toISOString();
      lists.set(id, {
        id, name, description, version: 1, createdAt: now, createdBy: user, updatedAt: now, updatedBy: user, values: copy(values)
      });
      return copy(lists.get(id));
    },

    async updateList(id, {
      name, description, values, version
    }, user) {
      const list = lists.get(id);
      if (!list) throw httpError(404, `Listan ${id} finns inte`);
      if (list.version !== version) {
        throw httpError(409, 'Listan har ändrats av någon annan sedan du öppnade den. Ladda om och gör ändringen igen.');
      }
      Object.assign(list, {
        name, description, values: copy(values), version: list.version + 1, updatedAt: new Date().toISOString(), updatedBy: user
      });
      return copy(list);
    },

    async deleteList(id) {
      if (!lists.delete(id)) throw httpError(404, `Listan ${id} finns inte`);
    }
  };
}

module.exports = { createMemoryStore };
