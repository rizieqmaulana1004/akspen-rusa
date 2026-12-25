package app

// Contract extras (Maulana): downloadable official contract document,
// history timeline (status/milestones/payments/extensions), report to
// the AKSPEN RUSA team, and deadline extension request/approval. Reuses
// loadContract party privacy, reports queue, notifications.

import (
	"fmt"
	"html"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
)

// Label bahasa Indonesia untuk dokumen dan riwayat kontrak: kode
// status/jenis/skema di database tidak ditampilkan mentah ke user.
func contractStatusLabelID(status string) string {
	switch status {
	case "active":
		return "Aktif"
	case "completed":
		return "Selesai"
	case "cancelled":
		return "Dibatalkan"
	case "disputed":
		return "Dalam sengketa"
	case "payment_failed":
		return "Pembayaran gagal"
	case "pending":
		return "Menunggu"
	case "approved":
		return "Disetujui"
	case "rejected":
		return "Ditolak"
	case "delivered":
		return "Terkirim"
	case "accepted":
		return "Diterima"
	}
	return status
}

func contractTypeLabelID(kind string) string {
	switch kind {
	case "translation":
		return "Penerjemahan"
	case "editor":
		return "Penyuntingan"
	}
	return kind
}

func contractSchemeLabelID(scheme string) string {
	switch scheme {
	case "direct":
		return "Harga tetap"
	case "revenue_share":
		return "Bagi hasil"
	case "bidding":
		return "Penawaran (lelang)"
	}
	return scheme
}

func ledgerKindLabelID(kind string) string {
	switch kind {
	case "escrow_hold":
		return "Dana tahanan ditahan"
	case "escrow_release":
		return "Dana tahanan dicairkan"
	case "escrow_refund":
		return "Dana tahanan dikembalikan"
	case "revenue_share":
		return "Bagi hasil"
	case "platform_fee":
		return "Biaya platform"
	case "retainer":
		return "Retainer editor"
	case "dispute_hold":
		return "Dana ditahan karena sengketa"
	case "dispute_release":
		return "Dana sengketa dilepas"
	case "purchase":
		return "Pembelian Koin"
	case "refund":
		return "Pengembalian dana"
	case "unlock_spend":
		return "Buka Bab"
	case "adjustment":
		return "Penyesuaian saldo"
	case "penalty":
		return "Potongan sanksi"
	}
	return "Transaksi Koin"
}

var monthNamesID = []string{"Januari", "Februari", "Maret", "April", "Mei",
	"Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"}

// formatDateTimeID renders e.g. "17 Desember 2026 07.36 UTC".
func formatDateTimeID(t time.Time) string {
	t = t.UTC()
	return fmt.Sprintf("%d %s %d %02d.%02d UTC",
		t.Day(), monthNamesID[int(t.Month())-1], t.Year(), t.Hour(), t.Minute())
}

func contractDocValue(v *int, suffix string) string {
	if v == nil {
		return "-"
	}
	return fmt.Sprintf("%d%s", *v, suffix)
}

