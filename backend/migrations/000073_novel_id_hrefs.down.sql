-- 000073 down: restore slug hrefs (the pre-000073 shape).
UPDATE notifications n
   SET href = '/novel/' || nv.slug ||
              substring(n.href FROM length('/novel/' || nv.id::text) + 1)
  FROM novels nv
 WHERE n.href LIKE '/novel/' || nv.id::text || '%'
   AND substring(n.href FROM length('/novel/' || nv.id::text) + 1 FOR 1)
       IN ('', '/', '?', '#');

UPDATE hero_slides hs
   SET cta_href = '/novel/' || nv.slug ||
              substring(hs.cta_href FROM length('/novel/' || nv.id::text) + 1)
  FROM novels nv
 WHERE hs.cta_href LIKE '/novel/' || nv.id::text || '%'
   AND substring(hs.cta_href FROM length('/novel/' || nv.id::text) + 1 FOR 1)
       IN ('', '/', '?', '#');

UPDATE hero_slides hs
   SET secondary_href = '/novel/' || nv.slug ||
              substring(hs.secondary_href FROM length('/novel/' || nv.id::text) + 1)
  FROM novels nv
 WHERE hs.secondary_href LIKE '/novel/' || nv.id::text || '%'
   AND substring(hs.secondary_href FROM length('/novel/' || nv.id::text) + 1 FOR 1)
       IN ('', '/', '?', '#');
