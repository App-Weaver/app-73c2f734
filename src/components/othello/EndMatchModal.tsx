"use client";

import { useState, type FormEvent } from "react";
import {
  BLACK,
  DIFFICULTY_LABELS,
  WHITE,
  type Board,
  type Difficulty,
  type Disc,
  type GameMode,
  type MatchDiagnosis,
} from "@/lib/othello/engine";
import type { BoardThemeId, MilestoneStatus } from "@/lib/othello/meta";
import type { OnlineRoomState } from "@/lib/othello/room";

interface EndMatchModalProps {
  mode: GameMode;
  difficulty: Difficulty;
  cpuElo: number;
  eloChange: { before: number; after: number; delta: number } | null;
  humanDisc: Disc;
  dateKey: string;
  board: Board;
  blackCount: number;
  whiteCount: number;
  score: number;
  corners: number;
  maxFlip: number;
  diagnosis: MatchDiagnosis;
  nextMilestone: { milestone: MilestoneStatus; justUnlocked: boolean } | null;
  signedIn: boolean;
  displayName: string;
  scoreSubmitted: boolean;
  submittingScore: boolean;
  submitError: string | null;
  shareText: string;
  coachSummary: string;
  matchKey: string;
  onlineRoom?: OnlineRoomState | null;
  rematchPending?: boolean;
  onRequestRematch?: () => void;
  onLeaveOnlineRoom?: () => void;
  onPlayAgain: () => void;
  onOpenLeaderboard: () => void;
  onEquipTheme: (themeId: BoardThemeId) => void;
  onSubmitGuestScore: (name: string) => Promise<void>;
  onDismiss: () => void;
}

