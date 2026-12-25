package app

// Server persistence for Studio working tools (migration 000030).
// Payloads are the user's own tool state; the server validates kind
// and size but treats content as opaque JSON. Owner-only by
// construction: every query is scoped to the session user.

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5"
)

var studioToolKinds = map[string]bool{
	"dictionary": true, "portfolio": true,
	"checklist": true, "style_guide": true,
	"saved_search": true, "bid_template": true,
}

func studioToolParams(w http.ResponseWriter, r *http.Request) (kind, scope string, ok bool) {
	kind = chi.URLParam(r, "kind")
	if !studioToolKinds[kind] {
		writeError(w, http.StatusBadRequest, "invalid_tool_kind")
		return "", "", false
	}
	scope = strings.TrimSpace(r.URL.Query().Get("scope"))
	if len(scope) > 200 {
		writeError(w, http.StatusBadRequest, "invalid_scope")
		return "", "", false
	}
	return kind, scope, true
}

// getStudioTool: GET /me/studio-tools/{kind}?scope=
func (s *server) getStudioTool(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	kind, scope, ok := studioToolParams(w, r)
	if !ok {
		return
	}
	var payload json.RawMessage
	err := s.pool.QueryRow(r.Context(), `
		SELECT payload FROM studio_user_tools
		 WHERE user_id = $1 AND kind = $2 AND scope = $3`,
		u.ID, kind, scope).Scan(&payload)
	if errors.Is(err, pgx.ErrNoRows) {
		writeJSON(w, http.StatusOK, map[string]any{"payload": nil})
		return
	}
	if err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"payload": payload})
}

// putStudioTool: PUT /me/studio-tools/{kind}?scope=  body {payload: ...}
func (s *server) putStudioTool(w http.ResponseWriter, r *http.Request) {
	u, _ := userFromContext(r.Context())
	kind, scope, ok := studioToolParams(w, r)
	if !ok {
		return
	}
	var body struct {
		Payload json.RawMessage `json:"payload"`
	}
	if !decodeStrict(w, r, &body, 256*1024, false) {
		return
	}
	if len(body.Payload) == 0 || !json.Valid(body.Payload) {
		writeError(w, http.StatusBadRequest, "invalid_payload")
		return
	}
	if _, err := s.pool.Exec(r.Context(), `
		INSERT INTO studio_user_tools (user_id, kind, scope, payload, updated_at)
		VALUES ($1, $2, $3, $4, now())
		ON CONFLICT (user_id, kind, scope)
		DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()`,
		u.ID, kind, scope, body.Payload); err != nil {
		s.serverError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}
