import { getServerSession } from "@/lib/auth/server";

export type AppAiOperation = "summarize" | "rewrite" | "classify" | "extract";

export type AppAiRequest = {
  operation: AppAiOperation;
  input: string;
  instructions?: string;
  maxOutputTokens?: number;
  idempotencyKey?: string;
};

export type AppAiErrorCode =
  | "unauthenticated"
  | "ai_unconfigured"
  | "ai_disabled"
  | "quota_exceeded"
  | "rate_limited"
  | "concurrency_limited"
  | "platform_quota_exceeded"
  | "unavailable";

export type AppAiResult =
  | { ok: true; output: string }
  | { ok: false; status: number; code: AppAiErrorCode; message: string };

const messages: Record<AppAiErrorCode, string> = {
  unauthenticated: "Sign in to use AI features.",
  ai_unconfigured: "AI isn't set up for this app yet.",
  ai_disabled: "AI is turned off for this app.",
  quota_exceeded: "The AI quota for this app has been reached. Try again later.",
  rate_limited: "Too many AI requests. Wait a moment and try again.",
  concurrency_limited: "Too many AI requests at once. Try again in a moment.",
  platform_quota_exceeded: "AI is at capacity right now. Try again later.",
  unavailable: "AI is temporarily unavailable. Try again later.",
};

const knownCodes = new Set<string>(Object.keys(messages));

function failure(status: number, code: AppAiErrorCode): AppAiResult {
  return { ok: false, status, code, message: messages[code] };
}

export function isAppAiConfigured(): boolean {
  return Boolean(process.env.APP_GENERATOR_AI_URL?.trim() && process.env.APP_GENERATOR_AI_TOKEN?.trim());
}

// Server-only: call from Route Handlers or Server Actions, never from client code.
export async function runAppAi(request: AppAiRequest): Promise<AppAiResult> {
  if (!(await getServerSession())) return failure(401, "unauthenticated");
  if (!isAppAiConfigured()) return failure(503, "ai_unconfigured");

  try {
    const response = await fetch(process.env.APP_GENERATOR_AI_URL!.trim(), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.APP_GENERATOR_AI_TOKEN!.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(request),
      cache: "no-store",
    });
    const body = (await response.json().catch(() => null)) as
      | { output?: unknown; error?: { code?: unknown } }
      | null;
    if (response.ok && typeof body?.output === "string") return { ok: true, output: body.output };

    const code = typeof body?.error?.code === "string" && knownCodes.has(body.error.code)
      ? body.error.code as AppAiErrorCode
      : response.status === 403 ? "ai_disabled" : response.status === 429 ? "rate_limited" : "unavailable";
    return failure(response.status, code);
  } catch {
    return failure(503, "unavailable");
  }
}
