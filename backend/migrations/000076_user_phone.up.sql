-- 000076_user_phone — phone number in Ubah profil (Rizieq,
-- 2026-12-20). Private contact field: only the owner's own
-- payload carries it, never the public profile.
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_number TEXT;
