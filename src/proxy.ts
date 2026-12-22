import { NextResponse, type NextRequest } from "next/server";
import { getNeonAuth } from "@/lib/auth/server";

const protectedPrefixes: string[] = [];

function isProtectedPath(pathname: string) {
  return protectedPrefixes.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function isAllowedHubOrigin(origin: string | null): origin is string {
  if (!origin) return false;
  return (
    origin === "capacitor://localhost" ||
    origin === "https://localhost" ||
    origin === "http://localhost" ||
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
  );
}

function applyHubCorsHeaders(headers: Headers, origin: string) {
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
  headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  headers.append("Vary", "Origin");
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const origin = request.headers.get("origin");
  const isHubApiCorsRequest =
    pathname.startsWith("/api/") &&
    !pathname.startsWith("/api/auth/") &&
    isAllowedHubOrigin(origin);

  if (isHubApiCorsRequest && request.method === "OPTIONS") {
    const preflight = new NextResponse(null, { status: 204 });
    applyHubCorsHeaders(preflight.headers, origin);
    return preflight;
  }

  const hasSessionVerifier = request.nextUrl.searchParams.has("neon_auth_session_verifier");
  if (!hasSessionVerifier && !isProtectedPath(pathname)) {
    const response = NextResponse.next();
    if (isHubApiCorsRequest) {
      applyHubCorsHeaders(response.headers, origin);
    }
    return response;
  }

  const auth = getNeonAuth();
  if (!auth) {
    const response = NextResponse.next();
    if (isHubApiCorsRequest) {
      applyHubCorsHeaders(response.headers, origin);
    }
    return response;
  }

  const response = await auth.middleware({ loginUrl: "/auth" })(request);
  if (isHubApiCorsRequest) {
    applyHubCorsHeaders(response.headers, origin);
  }
  return response;
}

export const config = {
  matcher: [
    "/((?!api/auth|_next/static|_next/image|favicon.ico|icon.svg|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
