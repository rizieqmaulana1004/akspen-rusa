package app_test

// Chat audit fixes: inbox search+pagination, /chat/people lanes
// (incl. exact @username first), peer_last_read_at, admin unread
// badge, support reports, block-staff refusal, suspended/deleted
// peer handling, and the new-conversation cap counting only
// threads I started. Shares the app_test schema, so every search
// uses a unique token and count assertions are relative.

import (
	"context"
	"fmt"
	"testing"
	"time"
)

func chatTok() string {
	return fmt.Sprintf("%d", time.Now().UnixNano()%1000000000)
}

func setChatProfile(t *testing.T, userID, displayName, username string) {
	t.Helper()
	if _, err := testPool.Exec(context.Background(),
		`UPDATE users SET display_name = $2, username = $3 WHERE id = $1`,
		userID, displayName, username); err != nil {
		t.Fatalf("set profile %s: %v", userID, err)
	}
}

func setSuspended(t *testing.T, userID string, suspended bool) {
	t.Helper()
	q := `UPDATE users SET suspended_at = NULL, suspended_until = NULL
	       WHERE id = $1`
	if suspended {
		q = `UPDATE users SET suspended_at = now(),
		            suspended_until = now() + interval '1 day'
		      WHERE id = $1`
	}
	if _, err := testPool.Exec(context.Background(), q, userID); err != nil {
		t.Fatalf("set suspended %v %s: %v", suspended, userID, err)
	}
}

func convsOf(t *testing.T, res response) []map[string]any {
	t.Helper()
	if res.status != 200 {
		t.Fatalf("inbox: %d %s", res.status, res.raw)
	}
	raw, ok := res.body["conversations"].([]any)
	if !ok {
		t.Fatalf("conversations field: %s", res.raw)
	}
	out := make([]map[string]any, 0, len(raw))
	for _, item := range raw {
		out = append(out, item.(map[string]any))
	}
	return out
}

func findConv(convs []map[string]any, id string) map[string]any {
	for _, c := range convs {
		if c["id"] == id {
			return c
		}
	}
	return nil
}

func peopleOf(t *testing.T, res response) []map[string]any {
	t.Helper()
	if res.status != 200 {
		t.Fatalf("people: %d %s", res.status, res.raw)
	}
	raw, ok := res.body["people"].([]any)
	if !ok {
		t.Fatalf("people field: %s", res.raw)
	}
	out := make([]map[string]any, 0, len(raw))
	for _, item := range raw {
		out = append(out, item.(map[string]any))
	}
	return out
}

func peopleHas(people []map[string]any, id string) bool {
	for _, p := range people {
		if p["id"] == id {
			return true
		}
	}
	return false
}

func startDirect(t *testing.T, access, peerID, body string) (string, response) {
	t.Helper()
	res := do(t, "POST", "/api/v1/chat/direct", access,
		map[string]any{"user_id": peerID, "body": body})
	conv, _ := res.body["conversation"].(map[string]any)
	if res.status != 200 || conv == nil {
		t.Fatalf("start direct to %s: %d %s", peerID, res.status, res.raw)
	}
	id, _ := conv["id"].(string)
	return id, res
}

