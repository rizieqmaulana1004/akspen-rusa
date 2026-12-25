package app

// Roles are automatic, derived from activity (Maulana, 2026-12-13):
// there is no "Peran Kamu" activation step anywhere. A user IS a
// writer once they write a book, a translator/editor once they take a
// job or contract, an illustrator once they have a portfolio or cover
// work, voice-over once they have a voice profile or audiobook work.
// Partner stays staff-verified (stored capability only). The first
// relevant action auto-grants the stored capability row so existing
// profile/bio surfaces keep working; ownership and contract checks
// remain the real authorization everywhere.

import (
	"context"
	"net/http"
)

// ensureCapability auto-grants a capability on first relevant action.
func (s *server) ensureCapability(ctx context.Context, userID, capability string) error {
	_, err := s.pool.Exec(ctx,
		`INSERT INTO user_capabilities (user_id, capability, bio)
		 VALUES ($1, $2, '')
		 ON CONFLICT (user_id, capability) DO NOTHING`, userID, capability)
	return err
}

// derivedCapabilities unions stored capabilities with activity-derived
// ones. Bio/created_at come from the stored row when present. Every
// public worker profile counts on its own — worker_profiles
// (editor/translator), voice_profiles, illustrator_profiles — so a
// profile that exists without its stored capability row (legacy data,
// seeds, manual repair) still reads Active everywhere this feeds:
// /me roles (Studio hub), /me/capabilities, and the public profile.
func (s *server) derivedCapabilities(ctx context.Context, userID string) ([]capability, error) {
	rows, err := s.pool.Query(ctx, `
		WITH derived(capability) AS (
		  SELECT 'translator' WHERE EXISTS (
		    SELECT 1 FROM contracts WHERE worker_id = $1 AND type = 'translation')
		    OR EXISTS (SELECT 1 FROM job_bids b
		                JOIN marketplace_jobs j ON j.id = b.job_id
		               WHERE b.bidder_id = $1 AND j.type = 'translation')
		    OR EXISTS (SELECT 1 FROM worker_profiles
		                WHERE user_id = $1 AND capability = 'translator')
		  UNION
		  SELECT 'editor' WHERE EXISTS (
		    SELECT 1 FROM contracts WHERE worker_id = $1 AND type = 'editor')
		    OR EXISTS (SELECT 1 FROM job_bids b
		                JOIN marketplace_jobs j ON j.id = b.job_id
		               WHERE b.bidder_id = $1 AND j.type = 'editor')
		    OR EXISTS (SELECT 1 FROM worker_profiles
		                WHERE user_id = $1 AND capability = 'editor')
		  UNION
		  SELECT 'illustrator' WHERE EXISTS (
		    SELECT 1 FROM illustrator_profiles WHERE user_id = $1)
		    OR EXISTS (SELECT 1 FROM illustrator_portfolio WHERE user_id = $1)
		    OR EXISTS (SELECT 1 FROM cover_bids WHERE bidder_id = $1)
		    OR EXISTS (SELECT 1 FROM cover_contracts WHERE illustrator_id = $1)
		  UNION
		  SELECT 'voice_over' WHERE EXISTS (
		    SELECT 1 FROM voice_profiles WHERE user_id = $1)
		    OR EXISTS (SELECT 1 FROM audiobook_applications WHERE applicant_id = $1)
		    OR EXISTS (SELECT 1 FROM audiobook_projects WHERE voice_actor_id = $1)
		),
		all_caps AS (
		  SELECT capability FROM derived
		  UNION
		  SELECT capability FROM user_capabilities WHERE user_id = $1
		)
		SELECT a.capability, COALESCE(uc.bio, ''),
		       COALESCE(uc.created_at, now())
		  FROM all_caps a
		  LEFT JOIN user_capabilities uc
		    ON uc.user_id = $1 AND uc.capability = a.capability
		 ORDER BY a.capability`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	caps := []capability{}
	for rows.Next() {
		var c capability
		if err := rows.Scan(&c.Capability, &c.Bio, &c.CreatedAt); err != nil {
			return nil, err
		}
		caps = append(caps, c)
	}
	return caps, rows.Err()
}

// composeRoles builds the display role list from the stored role,
// book ownership, and derived/stored capabilities. The first entry
// is the primary role shown as user.role.
//
// The stored users.role only knows reader/author/admin/super_admin:
// creator registration and the seed store every non-reader creator
// (editor, translator, illustrator, voice, partner) as "author".
// Trusting that stored value labelled every creator Penulis, so
// "author" now appears only once a book actually exists — or when
// writer intent was explicit: become-author upgrades a reader
// account (account_type stays "reader") to stored "author", which
// is distinguishable from a generic creator registration. A
// creator with capabilities but no book is exactly those
// capabilities (editor, translator, illustrator, voice_over,
// partner). A creator with no book and no capability yet — a
// fresh creator registration — reads "creator", never Penulis:
// onboarding stays open through account_type + the Studio
// gateway (creating the first novel needs no role), so no
// surface has to pretend the writer role already exists.
// Multi-role users keep every role: author first when they
// write, then capabilities.
func composeRoles(storedRole string, accountType *string, hasBook bool, caps []string) []string {
	if storedRole == "admin" || storedRole == "super_admin" {
		// Staff are members too (AKSPEN, 2026-12-25): the staff
		// role stays FIRST (primary identity, /admin access), and
		// the member identities ride along — author once a book
		// exists, derived capabilities, reader otherwise — so
		// Studio Penulis and the reader surface open for them
		// exactly like for an ordinary account.
		roles := []string{storedRole}
		if hasBook {
			roles = append(roles, "author")
		}
		roles = append(roles, caps...)
		if !hasBook && len(caps) == 0 {
			roles = append(roles, "reader")
		}
		return roles
	}
	explicitWriter := storedRole == "author" &&
		accountType != nil && *accountType == "reader"
	roles := []string{}
	if hasBook || explicitWriter {
		roles = append(roles, "author")
	}
	roles = append(roles, caps...)
	// AKSPEN member (account_type reader who writes — every new
	// registration, become-author, or a reader with a book) is
	// pembaca + penulis: reader rides along behind author/caps
	// instead of disappearing once writing starts. Creator-type
	// accounts keep the old shape (author/caps only).
	if len(roles) > 0 && roles[0] == "author" &&
		accountType != nil && *accountType == "reader" {
		roles = append(roles, "reader")
	}
	if len(roles) == 0 {
		if storedRole == "author" ||
			(accountType != nil && *accountType == "creator") {
			return []string{"creator"}
		}
		return []string{"reader"}
	}
	return roles
}

// derivedRoles is the display role list (see composeRoles).
func (s *server) derivedRoles(ctx context.Context, u user) ([]string, error) {
	// Staff derive member roles from activity too (book ownership,
	// capabilities) — see composeRoles.
	var hasBook bool
	if err := s.pool.QueryRow(ctx,
		`SELECT EXISTS (SELECT 1 FROM novels WHERE author_id = $1)`,
		u.ID).Scan(&hasBook); err != nil {
		return nil, err
	}
	caps, err := s.derivedCapabilities(ctx, u.ID)
	if err != nil {
		return nil, err
	}
	names := make([]string, 0, len(caps))
	for _, c := range caps {
		names = append(names, c.Capability)
	}
	return composeRoles(u.Role, u.AccountType, hasBook, names), nil
}

// presentSelfUser fills a self payload (/me, login/refresh/Google
// auth responses, profile mutation) the same way everywhere:
// activity-derived roles with the primary role mirrored into
// user.role, plus the profile fields (bio, avatar, banner, phone,
// social links, stats) that enrichProfileUser loads. Auth handlers
// used to return the lean row they authenticated with, so bio and
// avatar_url read empty right after login and only filled in once
// /me loaded — and role read the stored "author" for every creator.
// Call it on the response copy only, after tokens are issued: the
// stored role still drives JWT claims, refresh TTLs, and staff
// checks internally.
func (s *server) presentSelfUser(ctx context.Context, u *user) error {
	if roles, err := s.derivedRoles(ctx, *u); err == nil && len(roles) > 0 {
		u.Roles = roles
		u.Role = roles[0]
	}
	err := s.enrichProfileUser(ctx, u)
	*u = decorateUser(*u)
	return err
}

// requireDerivedRole closes a role-scoped own-data endpoint to
// accounts that do not hold that role yet (audit 2026-12-24: a
// plain reader got 200-empty from every role studio API, so the
// API pretended the role existed). Derived roles only — the
// stored "author" every creator carries proves nothing.
// Activation paths stay OUTSIDE this guard on purpose: first
// novel, profile saves, first bid/application, first portfolio
// item, become-author. Server stays the authority; the client
// gate is only UX.
func (s *server) requireDerivedRole(roles ...string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			u, ok := userFromContext(r.Context())
			if !ok {
				writeError(w, http.StatusUnauthorized, "unauthorized")
				return
			}
			derived, err := s.derivedRoles(r.Context(), u)
			if err != nil {
				s.serverError(w, err)
				return
			}
			for _, want := range roles {
				for _, have := range derived {
					if have == want {
						next.ServeHTTP(w, r)
						return
					}
				}
			}
			writeError(w, http.StatusForbidden, "role_not_active")
		})
	}
}
