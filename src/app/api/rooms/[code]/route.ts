import { randomInt } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getServerSession, getSessionUserIds } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import {
  BLACK,
  DEFAULT_PLAYER_ELO,
  WHITE,
  applyMove,
  clampElo,
  createInitialBoard,
  getLegalMoves,
  type Disc,
} from "@/lib/othello/engine";
import { ensureOthelloSchema, sanitizeDisplayName, sanitizeGuestId } from "@/lib/schema";
import { decodeBoard, encodeBoard } from "@/lib/othello/room";

function normalizeCode(raw: string): string | null {
  const cleaned = raw.trim().toUpperCase();
  if (!/^[A-Z0-9]{4,10}$/.test(cleaned)) return null;
  return cleaned;
}

function parseFlips(raw: unknown): number[] {
  if (typeof raw !== "string" || !raw.trim()) return [];
  return raw
    .split(",")
    .map((n) => Number(n))
    .filter((n) => Number.isInteger(n) && n >= 0 && n < 64);
}

interface RoomRow {
  code: string;
  board: string;
  turn: number;
  black_player_key: string;
  black_name: string;
  black_elo: number | null;
  white_player_key: string | null;
  white_name: string | null;
  white_elo: number | null;
  status: string;
  last_move_index: number | null;
  last_flips: string;
  move_count: number;
  last_pass_notice: string | null;
  rematch_black: boolean;
  rematch_white: boolean;
}

function formatRoom(row: RoomRow, callerKeys: string[]) {
  const isBlack = callerKeys.includes(row.black_player_key);
  const isWhite = row.white_player_key !== null && callerKeys.includes(row.white_player_key);
  const myColor: 1 | -1 | 0 = isBlack ? BLACK : isWhite ? WHITE : 0;

  return {
    code: String(row.code),
    board: decodeBoard(String(row.board)),
    turn: Number(row.turn) === WHITE ? WHITE : BLACK,
    blackName: String(row.black_name),
    blackElo: clampElo(Number(row.black_elo ?? DEFAULT_PLAYER_ELO)),
    whiteName: row.white_name ? String(row.white_name) : null,
    whiteElo:
      row.white_elo !== null && row.white_elo !== undefined
        ? clampElo(Number(row.white_elo))
        : null,
    status: row.status as "waiting" | "playing" | "finished",
    lastMoveIndex:
      row.last_move_index !== null && row.last_move_index !== undefined
        ? Number(row.last_move_index)
        : null,
    lastFlips: parseFlips(row.last_flips),
    moveCount: Number(row.move_count),
    lastPassNotice: row.last_pass_notice ? String(row.last_pass_notice) : null,
    rematchBlack: Boolean(row.rematch_black),
    rematchWhite: Boolean(row.rematch_white),
    myColor,
  };
}

