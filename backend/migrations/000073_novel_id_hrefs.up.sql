-- 000073_novel_id_hrefs — public novel URLs are /novel/<uuid>
-- only; the slug redirect is gone (Rizieq, 2026-12-19), so stored
-- internal hrefs that still carry a slug would 404. Rewrite them
-- to the novel ID in place: notification hrefs (chapter_new,
-- comment_reply, gift_received) and hero slide CTA hrefs.
-- Only exact /novel/<slug> segments match (boundary /, ?, # or
-- end), so a slug that is a prefix of another never half-matches.

UPDATE notifications n
   SET href = '/novel/' || nv.id::text ||
              substring(n.href FROM length('/novel/' || nv.slug) + 1)
  FROM novels nv
 WHERE n.href LIKE '/novel/' || nv.slug || '%'
   AND substring(n.href FROM length('/novel/' || nv.slug) + 1 FOR 1)
       IN ('', '/', '?', '#');

UPDATE hero_slides hs
   SET cta_href = '/novel/' || nv.id::text ||
              substring(hs.cta_href FROM length('/novel/' || nv.slug) + 1)
  FROM novels nv
 WHERE hs.cta_href LIKE '/novel/' || nv.slug || '%'
   AND substring(hs.cta_href FROM length('/novel/' || nv.slug) + 1 FOR 1)
       IN ('', '/', '?', '#');

UPDATE hero_slides hs
   SET secondary_href = '/novel/' || nv.id::text ||
              substring(hs.secondary_href FROM length('/novel/' || nv.slug) + 1)
  FROM novels nv
 WHERE hs.secondary_href LIKE '/novel/' || nv.slug || '%'
   AND substring(hs.secondary_href FROM length('/novel/' || nv.slug) + 1 FOR 1)
       IN ('', '/', '?', '#');
