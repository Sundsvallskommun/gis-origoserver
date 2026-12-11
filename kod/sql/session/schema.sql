-- Tabell för inloggningssessioner (connect-pg-simple), se session.store i CONFIG.md.
-- Byt schema "public" om tabellen ska ligga någon annanstans, och ange det i db_schema.
-- Utgångna sessioner rensas av servern (prune_interval).

CREATE TABLE IF NOT EXISTS public.session (
  sid    varchar NOT NULL COLLATE "default" PRIMARY KEY,
  sess   json NOT NULL,
  expire timestamp(6) NOT NULL
);

CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON public.session (expire);

-- Om tabellen skapas av en annan användare än den i session.store.db_username (t.ex. postgres)
-- behöver servern rätt att läsa och skriva i den. Byt origoserver mot den användaren.
-- GRANT SELECT, INSERT, UPDATE, DELETE ON public.session TO origoserver;
-- Ligger tabellen i ett annat schema än public behövs också:
-- GRANT USAGE ON SCHEMA <schema> TO origoserver;
