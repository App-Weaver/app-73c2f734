import type { NeonQueryFunction } from "@neondatabase/serverless";

let schemaPromise: Promise<void> | null = null;

export function sanitizeDisplayName(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  // Strip control characters and collapse whitespace
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length < 1 || cleaned.length > 24) return null;
  return cleaned;
}

export function sanitizeGuestId(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim();
  if (!/^[A-Za-z0-9._:-]{6,80}$/.test(cleaned)) return null;
  return cleaned;
}

export async function ensureOthelloSchema(
  sql: NeonQueryFunction<false, false>,
): Promise<void> {
  if (schemaPromise) {
    return schemaPromise;
  }

  schemaPromise = (async () => {
    await sql`
      CREATE TABLE IF NOT EXISTS othello_profiles (
        user_id TEXT PRIMARY KEY,
        display_name TEXT NOT NULL,
        elo INTEGER NOT NULL DEFAULT 1200,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    await sql`
      ALTER TABLE othello_profiles
      ADD COLUMN IF NOT EXISTS elo INTEGER NOT NULL DEFAULT 1200
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS othello_scores (
        id BIGSERIAL PRIMARY KEY,
        mode TEXT NOT NULL,
        date_key TEXT NOT NULL,
        player_key TEXT NOT NULL,
        user_id TEXT,
        guest_id TEXT,
        display_name TEXT NOT NULL,
        score INTEGER NOT NULL,
        player_discs INTEGER NOT NULL,
        ai_discs INTEGER NOT NULL,
        difficulty TEXT NOT NULL,
        corners INTEGER NOT NULL DEFAULT 0,
        max_flip INTEGER NOT NULL DEFAULT 0,
        won BOOLEAN NOT NULL DEFAULT FALSE,
        moves INTEGER NOT NULL DEFAULT 0,
        duration_sec INTEGER NOT NULL DEFAULT 0,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (mode, date_key, player_key)
      )
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_othello_scores_lookup
      ON othello_scores (mode, date_key, score DESC, updated_at ASC)
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_othello_scores_user
      ON othello_scores (user_id)
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_othello_scores_guest
      ON othello_scores (guest_id)
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS othello_progress (
        user_id TEXT NOT NULL,
        date_key TEXT NOT NULL,
        status TEXT NOT NULL,
        score INTEGER NOT NULL DEFAULT 0,
        player_discs INTEGER NOT NULL DEFAULT 0,
        ai_discs INTEGER NOT NULL DEFAULT 0,
        moves INTEGER NOT NULL DEFAULT 0,
        solve_seconds INTEGER NOT NULL DEFAULT 0,
        medal TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (user_id, date_key)
      )
    `;

    await sql`
      CREATE TABLE IF NOT EXISTS othello_rooms (
        code TEXT PRIMARY KEY,
        board TEXT NOT NULL,
        turn SMALLINT NOT NULL DEFAULT 1,
        black_player_key TEXT NOT NULL,
        black_name TEXT NOT NULL,
        black_elo INTEGER NOT NULL DEFAULT 1200,
        white_player_key TEXT,
        white_name TEXT,
        white_elo INTEGER,
        status TEXT NOT NULL DEFAULT 'waiting',
        last_move_index SMALLINT,
        last_flips TEXT NOT NULL DEFAULT '',
        move_count INTEGER NOT NULL DEFAULT 0,
        last_pass_notice TEXT,
        rematch_black BOOLEAN NOT NULL DEFAULT FALSE,
        rematch_white BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `;

    await sql`
      ALTER TABLE othello_rooms
      ADD COLUMN IF NOT EXISTS black_elo INTEGER NOT NULL DEFAULT 1200
    `;

    await sql`
      ALTER TABLE othello_rooms
      ADD COLUMN IF NOT EXISTS white_elo INTEGER
    `;

    await sql`
      CREATE INDEX IF NOT EXISTS idx_othello_rooms_updated
      ON othello_rooms (updated_at DESC)
    `;
  })().catch((err) => {
    schemaPromise = null;
    throw err;
  });

  return schemaPromise;
}
