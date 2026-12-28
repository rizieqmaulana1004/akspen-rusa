-- 000129_akspen_material_bookmarks — bookmark materi AKSPEN RUSA
-- (Rizieq, 2026-12-28: "bikin bukan cuma novel aja yang bisa di
-- simpen, tapi materi juga"). Satu baris per member+materi;
-- member/materi terhapus ikut menghapus bookmark-nya (tidak ada
-- data lain yang menempel). Bookmark novel tetap di
-- library_entries lama, tidak disentuh.
CREATE TABLE akspen_material_bookmarks (
  user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  material_id UUID NOT NULL REFERENCES akspen_materials(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, material_id)
);
-- Daftar "bookmark saya" terbaru dulu per member.
CREATE INDEX akspen_material_bookmarks_user_created_idx
  ON akspen_material_bookmarks (user_id, created_at DESC);
CREATE INDEX akspen_material_bookmarks_material_idx
  ON akspen_material_bookmarks (material_id);
