-- Tabeller för Dialogkarta i PostgreSQL/PostGIS.
-- SRID ska vara samma som pluginets dataProjection (Sundsvall: EPSG:3014).
-- Byt schema "dialog" om ni vill lägga tabellerna någon annanstans, och ange det i
-- createPgStore({ schema }).

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE SCHEMA IF NOT EXISTS dialog;

CREATE TABLE IF NOT EXISTS dialog.dialoger (
  id           text PRIMARY KEY,
  titel        text NOT NULL CHECK (length(trim(titel)) > 0),
  omrade       text,
  geografisk_koppling text,      -- place, municipality eller none; tom = place
  metod        text[],          -- metodkoder; en dialog kan ha flera
  metod_annat  text,            -- fritext till metoden 'other'
  status       text NOT NULL DEFAULT 'planned',
  startdatum   date,
  slutdatum    date,
  ansvarig     text,
  malgrupp     text[],          -- målgruppskoder; en dialog kan ha flera
  malgrupp_annat text,          -- fritext till målgruppen 'other'
  kommunikation text[],         -- hur dialogen har kommunicerats (koder)
  kommunikation_annat text,     -- fritext till kommunikationen 'other'
  antal_deltagare integer CHECK (antal_deltagare >= 0),
  beskrivning  text,
  dialog_url   text,
  resultat     text,
  resultat_url text,
  resultatredovisning text[],   -- hur resultatet har redovisats (koder)
  resultatredovisning_annat text, -- fritext till redovisningen 'other'
  avpubliceras date,            -- från och med detta datum visas dialogen bara för redaktörer
  arkiverad    boolean NOT NULL DEFAULT false,
  arkiverad_tid timestamptz,
  -- Egna fält som pluginet skickar men som inte har en egen kolumn.
  ovrigt       jsonb NOT NULL DEFAULT '{}'::jsonb,
  geom         geometry(Geometry, 3014),
  skapad_tid   timestamptz NOT NULL DEFAULT now(),
  skapad_av    text,
  andrad_tid   timestamptz NOT NULL DEFAULT now(),
  andrad_av    text,
  CHECK (slutdatum IS NULL OR startdatum IS NULL OR slutdatum >= startdatum)
);

CREATE INDEX IF NOT EXISTS dialoger_geom_idx ON dialog.dialoger USING gist (geom);

-- Uppgradering: kolumner som tillkommit efter den första versionen.
ALTER TABLE dialog.dialoger ADD COLUMN IF NOT EXISTS geografisk_koppling text;
ALTER TABLE dialog.dialoger ADD COLUMN IF NOT EXISTS metod_annat text;
ALTER TABLE dialog.dialoger ADD COLUMN IF NOT EXISTS kommunikation text[];
ALTER TABLE dialog.dialoger ADD COLUMN IF NOT EXISTS kommunikation_annat text;
ALTER TABLE dialog.dialoger ADD COLUMN IF NOT EXISTS resultatredovisning text[];
ALTER TABLE dialog.dialoger ADD COLUMN IF NOT EXISTS resultatredovisning_annat text;
ALTER TABLE dialog.dialoger ADD COLUMN IF NOT EXISTS avpubliceras date;

-- Dialoger utan avpubliceringsdatum får fem år efter att de skapades, som nya dialoger.
UPDATE dialog.dialoger SET avpubliceras = ((skapad_tid AT TIME ZONE 'Europe/Stockholm') + interval '5 years')::date
  WHERE avpubliceras IS NULL;

-- Uppgradering: metod var tidigare en enda kod (text). Görs om till en lista; körs bara om
-- kolumnen fortfarande är text, så filen kan köras igen.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'dialog' AND table_name = 'dialoger' AND column_name = 'metod' AND data_type = 'text'
  ) THEN
    ALTER TABLE dialog.dialoger ALTER COLUMN metod TYPE text[]
      USING CASE WHEN metod IS NULL OR trim(metod) = '' THEN NULL ELSE ARRAY[metod] END;
  END IF;
END
$$;

-- Uppgradering: malgrupp var tidigare fritext. Den blir en lista med koder, och den gamla texten
-- flyttas till malgrupp_annat med koden 'other'. Körs bara om kolumnen fortfarande är text.
ALTER TABLE dialog.dialoger ADD COLUMN IF NOT EXISTS malgrupp_annat text;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'dialog' AND table_name = 'dialoger' AND column_name = 'malgrupp' AND data_type = 'text'
  ) THEN
    UPDATE dialog.dialoger SET malgrupp_annat = trim(malgrupp)
      WHERE malgrupp_annat IS NULL AND trim(coalesce(malgrupp, '')) <> '';
    ALTER TABLE dialog.dialoger ALTER COLUMN malgrupp TYPE text[]
      USING CASE WHEN trim(coalesce(malgrupp, '')) = '' THEN NULL ELSE ARRAY['other'] END;
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS dialog.bilagor (
  id         text PRIMARY KEY,
  dialog_id  text NOT NULL REFERENCES dialog.dialoger (id) ON DELETE CASCADE,
  namn       text NOT NULL,
  typ        text,
  storlek    integer NOT NULL,
  data       bytea NOT NULL,
  skapad_tid timestamptz NOT NULL DEFAULT now(),
  skapad_av  text
);

CREATE INDEX IF NOT EXISTS bilagor_dialog_idx ON dialog.bilagor (dialog_id);
