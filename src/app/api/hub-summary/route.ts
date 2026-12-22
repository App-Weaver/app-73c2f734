import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/auth/server";
import type { GameProgressReport } from "@/lib/hub-bridge";

/**
 * Standardized hub summary endpoint pulled by The Margin on launch, foreground,
 * sign-in, and game return so external browser play syncs into the native hub.
 *
 * Replace the empty `reports` array with queries against your game's progress
 * tables using `getSessionUserIds(session)` so linked Neon + Supabase accounts
 * share history seamlessly.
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

  return NextResponse.json({
    synced: true,
    days,
    reports: [] as GameProgressReport[],
  });
}
