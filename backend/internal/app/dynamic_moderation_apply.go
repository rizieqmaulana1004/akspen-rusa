package app

// applyModeration executes one takedown/restore/delete inside tx.
// Returns (changed, ownerRole, err); pgx.ErrNoRows = not found.

import (
	"context"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"
)

func applyModeration(ctx context.Context, tx pgx.Tx, typ, id, action, reason, actorID string) (bool, string, error) {
	switch typ {
	case "novel":
		return moderateNovel(ctx, tx, id, action)
	case "chapter":
		return moderateChapter(ctx, tx, id, action)
	case "comment":
		return moderateComment(ctx, tx, id, action)
	case "audiobook":
		return moderateAudiobook(ctx, tx, id, action, reason, actorID)
	case "cover":
		return moderateCover(ctx, tx, id, action, reason, actorID)
	case "listing":
		return moderateListing(ctx, tx, id, action, reason, actorID)
	case "profile":
		return moderateProfile(ctx, tx, id, action, reason, actorID)
	}
	return false, "", pgx.ErrNoRows
}

func moderateNovel(ctx context.Context, tx pgx.Tx, id, action string) (bool, string, error) {
	var novelID, ownerRole string
	var isPublic bool
	var takedownAt, deletedAt *string
	err := tx.QueryRow(ctx,
		`SELECT n.id::text, u.role, n.is_public,
		        n.takedown_at::text, n.deleted_at::text
		   FROM novels n JOIN users u ON u.id = n.author_id
		  WHERE n.slug = $1 OR n.id::text = $1
		  FOR UPDATE OF n`, id).
		Scan(&novelID, &ownerRole, &isPublic, &takedownAt, &deletedAt)
	if err != nil {
		return false, "", err
	}
	switch action {
	case "takedown":
		if takedownAt != nil || deletedAt != nil {
			return false, ownerRole, nil
		}
		_, err = tx.Exec(ctx,
			`UPDATE novels SET is_public = false, takedown_at = now(),
			   takedown_was_public = $2, updated_at = now()
			  WHERE id = $1`, novelID, isPublic)
		return err == nil, ownerRole, err
	case "restore":
		if deletedAt != nil {
			// Restore from delete: back to private + taken-down
			// state cleared only by a second restore; simplest
			// honest path: undelete into private.
			_, err = tx.Exec(ctx,
				`UPDATE novels SET deleted_at = NULL, is_public = false,
				   updated_at = now() WHERE id = $1`, novelID)
			return err == nil, ownerRole, err
		}
		if takedownAt == nil {
			return false, ownerRole, nil
		}
		_, err = tx.Exec(ctx,
			`UPDATE novels SET is_public = COALESCE(takedown_was_public, false),
			   takedown_at = NULL, takedown_was_public = NULL,
			   updated_at = now() WHERE id = $1`, novelID)
		return err == nil, ownerRole, err
	case "delete":
		if deletedAt != nil {
			return false, ownerRole, nil
		}
		_, err = tx.Exec(ctx,
			`UPDATE novels SET deleted_at = now(), is_public = false,
			   updated_at = now() WHERE id = $1`, novelID)
		return err == nil, ownerRole, err
	}
	return false, ownerRole, pgx.ErrNoRows
}

func moderateChapter(ctx context.Context, tx pgx.Tx, id, action string) (bool, string, error) {
	if !uuidRe.MatchString(id) {
		return false, "", pgx.ErrNoRows
	}
	var ownerRole string
	var isPublished bool
	var hiddenAt, deletedAt *string
	var wasPublished *bool
	err := tx.QueryRow(ctx,
		`SELECT u.role, c.is_published, c.moderation_hidden_at::text,
		        c.deleted_at::text, c.moderation_was_published
		   FROM chapters c JOIN novels n ON n.id = c.novel_id
		   JOIN users u ON u.id = n.author_id
		  WHERE c.id = $1 FOR UPDATE OF c`, id).
		Scan(&ownerRole, &isPublished, &hiddenAt, &deletedAt, &wasPublished)
	if err != nil {
		return false, "", err
	}
	switch action {
	case "takedown":
		if hiddenAt != nil || deletedAt != nil {
			return false, ownerRole, nil
		}
		_, err = tx.Exec(ctx,
			`UPDATE chapters SET moderation_hidden_at = now(),
			   moderation_was_published = $2, is_published = false,
			   updated_at = now() WHERE id = $1`, id, isPublished)
		return err == nil, ownerRole, err
	case "restore":
		if deletedAt != nil {
			_, err = tx.Exec(ctx,
				`UPDATE chapters SET deleted_at = NULL, updated_at = now()
				  WHERE id = $1`, id)
			return err == nil, ownerRole, err
		}
		if hiddenAt == nil {
			return false, ownerRole, nil
		}
		restorePublished := wasPublished != nil && *wasPublished
		_, err = tx.Exec(ctx,
			`UPDATE chapters SET moderation_hidden_at = NULL,
			   moderation_was_published = NULL,
			   is_published = $2, updated_at = now() WHERE id = $1`,
			id, restorePublished)
		return err == nil, ownerRole, err
	case "delete":
		if deletedAt != nil {
			return false, ownerRole, nil
		}
		_, err = tx.Exec(ctx,
			`UPDATE chapters SET deleted_at = now(), is_published = false,
			   updated_at = now() WHERE id = $1`, id)
		return err == nil, ownerRole, err
	}
	return false, ownerRole, pgx.ErrNoRows
}

