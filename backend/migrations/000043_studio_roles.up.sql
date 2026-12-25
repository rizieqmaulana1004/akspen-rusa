-- 000043_studio_roles — private per-role Studio work tools.
--
-- What already existed and is NOT duplicated here:
--   * editor suggestions (chapter_suggestions, 000018) + the editor
--     dashboard aggregate; this migration only adds the editor's
--     private review notes.
--   * per-novel termbase (termbase_entries, 000035); the translator
--     glossary below is personal and cross-novel.
--   * illustrator_profiles.portfolio_urls (000008, bare URL list);
--     illustrator_portfolio entries carry title + description.
--   * per-project pronunciation_notes text on audiobook_projects
--     (000036); voice_pronunciation_personal is a structured,
--     cross-project dictionary.
--   * audiobook_deliveries (000031); voice_sessions is the actor's
--     own warmup/recording log, unrelated to deliverables.
--
-- Every table is owned by one user and cascades with the account.
-- Handlers only ever read/write rows where user_id = caller.

-- Editor: private review notes, optionally pinned to a novel slug
-- (kept as text, not an FK: a note must survive the novel being
-- renamed/taken down, and the slug is display context only) and a
-- chapter number within it.
CREATE TABLE editor_notes (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  novel_slug     TEXT CHECK (novel_slug IS NULL
                             OR char_length(novel_slug) BETWEEN 1 AND 200),
  chapter_number INT CHECK (chapter_number IS NULL OR chapter_number >= 1),
  body           TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 5000),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- A chapter pin without its novel is meaningless.
  CHECK (chapter_number IS NULL OR novel_slug IS NOT NULL)
);
CREATE INDEX idx_editor_notes_user
  ON editor_notes (user_id, created_at DESC);

-- Translator: personal glossary across all novels (the per-novel
-- termbase stays the shared source of truth for a book). One entry
-- per source term per user; re-posting updates target/note.
CREATE TABLE translator_glossary (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source_term TEXT NOT NULL CHECK (char_length(source_term) BETWEEN 1 AND 200),
  target_term TEXT NOT NULL CHECK (char_length(target_term) BETWEEN 1 AND 200),
  note        TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX idx_translator_glossary_user_source
  ON translator_glossary (user_id, lower(source_term));
CREATE INDEX idx_translator_glossary_user
  ON translator_glossary (user_id, lower(source_term));

-- Illustrator: portfolio pieces with title/description. image_url is
-- validated as absolute https in the handler (same rule as
-- illustrator_profiles.portfolio_urls); the length cap is mirrored
-- here so a direct DB write cannot store an unbounded URL either.
CREATE TABLE illustrator_portfolio (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       TEXT NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  image_url   TEXT NOT NULL CHECK (char_length(image_url) BETWEEN 1 AND 2048),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_illustrator_portfolio_user
  ON illustrator_portfolio (user_id, created_at DESC);

-- Voice over: warmup/practice/recording session log. project_ref is
-- free text (an audiobook project id, a novel title, ...) rather
-- than an FK, so practice outside a contracted project logs fine.
CREATE TABLE voice_sessions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL DEFAULT 'recording'
                CHECK (kind IN ('warmup', 'practice', 'recording')),
  project_ref TEXT CHECK (project_ref IS NULL
                          OR char_length(project_ref) BETWEEN 1 AND 200),
  minutes     INT NOT NULL CHECK (minutes BETWEEN 1 AND 1440),
  notes       TEXT NOT NULL DEFAULT '' CHECK (char_length(notes) <= 2000),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_voice_sessions_user
  ON voice_sessions (user_id, created_at DESC);

-- Voice over: personal pronunciation dictionary across projects
-- (names/terms the actor keeps tripping on). One reading per word
-- per user; re-posting updates reading/note.
CREATE TABLE voice_pronunciation_personal (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  word       TEXT NOT NULL CHECK (char_length(word) BETWEEN 1 AND 200),
  reading    TEXT NOT NULL CHECK (char_length(reading) BETWEEN 1 AND 200),
  note       TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX idx_voice_pronunciation_user_word
  ON voice_pronunciation_personal (user_id, lower(word));
CREATE INDEX idx_voice_pronunciation_user
  ON voice_pronunciation_personal (user_id, lower(word));
