export const BRIDGE_CHANNEL = "GAME_HUB_BRIDGE_V1" as const;
export const LIFECYCLE_CHANNEL = "GAME_HUB_LIFECYCLE_V1" as const;
export const AUTH_CHANNEL = "GAME_HUB_AUTH_V1" as const;

export type LifecycleEvent = "pause" | "resume";
export type AdPlacement = "hint" | "undo" | "extra_try" | "archive_unlock";
export type BreakPointReason = "round_complete" | "game_over" | "return_to_menu";

export interface Entitlements {
  adFree: boolean;
  isNativeHub: boolean;
}

export interface HubAuthUser {
  id: string;
  email: string;
  name: string;
  image?: string | null;
}

export interface HubAuthSession {
  user: HubAuthUser;
  accessToken: string;
  expiresAt?: number | null;
}

export type RewardedAdReason = "completed" | "dismissed" | "unavailable" | "offline";

export interface RewardedAdResult {
  granted: boolean;
  reason?: RewardedAdReason;
}

export type GameProgressStatus = "unplayed" | "in-progress" | "solved";

export interface GameProgressMetrics {
  solveSeconds?: number;
  score?: number;
  hintsUsed?: number;
  moves?: number;
  medal?: string;
}

export interface GameProgressReport {
  date: string;
  status: GameProgressStatus;
  summaryNote?: string;
  metrics?: GameProgressMetrics;
  updatedAt: string;
}

export interface HubBridge {
  readonly isEmbedded: boolean;
  getEntitlements(): Promise<Entitlements>;
  getAuthSession(): Promise<HubAuthSession | null>;
  isRewardedAdReady(placement: AdPlacement): Promise<boolean>;
  requestRewardedAd(placement: AdPlacement): Promise<RewardedAdResult>;
  notifyBreakPoint(reason: BreakPointReason): Promise<void>;
  reportProgress(report: GameProgressReport | GameProgressReport[]): Promise<void>;
  exitToHub(): void;
  destroy(): void;
}

export interface CreateHubBridgeOptions {
  onLifecycle?: (event: LifecycleEvent) => void;
  onAuthChange?: (session: HubAuthSession | null) => void;
}

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const QUERY_TIMEOUT_MS = 30_000;
const REWARDED_AD_TIMEOUT_MS = 90_000;

function generateId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

let configuredHubApiBase = "";
let isHubStaticBundle = false;
let currentHubAuthToken: string | null = null;

export function getHubApiBase(): string {
  return configuredHubApiBase;
}

export function setHubAuthToken(token: string | null): void {
  currentHubAuthToken = token && token.trim() ? token.trim() : null;
}

export function hasHubApiBackend(): boolean {
  return (!isHubStaticBundle && !isEmbeddedInHub()) || configuredHubApiBase.length > 0;
}

