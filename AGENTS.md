<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## App Weaver starter

This repository starts from the App Weaver starter, which already provides:

- Neon Auth: `src/lib/auth/server.ts` (`getNeonAuth`, `getServerSession`), `src/lib/auth/client.ts` (`authClient`), the `/api/auth/[...path]` handler, and an `/auth` page whose form (`src/components/auth-form.tsx`) supports email/password and Continue with Google.
- `src/proxy.ts`: completes Google sign-in (`neon_auth_session_verifier`) and guards the paths in `protectedPrefixes`.
- Neon Postgres: `getSql()` in `src/lib/db.ts` reads `DATABASE_URL` on the server only.
- Update notice: `src/components/update-notice.tsx` in the root layout polls `/api/version`.
- Vercel Web Analytics: `<Analytics />` from `@vercel/analytics/next` in the root layout counts visitors for the app's Analytics tab in App Weaver.
- Favicon `src/app/icon.svg` and `viewport.themeColor` in `src/app/layout.tsx`.

Keep these working and build on them. Change the placeholder page, metadata, icon, theme color and styles to fit the app.

## Dual-build static hub target (`npm run build:hub`)

This starter also includes a secondary static Vite build (`dist/index.html`, `base: "./"`) via `vite.hub.config.ts` and `src/hub/` so apps/games can be bundled locally inside a native mobile hub without affecting Next.js or Vercel:

- `src/hub/HubApp.tsx` is the client-side entry rendered in the static hub bundle (update it to mount your main client view and any client-side routes when `src/app/page.tsx` becomes an async Server Component).
- `next/link` and `next/navigation` are aliased to `src/hub/next-link-shim.tsx` and `src/hub/next-navigation-shim.ts` during `npm run build:hub`.
- `src/lib/hub-bridge.ts` provides `createHubBridge()` speaking the `GAME_HUB_BRIDGE_V1` / `GAME_HUB_LIFECYCLE_V1` `postMessage` protocol (including `reportProgress(report)` for live hub stats sync) with automatic standalone web fallback, plus `installHubApiFetch()` / `hasHubApiBackend()` to route relative `/api/*` calls to `VITE_API_BASE` (with Capacitor CORS allowlisted in `src/proxy.ts`).
- `src/app/api/hub-summary/route.ts` is the standardized `GET /api/hub-summary?days=14` pull endpoint used by The Margin to sync external browser progress; query user records with `getSessionUserIds(session)` from `src/lib/auth/server.ts` so verified-email Neon + Firebase accounts share history (configure `FIREBASE_PROJECT_ID` on Vercel to verify hub Bearer JWTs).
- Keep core client components free of server-only imports (`next/headers`, `src/lib/db.ts`, `src/lib/auth/server.ts`) and verify `npm run build:hub` alongside `npm run build`.
