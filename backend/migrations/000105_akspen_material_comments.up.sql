-- AKSPEN RUSA: komentar di bawah detail materi.
CREATE TABLE IF NOT EXISTS akspen_material_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  material_id uuid NOT NULL REFERENCES akspen_materials(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES akspen_material_comments(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (btrim(body) <> '' AND char_length(body) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS akspen_material_comments_material_idx
  ON akspen_material_comments (material_id, created_at, id);
CREATE INDEX IF NOT EXISTS akspen_material_comments_parent_idx
  ON akspen_material_comments (parent_id, created_at, id);
CREATE INDEX IF NOT EXISTS akspen_material_comments_author_idx
  ON akspen_material_comments (author_id, created_at DESC);