func moderateComment(ctx context.Context, tx pgx.Tx, id, action string) (bool, string, error) {
	if !uuidRe.MatchString(id) {
		return false, "", pgx.ErrNoRows
	}
	var ownerRole string
	var hiddenAt *string
	err := tx.QueryRow(ctx,
		`SELECT u.role, c.hidden_at::text FROM comments c
		   JOIN users u ON u.id = c.user_id
		  WHERE c.id = $1 FOR UPDATE OF c`, id).Scan(&ownerRole, &hiddenAt)
	if err != nil {
		return false, "", err
	}
	switch action {
	case "takedown":
		if hiddenAt != nil {
			return false, ownerRole, nil
		}
		_, err = tx.Exec(ctx,
			`UPDATE comments SET hidden_at = now() WHERE id = $1`, id)
		return err == nil, ownerRole, err
	case "restore":
		if hiddenAt == nil {
			return false, ownerRole, nil
		}
		_, err = tx.Exec(ctx,
			`UPDATE comments SET hidden_at = NULL WHERE id = $1`, id)
		return err == nil, ownerRole, err
	case "delete":
		_, err = tx.Exec(ctx, `DELETE FROM comments WHERE id = $1`, id)
		return err == nil, ownerRole, err
	}
	return false, ownerRole, pgx.ErrNoRows
}

func moderateAudiobook(ctx context.Context, tx pgx.Tx, id, action, reason, actorID string) (bool, string, error) {
	if !uuidRe.MatchString(id) {
		return false, "", pgx.ErrNoRows
	}
	var ownerRole, status string
	err := tx.QueryRow(ctx,
		`SELECT u.role, p.status FROM audiobook_projects p
		   JOIN users u ON u.id = p.writer_id
		  WHERE p.id = $1 FOR UPDATE OF p`, id).Scan(&ownerRole, &status)
	if err != nil {
		return false, "", err
	}
	switch action {
	case "takedown", "delete":
		st := "taken_down"
		if action == "delete" {
			st = "deleted"
		}
		err = upsertContentModeration(ctx, tx, "audiobook", id, st,
			reason, actorID, map[string]any{"project_status": status})
		return err == nil, ownerRole, err
	case "restore":
		_, changed, err := clearContentModeration(ctx, tx, "audiobook", id)
		return changed, ownerRole, err
	}
	return false, ownerRole, pgx.ErrNoRows
}

func moderateCover(ctx context.Context, tx pgx.Tx, id, action, reason, actorID string) (bool, string, error) {
	var novelID, ownerRole string
	var coverURL *string
	err := tx.QueryRow(ctx,
		`SELECT n.id::text, u.role, n.cover_url
		   FROM novels n JOIN users u ON u.id = n.author_id
		  WHERE n.slug = $1 OR n.id::text = $1
		  FOR UPDATE OF n`, id).Scan(&novelID, &ownerRole, &coverURL)
	if err != nil {
		return false, "", err
	}
	switch action {
	case "takedown", "delete":
		snap := map[string]any{}
		if coverURL != nil {
			snap["cover_url"] = *coverURL
		}
		st := "taken_down"
		if action == "delete" {
			st = "deleted"
		}
		if err := upsertContentModeration(ctx, tx, "cover", novelID, st,
			reason, actorID, snap); err != nil {
			return false, ownerRole, err
		}
		_, err = tx.Exec(ctx,
			`UPDATE novels SET cover_url = NULL, updated_at = now()
			  WHERE id = $1`, novelID)
		return err == nil, ownerRole, err
	case "restore":
		snap, changed, err := clearContentModeration(ctx, tx, "cover", novelID)
		if err != nil || !changed {
			return changed, ownerRole, err
		}
		if url, ok := snap["cover_url"].(string); ok && url != "" {
			_, err = tx.Exec(ctx,
				`UPDATE novels SET cover_url = $2, updated_at = now()
				  WHERE id = $1`, novelID, url)
			return err == nil, ownerRole, err
		}
		return true, ownerRole, nil
	}
	return false, ownerRole, pgx.ErrNoRows
}

