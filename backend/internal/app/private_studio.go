package app

// Studio Nulis AKSPEN RUSA: karya member pribadi secara default.
// Satu-satunya pintu terbit adalah lapisan AKSPEN 000127
// (/akspen-novels/{slug}/publish, gratis sesama member);
// transisi publish warisan Novelovia (is_public/is_published/
// jadwal rilis/Terbitkan Perubahan, yang terikat koin) tetap
// ditolak server-side di sini supaya tidak ada karya yang bocor
// ke katalog lama atau terbaca berbayar. Export file
// (PDF/DOC/TXT/MD/EPUB) tetap jalan seperti biasa.

import (
	"net/http"
	"time"
)

// privatePublishCode is the machine code for a refused publish
// transition in the private studio.
const privatePublishCode = "private_studio_publish_disabled"

// rejectPrivatePublish answers a publish attempt with a clear
// Indonesian message. The stored row is untouched: the chapter /
// novel stays draft/private exactly as it was.
func rejectPrivatePublish(w http.ResponseWriter) {
	writeError(w, http.StatusForbidden, privatePublishCode)
}

// chapterPublishIntent reports whether a chapter create/edit
// request asks to go (or stay scheduled to go) public: an
// explicit is_published=true, or a future scheduled_at (which
// implies scheduled-published in the canonical schedule states).
// A past scheduled_at alone is not intent — it normalizes away
// on a draft — but paired with is_published=true it is a
// publish-now request and the flag already catches it.
func chapterPublishIntent(isPublished *bool, scheduledAt *time.Time, now time.Time) bool {
	if isPublished != nil && *isPublished {
		return true
	}
	return scheduledAt != nil && scheduledAt.After(now)
}
