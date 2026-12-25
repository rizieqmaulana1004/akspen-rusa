package app

// In-contract messages for marketplace contracts (migration 000034).
// Party-only, append-only (no edit/delete: the thread is dispute
// evidence). Sending notifies the counterparty.

import (
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
)

type contractMessage struct {
	ID         string    `json:"id"`
	SenderID   string    `json:"sender_id"`
	SenderName string    `json:"sender_name"`
	Body       string    `json:"body"`
	CreatedAt  time.Time `json:"created_at"`
}

func (s *server) contractParty(w http.ResponseWriter, r *http.Request) (contract, user, bool) {
	u, _ := userFromContext(r.Context())
	c, ok := s.loadContract(w, r, chi.URLParam(r, "id"))
	if !ok {
		return c, u, false
	}
	if c.Writer.ID != u.ID && c.Worker.ID != u.ID && !isAdmin(u) {
		writeError(w, http.StatusForbidden, "forbidden")
		return c, u, false
	}
	return c, u, true
}

// listContractMessages: GET /marketplace/contracts/{id}/messages
func (s *server) listContractMessages(w http.ResponseWriter, r *http.Request) {
	c, _, ok := s.contractParty(w, r)
	if !ok {
		return
	}
	rows, err := s.pool.Query(r.Context(), `
		SELECT m.id::text, m.sender_id::text, u.display_name, m.body,
		       m.created_at
		  FROM contract_messages m
		  JOIN users u ON u.id = m.sender_id
		 WHERE m.contract_id = $1
		 ORDER BY m.created_at DESC, m.id DESC
		 LIMIT 500`, c.ID)
	if err != nil {
		s.serverError(w, err)
		return
	}
	defer rows.Close()
	messages := []contractMessage{}
	for rows.Next() {
		var m contractMessage
		if err := rows.Scan(&m.ID, &m.SenderID, &m.SenderName, &m.Body,
			&m.CreatedAt); err != nil {
			s.serverError(w, err)
			return
		}
		messages = append(messages, m)
	}
	if err := rows.Err(); err != nil {
		s.serverError(w, err)
		return
	}
	// Newest 500, presented chronologically: the old ASC+LIMIT
	// silently hid every message after the 500th.
	for i, j := 0, len(messages)-1; i < j; i, j = i+1, j-1 {
		messages[i], messages[j] = messages[j], messages[i]
	}
	writeJSON(w, http.StatusOK, map[string]any{"messages": messages})
}

// sendContractMessage: POST /marketplace/contracts/{id}/messages
func (s *server) sendContractMessage(w http.ResponseWriter, r *http.Request) {
	c, u, ok := s.contractParty(w, r)
	if !ok {
		return
	}
	if isAdmin(u) && c.Writer.ID != u.ID && c.Worker.ID != u.ID {
		writeError(w, http.StatusForbidden, "forbidden")
		return
	}
	var body struct {
		Body string `json:"body"`
	}
	if !decodeStrict(w, r, &body, 8192, false) {
		return
	}
	body.Body = strings.TrimSpace(body.Body)
	if n := utf8.RuneCountInString(body.Body); n < 1 || n > 4000 {
		writeError(w, http.StatusBadRequest, "invalid_body")
		return
	}
	var m contractMessage
	err := s.pool.QueryRow(r.Context(), `
		INSERT INTO contract_messages (contract_id, sender_id, body)
		VALUES ($1, $2, $3)
		RETURNING id::text, sender_id::text, body, created_at`,
		c.ID, u.ID, body.Body).
		Scan(&m.ID, &m.SenderID, &m.Body, &m.CreatedAt)
	if err != nil {
		s.serverError(w, err)
		return
	}
	m.SenderName = u.DisplayName
	s.notifyContractCounterparty(r.Context(), c.ID, u.ID, u.DisplayName,
		"contract_message")
	writeJSON(w, http.StatusCreated, map[string]any{"message": m})
}
