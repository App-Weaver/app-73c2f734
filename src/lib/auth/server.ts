import { createPublicKey, verify, type JsonWebKey } from "node:crypto";
import { headers } from "next/headers";
import { createNeonAuth, type NeonAuth } from "@neondatabase/auth/next/server";
import { getSql } from "@/lib/db";

let cachedAuth: NeonAuth | null = null;

export function isNeonAuthConfigured(): boolean {
  const cookieSecret = process.env.NEON_AUTH_COOKIE_SECRET?.trim() ?? "";
  return Boolean(process.env.NEON_AUTH_BASE_URL?.trim()) && cookieSecret.length >= 32;
}

export function getNeonAuth(): NeonAuth | null {
  if (cachedAuth) {
    return cachedAuth;
  }

  if (!isNeonAuthConfigured()) {
    return null;
  }

  cachedAuth = createNeonAuth({
    baseUrl: process.env.NEON_AUTH_BASE_URL!.trim(),
    cookies: {
      secret: process.env.NEON_AUTH_COOKIE_SECRET!.trim(),
    },
  });

  return cachedAuth;
}

export type VerifiedSession = {
  user: {
    id: string;
    linkedUserIds?: string[];
    email: string;
    name: string;
    image?: string | null;
    emailVerified?: boolean;
    createdAt?: string | Date;
    updatedAt?: string | Date;
  };
  session: {
    id: string;
    expiresAt?: string | Date;
    createdAt?: string | Date;
    ipAddress?: string | null;
    userAgent?: string | null;
  };
};

export function getSessionUserIds(session: VerifiedSession): string[] {
  const ids = new Set<string>();
  if (session.user.id) ids.add(session.user.id);
  if (Array.isArray(session.user.linkedUserIds)) {
    for (const id of session.user.linkedUserIds) {
      if (typeof id === "string" && id.trim()) {
        ids.add(id.trim());
      }
    }
  }
  return Array.from(ids);
}

async function resolveLinkedNeonUserId(email: string): Promise<string | null> {
  const normalized = email.trim().toLowerCase();
  if (!normalized) return null;
  const sql = getSql();
  if (!sql) return null;
  try {
    const rows = await sql`
      SELECT id
      FROM neon_auth."user"
      WHERE LOWER(email) = ${normalized}
        AND "emailVerified" = TRUE
      LIMIT 1
    `;
    const first = rows[0];
    if (first && typeof first.id === "string" && first.id.trim()) {
      return first.id.trim();
    }
    return null;
  } catch {
    return null;
  }
}

interface JwkWithKid extends JsonWebKey {
  kid?: string;
}

interface JwksCacheEntry {
  keys: JwkWithKid[];
  fetchedAt: number;
  expiresAt: number;
}

const FIREBASE_JWKS_URL =
  "https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com";
const DEFAULT_JWKS_TTL_MS = 10 * 60 * 1000;
const JWKS_FORCE_REFRESH_MIN_INTERVAL_MS = 30 * 1000;
const CLOCK_SKEW_SECONDS = 60;
let jwksCache: JwksCacheEntry | null = null;

