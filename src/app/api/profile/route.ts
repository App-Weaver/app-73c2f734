import { NextRequest, NextResponse } from "next/server";
import { getServerSession, getSessionUserIds, isNeonAuthConfigured } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import { DEFAULT_PLAYER_ELO, clampElo } from "@/lib/othello/engine";
import { ensureOthelloSchema, sanitizeDisplayName } from "@/lib/schema";

export async function GET() {
  const authConfigured = isNeonAuthConfigured();
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json({
      signedIn: false,
      authConfigured,
      user: null,
    });
  }

  const userIds = getSessionUserIds(session);
  let customDisplayName: string | null = null;
  let playerElo = DEFAULT_PLAYER_ELO;
  const sql = getSql();

  if (sql) {
    try {
      await ensureOthelloSchema(sql);
      const rows = await sql`
        SELECT display_name, elo
        FROM othello_profiles
        WHERE user_id = ANY(${userIds})
        ORDER BY updated_at DESC
        LIMIT 1
      `;
      if (rows[0]) {
        if (typeof rows[0].display_name === "string" && rows[0].display_name.trim()) {
          customDisplayName = rows[0].display_name.trim();
        }
        if (typeof rows[0].elo === "number" || typeof rows[0].elo === "string") {
          playerElo = clampElo(Number(rows[0].elo));
        }
      }
    } catch {
      // Fallback to session user name
    }
  }

  const fallbackName =
    sanitizeDisplayName(session.user.name) ??
    sanitizeDisplayName(session.user.email?.split("@")[0]) ??
    "Player";

  return NextResponse.json({
    signedIn: true,
    authConfigured,
    user: {
      id: session.user.id,
      email: session.user.email,
      displayName: customDisplayName ?? fallbackName,
      hasCustomDisplayName: Boolean(customDisplayName),
      elo: playerElo,
    },
  });
}

export async function PUT(req: NextRequest) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json({ error: "Sign in to update your display name." }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as { displayName?: unknown } | null;
  const displayName = sanitizeDisplayName(body?.displayName);
  if (!displayName) {
    return NextResponse.json(
      { error: "Display name must be 1–24 characters." },
      { status: 400 },
    );
  }

  const sql = getSql();
  if (!sql) {
    return NextResponse.json(
      { error: "Database is not configured yet." },
      { status: 503 },
    );
  }

  try {
    await ensureOthelloSchema(sql);
    const userIds = getSessionUserIds(session);

    await sql`
      INSERT INTO othello_profiles (user_id, display_name, updated_at)
      VALUES (${session.user.id}, ${displayName}, NOW())
      ON CONFLICT (user_id)
      DO UPDATE SET display_name = EXCLUDED.display_name, updated_at = NOW()
    `;

    // Reflect updated display name on all leaderboard entries for this user's linked IDs
    await sql`
      UPDATE othello_scores
      SET display_name = ${displayName}, updated_at = NOW()
      WHERE user_id = ANY(${userIds})
    `;

    return NextResponse.json({
      ok: true,
      displayName,
    });
  } catch {
    return NextResponse.json(
      { error: "Could not save display name. Please try again." },
      { status: 500 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  const body = (await req.json().catch(() => null)) as { elo?: unknown } | null;
  const rawElo = Number(body?.elo);
  if (!Number.isFinite(rawElo)) {
    return NextResponse.json({ error: "Invalid Elo value." }, { status: 400 });
  }
  const elo = clampElo(rawElo);

  const sql = getSql();
  if (!sql) {
    return NextResponse.json({ ok: true, elo });
  }

  try {
    await ensureOthelloSchema(sql);
    const fallbackName =
      sanitizeDisplayName(session.user.name) ??
      sanitizeDisplayName(session.user.email?.split("@")[0]) ??
      "Player";
    await sql`
      INSERT INTO othello_profiles (user_id, display_name, elo, updated_at)
      VALUES (${session.user.id}, ${fallbackName}, ${elo}, NOW())
      ON CONFLICT (user_id)
      DO UPDATE SET elo = EXCLUDED.elo, updated_at = NOW()
    `;
    return NextResponse.json({ ok: true, elo });
  } catch {
    return NextResponse.json({ error: "Could not save Elo rating." }, { status: 500 });
  }
}
