"use client";

import { useState, type FormEvent } from "react";
import type { OnlineRoomState } from "@/lib/othello/room";

interface OnlineRoomModalProps {
  room: OnlineRoomState | null;
  displayName: string;
  busy: boolean;
  error: string | null;
  onCreateRoom: (name?: string) => Promise<void>;
  onJoinRoom: (code: string, name?: string) => Promise<void>;
  onLeaveRoom: () => void;
  onClose: () => void;
}

export function OnlineRoomModal({
  room,
  displayName,
  busy,
  error,
  onCreateRoom,
  onJoinRoom,
  onLeaveRoom,
  onClose,
}: OnlineRoomModalProps) {
  const [joinCode, setJoinCode] = useState("");
  const [nameInput, setNameInput] = useState(displayName);
  const [copiedType, setCopiedType] = useState<"code" | "link" | null>(null);

  function getInviteUrl(code: string): string {
    if (typeof window === "undefined") return code;
    const url = new URL(window.location.href);
    url.searchParams.set("room", code);
    return url.toString();
  }

  async function handleCopy(type: "code" | "link") {
    if (!room) return;
    const text = type === "code" ? room.code : getInviteUrl(room.code);
    try {
      if (type === "link" && typeof navigator !== "undefined" && typeof navigator.share === "function") {
        await navigator.share({
          title: "Play Othello Online",
          text: `Join my Othello match! Room code: ${room.code}`,
          url: text,
        });
        return;
      }
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        setCopiedType(type);
        setTimeout(() => setCopiedType(null), 2000);
      }
    } catch {
      // User dismissed share sheet or clipboard unavailable
    }
  }

  async function handleJoinSubmit(e: FormEvent) {
    e.preventDefault();
    const cleaned = joinCode.trim().toUpperCase();
    if (!cleaned) return;
    await onJoinRoom(cleaned, nameInput.trim() || undefined);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Online 2-Player Room"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 backdrop-blur-sm sm:items-center"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-sheet-up w-full max-w-md rounded-3xl border border-white/15 bg-[#0f1d17] p-5 text-[#f4f7f5] shadow-2xl">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold">Online 2-Player</h2>
            <p className="text-xs text-emerald-100/65">
              Play a friend on a separate device using a room code or link.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close online lobby"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-sm font-semibold hover:bg-white/10"
          >
            ✕
          </button>
        </div>

        {room ? (
          <div className="mt-4 space-y-3">
            <div className="rounded-2xl border border-emerald-400/25 bg-black/35 p-4 text-center">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300/80">
                Room Code
              </p>
              <p className="mt-1 font-mono text-3xl font-bold tracking-[0.22em] text-white">
                {room.code}
              </p>
              <p className="mt-2 text-xs text-emerald-100/75">
                {room.status === "waiting"
                  ? "Waiting for opponent to join…"
                  : `${room.blackName} (Black) vs ${room.whiteName || "Opponent"} (White)`}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void handleCopy("link")}
                className="min-h-[46px] rounded-2xl bg-emerald-500 px-4 text-xs font-bold text-slate-950 transition hover:bg-emerald-400 active:scale-[0.98]"
              >
                {copiedType === "link" ? "Link Copied!" : "Share Invite Link"}
              </button>
              <button
                type="button"
                onClick={() => void handleCopy("code")}
                className="min-h-[46px] rounded-2xl border border-white/15 bg-white/5 px-4 text-xs font-semibold text-white transition hover:bg-white/10 active:scale-[0.98]"
              >
                {copiedType === "code" ? "Code Copied!" : "Copy Code"}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] rounded-xl border border-white/15 bg-white/5 text-xs font-semibold text-emerald-200 transition hover:bg-white/10"
              >
                Back to Board
              </button>
              <button
                type="button"
                onClick={onLeaveRoom}
                className="min-h-[44px] rounded-xl border border-rose-400/25 bg-rose-950/30 text-xs font-semibold text-rose-200 transition hover:bg-rose-950/50"
              >
                Leave Room
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {/* Optional Display Name */}
            <div>
              <label
                htmlFor="online-player-name"
                className="block text-[11px] font-medium text-emerald-100/70"
              >
                Your Display Name
              </label>
              <input
                id="online-player-name"
                type="text"
                maxLength={24}
                placeholder="Player name (optional)"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-white/15 bg-black/40 px-3 text-sm text-white placeholder:text-white/40 focus:border-emerald-400 focus:outline-none"
              />
            </div>

            {/* Create Room */}
            <button
              type="button"
              disabled={busy}
              onClick={() => void onCreateRoom(nameInput.trim() || undefined)}
              className="min-h-[48px] w-full rounded-2xl bg-emerald-500 px-4 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-950/50 transition hover:bg-emerald-400 active:scale-[0.98] disabled:opacity-55"
            >
              {busy ? "Setting up room…" : "Create New Room"}
            </button>

            <div className="flex items-center gap-3 text-[11px] uppercase tracking-wider text-white/35">
              <span className="h-px flex-1 bg-white/10" />
              or join with code
              <span className="h-px flex-1 bg-white/10" />
            </div>

            {/* Join Room */}
            <form onSubmit={(e) => void handleJoinSubmit(e)} className="flex items-center gap-2">
              <input
                type="text"
                maxLength={8}
                placeholder="e.g. K7M3P9"
                aria-label="Room code"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                className="min-h-[46px] flex-1 rounded-xl border border-white/15 bg-black/40 px-3 font-mono text-sm uppercase tracking-widest text-white placeholder:font-sans placeholder:tracking-normal placeholder:text-white/35 focus:border-emerald-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy || joinCode.trim().length < 4}
                className="min-h-[46px] shrink-0 rounded-xl bg-amber-400 px-4 text-xs font-bold text-slate-950 transition hover:bg-amber-300 active:scale-[0.97] disabled:opacity-45"
              >
                Join
              </button>
            </form>

            {error && (
              <p role="alert" className="rounded-xl border border-rose-400/25 bg-rose-950/40 px-3 py-2 text-xs text-rose-200">
                {error}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