async function resolveCallerIdentity(
  sql: NonNullable<ReturnType<typeof getSql>>,
  guestIdRaw: unknown,
  displayNameRaw: unknown,
  eloRaw?: unknown,
): Promise<{ primaryKey: string | null; allKeys: string[]; name: string; elo: number }> {
  const session = await getServerSession();
  const guestId = sanitizeGuestId(guestIdRaw);
  const allKeys: string[] = [];
  const clientElo =
    eloRaw !== undefined && Number.isFinite(Number(eloRaw))
      ? clampElo(Number(eloRaw))
      : DEFAULT_PLAYER_ELO;

  if (session) {
    const userIds = getSessionUserIds(session);
    for (const id of userIds) allKeys.push(`user:${id}`);
    if (guestId) allKeys.push(`guest:${guestId}`);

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
    const elo =
      rows[0] && (typeof rows[0].elo === "number" || typeof rows[0].elo === "string")
        ? clampElo(Number(rows[0].elo))
        : clientElo;
    const name =
      saved ??
      sanitizeDisplayName(displayNameRaw) ??
      sanitizeDisplayName(session.user.name) ??
      sanitizeDisplayName(session.user.email?.split("@")[0]) ??
      "Player";
    return { primaryKey: `user:${session.user.id}`, allKeys, name, elo };
  }

  if (guestId) {
    const key = `guest:${guestId}`;
    return {
      primaryKey: key,
      allKeys: [key],
      name: sanitizeDisplayName(displayNameRaw) ?? "Player 2",
      elo: clientElo,
    };
  }

  return { primaryKey: null, allKeys: [], name: "Player", elo: clientElo };
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ code: string }> },
) {
  const sql = getSql();
  if (!sql) {
    return NextResponse.json(
      { error: "Online multiplayer requires DATABASE_URL to be configured." },
      { status: 503 },
    );
  }

  const { code: rawCode } = await context.params;
  const code = normalizeCode(rawCode);
  if (!code) {
    return NextResponse.json({ error: "Invalid room code." }, { status: 400 });
  }

  try {
    await ensureOthelloSchema(sql);
    const guestId = req.nextUrl.searchParams.get("guestId");
    const caller = await resolveCallerIdentity(sql, guestId, null);

    const rows = (await sql`
      SELECT
        code, board, turn, black_player_key, black_name, black_elo,
        white_player_key, white_name, white_elo, status, last_move_index,
        last_flips, move_count, last_pass_notice, rematch_black, rematch_white
      FROM othello_rooms
      WHERE code = ${code}
      LIMIT 1
    `) as unknown as RoomRow[];

    if (!rows[0]) {
      return NextResponse.json({ error: "Room not found." }, { status: 404 });
    }

    return NextResponse.json(
      { room: formatRoom(rows[0], caller.allKeys) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch {
    return NextResponse.json({ error: "Could not fetch room." }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ code: string }> },
) {
  const sql = getSql();
  if (!sql) {
    return NextResponse.json(
      { error: "Online multiplayer requires DATABASE_URL to be configured." },
      { status: 503 },
    );
  }

  const { code: rawCode } = await context.params;
  const code = normalizeCode(rawCode);
  if (!code) {
    return NextResponse.json({ error: "Invalid room code." }, { status: 400 });
  }

  const body = (await req.json().catch(() => null)) as {
    action?: unknown;
    guestId?: unknown;
    displayName?: unknown;
    elo?: unknown;
    index?: unknown;
  } | null;

  const action = typeof body?.action === "string" ? body.action : "";

  try {
    await ensureOthelloSchema(sql);
    const caller = await resolveCallerIdentity(sql, body?.guestId, body?.displayName, body?.elo);
    if (!caller.primaryKey) {
      return NextResponse.json({ error: "Missing player identifier." }, { status: 400 });
    }

    const rows = (await sql`
      SELECT
        code, board, turn, black_player_key, black_name, black_elo,
        white_player_key, white_name, white_elo, status, last_move_index,
        last_flips, move_count, last_pass_notice, rematch_black, rematch_white
      FROM othello_rooms
      WHERE code = ${code}
      LIMIT 1
    `) as unknown as RoomRow[];

    const room = rows[0];
    if (!room) {
      return NextResponse.json({ error: "Room not found. Check the code and try again." }, { status: 404 });
    }

    if (action === "join") {
      // Idempotent reconnect if already in the room
      if (
        caller.allKeys.includes(room.black_player_key) ||
        (room.white_player_key && caller.allKeys.includes(room.white_player_key))
      ) {
        return NextResponse.json(
          { room: formatRoom(room, caller.allKeys) },
          { headers: { "Cache-Control": "no-store" } },
        );
      }

      if (room.white_player_key !== null) {
        return NextResponse.json(
          { error: "This room already has two players." },
          { status: 409 },
        );
      }

      // 50/50 coin flip to randomize who goes first (Black moves first in Othello)
      const hostGoesFirst = randomInt(0, 2) === 0;
      const hostElo = clampElo(Number(room.black_elo ?? DEFAULT_PLAYER_ELO));
      const finalBlackKey = hostGoesFirst ? room.black_player_key : caller.primaryKey;
      const finalBlackName = hostGoesFirst ? room.black_name : caller.name;
      const finalBlackElo = hostGoesFirst ? hostElo : caller.elo;
      const finalWhiteKey = hostGoesFirst ? caller.primaryKey : room.black_player_key;
      const finalWhiteName = hostGoesFirst ? caller.name : room.black_name;
      const finalWhiteElo = hostGoesFirst ? caller.elo : hostElo;
      const coinFlipNotice = `Coin flip: ${finalBlackName} goes first (Black)!`;

      const updated = (await sql`
        UPDATE othello_rooms
        SET
          black_player_key = ${finalBlackKey},
          black_name = ${finalBlackName},
          black_elo = ${finalBlackElo},
          white_player_key = ${finalWhiteKey},
          white_name = ${finalWhiteName},
          white_elo = ${finalWhiteElo},
          status = 'playing',
          last_pass_notice = ${coinFlipNotice},
          updated_at = NOW()
        WHERE code = ${code}
          AND white_player_key IS NULL
        RETURNING
          code, board, turn, black_player_key, black_name, black_elo,
          white_player_key, white_name, white_elo, status, last_move_index,
          last_flips, move_count, last_pass_notice, rematch_black, rematch_white
      `) as unknown as RoomRow[];

      if (!updated[0]) {
        return NextResponse.json(
          { error: "Room was just claimed by another player." },
          { status: 409 },
        );
      }

      return NextResponse.json(
        { room: formatRoom(updated[0], caller.allKeys) },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    if (action === "move") {
      const isBlack = caller.allKeys.includes(room.black_player_key);
      const isWhite =
        room.white_player_key !== null && caller.allKeys.includes(room.white_player_key);
      const myColor: Disc | 0 = isBlack ? BLACK : isWhite ? WHITE : 0;

      if (myColor === 0) {
        return NextResponse.json({ error: "You are not a player in this room." }, { status: 403 });
      }
      if (room.status !== "playing") {
        return NextResponse.json({ error: "Match is not active." }, { status: 409 });
      }
      const currentTurn: Disc = Number(room.turn) === WHITE ? WHITE : BLACK;
      if (currentTurn !== myColor) {
        return NextResponse.json({ error: "It is not your turn." }, { status: 409 });
      }

      const index = Number(body?.index);
      if (!Number.isInteger(index) || index < 0 || index >= 64) {
        return NextResponse.json({ error: "Invalid board square." }, { status: 400 });
      }

      const board = decodeBoard(String(room.board));
      const applied = applyMove(board, index, currentTurn);
      if (!applied) {
        return NextResponse.json({ error: "Illegal move." }, { status: 400 });
      }

      const opponent: Disc = currentTurn === BLACK ? WHITE : BLACK;
      const oppMoves = getLegalMoves(applied.board, opponent);
      const selfMoves = oppMoves.length === 0 ? getLegalMoves(applied.board, currentTurn) : [];

      let nextStatus: "playing" | "finished" = "playing";
      let nextTurn: Disc = opponent;
      let passNotice: string | null = null;

      if (oppMoves.length === 0) {
        if (selfMoves.length > 0) {
          nextTurn = currentTurn;
          const oppName = opponent === BLACK ? room.black_name : room.white_name || "White";
          const curName = currentTurn === BLACK ? room.black_name : room.white_name || "White";
          passNotice = `${oppName} had no moves — ${curName} goes again!`;
        } else {
          nextStatus = "finished";
        }
      }

      const updated = (await sql`
        UPDATE othello_rooms
        SET
          board = ${encodeBoard(applied.board)},
          turn = ${nextTurn},
          status = ${nextStatus},
          last_move_index = ${index},
          last_flips = ${applied.flips.join(",")},
          move_count = move_count + 1,
          last_pass_notice = ${passNotice},
          rematch_black = FALSE,
          rematch_white = FALSE,
          updated_at = NOW()
        WHERE code = ${code}
          AND move_count = ${Number(room.move_count)}
        RETURNING
          code, board, turn, black_player_key, black_name,
          white_player_key, white_name, status, last_move_index,
          last_flips, move_count, last_pass_notice, rematch_black, rematch_white
      `) as unknown as RoomRow[];

      if (!updated[0]) {
        return NextResponse.json(
          { error: "Move conflict — refreshing board." },
          { status: 409 },
        );
      }

      return NextResponse.json(
        { room: formatRoom(updated[0], caller.allKeys) },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    if (action === "rematch") {
      const isBlack = caller.allKeys.includes(room.black_player_key);
      const isWhite =
        room.white_player_key !== null && caller.allKeys.includes(room.white_player_key);
      if (!isBlack && !isWhite) {
        return NextResponse.json({ error: "You are not a player in this room." }, { status: 403 });
      }
      if (room.status !== "finished" || !room.white_player_key) {
        return NextResponse.json({ error: "Match is not finished yet." }, { status: 409 });
      }

      const nextBlackVote = isBlack ? true : Boolean(room.rematch_black);
      const nextWhiteVote = isWhite ? true : Boolean(room.rematch_white);

      if (nextBlackVote && nextWhiteVote) {
        // Both players confirmed — reset board and swap Black/White so the other player opens!
        const fresh = encodeBoard(createInitialBoard());
        const prevBlackElo = clampElo(Number(room.black_elo ?? DEFAULT_PLAYER_ELO));
        const prevWhiteElo = clampElo(Number(room.white_elo ?? DEFAULT_PLAYER_ELO));
        const updated = (await sql`
          UPDATE othello_rooms
          SET
            board = ${fresh},
            turn = ${BLACK},
            black_player_key = ${room.white_player_key},
            black_name = ${room.white_name || "Player 2"},
            black_elo = ${prevWhiteElo},
            white_player_key = ${room.black_player_key},
            white_name = ${room.black_name},
            white_elo = ${prevBlackElo},
            status = 'playing',
            last_move_index = NULL,
            last_flips = '',
            move_count = move_count + 1,
            last_pass_notice = 'Rematch started — colors swapped!',
            rematch_black = FALSE,
            rematch_white = FALSE,
            updated_at = NOW()
          WHERE code = ${code}
            AND status = 'finished'
          RETURNING
            code, board, turn, black_player_key, black_name, black_elo,
            white_player_key, white_name, white_elo, status, last_move_index,
            last_flips, move_count, last_pass_notice, rematch_black, rematch_white
        `) as unknown as RoomRow[];

        if (updated[0]) {
          return NextResponse.json(
            { room: formatRoom(updated[0], caller.allKeys) },
            { headers: { "Cache-Control": "no-store" } },
          );
        }
      }

      const updated = (await sql`
        UPDATE othello_rooms
        SET
          rematch_black = ${nextBlackVote},
          rematch_white = ${nextWhiteVote},
          updated_at = NOW()
        WHERE code = ${code}
        RETURNING
          code, board, turn, black_player_key, black_name,
          white_player_key, white_name, status, last_move_index,
          last_flips, move_count, last_pass_notice, rematch_black, rematch_white
      `) as unknown as RoomRow[];

      return NextResponse.json(
        { room: formatRoom(updated[0], caller.allKeys) },
        { headers: { "Cache-Control": "no-store" } },
      );
    }

    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch {
    return NextResponse.json({ error: "Could not update room." }, { status: 500 });
  }
}