// contractDocument: GET /marketplace/contracts/{id}/document
// Printable official document (HTML attachment; browser prints to PDF).
func (s *server) contractDocument(w http.ResponseWriter, r *http.Request) {
	c, ok := s.loadContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	deadline := "-"
	if c.DeadlineAt != nil {
		deadline = formatDateTimeID(*c.DeadlineAt)
	}
	ended := "-"
	if c.EndedAt != nil {
		ended = formatDateTimeID(*c.EndedAt)
	}
	targetLang := "-"
	if c.TargetLanguage != nil {
		targetLang = *c.TargetLanguage
	}
	var milestones strings.Builder
	if len(c.Milestones) == 0 {
		milestones.WriteString("<tr><td colspan=\"4\">Belum ada tahap pekerjaan terkirim.</td></tr>")
	}
	for _, m := range c.Milestones {
		fmt.Fprintf(&milestones,
			"<tr><td>Bab %d</td><td>%d kata</td><td>%d Koin</td><td>%s</td></tr>",
			m.ChapterNumber, m.WordCount, m.AmountCoins, html.EscapeString(contractStatusLabelID(m.Status)))
	}
	doc := fmt.Sprintf(`<!DOCTYPE html>
<html lang="id"><head><meta charset="utf-8">
<title>Dokumen Kontrak AKSPEN RUSA %s</title>
<style>body{font-family:Georgia,serif;max-width:760px;margin:40px auto;color:#1c2733;line-height:1.6;padding:0 20px}
h1{font-size:24px;border-bottom:3px solid #38b6e3;padding-bottom:10px}
table{width:100%%;border-collapse:collapse;margin:16px 0}
td,th{border:1px solid #cfdde6;padding:8px 10px;text-align:left;font-size:14px}
td:first-child{width:240px;color:#4a5a68}
.small{font-size:12px;color:#6a7a88}
@media print{body{margin:0}}</style></head><body>
<h1>Dokumen Kontrak AKSPEN RUSA</h1>
<p class="small">Nomor kontrak: %s · Diterbitkan %s · Status: %s</p>
<table>
<tr><td>Pihak pertama (Penulis)</td><td>%s</td></tr>
<tr><td>Pihak kedua (Kreator)</td><td>%s</td></tr>
<tr><td>Novel</td><td>%s</td></tr>
<tr><td>Jenis kontrak</td><td>%s</td></tr>
<tr><td>Skema pembayaran</td><td>%s</td></tr>
<tr><td>Bahasa</td><td>%s → %s</td></tr>
<tr><td>Harga per 1.000 kata</td><td>%s</td></tr>
<tr><td>Bagi hasil Kreator</td><td>%s</td></tr>
<tr><td>Biaya platform (saat kontrak dibuat)</td><td>%d%%</td></tr>
<tr><td>Retainer per bulan</td><td>%d Koin</td></tr>
<tr><td>Jumlah Bab</td><td>%d</td></tr>
<tr><td>Revisi termasuk / terpakai</td><td>%d / %d</td></tr>
<tr><td>Dana tahanan (total / cair / dikembalikan / tertahan)</td><td>%d / %d / %d / %d Koin</td></tr>
<tr><td>Tenggat waktu</td><td>%s</td></tr>
<tr><td>Dimulai</td><td>%s</td></tr>
<tr><td>Berakhir</td><td>%s</td></tr>
</table>
<h2>Tahap Pekerjaan</h2>
<table><tr><th>Bab</th><th>Volume</th><th>Nilai</th><th>Status</th></tr>%s</table>
<p>Dokumen ini diterbitkan otomatis dari data kontrak AKSPEN RUSA dan
menjadi ringkasan resmi kesepakatan kedua pihak di platform. Ketentuan
dana tahanan, sengketa, dan pembatalan mengikuti Syarat Layanan AKSPEN RUSA
yang berlaku saat kontrak dibuat.</p>
<p class="small">AKSPEN RUSA · Dokumen elektronik — tidak memerlukan tanda tangan basah.</p>
</body></html>`,
		html.EscapeString(c.ID), html.EscapeString(c.ID),
		formatDateTimeID(time.Now()),
		html.EscapeString(contractStatusLabelID(c.Status)),
		html.EscapeString(c.Writer.DisplayName),
		html.EscapeString(c.Worker.DisplayName),
		html.EscapeString(c.Novel.Title),
		html.EscapeString(contractTypeLabelID(c.Type)), html.EscapeString(contractSchemeLabelID(c.Scheme)),
		html.EscapeString(c.SourceLanguage), html.EscapeString(targetLang),
		contractDocValue(c.PricePer1000Words, " Koin"),
		contractDocValue(c.RevenueSharePercent, "%"),
		c.PlatformFeePercent, c.RetainerCoinsPerMonth, c.ChaptersCount,
		c.RevisionsIncluded, c.RevisionsUsed,
		c.Escrow.Total, c.Escrow.Released, c.Escrow.Refunded, c.Escrow.Held,
		deadline, formatDateTimeID(c.CreatedAt), ended,
		milestones.String())
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Content-Disposition",
		fmt.Sprintf("attachment; filename=\"kontrak-akspen-rusa-%s.html\"", c.ID[:8]))
	_, _ = w.Write([]byte(doc))
}

type contractHistoryEvent struct {
	At     time.Time `json:"at"`
	Kind   string    `json:"kind"`
	Detail string    `json:"detail"`
	Amount *int64    `json:"amount_coins,omitempty"`
}