func TestChatInboxSearchPagination(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	tok := chatTok()
	nameTok := "Zebra" + tok
	bodyTok := "melon" + tok
	readerAccess, _, reader := register(t, "reader", "id")
	readerID, _ := reader["id"].(string)
	setChatProfile(t, readerID, "Rinai"+tok, "rinai"+tok)
	_, _, c1 := register(t, "author", "id")
	_, _, c2 := register(t, "author", "id")
	_, _, c3 := register(t, "author", "id")
	c1ID, _ := c1["id"].(string)
	c2ID, _ := c2["id"].(string)
	c3ID, _ := c3["id"].(string)
	setChatProfile(t, c1ID, nameTok+" Satu", "satu"+tok)
	setChatProfile(t, c2ID, nameTok+" Dua", "dua"+tok)
	setChatProfile(t, c3ID, "Lain"+tok, "lain"+tok)

	conv1, _ := startDirect(t, readerAccess, c1ID, "halo satu "+tok)
	conv2, _ := startDirect(t, readerAccess, c2ID, "halo dua "+tok)
	conv3, _ := startDirect(t, readerAccess, c3ID, "isi "+bodyTok)
	// Deterministic order: conv2 newest of the name matches.
	for id, ago := range map[string]string{
		conv1: "2 hours", conv2: "1 hour", conv3: "30 minutes",
	} {
		if _, err := testPool.Exec(context.Background(),
			`UPDATE chat_conversations
			    SET last_message_at = now() - $2::interval WHERE id = $1`,
			id, ago); err != nil {
			t.Fatalf("set last_message_at: %v", err)
		}
	}

	// Search by peer name + paginate.
	res := do(t, "GET",
		"/api/v1/chat/conversations?q="+nameTok+"&limit=1&offset=0",
		readerAccess, nil)
	convs := convsOf(t, res)
	if res.body["total"] != float64(2) || res.body["has_more"] != true ||
		len(convs) != 1 || convs[0]["id"] != conv2 {
		t.Fatalf("inbox search page1: %s", res.raw)
	}
	res = do(t, "GET",
		"/api/v1/chat/conversations?q="+nameTok+"&limit=1&offset=1",
		readerAccess, nil)
	convs = convsOf(t, res)
	if res.body["total"] != float64(2) || res.body["has_more"] != false ||
		len(convs) != 1 || convs[0]["id"] != conv1 {
		t.Fatalf("inbox search page2: %s", res.raw)
	}
	// Search by last message body.
	res = do(t, "GET", "/api/v1/chat/conversations?q="+bodyTok,
		readerAccess, nil)
	convs = convsOf(t, res)
	if res.body["total"] != float64(1) || len(convs) != 1 ||
		convs[0]["id"] != conv3 {
		t.Fatalf("inbox search body: %s", res.raw)
	}
	// "%" is a literal, not a wildcard.
	res = do(t, "GET", "/api/v1/chat/conversations?q=%25", readerAccess, nil)
	if res.body["total"] != float64(0) || len(convsOf(t, res)) != 0 {
		t.Fatalf("inbox search wildcard: %s", res.raw)
	}
	// limit clamps to 100; invalid limit/offset are rejected.
	res = do(t, "GET", "/api/v1/chat/conversations?limit=500",
		readerAccess, nil)
	if res.body["total"] != float64(3) || len(convsOf(t, res)) != 3 {
		t.Fatalf("inbox limit clamp: %s", res.raw)
	}
	res = do(t, "GET", "/api/v1/chat/conversations?limit=0",
		readerAccess, nil)
	if res.status != 400 {
		t.Fatalf("inbox limit=0: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/chat/conversations?offset=-1",
		readerAccess, nil)
	if res.status != 400 {
		t.Fatalf("inbox offset=-1: %d %s", res.status, res.raw)
	}

	// Admin inbox: same search+pagination over support threads.
	adminAccess, _ := makeStaff(t, "admin")
	supTok := "sup" + tok
	res = do(t, "POST", "/api/v1/chat/support", readerAccess,
		map[string]any{"body": "tolong " + supTok})
	support, _ := res.body["conversation"].(map[string]any)
	if res.status != 200 || support == nil {
		t.Fatalf("support start: %d %s", res.status, res.raw)
	}
	supportID, _ := support["id"].(string)
	reader2Access, _, _ := register(t, "reader", "id")
	res = do(t, "POST", "/api/v1/chat/support", reader2Access,
		map[string]any{"body": "bantuan " + supTok})
	support2, _ := res.body["conversation"].(map[string]any)
	if res.status != 200 || support2 == nil {
		t.Fatalf("support2 start: %d %s", res.status, res.raw)
	}
	support2ID, _ := support2["id"].(string)
	if _, err := testPool.Exec(context.Background(),
		`UPDATE chat_conversations
		    SET last_message_at = now() - interval '10 minutes'
		  WHERE id = $1`, support2ID); err != nil {
		t.Fatalf("age support2: %v", err)
	}
	res = do(t, "GET",
		"/api/v1/admin/chat/conversations?q="+supTok+"&limit=1",
		adminAccess, nil)
	convs = convsOf(t, res)
	if res.body["total"] != float64(2) || res.body["has_more"] != true ||
		len(convs) != 1 || convs[0]["id"] != supportID {
		t.Fatalf("admin inbox search page1: %s", res.raw)
	}
	res = do(t, "GET",
		"/api/v1/admin/chat/conversations?q="+supTok+"&limit=1&offset=1",
		adminAccess, nil)
	convs = convsOf(t, res)
	if len(convs) != 1 || convs[0]["id"] != support2ID ||
		res.body["has_more"] != false {
		t.Fatalf("admin inbox search page2: %s", res.raw)
	}
	// Admin search by peer (support owner) name.
	res = do(t, "GET", "/api/v1/admin/chat/conversations?q=Rinai"+tok,
		adminAccess, nil)
	convs = convsOf(t, res)
	if res.body["total"] != float64(1) || len(convs) != 1 ||
		convs[0]["id"] != supportID {
		t.Fatalf("admin inbox search peer name: %s", res.raw)
	}
}

func TestChatPeopleLanesAndExactUsername(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	tok := chatTok()
	nameTok := "Qzx" + tok
	readerAccess, _, reader := register(t, "reader", "id")
	readerID, _ := reader["id"].(string)
	setChatProfile(t, readerID, nameTok+" Saya", "saya"+tok)
	creatorAccess, _, creator := register(t, "author", "id")
	creatorID, _ := creator["id"].(string)
	// Alphabetically last, so only the exact-username rule can
	// put this creator first for q=@zebra<tok>.
	setChatProfile(t, creatorID, nameTok+" ZzzKreator", "zebra"+tok)
	_, _, creator2 := register(t, "author", "id")
	creator2ID, _ := creator2["id"].(string)
	setChatProfile(t, creator2ID, nameTok+" AaaKreator", "zebra"+tok+"_x")
	_, _, reader2 := register(t, "reader", "id")
	reader2ID, _ := reader2["id"].(string)
	setChatProfile(t, reader2ID, nameTok+" Pembaca", "pembaca"+tok)
	staffAccess, staffID := makeStaff(t, "admin")
	setChatProfile(t, staffID, nameTok+" Staf", "staf"+tok)
	_, _, blockedCreator := register(t, "author", "id")
	blockedID, _ := blockedCreator["id"].(string)
	setChatProfile(t, blockedID, nameTok+" Blokir", "blokir"+tok)
	blockerAccess, _, blocker := register(t, "author", "id")
	blockerID, _ := blocker["id"].(string)
	setChatProfile(t, blockerID, nameTok+" Pemblokir", "pemblokir"+tok)
	// Reader account that became an author: creator by activity.
	_, _, readerAuthor := register(t, "reader", "id")
	readerAuthorID, _ := readerAuthor["id"].(string)
	setChatProfile(t, readerAuthorID, nameTok+" JadiPenulis", "jadipenulis"+tok)
	if _, err := testPool.Exec(context.Background(),
		`UPDATE users SET role = 'author' WHERE id = $1`,
		readerAuthorID); err != nil {
		t.Fatalf("promote reader to author: %v", err)
	}
	_, _, suspendedCreator := register(t, "author", "id")
	suspendedID, _ := suspendedCreator["id"].(string)
	setChatProfile(t, suspendedID, nameTok+" Suspensi", "suspensi"+tok)
	setSuspended(t, suspendedID, true)
	defer setSuspended(t, suspendedID, false)

	// Block both directions.
	res := do(t, "POST", "/api/v1/chat/users/"+blockedID+"/block",
		readerAccess, nil)
	if res.status != 200 {
		t.Fatalf("block creator: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/chat/users/"+readerID+"/block",
		blockerAccess, nil)
	if res.status != 200 {
		t.Fatalf("blocker blocks reader: %d %s", res.status, res.raw)
	}

	// Reader lane: creators only, no staff/blocked/suspended/self.
	res = do(t, "GET", "/api/v1/chat/people?q="+nameTok, readerAccess, nil)
	people := peopleOf(t, res)
	for _, want := range []string{creatorID, creator2ID, readerAuthorID} {
		if !peopleHas(people, want) {
			t.Fatalf("reader people missing %s: %s", want, res.raw)
		}
	}
	for _, banned := range []string{
		readerID, reader2ID, staffID, blockedID, blockerID, suspendedID,
	} {
		if peopleHas(people, banned) {
			t.Fatalf("reader people must exclude %s: %s", banned, res.raw)
		}
	}
	for _, p := range people {
		if p["id"] == readerAuthorID && p["classification"] != "creator" {
			t.Fatalf("reader-author classification: %s", res.raw)
		}
	}
	// Creator lane: readers and creators, still no staff/suspended.
	res = do(t, "GET", "/api/v1/chat/people?q="+nameTok, creatorAccess, nil)
	people = peopleOf(t, res)
	for _, want := range []string{readerID, reader2ID, readerAuthorID} {
		if !peopleHas(people, want) {
			t.Fatalf("creator people missing %s: %s", want, res.raw)
		}
	}
	for _, banned := range []string{creatorID, staffID, suspendedID} {
		if peopleHas(people, banned) {
			t.Fatalf("creator people must exclude %s: %s", banned, res.raw)
		}
	}

	// Exact username, with @ and shouting case, sorts first.
	res = do(t, "GET", "/api/v1/chat/people?q=@ZEBRA"+tok, readerAccess, nil)
	people = peopleOf(t, res)
	if len(people) == 0 || people[0]["id"] != creatorID {
		t.Fatalf("exact @username first: %s", res.raw)
	}
	res = do(t, "GET", "/api/v1/chat/people?q=zebra"+tok, readerAccess, nil)
	people = peopleOf(t, res)
	if len(people) == 0 || people[0]["id"] != creatorID {
		t.Fatalf("exact username first: %s", res.raw)
	}
	// Exact username does not override lane/block/staff/suspension.
	for _, q := range []string{
		"@blokir" + tok, "@pembaca" + tok, "@staf" + tok, "@suspensi" + tok,
	} {
		res = do(t, "GET", "/api/v1/chat/people?q="+q, readerAccess, nil)
		if people = peopleOf(t, res); len(people) != 0 {
			t.Fatalf("exact %s must be empty for reader: %s", q, res.raw)
		}
	}
	// A creator can exact-match a reader username.
	res = do(t, "GET", "/api/v1/chat/people?q=@pembaca"+tok, creatorAccess, nil)
	people = peopleOf(t, res)
	if len(people) == 0 || people[0]["id"] != reader2ID {
		t.Fatalf("creator exact reader username: %s", res.raw)
	}

	// Empty q: creator discovery, max 20, same exclusions.
	res = do(t, "GET", "/api/v1/chat/people", readerAccess, nil)
	people = peopleOf(t, res)
	if len(people) == 0 || len(people) > 20 {
		t.Fatalf("discovery size: %s", res.raw)
	}
	for _, p := range people {
		if p["classification"] != "creator" {
			t.Fatalf("discovery non-creator: %s", res.raw)
		}
	}
	for _, banned := range []string{
		readerID, reader2ID, staffID, blockedID, blockerID, suspendedID,
	} {
		if peopleHas(people, banned) {
			t.Fatalf("discovery must exclude %s: %s", banned, res.raw)
		}
	}
	// One-char q searches nothing; staff search people like members.
	res = do(t, "GET", "/api/v1/chat/people?q=x", readerAccess, nil)
	if people = peopleOf(t, res); len(people) != 0 {
		t.Fatalf("one-char people: %s", res.raw)
	}
	res = do(t, "GET", "/api/v1/chat/people?q="+nameTok, staffAccess, nil)
	if res.status != 200 {
		t.Fatalf("staff people: %d %s, want 200", res.status, res.raw)
	}

	// Inbox batch classification agrees: reader-author is creator.
	convID, _ := startDirect(t, readerAccess, readerAuthorID,
		"halo penulis "+tok)
	res = do(t, "GET", "/api/v1/chat/conversations?q="+nameTok,
		readerAccess, nil)
	conv := findConv(convsOf(t, res), convID)
	peer, _ := conv["peer"].(map[string]any)
	if peer == nil || peer["classification"] != "creator" {
		t.Fatalf("inbox peer classification: %s", res.raw)
	}
}

func TestChatPeerLastReadAndAdminUnread(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	tok := chatTok()
	adminAccess, adminID := makeStaff(t, "admin")
	_, admin2ID := makeStaff(t, "admin")
	readerAccess, _, reader := register(t, "reader", "id")
	readerID, _ := reader["id"].(string)
	creatorAccess, _, creator := register(t, "author", "id")
	creatorID, _ := creator["id"].(string)

	res := do(t, "GET", "/api/v1/admin/chat/unread-count", adminAccess, nil)
	baseline, _ := res.body["unread_count"].(float64)
	if res.status != 200 {
		t.Fatalf("admin unread baseline: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/admin/chat/unread-count", readerAccess, nil)
	if res.status != 403 {
		t.Fatalf("reader admin unread: %d %s", res.status, res.raw)
	}

	// Direct peer_last_read_at: null before the peer reads.
	convID, startRes := startDirect(t, readerAccess, creatorID,
		"halo baca "+tok)
	startConv, _ := startRes.body["conversation"].(map[string]any)
	if startConv["peer_last_read_at"] != nil {
		t.Fatalf("peer_last_read_at before read: %s", startRes.raw)
	}
	res = do(t, "GET", "/api/v1/chat/conversations/"+convID+"/messages",
		creatorAccess, nil)
	if res.status != 200 {
		t.Fatalf("creator read: %d %s", res.status, res.raw)
	}
	if _, err := testPool.Exec(context.Background(),
		`UPDATE chat_reads SET last_read_at = '2026-01-02T03:04:05Z'
		  WHERE conversation_id = $1 AND user_id = $2`,
		convID, creatorID); err != nil {
		t.Fatalf("pin creator read: %v", err)
	}
	res = do(t, "GET", "/api/v1/chat/conversations/"+convID+"/messages",
		readerAccess, nil)
	conv, _ := res.body["conversation"].(map[string]any)
	if conv["peer_last_read_at"] != "2026-01-02T03:04:05Z" {
		t.Fatalf("thread peer_last_read_at: %s", res.raw)
	}
	res = do(t, "GET", "/api/v1/chat/conversations?q="+tok, readerAccess, nil)
	inboxConv := findConv(convsOf(t, res), convID)
	if inboxConv == nil ||
		inboxConv["peer_last_read_at"] != "2026-01-02T03:04:05Z" {
		t.Fatalf("inbox peer_last_read_at: %s", res.raw)
	}

	// Support: admin unread badge moves with reads and new mail.
	res = do(t, "POST", "/api/v1/chat/support", readerAccess,
		map[string]any{"body": "butuh bantuan " + tok})
	support, _ := res.body["conversation"].(map[string]any)
	if res.status != 200 || support == nil {
		t.Fatalf("support start: %d %s", res.status, res.raw)
	}
	supportID, _ := support["id"].(string)
	res = do(t, "GET", "/api/v1/admin/chat/unread-count", adminAccess, nil)
	if res.body["unread_count"] != baseline+1 {
		t.Fatalf("admin unread after support msg: %s (baseline %v)",
			res.raw, baseline)
	}
	res = do(t, "GET",
		"/api/v1/admin/chat/conversations/"+supportID+"/messages",
		adminAccess, nil)
	if res.status != 200 {
		t.Fatalf("admin read support: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/admin/chat/unread-count", adminAccess, nil)
	if res.body["unread_count"] != baseline {
		t.Fatalf("admin unread after read: %s (baseline %v)",
			res.raw, baseline)
	}
	res = do(t, "POST", "/api/v1/chat/conversations/"+supportID+"/messages",
		readerAccess, map[string]any{"body": "tambahan " + tok})
	if res.status != 201 {
		t.Fatalf("reader support follow-up: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", "/api/v1/admin/chat/unread-count", adminAccess, nil)
	if res.body["unread_count"] != baseline+1 {
		t.Fatalf("admin unread after follow-up: %s (baseline %v)",
			res.raw, baseline)
	}
	res = do(t, "POST",
		"/api/v1/admin/chat/conversations/"+supportID+"/messages",
		adminAccess, map[string]any{"body": "siap dibantu " + tok})
	if res.status != 201 {
		t.Fatalf("admin support reply: %d %s", res.status, res.raw)
	}

	// User sees the newest staff read; staff sees the user's read.
	if _, err := testPool.Exec(context.Background(),
		`UPDATE chat_reads SET last_read_at = '2026-02-01T00:00:00Z'
		  WHERE conversation_id = $1 AND user_id = $2`,
		supportID, adminID); err != nil {
		t.Fatalf("pin admin read: %v", err)
	}
	if _, err := testPool.Exec(context.Background(),
		`INSERT INTO chat_reads (conversation_id, user_id, last_read_at)
		 VALUES ($1, $2, '2026-02-02T00:00:00Z')
		 ON CONFLICT (conversation_id, user_id)
		 DO UPDATE SET last_read_at = EXCLUDED.last_read_at`,
		supportID, admin2ID); err != nil {
		t.Fatalf("pin admin2 read: %v", err)
	}
	res = do(t, "GET", "/api/v1/chat/conversations/"+supportID+"/messages",
		readerAccess, nil)
	conv, _ = res.body["conversation"].(map[string]any)
	if conv["peer_last_read_at"] != "2026-02-02T00:00:00Z" {
		t.Fatalf("support peer_last_read_at (newest staff): %s", res.raw)
	}
	if _, err := testPool.Exec(context.Background(),
		`UPDATE chat_reads SET last_read_at = '2026-03-03T04:05:06Z'
		  WHERE conversation_id = $1 AND user_id = $2`,
		supportID, readerID); err != nil {
		t.Fatalf("pin reader read: %v", err)
	}
	res = do(t, "GET", "/api/v1/admin/chat/conversations?q="+tok,
		adminAccess, nil)
	inboxConv = findConv(convsOf(t, res), supportID)
	if inboxConv == nil ||
		inboxConv["peer_last_read_at"] != "2026-03-03T04:05:06Z" {
		t.Fatalf("admin inbox peer_last_read_at: %s", res.raw)
	}
}

func TestChatReportBlockStaffSuspendedPeer(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	tok := chatTok()
	adminAccess, adminID := makeStaff(t, "admin")
	admin2Access, admin2ID := makeStaff(t, "admin")
	readerAccess, _, reader := register(t, "reader", "id")
	readerID, _ := reader["id"].(string)
	creatorAccess, _, creator := register(t, "author", "id")
	creatorID, _ := creator["id"].(string)

	// Report support before any staff reply: honest 400.
	res := do(t, "POST", "/api/v1/chat/support", readerAccess,
		map[string]any{"body": "halo admin " + tok})
	support, _ := res.body["conversation"].(map[string]any)
	if res.status != 200 || support == nil {
		t.Fatalf("support start: %d %s", res.status, res.raw)
	}
	supportID, _ := support["id"].(string)
	res = do(t, "POST", "/api/v1/chat/conversations/"+supportID+"/report",
		readerAccess, map[string]any{"reason": "belum dibalas sama sekali"})
	if res.status != 400 || res.body["error"] != "invalid_body" {
		t.Fatalf("report support unanswered: %d %s", res.status, res.raw)
	}
	// Two staff reply; the report targets the last one.
	for _, access := range []string{adminAccess, admin2Access} {
		res = do(t, "POST",
			"/api/v1/admin/chat/conversations/"+supportID+"/messages",
			access, map[string]any{"body": "balasan staf " + tok + access[:4]})
		if res.status != 201 {
			t.Fatalf("staff reply: %d %s", res.status, res.raw)
		}
	}
	res = do(t, "POST", "/api/v1/chat/conversations/"+supportID+"/report",
		readerAccess, map[string]any{"reason": "balasannya kasar sekali"})
	if res.status != 201 {
		t.Fatalf("report support answered: %d %s", res.status, res.raw)
	}
	userReportID, _ := res.body["report_id"].(string)
	// Admin reporting the support user still works.
	res = do(t, "POST",
		"/api/v1/admin/chat/conversations/"+supportID+"/report",
		adminAccess, map[string]any{"reason": "pengguna spam di dukungan"})
	if res.status != 201 {
		t.Fatalf("admin report support user: %d %s", res.status, res.raw)
	}
	adminReportID, _ := res.body["report_id"].(string)
	res = do(t, "GET", "/api/v1/admin/chat/reports", adminAccess, nil)
	reports, _ := res.body["reports"].([]any)
	reportedByID := map[string]string{}
	for _, item := range reports {
		rep := item.(map[string]any)
		reportedByID[rep["id"].(string)], _ = rep["reported_id"].(string)
	}
	if reportedByID[userReportID] != admin2ID {
		t.Fatalf("user report target = %q, want last staff %q: %s",
			reportedByID[userReportID], admin2ID, res.raw)
	}
	if reportedByID[adminReportID] != readerID {
		t.Fatalf("admin report target = %q, want user %q: %s",
			reportedByID[adminReportID], readerID, res.raw)
	}

	// Direct report unchanged; blocking staff is refused.
	convID, _ := startDirect(t, readerAccess, creatorID, "halo kreator "+tok)
	res = do(t, "POST", "/api/v1/chat/conversations/"+convID+"/report",
		creatorAccess, map[string]any{"reason": "spam promosi terus"})
	if res.status != 201 {
		t.Fatalf("direct report: %d %s", res.status, res.raw)
	}
	res = do(t, "POST", "/api/v1/chat/users/"+adminID+"/block",
		readerAccess, nil)
	if res.status != 400 || res.body["error"] != "invalid_body" {
		t.Fatalf("block staff: %d %s", res.status, res.raw)
	}

	// Suspended peer: cannot start, cannot receive; support exempt.
	_, _, suspendedCreator := register(t, "author", "id")
	suspendedID, _ := suspendedCreator["id"].(string)
	setSuspended(t, suspendedID, true)
	res = do(t, "POST", "/api/v1/chat/direct", readerAccess,
		map[string]any{"user_id": suspendedID, "body": "halo " + tok})
	if res.status != 403 || res.body["error"] != "chat_unavailable" {
		t.Fatalf("start to suspended: %d %s", res.status, res.raw)
	}
	setSuspended(t, suspendedID, false)
	suspConvID, _ := startDirect(t, readerAccess, suspendedID,
		"halo lagi "+tok)
	setSuspended(t, suspendedID, true)
	res = do(t, "POST", "/api/v1/chat/conversations/"+suspConvID+"/messages",
		readerAccess, map[string]any{"body": "masih di sana " + tok})
	if res.status != 403 || res.body["error"] != "chat_unavailable" {
		t.Fatalf("send to suspended: %d %s", res.status, res.raw)
	}
	setSuspended(t, suspendedID, false)
	res = do(t, "POST", "/api/v1/chat/conversations/"+suspConvID+"/messages",
		readerAccess, map[string]any{"body": "sudah kembali " + tok})
	if res.status != 201 {
		t.Fatalf("send after unsuspend: %d %s", res.status, res.raw)
	}
	// Deleted peer cannot receive direct messages either.
	_, _, deletedCreator := register(t, "author", "id")
	deletedID, _ := deletedCreator["id"].(string)
	delConvID, _ := startDirect(t, readerAccess, deletedID,
		"halo sebelum hapus "+tok)
	if _, err := testPool.Exec(context.Background(),
		`UPDATE users SET deleted_at = now() WHERE id = $1`,
		deletedID); err != nil {
		t.Fatalf("delete peer: %v", err)
	}
	res = do(t, "POST", "/api/v1/chat/conversations/"+delConvID+"/messages",
		readerAccess, map[string]any{"body": "halo lagi " + tok})
	if res.status != 403 || res.body["error"] != "chat_unavailable" {
		t.Fatalf("send to deleted: %d %s", res.status, res.raw)
	}
	// Support stays open even while an admin account is suspended.
	setSuspended(t, adminID, true)
	res = do(t, "POST", "/api/v1/chat/conversations/"+supportID+"/messages",
		readerAccess, map[string]any{"body": "dukungan tetap jalan " + tok})
	setSuspended(t, adminID, false)
	if res.status != 201 {
		t.Fatalf("support send while admin suspended: %d %s",
			res.status, res.raw)
	}
}

func TestChatNewConversationCapCountsOnlyMine(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	tok := chatTok()
	creatorAccess, _, creator := register(t, "author", "id")
	creatorID, _ := creator["id"].(string)
	ctx := context.Background()
	seedUser := func(kind string, i int) string {
		accountType, role := "reader", "reader"
		if kind == "creator" {
			accountType, role = "creator", "author"
		}
		var id string
		err := testPool.QueryRow(ctx,
			`INSERT INTO users (display_name, full_name, account_type, role, email)
			 VALUES ($1, $1, $2, $3, $4) RETURNING id::text`,
			fmt.Sprintf("Cap %s %s %d", kind, tok, i), accountType, role,
			fmt.Sprintf("chatcap-%s-%s-%d@test.novelovia.dev", tok, kind, i)).
			Scan(&id)
		if err != nil {
			t.Fatalf("seed %s %d: %v", kind, i, err)
		}
		return id
	}
	// Ten readers opened threads with me today (first message
	// theirs): my own allowance must be untouched.
	for i := 0; i < 10; i++ {
		peerID := seedUser("reader", i)
		var convID string
		err := testPool.QueryRow(ctx,
			`INSERT INTO chat_conversations (kind, participant_a, participant_b)
			 VALUES ('direct', LEAST($1::uuid, $2::uuid),
			         GREATEST($1::uuid, $2::uuid))
			 RETURNING id::text`, creatorID, peerID).Scan(&convID)
		if err != nil {
			t.Fatalf("seed incoming conv %d: %v", i, err)
		}
		if _, err := testPool.Exec(ctx,
			`INSERT INTO chat_messages (conversation_id, sender_id, body)
			 VALUES ($1, $2, $3)`,
			convID, peerID, fmt.Sprintf("halo dari pembaca %d %s", i, tok)); err != nil {
			t.Fatalf("seed incoming msg %d: %v", i, err)
		}
	}
	// I can still start my own threads, up to ten.
	for i := 0; i < 10; i++ {
		targetID := seedUser("creator", i)
		res := do(t, "POST", "/api/v1/chat/direct", creatorAccess,
			map[string]any{
				"user_id": targetID,
				"body":    fmt.Sprintf("halo dari saya %d %s", i, tok),
			})
		if res.status != 200 {
			t.Fatalf("my start %d: %d %s", i, res.status, res.raw)
		}
	}
	// The eleventh thread I start today is capped.
	targetID := seedUser("creator", 99)
	res := do(t, "POST", "/api/v1/chat/direct", creatorAccess,
		map[string]any{"user_id": targetID, "body": "satu lagi " + tok})
	if res.status != 429 || res.body["error"] != "chat_rate_limited" {
		t.Fatalf("eleventh start: %d %s", res.status, res.raw)
	}
}
