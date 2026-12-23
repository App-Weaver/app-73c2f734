import { NextRequest, NextResponse } from "next/server";
import { getServerSession, getSessionUserIds } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import { getLocalDateKey, isValidClientDateKey } from "@/lib/othello/date";
import { ensureOthelloSchema, sanitizeDisplayName, sanitizeGuestId } from "@/lib/schema";

const ALLOWED_DIFFICULTIES = new Set([
  "casual",
  "tactician",
  "master",
  "grandmaster",
  "custom",
]);

export async function GET(req: NextRequest) {
  const modeParam = req.nextUrl.searchParams.get("mode") === "classic" ? "classic" : "daily";
  const rawDate = req.nextUrl.searchParams.get("date");
  const dateKey =
    modeParam === "daily"
      ? isValidClientDateKey(rawDate)
        ? rawDate.trim()
        : getLocalDateKey()
      : "all";

  const guestId = sanitizeGuestId(req.nextUrl.searchParams.get("guestId"));
  const session = await getServerSession();
  const userIds = session ? getSessionUserIds(session) : [];

  const sql = getSql();
  if (!sql) {
    return NextResponse.json({
      configured: false,
      mode: modeParam,
      dateKey,
      entries: [],
    });
  }

  try {
    await ensureOthelloSchema(sql);
    const rows = await sql`
      SELECT
        id,
        display_name,
        score,
        player_discs,
        ai_discs,
        difficulty,
        corners,
        max_flip,
        won,
        user_id,
        guest_id,
        updated_at
      FROM othello_scores
      WHERE mode = ${modeParam}
        AND date_key = ${dateKey}
      ORDER BY score DESC, player_discs DESC, updated_at ASC
      LIMIT 30
    `;

    const entries = rows.map((row, idx) => {
      const rowUserId = typeof row.user_id === "string" ? row.user_id : null;
      const rowGuestId = typeof row.guest_id === "string" ? row.guest_id : null;
      const isCurrentUser =
        (rowUserId !== null && userIds.includes(rowUserId)) ||
        (rowGuestId !== null && guestId !== null && rowGuestId === guestId);

      return {
        rank: idx + 1,
        id: Number(row.id),
        displayName: String(row.display_name),
        score: Number(row.score),
        playerDiscs: Number(row.player_discs),
        aiDiscs: Number(row.ai_discs),
        difficulty: String(row.difficulty),
        corners: Number(row.corners),
        maxFlip: Number(row.max_flip),
        won: Boolean(row.won),
        isGuest: rowUserId === null,
        isCurrentUser,
      };
    });

    return NextResponse.json({
      configured: true,
      mode: modeParam,
      dateKey,
      entries,
    });
  } catch {
    return NextResponse.json(
      { configured: true, error: "Could not load leaderboard.", entries: [] },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const sql = getSql();
  if (!sql) {
    return NextResponse.json(
      { error: "Leaderboard database is not configured yet." },
      { status: 503 },
    );
  }

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body) {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  const mode = body.mode === "daily" ? "daily" : "classic";
  const rawDate = body.dateKey;
  if (mode === "daily" && !isValidClientDateKey(rawDate)) {
    return NextResponse.json({ error: "Invalid local date key." }, { status: 400 });
  }
  const dateKey = mode === "daily" ? (rawDate as string).trim() : "all";

  const difficulty =
    typeof body.difficulty === "string" && ALLOWED_DIFFICULTIES.has(body.difficulty)
      ? body.difficulty
      : "tactician";

  const playerDiscs = Math.max(0, Math.min(64, Math.floor(Number(body.playerDiscs) || 0)));
  const aiDiscs = Math.max(0, Math.min(64, Math.floor(Number(body.aiDiscs) || 0)));
  const corners = Math.max(0, Math.min(4, Math.floor(Number(body.corners) || 0)));
  const maxFlip = Math.max(0, Math.min(20, Math.floor(Number(body.maxFlip) || 0)));
  const moves = Math.max(1, Math.min(64, Math.floor(Number(body.moves) || 1)));
  const durationSec = Math.max(1, Math.min(7200, Math.floor(Number(body.durationSec) || 1)));
  const score = Math.max(10, Math.min(5000, Math.floor(Number(body.score) || 10)));
  const won = playerDiscs > aiDiscs;

  const session = await getServerSession();

  try {
    await ensureOthelloSchema(sql);

    let playerKey: string;
    let userId: string | null = null;
    let guestId: string | null = null;
    let displayName: string | null = null;

    if (session) {
      userId = session.user.id;
      playerKey = `user:${userId}`;
      const userIds = getSessionUserIds(session);

      const profileRows = await sql`
        SELECT display_name
        FROM othello_profiles
        WHERE user_id = ANY(${userIds})
        ORDER BY updated_at DESC
        LIMIT 1
      `;
      const savedProfileName =
        profileRows[0] && typeof profileRows[0].display_name === "string"
          ? sanitizeDisplayName(profileRows[0].display_name)
          : null;

      displayName =
        savedProfileName ??
        sanitizeDisplayName(body.displayName) ??
        sanitizeDisplayName(session.user.name) ??
        sanitizeDisplayName(session.user.email?.split("@")[0]) ??
        "Player";
    } else {
      guestId = sanitizeGuestId(body.guestId);
      displayName = sanitizeDisplayName(body.displayName);
      if (!guestId) {
        return NextResponse.json({ error: "Missing guest identifier." }, { status: 400 });
      }
      if (!displayName) {
        return NextResponse.json(
          { error: "Enter a display name (1–24 characters) to join the leaderboard." },
          { status: 400 },
        );
      }
      playerKey = `guest:${guestId}`;
    }

    await sql`
      INSERT INTO othello_scores (
        mode, date_key, player_key, user_id, guest_id, display_name,
        score, player_discs, ai_discs, difficulty, corners, max_flip,
        won, moves, duration_sec, created_at, updated_at
      )
      VALUES (
        ${mode}, ${dateKey}, ${playerKey}, ${userId}, ${guestId}, ${displayName},
        ${score}, ${playerDiscs}, ${aiDiscs}, ${difficulty}, ${corners}, ${maxFlip},
        ${won}, ${moves}, ${durationSec}, NOW(), NOW()
      )
      ON CONFLICT (mode, date_key, player_key)
      DO UPDATE SET
        display_name = EXCLUDED.display_name,
        score = GREATEST(othello_scores.score, EXCLUDED.score),
        player_discs = CASE
          WHEN EXCLUDED.score >= othello_scores.score THEN EXCLUDED.player_discs
          ELSE othello_scores.player_discs
        END,
        ai_discs = CASE
          WHEN EXCLUDED.score >= othello_scores.score THEN EXCLUDED.ai_discs
          ELSE othello_scores.ai_discs
        END,
        difficulty = CASE
          WHEN EXCLUDED.score >= othello_scores.score THEN EXCLUDED.difficulty
          ELSE othello_scores.difficulty
        END,
        corners = GREATEST(othello_scores.corners, EXCLUDED.corners),
        max_flip = GREATEST(othello_scores.max_flip, EXCLUDED.max_flip),
        won = othello_scores.won OR EXCLUDED.won,
        moves = CASE
          WHEN EXCLUDED.score >= othello_scores.score THEN EXCLUDED.moves
          ELSE othello_scores.moves
        END,
        duration_sec = CASE
          WHEN EXCLUDED.score >= othello_scores.score THEN EXCLUDED.duration_sec
          ELSE othello_scores.duration_sec
        END,
        updated_at = NOW()
    `;

    // Record daily progress for signed-in users so Hub Summary syncs across devices
    if (userId && mode === "daily") {
      const medal = won ? (corners >= 3 ? "gold" : "silver") : "bronze";
      await sql`
        INSERT INTO othello_progress (
          user_id, date_key, status, score, player_discs, ai_discs,
          moves, solve_seconds, medal, updated_at
        )
        VALUES (
          ${userId}, ${dateKey}, 'solved', ${score}, ${playerDiscs}, ${aiDiscs},
          ${moves}, ${durationSec}, ${medal}, NOW()
        )
        ON CONFLICT (user_id, date_key)
        DO UPDATE SET
          status = 'solved',
          score = GREATEST(othello_progress.score, EXCLUDED.score),
          player_discs = GREATEST(othello_progress.player_discs, EXCLUDED.player_discs),
          ai_discs = EXCLUDED.ai_discs,
          moves = EXCLUDED.moves,
          solve_seconds = LEAST(othello_progress.solve_seconds, EXCLUDED.solve_seconds),
          medal = EXCLUDED.medal,
          updated_at = NOW()
      `;
    }

    return NextResponse.json({ ok: true, displayName });
  } catch {
    return NextResponse.json(
      { error: "Could not submit score. Please try again." },
      { status: 500 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  const sql = getSql();
  if (!sql) {
    return NextResponse.json({ ok: true });
  }

  const body = (await req.json().catch(() => null)) as {
    guestId?: unknown;
    displayName?: unknown;
  } | null;
  const guestId = sanitizeGuestId(body?.guestId);
  const displayName = sanitizeDisplayName(body?.displayName);

  if (!guestId || !displayName) {
    return NextResponse.json(
      { error: "Display name must be 1–24 characters." },
      { status: 400 },
    );
  }

  try {
    await ensureOthelloSchema(sql);
    await sql`
      UPDATE othello_scores
      SET display_name = ${displayName}, updated_at = NOW()
      WHERE guest_id = ${guestId}
        AND user_id IS NULL
    `;
    return NextResponse.json({ ok: true, displayName });
  } catch {
    return NextResponse.json({ error: "Could not update guest name." }, { status: 500 });
  }
}
