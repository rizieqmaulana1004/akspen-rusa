DELETE FROM novels WHERE is_dev_seed OR slug LIKE 'akspen-contoh-%' OR slug IN ('senja-di-pelabuhan-sunda','surat-untuk-nirmala','arsitek-hujan','menara-kertas','gema-lembah-anai','peron-terakhir-pukul-enam','tinta-di-tengah-malam');
UPDATE akspen_home_config SET featured_novel_slugs='{}', hero_novel_slug='' WHERE id=1;