// listingTable maps the listing id prefix to its table + owner col.
func listingTable(prefix string) (table string, ok bool) {
	switch prefix {
	case "marketplace":
		return "marketplace_jobs", true
	case "cover":
		return "cover_jobs", true
	case "audiobook":
		return "audiobook_jobs", true
	}
	return "", false
}

func moderateListing(ctx context.Context, tx pgx.Tx, id, action, reason, actorID string) (bool, string, error) {
	prefix, rawID, found := strings.Cut(id, ":")
	table, ok := listingTable(prefix)
	if !found || !ok || !uuidRe.MatchString(rawID) {
		return false, "", pgx.ErrNoRows
	}
	var ownerRole, status string
	err := tx.QueryRow(ctx,
		`SELECT u.role, j.status FROM `+table+` j
		   JOIN users u ON u.id = j.writer_id
		  WHERE j.id = $1 FOR UPDATE OF j`, rawID).Scan(&ownerRole, &status)
	if err != nil {
		return false, "", err
	}
	switch action {
	case "takedown", "delete":
		st := "taken_down"
		if action == "delete" {
			st = "deleted"
		}
		if err := upsertContentModeration(ctx, tx, "listing", id, st,
			reason, actorID, map[string]any{"status": status}); err != nil {
			return false, ownerRole, err
		}
		if status == "open" {
			_, err = tx.Exec(ctx,
				`UPDATE `+table+` SET status = 'cancelled', updated_at = now()
				  WHERE id = $1`, rawID)
			return err == nil, ownerRole, err
		}
		return true, ownerRole, nil
	case "restore":
		snap, changed, err := clearContentModeration(ctx, tx, "listing", id)
		if err != nil || !changed {
			return changed, ownerRole, err
		}
		if prev, ok := snap["status"].(string); ok && prev == "open" && status == "cancelled" {
			_, err = tx.Exec(ctx,
				`UPDATE `+table+` SET status = 'open', updated_at = now()
				  WHERE id = $1`, rawID)
			return err == nil, ownerRole, err
		}
		return true, ownerRole, nil
	}
	return false, ownerRole, pgx.ErrNoRows
}

func moderateProfile(ctx context.Context, tx pgx.Tx, id, action, reason, actorID string) (bool, string, error) {
	parts := strings.Split(id, ":")
	if len(parts) < 2 || !uuidRe.MatchString(parts[1]) {
		return false, "", pgx.ErrNoRows
	}
	kind, userID := parts[0], parts[1]
	var exists bool
	var err error
	switch kind {
	case "worker":
		if len(parts) != 3 {
			return false, "", pgx.ErrNoRows
		}
		err = tx.QueryRow(ctx,
			`SELECT EXISTS (SELECT 1 FROM worker_profiles
			                 WHERE user_id = $1 AND capability = $2)`,
			userID, parts[2]).Scan(&exists)
	case "voice":
		err = tx.QueryRow(ctx,
			`SELECT EXISTS (SELECT 1 FROM voice_profiles WHERE user_id = $1)`,
			userID).Scan(&exists)
	case "illustrator":
		err = tx.QueryRow(ctx,
			`SELECT EXISTS (SELECT 1 FROM illustrator_profiles WHERE user_id = $1)`,
			userID).Scan(&exists)
	default:
		return false, "", pgx.ErrNoRows
	}
	if err != nil {
		return false, "", err
	}
	if !exists {
		return false, "", pgx.ErrNoRows
	}
	var ownerRole string
	if err := tx.QueryRow(ctx,
		`SELECT role FROM users WHERE id = $1`, userID).Scan(&ownerRole); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return false, "", pgx.ErrNoRows
		}
		return false, "", err
	}
	switch action {
	case "takedown", "delete":
		st := "taken_down"
		if action == "delete" {
			st = "deleted"
			// Delete removes the public profile row itself.
			switch kind {
			case "worker":
				_, err = tx.Exec(ctx,
					`DELETE FROM worker_profiles
					  WHERE user_id = $1 AND capability = $2`, userID, parts[2])
			case "voice":
				_, err = tx.Exec(ctx,
					`DELETE FROM voice_profiles WHERE user_id = $1`, userID)
			case "illustrator":
				_, err = tx.Exec(ctx,
					`DELETE FROM illustrator_profiles WHERE user_id = $1`, userID)
			}
			if err != nil {
				return false, ownerRole, err
			}
		}
		err = upsertContentModeration(ctx, tx, "profile", id, st,
			reason, actorID, map[string]any{})
		return err == nil, ownerRole, err
	case "restore":
		_, changed, err := clearContentModeration(ctx, tx, "profile", id)
		return changed, ownerRole, err
	}
	return false, ownerRole, pgx.ErrNoRows
}
