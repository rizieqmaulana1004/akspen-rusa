package app_test

// Contract extras: document download, history, report, deadline
// extension request/approval.

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"
)

func TestContractDocumentHistoryReportExtension(t *testing.T) {
	t.Skip("stale Novelovia: fitur warisan ini dimatikan di AKSPEN RUSA (410/dihapus); test integrasi lama tidak lagi sesuai produk")
	setup(t)
	writerAccess, _, writer := register(t, "author", "id")
	workerAccess, _, worker := register(t, "reader", "id")
	outsiderAccess, _, _ := register(t, "reader", "id")
	suffix := fmt.Sprintf("%d", time.Now().UnixNano()%100000000)
	res := do(t, "POST", "/api/v1/author/novels", writerAccess, map[string]any{
		"title": "Novel Kontrak " + suffix, "slug": "novel-kontrak-" + suffix,
		"genre": "fantasy", "language": "id", "synopsis": "sinopsis",
	})
	if res.status != 201 && res.status != 200 {
		t.Fatalf("create novel: %d %s", res.status, res.raw)
	}
	novelID := res.body["novel"].(map[string]any)["id"].(string)
	var contractID string
	err := testPool.QueryRow(context.Background(),
		`INSERT INTO contracts
		   (type, scheme, writer_id, worker_id, novel_id, source_language,
		    target_language, price_per_1000_words, chapters_count,
		    escrow_total, status, deadline_at, platform_fee_percent)
		 VALUES ('translation','direct',$1,$2,$3,'id','en',50,10,500,
		         'active', now() + interval '5 days', 30)
		 RETURNING id::text`,
		writer["id"], worker["id"], novelID).Scan(&contractID)
	if err != nil {
		t.Fatalf("insert contract: %v", err)
	}
	base := "/api/v1/marketplace/contracts/" + contractID

	// Document: party gets attachment HTML with snapshot terms.
	res = do(t, "GET", base+"/document", workerAccess, nil)
	if res.status != 200 || !strings.Contains(res.raw, "Dokumen Kontrak AKSPEN RUSA") ||
		!strings.Contains(res.raw, "30%") {
		t.Fatalf("document: %d %s", res.status, res.raw[:min(200, len(res.raw))])
	}
	if cd := res.headers.Get("Content-Disposition"); !strings.Contains(cd, "attachment") {
		t.Fatalf("document disposition = %q", cd)
	}
	if res := do(t, "GET", base+"/document", outsiderAccess, nil); res.status != 403 {
		t.Fatalf("outsider document: %d, want 403", res.status)
	}

	// History + deadline remaining.
	res = do(t, "GET", base+"/history", writerAccess, nil)
	if res.status != 200 || res.body["deadline_remaining_seconds"] == nil ||
		res.body["deadline_overdue"] != false {
		t.Fatalf("history: %d %s", res.status, res.raw)
	}

	// Extension: worker requests, cannot self-approve, writer approves.
	res = do(t, "POST", base+"/deadline-extension", workerAccess,
		map[string]any{"days": 7, "reason": "Butuh waktu revisi tambahan"})
	if res.status != 201 {
		t.Fatalf("request extension: %d %s", res.status, res.raw)
	}
	extID := res.body["extension"].(map[string]any)["id"].(string)
	if res := do(t, "POST", base+"/deadline-extension/"+extID+"/approve",
		workerAccess, map[string]any{}); res.status != 403 {
		t.Fatalf("self approve: %d, want 403", res.status)
	}
	res = do(t, "POST", base+"/deadline-extension/"+extID+"/approve",
		writerAccess, map[string]any{})
	if res.status != 200 || res.body["deadline_at"] == nil {
		t.Fatalf("approve extension: %d %s", res.status, res.raw)
	}
	res = do(t, "GET", base+"/deadline-extensions", writerAccess, nil)
	if res.status != 200 || !strings.Contains(res.raw, "approved") {
		t.Fatalf("list extensions: %d %s", res.status, res.raw)
	}

	// Report to AKSPEN RUSA team lands in the reports queue.
	res = do(t, "POST", base+"/report", workerAccess,
		map[string]any{"reason": "Pihak lain tidak merespons berminggu-minggu"})
	if res.status != 201 {
		t.Fatalf("report contract: %d %s", res.status, res.raw)
	}
	if res := do(t, "POST", base+"/report", workerAccess,
		map[string]any{"reason": "Laporan kedua yang sama"}); res.status != 409 {
		t.Fatalf("duplicate report: %d, want 409", res.status)
	}
}