export function EndMatchModal({
  mode,
  difficulty,
  cpuElo,
  eloChange,
  humanDisc,
  dateKey,
  board,
  blackCount,
  whiteCount,
  score,
  corners,
  maxFlip,
  diagnosis,
  nextMilestone,
  signedIn,
  displayName,
  scoreSubmitted,
  submittingScore,
  submitError,
  shareText,
  coachSummary,
  matchKey,
  onlineRoom,
  rematchPending,
  onRequestRematch,
  onLeaveOnlineRoom,
  onPlayAgain,
  onOpenLeaderboard,
  onEquipTheme,
  onSubmitGuestScore,
  onDismiss,
}: EndMatchModalProps) {
  const [guestName, setGuestName] = useState(displayName);
  const [copied, setCopied] = useState(false);
  const [coachLoading, setCoachLoading] = useState(false);
  const [coachAdvice, setCoachAdvice] = useState<string | null>(null);
  const [coachError, setCoachError] = useState<string | null>(null);

  const isLocal2p = mode === "local2p";
  const isOnline = mode === "online";
  const isHumanVsHuman = isLocal2p || isOnline;
  const myColor: Disc =
    isOnline && onlineRoom
      ? onlineRoom.myColor === WHITE
        ? WHITE
        : BLACK
      : isLocal2p
        ? BLACK
        : humanDisc;
  const myDiscs = myColor === BLACK ? blackCount : whiteCount;
  const oppDiscs = myColor === BLACK ? whiteCount : blackCount;
  const won = myDiscs > oppDiscs;
  const draw = myDiscs === oppDiscs;

  const myRematchVoted = Boolean(
    onlineRoom &&
      ((onlineRoom.myColor === BLACK && onlineRoom.rematchBlack) ||
        (onlineRoom.myColor === WHITE && onlineRoom.rematchWhite)),
  );
  const oppRematchVoted = Boolean(
    onlineRoom &&
      ((onlineRoom.myColor === BLACK && onlineRoom.rematchWhite) ||
        (onlineRoom.myColor === WHITE && onlineRoom.rematchBlack)),
  );

  const title = isLocal2p
    ? blackCount > whiteCount
      ? "Black Wins"
      : draw
        ? "Draw Match"
        : "White Wins"
    : isOnline && onlineRoom?.myColor === 0
      ? blackCount > whiteCount
        ? `${onlineRoom.blackName} Wins`
        : draw
          ? "Draw Match"
          : `${onlineRoom.whiteName || "White"} Wins`
      : won
        ? "Victory"
        : draw
          ? "Draw"
          : "Defeat";

  const titleColor = won
    ? "text-emerald-300"
    : draw
      ? "text-amber-300"
      : "text-rose-300";

  async function handleShare() {
    try {
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(shareText);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    } catch {
      // Ignore clipboard failure
    }
  }

  async function handleGuestSubmit(e: FormEvent) {
    e.preventDefault();
    if (!guestName.trim()) return;
    await onSubmitGuestScore(guestName.trim());
  }

  async function handleAskCoach() {
    setCoachLoading(true);
    setCoachError(null);
    try {
      const res = await fetch("/api/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          summary: coachSummary,
          idempotencyKey: `coach-${matchKey}`,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        advice?: string;
        message?: string;
      } | null;
      if (res.ok && data?.ok && typeof data.advice === "string") {
        setCoachAdvice(data.advice);
      } else {
        setCoachError(data?.message || "Coach is unavailable right now.");
      }
    } catch {
      setCoachError("Could not reach AI Coach.");
    } finally {
      setCoachLoading(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Match result"
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 p-3 backdrop-blur-sm sm:items-center"
      onClick={(e) => {
        if (e.target === e.currentTarget) onDismiss();
      }}
    >
      <div className="animate-sheet-up max-h-[92vh] w-full max-w-md overflow-y-auto rounded-3xl border border-white/15 bg-[#0f1d17] p-5 text-[#f4f7f5] shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-emerald-300/80">
              {mode === "daily"
                ? `Daily Board • ${dateKey}`
                : mode === "local2p"
                  ? "Pass & Play"
                  : mode === "online"
                    ? `Online Room • ${onlineRoom?.code ?? ""}`
                    : `vs ${DIFFICULTY_LABELS[difficulty]} CPU · ${cpuElo} Elo`}
            </p>
            <h2 className={`mt-0.5 text-2xl font-bold tracking-tight ${titleColor}`}>
              {title}
            </h2>
          </div>
          <div className="flex items-center gap-2 rounded-2xl bg-black/35 px-3.5 py-2 font-mono text-lg font-bold ring-1 ring-white/10">
            <span className="inline-block h-3.5 w-3.5 rounded-full bg-slate-900 ring-1 ring-slate-500" />
            <span>{blackCount}</span>
            <span className="text-white/30">–</span>
            <span>{whiteCount}</span>
            <span className="inline-block h-3.5 w-3.5 rounded-full bg-stone-100" />
          </div>
        </div>

        {/* Elo Rating Change Banner */}
        {eloChange && (
          <div className="mt-3 flex items-center justify-between rounded-2xl border border-white/10 bg-black/35 px-3.5 py-2 text-xs">
            <span className="font-medium text-emerald-100/75">Elo Rating</span>
            <span className="flex items-center gap-2 font-mono font-bold">
              <span className="text-white/60">{eloChange.before}</span>
              <span className="text-white/30">→</span>
              <span className="text-white">{eloChange.after}</span>
              <span
                className={`rounded-lg px-2 py-0.5 text-[11px] ${
                  eloChange.delta > 0
                    ? "bg-emerald-500/20 text-emerald-300"
                    : eloChange.delta < 0
                      ? "bg-rose-500/20 text-rose-300"
                      : "bg-amber-400/15 text-amber-200"
                }`}
              >
                {eloChange.delta > 0 ? `+${eloChange.delta}` : eloChange.delta}
              </span>
            </span>
          </div>
        )}

        {/* Score Strip (AI modes) */}
        {!isHumanVsHuman && (
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-white/5 px-2 py-2 ring-1 ring-white/10">
              <div className="text-[11px] text-emerald-100/60">Score</div>
              <div className="font-mono text-base font-bold text-amber-300">{score}</div>
            </div>
            <div className="rounded-xl bg-white/5 px-2 py-2 ring-1 ring-white/10">
              <div className="text-[11px] text-emerald-100/60">Corners</div>
              <div className="font-mono text-base font-bold">{corners}/4</div>
            </div>
            <div className="rounded-xl bg-white/5 px-2 py-2 ring-1 ring-white/10">
              <div className="text-[11px] text-emerald-100/60">Best Flip</div>
              <div className="font-mono text-base font-bold">+{maxFlip}</div>
            </div>
          </div>
        )}

        {/* Readable Win/Loss Diagnosis + Mini Board Snapshot */}
        <div className="mt-3.5 flex items-center gap-3 rounded-2xl bg-black/30 p-3 ring-1 ring-white/10">
          <div
            aria-hidden="true"
            className="grid h-16 w-16 shrink-0 grid-cols-8 grid-rows-8 overflow-hidden rounded-lg border border-emerald-700/60 bg-[#0d5c42] p-0.5"
          >
            {board.map((cell, i) => (
              <span
                key={i}
                className={`flex items-center justify-center ${
                  diagnosis.highlightIndex === i ? "bg-amber-400/50" : ""
                }`}
              >
                {cell !== 0 && (
                  <span
                    className={`block h-1.5 w-1.5 rounded-full ${
                      cell === BLACK ? "bg-slate-950" : cell === WHITE ? "bg-white" : ""
                    }`}
                  />
                )}
              </span>
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-white">{diagnosis.headline}</p>
            <p className="mt-0.5 text-xs leading-relaxed text-emerald-100/75">
              {diagnosis.detail}
            </p>
          </div>
        </div>

        {/* Unfinished Momentum — Closest Next Unlock */}
        {nextMilestone && !isHumanVsHuman && (
          <div className="mt-3 rounded-2xl border border-emerald-400/25 bg-emerald-950/50 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-emerald-300">
                  {nextMilestone.justUnlocked ? "Unlocked!" : "Next Unlock"} •{" "}
                  {nextMilestone.milestone.title}
                </p>
                <p className="text-[11px] text-emerald-100/70">
                  {nextMilestone.milestone.rewardLabel}
                </p>
              </div>
              {nextMilestone.justUnlocked && nextMilestone.milestone.themeId ? (
                <button
                  type="button"
                  onClick={() => onEquipTheme(nextMilestone.milestone.themeId!)}
                  className="shrink-0 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 active:scale-95"
                >
                  Equip
                </button>
              ) : (
                <span className="shrink-0 font-mono text-xs font-semibold text-emerald-200">
                  {nextMilestone.milestone.current}/{nextMilestone.milestone.target}
                </span>
              )}
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-black/40">
              <div
                style={{
                  width: `${Math.min(
                    100,
                    Math.round((nextMilestone.milestone.current / nextMilestone.milestone.target) * 100),
                  )}%`,
                }}
                className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-amber-300 transition-all duration-300"
              />
            </div>
          </div>
        )}

        {/* Leaderboard Submit (Guest inline without login, or Auto-saved for Signed-In) */}
        {!isHumanVsHuman && (
          <div className="mt-3 rounded-2xl bg-white/5 p-3 ring-1 ring-white/10">
            {scoreSubmitted ? (
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-emerald-300">
                  Score posted to {mode === "daily" ? "Daily" : "Classic"} Leaderboard
                  {displayName ? ` as ${displayName}` : ""}.
                </span>
                <button
                  type="button"
                  onClick={onOpenLeaderboard}
                  className="shrink-0 font-semibold text-amber-300 underline-offset-2 hover:underline"
                >
                  View Rank
                </button>
              </div>
            ) : !signedIn ? (
              <form onSubmit={(e) => void handleGuestSubmit(e)} className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={24}
                  placeholder="Enter name for leaderboard…"
                  aria-label="Guest display name"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  className="min-h-[44px] flex-1 rounded-xl border border-white/15 bg-black/40 px-3 text-sm text-white placeholder:text-white/40 focus:border-emerald-400 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={submittingScore || !guestName.trim()}
                  className="min-h-[44px] shrink-0 rounded-xl bg-amber-400 px-3.5 text-xs font-bold text-slate-950 transition hover:bg-amber-300 active:scale-95 disabled:opacity-50"
                >
                  {submittingScore ? "Saving…" : "Post"}
                </button>
              </form>
            ) : (
              <p className="text-xs text-emerald-100/70">
                {submittingScore ? "Posting score to leaderboard…" : "Ready to post score."}
              </p>
            )}
            {submitError && <p className="mt-1.5 text-xs text-rose-300">{submitError}</p>}
          </div>
        )}

        {/* Optional AI Post-Game Coach (uses runAppAi on server) */}
        {!isHumanVsHuman && (
          <div className="mt-3">
            {coachAdvice ? (
              <div className="rounded-2xl border border-amber-300/20 bg-amber-950/25 p-3 text-xs leading-relaxed text-amber-100">
                <span className="font-semibold text-amber-300">AI Coach: </span>
                {coachAdvice}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void handleAskCoach()}
                disabled={coachLoading}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-semibold text-emerald-100 transition hover:bg-white/10 active:scale-[0.99] disabled:opacity-60"
              >
                {coachLoading ? "Analyzing match…" : "Get AI Coach Tip"}
              </button>
            )}
            {coachError && <p className="mt-1.5 text-center text-xs text-amber-200/80">{coachError}</p>}
          </div>
        )}

        {/* Primary 1-Tap Instant Retry / Online Rematch + Secondary Actions */}
        <div className="mt-4 flex flex-col gap-2">
          {isOnline ? (
            <>
              {onlineRoom && onlineRoom.myColor !== 0 && (
                <button
                  type="button"
                  disabled={rematchPending || myRematchVoted}
                  onClick={onRequestRematch}
                  className="min-h-[48px] w-full rounded-2xl bg-emerald-500 px-5 text-base font-bold text-slate-950 shadow-lg shadow-emerald-950/50 transition hover:bg-emerald-400 active:scale-[0.98] disabled:opacity-65"
                >
                  {myRematchVoted
                    ? "Waiting for Opponent…"
                    : oppRematchVoted
                      ? "Accept Rematch (Swap Colors)"
                      : rematchPending
                        ? "Requesting…"
                        : "Rematch"}
                </button>
              )}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleShare()}
                  className="min-h-[44px] rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-semibold text-white transition hover:bg-white/10 active:scale-[0.98]"
                >
                  {copied ? "Copied Grid!" : "Share Result"}
                </button>
                <button
                  type="button"
                  onClick={onLeaveOnlineRoom}
                  className="min-h-[44px] rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-semibold text-rose-200 transition hover:bg-white/10 active:scale-[0.98]"
                >
                  Leave Room
                </button>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onPlayAgain}
                className="min-h-[48px] w-full rounded-2xl bg-emerald-500 px-5 text-base font-bold text-slate-950 shadow-lg shadow-emerald-950/50 transition hover:bg-emerald-400 active:scale-[0.98]"
              >
                Play Again
              </button>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => void handleShare()}
                  className="min-h-[44px] rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-semibold text-white transition hover:bg-white/10 active:scale-[0.98]"
                >
                  {copied ? "Copied Grid!" : "Share Result"}
                </button>
                <button
                  type="button"
                  onClick={onOpenLeaderboard}
                  className="min-h-[44px] rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-semibold text-white transition hover:bg-white/10 active:scale-[0.98]"
                >
                  Leaderboard
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