function decodeBase64UrlJson<T>(segment: string): T | null {
  try {
    const json = Buffer.from(segment, "base64url").toString("utf8");
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

function getFirebaseProjectId(): string | null {
  const projectId = (
    process.env.FIREBASE_PROJECT_ID ??
    process.env.HUB_FIREBASE_PROJECT_ID ??
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ??
    ""
  ).trim();
  return projectId || null;
}

function parseCacheMaxAgeMs(cacheControl: string | null): number {
  if (!cacheControl) return DEFAULT_JWKS_TTL_MS;
  const match = /max-age=(\d+)/i.exec(cacheControl);
  if (!match) return DEFAULT_JWKS_TTL_MS;
  const seconds = Number(match[1]);
  if (!Number.isFinite(seconds) || seconds <= 0) return DEFAULT_JWKS_TTL_MS;
  return Math.min(60 * 60 * 1000, Math.max(60 * 1000, seconds * 1000));
}

async function fetchFirebaseJwksKeys(forceRefresh = false): Promise<JwkWithKid[]> {
  const now = Date.now();
  if (
    jwksCache &&
    (!forceRefresh
      ? now < jwksCache.expiresAt
      : now - jwksCache.fetchedAt < JWKS_FORCE_REFRESH_MIN_INTERVAL_MS)
  ) {
    return jwksCache.keys;
  }

  const hasFreshCache = jwksCache !== null && now < jwksCache.expiresAt;

  try {
    const res = await fetch(FIREBASE_JWKS_URL, {
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (!res.ok) {
      return hasFreshCache ? jwksCache!.keys : [];
    }
    const data = (await res.json()) as { keys?: unknown };
    const keys = Array.isArray(data.keys)
      ? data.keys.filter((k): k is JwkWithKid => Boolean(k && typeof k === "object"))
      : [];
    const ttlMs = parseCacheMaxAgeMs(res.headers.get("cache-control"));
    jwksCache = { keys, fetchedAt: now, expiresAt: now + ttlMs };
    return keys;
  } catch {
    return hasFreshCache ? jwksCache!.keys : [];
  }
}

async function verifyFirebaseIdToken(token: string): Promise<VerifiedSession | null> {
  const projectId = getFirebaseProjectId();
  if (!projectId) {
    return null;
  }

  const parts = token.split(".");
  if (parts.length !== 3) {
    return null;
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  if (!encodedHeader || !encodedPayload || !encodedSignature) {
    return null;
  }

  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(encodedHeader);
  const payload = decodeBase64UrlJson<Record<string, unknown>>(encodedPayload);
  if (!header || !payload || header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
    return null;
  }

  const nowSeconds = Math.floor(Date.now() / 1000);
  const exp = typeof payload.exp === "number" ? payload.exp : 0;
  const iat = typeof payload.iat === "number" ? payload.iat : 0;
  const authTime = typeof payload.auth_time === "number" ? payload.auth_time : 0;
  if (exp <= nowSeconds) {
    return null;
  }
  if (iat <= 0 || iat > nowSeconds + CLOCK_SKEW_SECONDS) {
    return null;
  }
  if (authTime > 0 && authTime > nowSeconds + CLOCK_SKEW_SECONDS) {
    return null;
  }

  const expectedIssuer = `https://securetoken.google.com/${projectId}`;
  if (payload.aud !== projectId || payload.iss !== expectedIssuer) {
    return null;
  }

  const sub = typeof payload.sub === "string" ? payload.sub.trim() : "";
  if (!sub || sub.length > 128) {
    return null;
  }

  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = Buffer.from(encodedSignature, "base64url");

  let keys = await fetchFirebaseJwksKeys(false);
  let matchingKey = keys.find((k) => k.kid === header.kid);
  if (!matchingKey) {
    keys = await fetchFirebaseJwksKeys(true);
    matchingKey = keys.find((k) => k.kid === header.kid);
  }
  if (!matchingKey) {
    return null;
  }

  let signatureValid = false;
  try {
    const publicKey = createPublicKey({ key: matchingKey, format: "jwk" });
    signatureValid = verify("RSA-SHA256", Buffer.from(signingInput), publicKey, signature);
  } catch {
    signatureValid = false;
  }

  if (!signatureValid) {
    return null;
  }

  const email = typeof payload.email === "string" ? payload.email : "";
  const emailVerified = payload.email_verified === true && Boolean(email.trim());
  const nameFromToken =
    typeof payload.name === "string" && payload.name.trim() ? payload.name.trim() : "";
  const name = nameFromToken || (email ? email.split("@")[0] ?? "Player" : "Player");
  const image = typeof payload.picture === "string" ? payload.picture : null;

  return {
    user: {
      id: sub,
      linkedUserIds: [sub],
      email,
      name,
      image,
      emailVerified,
    },
    session: {
      id: `firebase:${sub}:${iat}`,
      expiresAt: new Date(exp * 1000).toISOString(),
    },
  };
}

async function getBearerSessionFromHeaders(): Promise<VerifiedSession | null> {
  try {
    const reqHeaders = await headers();
    const authHeader = reqHeaders.get("authorization");
    if (!authHeader || !authHeader.toLowerCase().startsWith("bearer ")) {
      return null;
    }
    const token = authHeader.slice(7).trim();
    if (!token) {
      return null;
    }
    return await verifyFirebaseIdToken(token);
  } catch {
    return null;
  }
}

export async function getServerSession(): Promise<VerifiedSession | null> {
  const bearerSession = await getBearerSessionFromHeaders();
  if (bearerSession) {
    if (bearerSession.user.emailVerified && bearerSession.user.email) {
      const linkedNeonId = await resolveLinkedNeonUserId(bearerSession.user.email);
      if (linkedNeonId && linkedNeonId !== bearerSession.user.id) {
        return {
          ...bearerSession,
          user: {
            ...bearerSession.user,
            id: linkedNeonId,
            linkedUserIds: [linkedNeonId, bearerSession.user.id],
          },
        };
      }
    }
    return bearerSession;
  }

  const auth = getNeonAuth();
  if (!auth) {
    return null;
  }

  try {
    const { data } = await auth.getSession();
    if (!data?.user || !data?.session) {
      return null;
    }
    return {
      user: {
        ...data.user,
        linkedUserIds: [data.user.id],
      },
      session: data.session,
    };
  } catch {
    return null;
  }
}
