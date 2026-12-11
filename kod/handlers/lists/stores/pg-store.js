// Värdelistorna i PostgreSQL, se sql/lists/schema.sql.
//
// Alla funktioner kastar ett fel med status (404 eller 409) när listan saknas eller redan
// finns, och returnerar annars listorna i samma form som memory-store.js.

const IDENT = /^[a-z_][a-z0-9_]*$/;

function httpError(status, message) {
  return Object.assign(new Error(message), { status });
}

const iso = (value) => (value instanceof Date ? value.toISOString() : value);

function toList(row) {
  return {
    id: row.id,
    name: row.namn,
    description: row.beskrivning,
    version: row.version,
    createdAt: iso(row.skapad_tid),
    createdBy: row.skapad_av,
    updatedAt: iso(row.andrad_tid),
    updatedBy: row.andrad_av
  };
}

function toValue(row) {
  return {
    value: row.varde, label: row.etikett, src: row.bild, active: row.aktiv
  };
}

function createPgStore({ pool, schema = 'listor' }) {
  if (!IDENT.test(schema)) throw new Error(`Invalid schema name: ${schema}`);
  const lists = `${schema}.listor`;
  const values = `${schema}.varden`;

  async function transaction(work) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async function insertValues(client, id, items) {
    if (items.length === 0) return;
    await client.query(
      `INSERT INTO ${values} (lista_id, sortering, varde, etikett, bild, aktiv)
       SELECT $1, v.ord, v.varde, v.etikett, v.bild, v.aktiv
       FROM unnest($2::text[], $3::text[], $4::text[], $5::boolean[]) WITH ORDINALITY AS v (varde, etikett, bild, aktiv, ord)`,
      [id, items.map((v) => v.value), items.map((v) => v.label), items.map((v) => v.src), items.map((v) => v.active)]
    );
  }

  async function getList(id, client = pool) {
    const { rows } = await client.query(`SELECT * FROM ${lists} WHERE id = $1`, [id]);
    if (rows.length === 0) return null;
    const result = await client.query(
      `SELECT varde, etikett, bild, aktiv FROM ${values} WHERE lista_id = $1 ORDER BY sortering`,
      [id]
    );
    return { ...toList(rows[0]), values: result.rows.map(toValue) };
  }

  return {
    async listLists() {
      const { rows } = await pool.query(
        `SELECT l.*, count(v.varde)::int AS antal, (count(v.varde) FILTER (WHERE v.aktiv))::int AS aktiva
         FROM ${lists} l LEFT JOIN ${values} v ON v.lista_id = l.id
         GROUP BY l.id ORDER BY l.namn, l.id`
      );
      return rows.map((row) => ({ ...toList(row), valueCount: row.antal, activeCount: row.aktiva }));
    },

    getList,

    // De aktiva värdena i ordning, eller null om listan inte finns.
    async getActiveValues(id) {
      const { rows } = await pool.query(
        `SELECT l.id, v.varde, v.etikett, v.bild, v.aktiv
         FROM ${lists} l LEFT JOIN ${values} v ON v.lista_id = l.id AND v.aktiv
         WHERE l.id = $1 ORDER BY v.sortering`,
        [id]
      );
      if (rows.length === 0) return null;
      return rows.filter((row) => row.varde !== null).map(toValue);
    },

    async createList({
      id, name, description, values: items
    }, user) {
      return transaction(async (client) => {
        const { rowCount } = await client.query(
          `INSERT INTO ${lists} (id, namn, beskrivning, skapad_av, andrad_av) VALUES ($1, $2, $3, $4, $4)
           ON CONFLICT (id) DO NOTHING`,
          [id, name, description, user]
        );
        if (rowCount === 0) throw httpError(409, `Det finns redan en lista med id ${id}`);
        await insertValues(client, id, items);
        return getList(id, client);
      });
    },

    // Sparar namn, beskrivning och alla värden. version ska vara den version ändringen utgår
    // från; har någon annan sparat sedan dess blir det 409.
    async updateList(id, {
      name, description, values: items, version
    }, user) {
      return transaction(async (client) => {
        const { rows } = await client.query(`SELECT version FROM ${lists} WHERE id = $1 FOR UPDATE`, [id]);
        if (rows.length === 0) throw httpError(404, `Listan ${id} finns inte`);
        if (rows[0].version !== version) {
          throw httpError(409, 'Listan har ändrats av någon annan sedan du öppnade den. Ladda om och gör ändringen igen.');
        }
        await client.query(
          `UPDATE ${lists} SET namn = $2, beskrivning = $3, version = version + 1, andrad_tid = now(), andrad_av = $4
           WHERE id = $1`,
          [id, name, description, user]
        );
        await client.query(`DELETE FROM ${values} WHERE lista_id = $1`, [id]);
        await insertValues(client, id, items);
        return getList(id, client);
      });
    },

    async deleteList(id) {
      const { rowCount } = await pool.query(`DELETE FROM ${lists} WHERE id = $1`, [id]);
      if (rowCount === 0) throw httpError(404, `Listan ${id} finns inte`);
    }
  };
}

module.exports = { createPgStore, httpError };
