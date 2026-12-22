import { NextRequest, NextResponse } from "next/server";
import { getServerSession, getSessionUserIds } from "@/lib/auth/server";
import { getSql } from "@/lib/db";
import type { GameProgressReport } from "@/lib/hub-bridge";
import { ensureOthelloSchema } from "@/lib/schema";

/**
 * Standardized hub summary endpoint pulled by The Margin on launch, foreground,
 * sign-in, and game return so external browser play syncs into the native hub.
 */
export async function GET(req: NextRequest) {
  const session = await getServerSession();
  if (!session) {
    return NextResponse.json(
      { synced: false, reason: "unauthorized", reports: [] as GameProgressReport[] },
      { status: 401 },
    );
  }

  const rawDays = Number(req.nextUrl.searchParams.get("days") ?? 14);
  const days = Number.isFinite(rawDays) ? Math.min(60, Math.max(1, Math.floor(rawDays))) : 14;

  const sql = getSql();
  if (!sql) {
    return NextResponse.json({
      synced: true,
      days,
      reports: [] as GameProgressReport[],
    });
  }

  try {
    await ensureOthelloSchema(sql);
    const userIds = getSessionUserIds(session);
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

    const rows = await sql`
      SELECT date_key, status, score, player_discs, ai_discs, moves, solve_seconds, medal, updated_at
      FROM othello_progress
      WHERE user_id = ANY(${userIds})
        AND date_key >= ${cutoff}
      ORDER BY date_key DESC
      LIMIT 60
    `;

    const reports: GameProgressReport[] = rows.map((row) => ({
      date: String(row.date_key),
      status: row.status === "solved" ? "solved" : "in-progress",
      summaryNote: `${Number(row.player_discs)}–${Number(row.ai_discs)} • Score ${Number(row.score)}`,
      metrics: {
        score: Number(row.score),
        moves: Number(row.moves),
        solveSeconds: Number(row.solve_seconds),
        medal: typeof row.medal === "string" ? row.medal : undefined,
      },
      updatedAt:
        row.updated_at instanceof Date
          ? row.updated_at.toISOString()
          : String(row.updated_at),
    }));

    return NextResponse.json({
      synced: true,
      days,
      reports,
    });
  } catch {
    return NextResponse.json({
      synced: false,
      days,
      reports: [] as GameProgressReport[],
    });
  }
}
