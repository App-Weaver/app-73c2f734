import { NextRequest, NextResponse } from "next/server";
import { runAppAi } from "@/lib/app-ai";

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as {
    summary?: unknown;
    idempotencyKey?: unknown;
  } | null;

  const summary =
    typeof body?.summary === "string" ? body.summary.trim().slice(0, 2000) : "";
  if (!summary) {
    return NextResponse.json(
      { ok: false, message: "Missing match summary." },
      { status: 400 },
    );
  }

  const rawKey = typeof body?.idempotencyKey === "string" ? body.idempotencyKey.trim() : "";
  const idempotencyKey = /^[A-Za-z0-9._:-]{1,120}$/.test(rawKey) ? rawKey : undefined;

  const result = await runAppAi({
    operation: "summarize",
    input: summary,
    instructions:
      "You are a concise Othello grandmaster coach. In 2 short plain-text sentences (max 45 words), highlight the key tactical takeaway and one actionable tip for the next game.",
    maxOutputTokens: 120,
    idempotencyKey,
  });

  if (!result.ok) {
    return NextResponse.json(
      { ok: false, code: result.code, message: result.message },
      { status: result.status },
    );
  }

  return NextResponse.json({
    ok: true,
    advice: result.output.trim(),
  });
}
