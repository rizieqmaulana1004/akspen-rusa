-- 000030_studio_user_tools — server persistence for editor/translator
-- working tools that previously lived only in localStorage
-- (personal dictionary, chapter deadlines, review checklists,
-- portfolio samples, style-guide fallback). One JSONB payload per
-- user + kind + scope (scope = novel slug / chapter id / '').
CREATE TABLE studio_user_tools (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT '',
  payload JSONB NOT NULL DEFAULT '{}',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, kind, scope)
);
