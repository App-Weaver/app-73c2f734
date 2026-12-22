"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { formatReadableDate } from "@/lib/othello/date";

export interface LeaderboardEntry {
  rank: number;
  id: number;
  displayName: string;
  score: number;
  playerDiscs: number;
  aiDiscs: number;
  difficulty: string;
  corners: number;
  maxFlip: number;
  won: boolean;
  isGuest: boolean;
  isCurrentUser: boolean;
}

interface LeaderboardDrawerProps {
  initialTab: "daily" | "classic";
  dateKey: string;
  signedIn: boolean;
  displayName: string;
  guestId: string;
  onUpdateDisplayName: (newName: string) => Promise<string | null>;
  onClose: () => void;
}

export function LeaderboardDrawer({
  initialTab,
  dateKey,
  signedIn,
  displayName,
  guestId,
  onUpdateDisplayName,
  onClose,
}: LeaderboardDrawerProps) {
  const [tab, setTab] = useState<"daily" | "classic">(initialTab);
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [configured, setConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const [nameInput, setNameInput] = useState(displayName);
  const [savingName, setSavingName] = useState(false);
  const [nameFeedback, setNameFeedback] = useState<string | null>(null);

  const handleSelectTab = useCallback((nextTab: "daily" | "classic") => {
    setTab(nextTab);
    setLoading(true);
    setError(null);
  }, []);

  useEffect(() => {
    let active = true;
    const qs = new URLSearchParams({
      mode: tab,
      date: dateKey,
      guestId,
    });

    void fetch(`/api/leaderboard?${qs.toString()}`, { cache: "no-store" })
      .then(async (res) => {
        const data = (await res.json().catch(() => null)) as {
          configured?: boolean;
          entries?: LeaderboardEntry[];
          error?: string;
        } | null;
        if (!active) return;
        if (!res.ok) {
          setError(data?.error || "Could not load leaderboard.");
          setEntries([]);
          return;
        }
        setConfigured(data?.configured !== false);
        setEntries(Array.isArray(data?.entries) ? data.entries : []);
      })
      .catch(() => {
        if (!active) return;
        setError("Network error loading leaderboard.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [tab, dateKey, guestId, reloadTick]);

  async function handleSaveName(e: FormEvent) {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!trimmed) return;
    setSavingName(true);
    setNameFeedback(null);
    const err = await onUpdateDisplayName(trimmed);
    setSavingName(false);
    if (err) {
      setNameFeedback(err);
    } else {
      setNameFeedback("Display name updated!");
      setLoading(true);
      setReloadTick((t) => t + 1);
      setTimeout(() => setNameFeedback(null), 2200);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Leaderboard"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 backdrop-blur-sm sm:items-center"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-sheet-up flex max-h-[88vh] w-full max-w-md flex-col rounded-3xl border border-white/15 bg-[#0f1d17] p-5 text-[#f4f7f5] shadow-2xl">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold">Leaderboard</h2>
            <p className="text-xs text-emerald-100/65">
              {tab === "daily"
                ? `Daily Board • ${formatReadableDate(dateKey)} (local time)`
                : "All-Time Classic High Scores"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close leaderboard"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-sm font-semibold hover:bg-white/10"
          >
            ✕
          </button>
        </div>

        {/* Tabs */}
        <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-xl bg-black/35 p-1">
          <button
            type="button"
            onClick={() => handleSelectTab("daily")}
            className={`min-h-[44px] rounded-lg text-xs font-semibold transition ${
              tab === "daily"
                ? "bg-emerald-500 text-slate-950 shadow"
                : "text-emerald-100/75 hover:text-white"
            }`}
          >
            Daily ({formatReadableDate(dateKey)})
          </button>
          <button
            type="button"
            onClick={() => handleSelectTab("classic")}
            className={`min-h-[44px] rounded-lg text-xs font-semibold transition ${
              tab === "classic"
                ? "bg-emerald-500 text-slate-950 shadow"
                : "text-emerald-100/75 hover:text-white"
            }`}
          >
            All-Time Classic
          </button>
        </div>

        {/* Inline Display Name Editor (works for both Guests and Signed-In Users) */}
        <form
          onSubmit={(e) => void handleSaveName(e)}
          className="mt-3 rounded-2xl border border-white/10 bg-black/25 p-3"
        >
          <div className="flex items-center justify-between text-[11px] text-emerald-100/65">
            <span>
              {signedIn ? "Your Account Display Name" : "Guest Display Name (no login needed)"}
            </span>
          </div>
          <div className="mt-1.5 flex items-center gap-2">
            <input
              type="text"
              maxLength={24}
              placeholder="Your name (1–24 chars)"
              aria-label="Display name"
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              className="min-h-[44px] flex-1 rounded-xl border border-white/15 bg-black/40 px-3 text-sm text-white placeholder:text-white/40 focus:border-emerald-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={savingName || !nameInput.trim() || nameInput.trim() === displayName}
              className="min-h-[44px] shrink-0 rounded-xl bg-emerald-500 px-3.5 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 active:scale-95 disabled:opacity-45"
            >
              {savingName ? "Saving…" : "Save"}
            </button>
          </div>
          {nameFeedback && <p className="mt-1.5 text-xs text-emerald-300">{nameFeedback}</p>}
        </form>

        {/* Rankings List */}
        <div className="mt-3 flex-1 overflow-y-auto pr-0.5">
          {loading ? (
            <div className="py-10 text-center text-sm text-emerald-100/60">Loading rankings…</div>
          ) : !configured ? (
            <div className="rounded-2xl border border-amber-400/20 bg-amber-950/20 p-4 text-center text-xs text-amber-100/80">
              Leaderboard database isn&apos;t connected yet. Configure{" "}
              <code className="font-mono">DATABASE_URL</code> to enable global rankings.
            </div>
          ) : error ? (
            <div className="py-8 text-center text-xs text-rose-300">{error}</div>
          ) : entries.length === 0 ? (
            <div className="py-10 text-center text-sm text-emerald-100/60">
              No scores yet for this board. Finish a match to claim #1!
            </div>
          ) : (
            <ul className="space-y-1.5">
              {entries.map((entry) => (
                <li
                  key={entry.id}
                  className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-sm ${
                    entry.isCurrentUser
                      ? "border border-emerald-400/40 bg-emerald-950/60"
                      : "bg-white/5"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg font-mono text-xs font-bold ${
                        entry.rank === 1
                          ? "bg-amber-400 text-slate-950"
                          : entry.rank === 2
                            ? "bg-slate-300 text-slate-950"
                            : entry.rank === 3
                              ? "bg-amber-700 text-white"
                              : "bg-black/40 text-emerald-100/70"
                      }`}
                    >
                      {entry.rank}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-white">
                        {entry.displayName}
                        {entry.isCurrentUser && (
                          <span className="ml-1.5 text-[10px] font-medium text-emerald-300">
                            (You)
                          </span>
                        )}
                      </p>
                      <p className="text-[11px] text-emerald-100/60">
                        {entry.playerDiscs}–{entry.aiDiscs} • {entry.corners}/4 corners •{" "}
                        {entry.difficulty}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right font-mono text-sm font-bold text-amber-300">
                    {entry.score}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