// contractHistory: GET /marketplace/contracts/{id}/history
func (s *server) contractHistory(w http.ResponseWriter, r *http.Request) {
	c, ok := s.loadContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	events := []contractHistoryEvent{
		{At: c.CreatedAt, Kind: "created", Detail: "Kontrak dibuat"},
	}
	for _, m := range c.Milestones {
		amount := m.AmountCoins
		events = append(events, contractHistoryEvent{
			At: m.DeliveredAt, Kind: "milestone_delivered",
			Detail: fmt.Sprintf("Bab %d terkirim (%d kata)", m.ChapterNumber, m.WordCount),
			Amount: &amount,
		})
		if m.AcceptedAt != nil {
			events = append(events, contractHistoryEvent{
				At: *m.AcceptedAt, Kind: "milestone_accepted",
				Detail: fmt.Sprintf("Bab %d diterima, dana tahanan dicairkan", m.ChapterNumber),
				Amount: &amount,
			})
		}
		if m.RejectedAt != nil {
			events = append(events, contractHistoryEvent{
				At: *m.RejectedAt, Kind: "milestone_rejected",
				Detail: fmt.Sprintf("Bab %d ditolak: %s", m.ChapterNumber, m.RejectReason),
			})
		}
	}
	// Payments touching this contract or its milestones.
	rows, err := s.pool.Query(r.Context(),
		`SELECT created_at, kind, amount FROM coin_ledger
		  WHERE ref_id = $1
		     OR ref_id IN (SELECT id::text FROM contract_milestones
		                     WHERE contract_id = $1::uuid)
		  ORDER BY created_at ASC LIMIT 200`, c.ID)
	if err == nil {
		defer rows.Close()
		for rows.Next() {
			var at time.Time
			var kind string
			var amount int64
			if rows.Scan(&at, &kind, &amount) == nil {
				a := amount
				events = append(events, contractHistoryEvent{
					At: at, Kind: "payment_" + kind,
					Detail: ledgerKindLabelID(kind), Amount: &a,
				})
			}
		}
	}
	extRows, err := s.pool.Query(r.Context(),
		`SELECT created_at, days, status, decided_at
		   FROM contract_deadline_extensions WHERE contract_id = $1`, c.ID)
	if err == nil {
		defer extRows.Close()
		for extRows.Next() {
			var at time.Time
			var days int
			var status string
			var decidedAt *time.Time
			if extRows.Scan(&at, &days, &status, &decidedAt) == nil {
				events = append(events, contractHistoryEvent{
					At: at, Kind: "deadline_extension_requested",
					Detail: fmt.Sprintf("Perpanjangan tenggat %d hari diminta", days),
				})
				if decidedAt != nil {
					events = append(events, contractHistoryEvent{
						At: *decidedAt, Kind: "deadline_extension_" + status,
						Detail: fmt.Sprintf("Perpanjangan tenggat %d hari: %s", days, contractStatusLabelID(status)),
					})
				}
			}
		}
	}
	if c.EndedAt != nil {
		events = append(events, contractHistoryEvent{
			At: *c.EndedAt, Kind: "ended",
			Detail: "Kontrak berakhir dengan status " + contractStatusLabelID(c.Status),
		})
	}
	sort.Slice(events, func(i, j int) bool { return events[i].At.Before(events[j].At) })
	var remainingSeconds *int64
	overdue := false
	if c.DeadlineAt != nil {
		secs := int64(time.Until(*c.DeadlineAt).Seconds())
		remainingSeconds = &secs
		overdue = secs < 0 && c.Status == "active"
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"events": events, "deadline_at": c.DeadlineAt,
		"deadline_remaining_seconds": remainingSeconds,
		"deadline_overdue":           overdue, "status": c.Status,
	})
}

// reportContract: POST /marketplace/contracts/{id}/report {reason}
func (s *server) reportContract(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	c, ok := s.loadContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if c.Writer.ID != u.ID && c.Worker.ID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	var body struct {
		Reason string `json:"reason"`
	}
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.Reason = strings.TrimSpace(body.Reason)
	if !validModerationReason(body.Reason) {
		writeError(w, http.StatusBadRequest, "invalid_report")
		return
	}
	var rep reportJSON
	err := s.pool.QueryRow(r.Context(),
		`INSERT INTO reports (reporter_id, target_type, target_id, reason)
		 VALUES ($1, 'contract', $2, $3)
		 RETURNING id::text, reporter_id::text, target_type,
		           target_id::text, reason, status, created_at`,
		u.ID, c.ID, body.Reason).
		Scan(&rep.ID, &rep.ReporterID, &rep.TargetType, &rep.TargetID,
			&rep.Reason, &rep.Status, &rep.CreatedAt)
	if isUniqueViolation(err) {
		writeError(w, http.StatusConflict, "report_already_open")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"report": rep})
}

