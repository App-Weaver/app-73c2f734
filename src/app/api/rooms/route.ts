import { randomInt } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession, getSessionUserIds } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import { BLACK, DEFAULT_PLAYER_ELO, clampElo, createInitialBoard } from "@/lib/othello/engine";
import { encodeBoard } from "@/lib/othello/room";
import { ensureOthelloSchema, sanitizeDisplayName, sanitizeGuestId } from "@/lib/schema";

const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function generateRoomCode(): string {
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += ROOM_ALPHABET[randomInt(0, ROOM_ALPHABET.length)];
  }
  return code;
}

export async function POST(req: NextRequest) {
  const sql = getSql();
  if (!sql) {
    return NextResponse.json(
      { error: "Online multiplayer requires DATABASE_URL to be configured." },
      { status: 503 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    guestId?: unknown;
    displayName?: unknown;
    elo?: unknown;
  } | null;

  const session = await getServerSession();
  await ensureOthelloSchema(sql);

  let playerKey: string;
  let playerName: string;
  let playerElo =
    body?.elo !== undefined && Number.isFinite(Number(body.elo))
      ? clampElo(Number(body.elo))
      : DEFAULT_PLAYER_ELO;

  if (session) {
    playerKey = `user:${session.user.id}`;
    const userIds = getSessionUserIds(session);
    const rows = await sql`
      SELECT display_name, elo
      FROM othello_profiles
      WHERE user_id = ANY(${userIds})
      ORDER BY updated_at DESC
      LIMIT 1
    `;
    const saved =
      rows[0] && typeof rows[0].display_name === "string"
        ? sanitizeDisplayName(rows[0].display_name)
        : null;
    if (rows[0] && (typeof rows[0].elo === "number" || typeof rows[0].elo === "string")) {
      playerElo = clampElo(Number(rows[0].elo));
    }
    playerName =
      saved ??
      sanitizeDisplayName(body?.displayName) ??
      sanitizeDisplayName(session.user.name) ??
      sanitizeDisplayName(session.user.email?.split("@")[0]) ??
      "Player 1";
  } else {
    const guestId = sanitizeGuestId(body?.guestId);
    if (!guestId) {
      return NextResponse.json({ error: "Missing player identifier." }, { status: 400 });
    }
    playerKey = `guest:${guestId}`;
    playerName = sanitizeDisplayName(body?.displayName) ?? "Player 1";
  }

  const initialBoard = createInitialBoard();
  const encoded = encodeBoard(initialBoard);

  // Retry up to 5 times in the unlikely event of a room code collision
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateRoomCode();
    try {
      const inserted = await sql`
        INSERT INTO othello_rooms (
          code, board, turn, black_player_key, black_name, black_elo, status, move_count
        )
        VALUES (
          ${code}, ${encoded}, ${BLACK}, ${playerKey}, ${playerName}, ${playerElo}, 'waiting', 0
        )
        ON CONFLICT (code) DO NOTHING
        RETURNING code, board, turn, black_name, black_elo, white_name, white_elo, status, last_move_index, last_flips, move_count, last_pass_notice, rematch_black, rematch_white
      `;

      if (inserted[0]) {
        return NextResponse.json(
          {
            room: {
              code: String(inserted[0].code),
              board: initialBoard,
              turn: BLACK,
              blackName: String(inserted[0].black_name),
              blackElo: clampElo(Number(inserted[0].black_elo ?? DEFAULT_PLAYER_ELO)),
              whiteName: null,
              whiteElo: null,
              status: "waiting" as const,
              lastMoveIndex: null,
              lastFlips: [] as number[],
              moveCount: 0,
              lastPassNotice: null,
              rematchBlack: false,
              rematchWhite: false,
              myColor: BLACK,
            },
          },
          { headers: { "Cache-Control": "no-store" } },
        );
      }
    } catch {
      return NextResponse.json(
        { error: "Could not create room. Please try again." },
        { status: 500 },
      );
    }
  }

  return NextResponse.json(
    { error: "Could not allocate a unique room code. Please try again." },
    { status: 500 },
  );
}