function withHubAuthHeaders(init?: RequestInit, existingHeaders?: HeadersInit): RequestInit | undefined {
  if (!currentHubAuthToken) return init;
  const headers = new Headers(init?.headers ?? existingHeaders);
  if (!headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${currentHubAuthToken}`);
  }
  return { ...init, headers };
}

export function installHubApiFetch(apiBase: string): void {
  const normalized = apiBase.trim().replace(/\/+$/, "");
  isHubStaticBundle = true;
  configuredHubApiBase = normalized;
  if (!normalized || typeof window === "undefined" || typeof window.fetch !== "function") {
    return;
  }
  const originalFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    if (
      typeof input === "string" &&
      input.startsWith("/api/") &&
      !input.startsWith("/api/auth/")
    ) {
      return originalFetch(`${normalized}${input}`, withHubAuthHeaders(init));
    }
    if (
      input instanceof URL &&
      input.origin === window.location.origin &&
      input.pathname.startsWith("/api/") &&
      !input.pathname.startsWith("/api/auth/")
    ) {
      return originalFetch(
        new URL(`${input.pathname}${input.search}`, normalized),
        withHubAuthHeaders(init),
      );
    }
    if (typeof Request !== "undefined" && input instanceof Request) {
      const parsed = new URL(input.url, window.location.origin);
      if (
        parsed.origin === window.location.origin &&
        parsed.pathname.startsWith("/api/") &&
        !parsed.pathname.startsWith("/api/auth/")
      ) {
        return originalFetch(
          new Request(`${normalized}${parsed.pathname}${parsed.search}`, input),
          withHubAuthHeaders(init, input.headers),
        );
      }
    }
    return originalFetch(input, init);
  };
}

export function isEmbeddedInHub(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return (
      window.self !== window.top &&
      new URLSearchParams(window.location.search).get("hub") === "1"
    );
  } catch {
    return false;
  }
}

export function createHubBridge(options: CreateHubBridgeOptions = {}): HubBridge {
  if (!isEmbeddedInHub()) {
    return {
      isEmbedded: false,
      async getEntitlements() {
        return { adFree: false, isNativeHub: false };
      },
      async getAuthSession() {
        return null;
      },
      async isRewardedAdReady() {
        return false;
      },
      async requestRewardedAd() {
        const offline = typeof navigator !== "undefined" && navigator.onLine === false;
        return { granted: false, reason: offline ? "offline" : "unavailable" };
      },
      async notifyBreakPoint() {
        // Standalone web no-op
      },
      async reportProgress() {
        // Standalone web no-op
      },
      exitToHub() {
        if (typeof window !== "undefined") {
          window.history.back();
        }
      },
      destroy() {},
    };
  }

  const pending = new Map<string, PendingRpc>();
  const targetOrigin = window.location.origin;
  let destroyed = false;

  const onMessage = (event: MessageEvent): void => {
    if (event.origin !== targetOrigin || typeof event.data !== "object" || event.data === null) {
      return;
    }
    const data = event.data as Record<string, unknown>;

    if (
      data.channel === LIFECYCLE_CHANNEL &&
      (data.event === "pause" || data.event === "resume")
    ) {
      options.onLifecycle?.(data.event);
      return;
    }

    if (data.channel === AUTH_CHANNEL) {
      const session = (data.session as HubAuthSession | null | undefined) ?? null;
      setHubAuthToken(session?.accessToken ?? null);
      options.onAuthChange?.(session);
      return;
    }

    if (data.channel === BRIDGE_CHANNEL && data.type === "response" && typeof data.id === "string") {
      const entry = pending.get(data.id);
      if (!entry) return;
      pending.delete(data.id);
      clearTimeout(entry.timer);
      if (data.ok === true) {
        entry.resolve(data.result);
      } else {
        entry.reject(new Error(typeof data.error === "string" ? data.error : "Bridge error"));
      }
    }
  };

  window.addEventListener("message", onMessage);

  function sendRpc<T>(
    method: string,
    params: Record<string, unknown> | undefined,
    timeoutMs: number,
  ): Promise<T> {
    if (destroyed) {
      return Promise.reject(new Error("Hub bridge destroyed"));
    }
    const id = generateId();
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Bridge RPC "${method}" timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject,
        timer,
      });

      window.parent.postMessage(
        params
          ? { channel: BRIDGE_CHANNEL, type: "request", id, method, params }
          : { channel: BRIDGE_CHANNEL, type: "request", id, method },
        targetOrigin,
      );
    });
  }

  return {
    isEmbedded: true,
    getEntitlements: () => sendRpc<Entitlements>("getEntitlements", undefined, QUERY_TIMEOUT_MS),
    getAuthSession: () =>
      sendRpc<HubAuthSession | null>("getAuthSession", undefined, QUERY_TIMEOUT_MS)
        .then((session) => {
          setHubAuthToken(session?.accessToken ?? null);
          return session ?? null;
        })
        .catch(() => null),
    isRewardedAdReady: (placement) =>
      sendRpc<boolean>("isRewardedAdReady", { placement }, QUERY_TIMEOUT_MS),
    requestRewardedAd: (placement) =>
      sendRpc<RewardedAdResult>("requestRewardedAd", { placement }, REWARDED_AD_TIMEOUT_MS),
    notifyBreakPoint: (reason) =>
      sendRpc<void>("notifyBreakPoint", { reason }, QUERY_TIMEOUT_MS),
    reportProgress: (report) => {
      const reports = Array.isArray(report) ? report : [report];
      if (reports.length === 0) return Promise.resolve();
      return sendRpc<void>("reportProgress", { reports }, QUERY_TIMEOUT_MS).catch(() => {});
    },
    exitToHub() {
      if (destroyed) return;
      window.parent.postMessage(
        { channel: BRIDGE_CHANNEL, type: "request", id: generateId(), method: "exitToHub" },
        targetOrigin,
      );
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      window.removeEventListener("message", onMessage);
      for (const entry of pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(new Error("Hub bridge destroyed"));
      }
      pending.clear();
    },
  };
}