// requestDeadlineExtension: POST .../deadline-extension {days, reason}
func (s *server) requestDeadlineExtension(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	c, ok := s.loadContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	if c.Writer.ID != u.ID && c.Worker.ID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if c.Status != "active" {
		writeError(w, http.StatusConflict, "contract_not_active")
		return
	}
	var body struct {
		Days   int    `json:"days"`
		Reason string `json:"reason"`
	}
	if !decodeStrict(w, r, &body, 4096, false) {
		return
	}
	body.Reason = strings.TrimSpace(body.Reason)
	if body.Days < 1 || body.Days > 180 || !validModerationReason(body.Reason) {
		writeError(w, http.StatusBadRequest, "invalid_extension")
		return
	}
	var id string
	err := s.pool.QueryRow(r.Context(),
		`INSERT INTO contract_deadline_extensions
		   (contract_id, requested_by, days, reason)
		 VALUES ($1, $2, $3, $4) RETURNING id::text`,
		c.ID, u.ID, body.Days, body.Reason).Scan(&id)
	if isUniqueViolation(err) {
		writeError(w, http.StatusConflict, "extension_already_pending")
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	other := c.Writer.ID
	if other == u.ID {
		other = c.Worker.ID
	}
	s.notify(r.Context(), other, u.ID, "contract_extension", "contracts",
		"/studio/kontrak", map[string]any{
			"actor_name": u.DisplayName, "novel_title": c.Novel.Title,
			"days": body.Days,
		})
	writeJSON(w, http.StatusCreated, map[string]any{
		"extension": map[string]any{
			"id": id, "days": body.Days, "status": "pending",
			"reason": body.Reason,
		},
	})
}

// decideDeadlineExtension: POST .../deadline-extension/{eid}/approve|reject
// Only the other party decides.
func (s *server) decideDeadlineExtension(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	c, ok := s.loadContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	approve := strings.HasSuffix(r.URL.Path, "/approve")
	var requestedBy string
	var days int
	var status string
	err := s.pool.QueryRow(r.Context(),
		`SELECT requested_by::text, days, status
		   FROM contract_deadline_extensions
		  WHERE id = $1 AND contract_id = $2`,
		chi.URLParam(r, "eid"), c.ID).Scan(&requestedBy, &days, &status)
	if err != nil {
		writeError(w, http.StatusNotFound, "extension_not_found")
		return
	}
	if requestedBy == u.ID || (c.Writer.ID != u.ID && c.Worker.ID != u.ID) {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	if status != "pending" {
		writeError(w, http.StatusConflict, "extension_already_decided")
		return
	}
	newStatus := "rejected"
	if approve {
		newStatus = "approved"
	}
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer tx.Rollback(r.Context())
	if _, err := tx.Exec(r.Context(),
		`UPDATE contract_deadline_extensions
		    SET status = $2, decided_by = $3, decided_at = now()
		  WHERE id = $1 AND status = 'pending'`,
		chi.URLParam(r, "eid"), newStatus, u.ID); err != nil {
		s.serverError(w, err)
		return
	}
	var newDeadline *time.Time
	if approve {
		err = tx.QueryRow(r.Context(),
			`UPDATE contracts
			    SET deadline_at = GREATEST(COALESCE(deadline_at, now()), now())
			                      + make_interval(days => $2),
			        updated_at = now()
			  WHERE id = $1 RETURNING deadline_at`, c.ID, days).
			Scan(&newDeadline)
		if err != nil {
			s.serverError(w, err)
			return
		}
	}
	if err := tx.Commit(r.Context()); err != nil {
		s.serverError(w, err)
		return
	}
	s.notify(r.Context(), requestedBy, u.ID, "contract_extension_decided",
		"contracts", "/studio/kontrak", map[string]any{
			"actor_name": u.DisplayName, "novel_title": c.Novel.Title,
			"days": days, "status": newStatus,
		})
	writeJSON(w, http.StatusOK, map[string]any{
		"extension":   map[string]any{"status": newStatus, "days": days},
		"deadline_at": newDeadline,
	})
}

// listDeadlineExtensions: GET .../deadline-extensions
func (s *server) listDeadlineExtensions(w http.ResponseWriter, r *http.Request) {
	c, ok := s.loadContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return
	}
	rows, err := s.pool.Query(r.Context(),
		`SELECT id::text, requested_by::text, days, reason, status,
		        created_at, decided_at
		   FROM contract_deadline_extensions WHERE contract_id = $1
		  ORDER BY created_at DESC`, c.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	out := []map[string]any{}
	for rows.Next() {
		var id, by, reason, status string
		var days int
		var created time.Time
		var decided *time.Time
		if err := rows.Scan(&id, &by, &days, &reason, &status,
			&created, &decided); err != nil {
			s.serverError(w, err)
			return
		}
		out = append(out, map[string]any{
			"id": id, "requested_by": by, "days": days, "reason": reason,
			"status": status, "created_at": created, "decided_at": decided,
		})
	}
	writeJSON(w, http.StatusOK, map[string]any{"extensions": out})
}
