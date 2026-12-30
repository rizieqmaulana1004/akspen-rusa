package app

// Implementasi Postgres akspenAIStore (tabel akspen_ai_messages,
// migrasi 000102). Kuota harian dihitung per hari Asia/Jakarta
// dari baris role='user'.

import (
	"context"
	"encoding/json"

	"github.com/jackc/pgx/v5/pgxpool"
)

type pgAkspenAIStore struct {
	pool *pgxpool.Pool
}

// akspenAIUsedTodaySQL menghitung pesan user pada hari berjalan
// Asia/Jakarta. $1 = user_id.
const akspenAIUsedTodaySQL = `
	SELECT count(*) FROM akspen_ai_messages
	 WHERE user_id = $1 AND role = 'user'
	   AND (created_at AT TIME ZONE 'Asia/Jakarta')::date
	     = (now() AT TIME ZONE 'Asia/Jakarta')::date`

func (st pgAkspenAIStore) reserveUserMessage(ctx context.Context,
	userID, content string, limit int) (string, int, error) {
	tx, err := st.pool.Begin(ctx)
	if err != nil {
		return "", 0, err
	}
	defer tx.Rollback(ctx)
	// Serialkan reserve per user: hitung + insert atomik, dua
	// request bersamaan tidak bisa sama-sama lolos di batas.
	if _, err := tx.Exec(ctx,
		`SELECT pg_advisory_xact_lock(hashtext($1))`,
		"akspen-ai:"+userID); err != nil {
		return "", 0, err
	}
	var used int
	if err := tx.QueryRow(ctx, akspenAIUsedTodaySQL, userID).
		Scan(&used); err != nil {
		return "", 0, err
	}
	if limit > 0 && used >= limit {
		return "", used, errAkspenAIDailyLimit
	}
	var id string
	if err := tx.QueryRow(ctx, `
		INSERT INTO akspen_ai_messages (user_id, role, content)
		VALUES ($1, 'user', $2)
		RETURNING id::text`, userID, content).Scan(&id); err != nil {
		return "", 0, err
	}
	if err := tx.Commit(ctx); err != nil {
		return "", 0, err
	}
	return id, used + 1, nil
}

func (st pgAkspenAIStore) deleteMessage(ctx context.Context,
	id string) error {
	_, err := st.pool.Exec(ctx,
		`DELETE FROM akspen_ai_messages WHERE id = $1`, id)
	return err
}

func (st pgAkspenAIStore) insertAssistantMessage(ctx context.Context,
	userID, content string,
	related []akspenAIRelatedMaterial) (akspenAIMessage, error) {
	if related == nil {
		related = []akspenAIRelatedMaterial{}
	}
	raw, err := json.Marshal(related)
	if err != nil {
		return akspenAIMessage{}, err
	}
	msg := akspenAIMessage{Role: "assistant", Content: content,
		RelatedMaterials: related}
	err = st.pool.QueryRow(ctx, `
		INSERT INTO akspen_ai_messages
		  (user_id, role, content, related_materials)
		VALUES ($1, 'assistant', $2, $3::jsonb)
		RETURNING id::text, created_at`,
		userID, content, string(raw)).Scan(&msg.ID, &msg.CreatedAt)
	return msg, err
}

func (st pgAkspenAIStore) recentMessages(ctx context.Context,
	userID string, limit int) ([]akspenAIMessage, error) {
	rows, err := st.pool.Query(ctx, `
		SELECT id::text, role, content, related_materials, created_at
		  FROM akspen_ai_messages
		 WHERE user_id = $1 AND content NOT LIKE '[tools-ai]%'
		   AND content NOT LIKE '[novel-ai]%'
		   AND content NOT LIKE '[studio-ai]%'
		 ORDER BY created_at DESC, id DESC
		 LIMIT $2`, userID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var desc []akspenAIMessage
	for rows.Next() {
		var msg akspenAIMessage
		var raw []byte
		if err := rows.Scan(&msg.ID, &msg.Role, &msg.Content,
			&raw, &msg.CreatedAt); err != nil {
			return nil, err
		}
		if len(raw) > 0 {
			_ = json.Unmarshal(raw, &msg.RelatedMaterials)
		}
		if msg.RelatedMaterials == nil {
			msg.RelatedMaterials = []akspenAIRelatedMaterial{}
		}
		desc = append(desc, msg)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	// Balik jadi kronologis untuk klien dan konteks Gemini.
	out := make([]akspenAIMessage, 0, len(desc))
	for i := len(desc) - 1; i >= 0; i-- {
		out = append(out, desc[i])
	}
	return out, nil
}

func (st pgAkspenAIStore) usedToday(ctx context.Context,
	userID string) (int, error) {
	var used int
	err := st.pool.QueryRow(ctx, akspenAIUsedTodaySQL, userID).Scan(&used)
	return used, err
}

func (st pgAkspenAIStore) publishedMaterials(ctx context.Context) (
	[]akspenAIMaterialRef, error) {
	rows, err := st.pool.Query(ctx, `
		SELECT title, slug, summary, theme, keywords, sort_order
		  FROM akspen_materials
		 WHERE status = 'published'
		   AND (scheduled_at IS NULL OR scheduled_at <= now())
		 ORDER BY sort_order, created_at, id
		 LIMIT 200`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []akspenAIMaterialRef
	for rows.Next() {
		var m akspenAIMaterialRef
		if err := rows.Scan(&m.Title, &m.Slug, &m.Summary,
			&m.Theme, &m.Keywords, &m.SortOrder); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}
