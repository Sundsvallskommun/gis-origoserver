-- Tabeller för värdelistor (conf.lists), t.ex. listor till Origos searchList i redigeringen.
-- Byt schema "listor" om ni vill lägga tabellerna någon annanstans, och ange det i
-- conf.lists.db_schema. Filen kan köras igen.

CREATE SCHEMA IF NOT EXISTS listor;

CREATE TABLE IF NOT EXISTS listor.listor (
  id           text PRIMARY KEY CHECK (id ~ '^[a-z0-9][a-z0-9_-]{0,62}$'), -- används i adressen
  namn         text NOT NULL CHECK (length(trim(namn)) > 0),
  beskrivning  text,
  -- Ökas vid varje ändring. Den som sparar skickar med versionen hen utgick från, så att två
  -- som ändrar samtidigt inte skriver över varandra.
  version      integer NOT NULL DEFAULT 1,
  skapad_tid   timestamptz NOT NULL DEFAULT now(),
  skapad_av    text,
  andrad_tid   timestamptz NOT NULL DEFAULT now(),
  andrad_av    text
);

CREATE TABLE IF NOT EXISTS listor.varden (
  lista_id     text NOT NULL REFERENCES listor.listor (id) ON DELETE CASCADE ON UPDATE CASCADE,
  sortering    integer NOT NULL,
  -- Värdet som sparas i lagret. Trimmas inte: befintliga objekt kan ha värden med mellanslag.
  varde        text NOT NULL CHECK (length(trim(varde)) > 0),
  etikett      text,            -- visas i stället för värdet när searchList har useBackingValue
  bild         text,            -- adress till en bild som visas bredvid värdet (src i Origo)
  aktiv        boolean NOT NULL DEFAULT true, -- inaktiva värden finns kvar men erbjuds inte i kartan
  PRIMARY KEY (lista_id, varde)
);

CREATE INDEX IF NOT EXISTS varden_sortering_idx ON listor.varden (lista_id, sortering);

-- Kontot som servern använder (db_username i conf.lists) behöver läsa och skriva tabellerna, t.ex.:
-- GRANT USAGE ON SCHEMA listor TO origoserver;
-- GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA listor TO origoserver;
