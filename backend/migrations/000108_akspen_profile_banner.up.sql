-- Banner profil warisan Novelovia diganti banner bawaan AKSPEN RUSA.
UPDATE users SET banner_url = NULL
 WHERE banner_url ILIKE '%novelovia%';
