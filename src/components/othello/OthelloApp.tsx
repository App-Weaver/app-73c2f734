"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SignOutButton } from "@/components/sign-out-button";
import { createHubBridge } from "@/lib/hub-bridge";
import {
  formatReadableDate,
  getLocalDateKey,
  msUntilLocalMidnight,
} from "@/lib/othello/date";
import {
  BLACK,
  CORNERS,
  CUSTOM_ELO_MAX,
  CUSTOM_ELO_MIN,
  DEFAULT_PLAYER_ELO,
  DIFFICULTIES,
  DIFFICULTY_LABELS,
  WHITE,
  X_SQUARES,
  applyMove,
  calculateEloDelta,
  calculateMatchScore,
  chooseAiMove,
  clampElo,
  coordLabel,
  countCorners,
  countDiscs,
  createInitialBoard,
  diagnoseMatch,
  generateDailyBoard,
  getCpuElo,
  getEloTierLabel,
  getLegalMoves,
  hashStringToSeed,
  randomStartingDisc,
  type Board,
  type Difficulty,
  type Disc,
  type GameMode,
  type MoveRecord,
} from "@/lib/othello/engine";
import {
  BOARD_THEMES,
  buildShareText,
  getClosestNextMilestone,
  getDefaultMeta,
  isGrandmasterUnlocked,
  isThemeUnlocked,
  loadGuestIdentity,
  loadMetaProgress,
  recordMatchIntoMeta,
  saveGuestIdentity,
  saveMetaProgress,
  type BoardThemeId,
  type GuestIdentity,
  type MetaProgress,
  type MilestoneStatus,
} from "@/lib/othello/meta";
import {
  playEndSound,
  playFlipCascade,
  playPassSound,
  playPlaceSound,
  triggerHaptic,
} from "@/lib/othello/sound";
import { EndMatchModal } from "./EndMatchModal";
import { LeaderboardDrawer } from "./LeaderboardDrawer";
import { OnlineRoomModal } from "./OnlineRoomModal";
import { OthelloBoard, type BurstEvent } from "./OthelloBoard";
import { ThemesModal } from "./ThemesModal";
import type { OnlineRoomState } from "@/lib/othello/room";

interface ProfileState {
  loaded: boolean;
  signedIn: boolean;
  authConfigured: boolean;
  displayName: string;
}

interface Snapshot {
  board: Board;
  turn: Disc;
  history: MoveRecord[];
  lastMoveIndex: number | null;
}

export function OthelloApp() {
  const [dateKey, setDateKey] = useState<string>(() => getLocalDateKey());
  const [mode, setMode] = useState<GameMode>("classic");
  const [difficulty, setDifficulty] = useState<Difficulty>("tactician");
  const [confirmDifficultyChange, setConfirmDifficultyChange] = useState(false);
  const [humanDisc, setHumanDisc] = useState<Disc>(BLACK);
  const aiDisc: Disc = humanDisc === BLACK ? WHITE : BLACK;

  const [board, setBoard] = useState<Board>(() => createInitialBoard());
  const [turn, setTurn] = useState<Disc>(BLACK);
  const [history, setHistory] = useState<MoveRecord[]>([]);
  const [undoStack, setUndoStack] = useState<Snapshot[]>([]);
  const [lastMoveIndex, setLastMoveIndex] = useState<number | null>(null);
  const [flippedIndices, setFlippedIndices] = useState<number[]>([]);
  const [moveSeq, setMoveSeq] = useState(0);
  const [hintIndex, setHintIndex] = useState<number | null>(null);
  const [shakeLevel, setShakeLevel] = useState<"none" | "sm" | "lg">("none");
  const [burstEvent, setBurstEvent] = useState<BurstEvent | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [gameOver, setGameOver] = useState(false);
  const [showEndModal, setShowEndModal] = useState(false);
  const [matchStartMs, setMatchStartMs] = useState<number>(() => Date.now());
  const [matchDurationSec, setMatchDurationSec] = useState(1);
  const [matchKey, setMatchKey] = useState<string>(() => `m-${Date.now()}`);

  const [meta, setMeta] = useState<MetaProgress>(() => getDefaultMeta());
  const [eloChange, setEloChange] = useState<{
    before: number;
    after: number;
    delta: number;
  } | null>(null);
  const [pendingCustomElo, setPendingCustomElo] = useState<number | null>(null);
  const [nextMilestone, setNextMilestone] = useState<{
    milestone: MilestoneStatus;
    justUnlocked: boolean;
  } | null>(null);

  const [guest, setGuest] = useState<GuestIdentity>({ anonId: "guest-init", displayName: "" });
  const [profile, setProfile] = useState<ProfileState>({
    loaded: false,
    signedIn: false,
    authConfigured: false,
    displayName: "",
  });

  const [scoreSubmitted, setScoreSubmitted] = useState(false);
  const [submittingScore, setSubmittingScore] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [leaderboardOpen, setLeaderboardOpen] = useState(false);
  const [themesOpen, setThemesOpen] = useState(false);

  const [onlineRoom, setOnlineRoom] = useState<OnlineRoomState | null>(null);
  const [onlineModalOpen, setOnlineModalOpen] = useState(false);
  const [onlineBusy, setOnlineBusy] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [onlineSubmittingMove, setOnlineSubmittingMove] = useState(false);
  const [rematchPending, setRematchPending] = useState(false);

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const confirmDiffTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const aiTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bridgeRef = useRef<ReturnType<typeof createHubBridge> | null>(null);
  const streakRef = useRef(0);
  const lastRoomMoveCountRef = useRef<number>(-1);
  const lastRoomStatusRef = useRef<string>("");
  const initialRoomJoinHandledRef = useRef(false);

  const syncRoomUrl = useCallback((code: string | null) => {
    if (typeof window === "undefined") return;
    try {
      const url = new URL(window.location.href);
      if (code) url.searchParams.set("room", code);
      else url.searchParams.delete("room");
      window.history.replaceState({}, "", url.toString());
    } catch {
      // Ignore history API restrictions in embedded sandboxes
    }
  }, []);

  const persistSignedInElo = useCallback(
    (newElo: number) => {
      if (!profile.signedIn) return;
      void fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ elo: newElo }),
      }).catch(() => {
        // Local Elo already saved
      });
    },
    [profile.signedIn],
  );

  const showToast = useCallback((msg: string, duration = 2000) => {
    setToast(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), duration);
  }, []);

  const applyIncomingOnlineRoom = useCallback(
    (nextRoom: OnlineRoomState, playRemoteEffects: boolean) => {
      const prevMoveCount = lastRoomMoveCountRef.current;
      const prevStatus = lastRoomStatusRef.current;
      const isNewMove = playRemoteEffects && nextRoom.moveCount > prevMoveCount && prevMoveCount >= 0;
      const opponentJustJoined =
        playRemoteEffects && prevStatus === "waiting" && nextRoom.status === "playing";
      const rematchStarted =
        playRemoteEffects && prevStatus === "finished" && nextRoom.status === "playing";

      lastRoomMoveCountRef.current = nextRoom.moveCount;
      lastRoomStatusRef.current = nextRoom.status;

      setOnlineRoom(nextRoom);
      setBoard(nextRoom.board);
      setTurn(nextRoom.turn);
      setLastMoveIndex(nextRoom.lastMoveIndex);
      setFlippedIndices(isNewMove ? nextRoom.lastFlips : []);
      setHintIndex(null);

      if (opponentJustJoined) {
        showToast(
          nextRoom.lastPassNotice ||
            `${nextRoom.blackName} goes first (Black)!`,
          2800,
        );
        playPlaceSound(meta.muted, true);
        triggerHaptic([12, 24, 12]);
      }

      if (rematchStarted) {
        setGameOver(false);
        setShowEndModal(false);
        setRematchPending(false);
        setHistory([]);
        setMoveSeq((s) => s + 1);
        showToast("Rematch started — colors swapped!", 2200);
        return;
      }

      if (isNewMove && nextRoom.lastMoveIndex !== null) {
        const placedPlayer = nextRoom.board[nextRoom.lastMoveIndex] as Disc;
        const isCorner = (CORNERS as readonly number[]).includes(nextRoom.lastMoveIndex);
        playPlaceSound(meta.muted, isCorner);
        playFlipCascade(meta.muted, nextRoom.lastFlips.length, 0);
        if (isCorner) {
          triggerHaptic([16, 28, 22]);
          setShakeLevel("lg");
        } else if (nextRoom.lastFlips.length >= 4) {
          triggerHaptic([12, 20, 14]);
          setShakeLevel("sm");
        } else {
          triggerHaptic(10);
          setShakeLevel("none");
        }
        setBurstEvent({
          id: Date.now() + Math.random(),
          originIndex: nextRoom.lastMoveIndex,
          flippedIndices: nextRoom.lastFlips,
          isCorner,
          player: placedPlayer || BLACK,
        });
        setMoveSeq((s) => s + 1);

        if (nextRoom.lastPassNotice) {
          playPassSound(meta.muted);
          showToast(nextRoom.lastPassNotice, 2200);
        }
      }

      if (nextRoom.status === "finished" && prevStatus !== "finished") {
        setGameOver(true);
        const c = countDiscs(nextRoom.board);
        const myDiscs = nextRoom.myColor === WHITE ? c.white : c.black;
        const oppDiscs = nextRoom.myColor === WHITE ? c.black : c.white;
        playEndSound(
          meta.muted,
          myDiscs > oppDiscs ? "win" : myDiscs === oppDiscs ? "draw" : "loss",
        );
        triggerHaptic(myDiscs > oppDiscs ? [20, 40, 20, 40, 35] : [30, 30]);
        if (nextRoom.myColor !== 0) {
          const oppElo =
            nextRoom.myColor === BLACK
              ? nextRoom.whiteElo ?? DEFAULT_PLAYER_ELO
              : nextRoom.blackElo ?? DEFAULT_PLAYER_ELO;
          const outcome: 1 | 0.5 | 0 =
            myDiscs > oppDiscs ? 1 : myDiscs === oppDiscs ? 0.5 : 0;
          setMeta((prev) => {
            const { newElo, delta } = calculateEloDelta(prev.elo, oppElo, outcome);
            const updated: MetaProgress = {
              ...prev,
              elo: newElo,
              peakElo: Math.max(prev.peakElo, newElo),
            };
            saveMetaProgress(updated);
            setEloChange({ before: prev.elo, after: newElo, delta });
            persistSignedInElo(newElo);
            return updated;
          });
        }
        setTimeout(() => setShowEndModal(true), 320);
      } else if (nextRoom.status !== "finished") {
        setGameOver(false);
      }
    },
    [meta.muted, persistSignedInElo, showToast],
  );

  const handleCreateOnlineRoom = useCallback(
    async (nameOverride?: string) => {
      const activeGuest = guest.anonId === "guest-init" ? loadGuestIdentity() : guest;
      if (nameOverride && !profile.signedIn) {
        const updated = { ...activeGuest, displayName: nameOverride };
        setGuest(updated);
        saveGuestIdentity(updated);
      }
      setOnlineBusy(true);
      setOnlineError(null);
      try {
        const res = await fetch("/api/rooms", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            guestId: profile.signedIn ? undefined : activeGuest.anonId,
            displayName: nameOverride || (profile.signedIn ? profile.displayName : activeGuest.displayName),
            elo: meta.elo,
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          room?: OnlineRoomState;
          error?: string;
        } | null;
        if (!res.ok || !data?.room) {
          setOnlineError(data?.error || "Could not create room.");
          return;
        }
        setMode("online");
        setHistory([]);
        setUndoStack([]);
        setShowEndModal(false);
        setGameOver(false);
        lastRoomMoveCountRef.current = data.room.moveCount;
        lastRoomStatusRef.current = data.room.status;
        applyIncomingOnlineRoom(data.room, false);
        syncRoomUrl(data.room.code);
        showToast(`Room ${data.room.code} created — share the link!`, 2400);
      } catch {
        setOnlineError("Network error creating room.");
      } finally {
        setOnlineBusy(false);
      }
    },
    [applyIncomingOnlineRoom, guest, meta.elo, profile.displayName, profile.signedIn, showToast, syncRoomUrl],
  );

  const handleJoinOnlineRoom = useCallback(
    async (code: string, nameOverride?: string) => {
      const cleaned = code.trim().toUpperCase();
      if (!cleaned) return;
      const activeGuest = guest.anonId === "guest-init" ? loadGuestIdentity() : guest;
      if (nameOverride && !profile.signedIn) {
        const updated = { ...activeGuest, displayName: nameOverride };
        setGuest(updated);
        saveGuestIdentity(updated);
      }
      setOnlineBusy(true);
      setOnlineError(null);
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(cleaned)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "join",
            guestId: profile.signedIn ? undefined : activeGuest.anonId,
            displayName: nameOverride || (profile.signedIn ? profile.displayName : activeGuest.displayName),
            elo: meta.elo,
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          room?: OnlineRoomState;
          error?: string;
        } | null;
        if (!res.ok || !data?.room) {
          setOnlineError(data?.error || "Could not join room.");
          return;
        }
        setMode("online");
        setHistory([]);
        setUndoStack([]);
        setShowEndModal(false);
        setGameOver(data.room.status === "finished");
        lastRoomMoveCountRef.current = data.room.moveCount;
        lastRoomStatusRef.current = data.room.status;
        applyIncomingOnlineRoom(data.room, false);
        syncRoomUrl(data.room.code);
        setOnlineModalOpen(false);
        showToast(
          data.room.lastPassNotice ||
            (data.room.myColor === BLACK
              ? `Joined ${data.room.code} — you go first (Black)!`
              : data.room.myColor === WHITE
                ? `Joined ${data.room.code} as White!`
                : `Reconnected to room ${data.room.code}`),
          2600,
        );
      } catch {
        setOnlineError("Network error joining room.");
      } finally {
        setOnlineBusy(false);
      }
    },
    [applyIncomingOnlineRoom, guest, meta.elo, profile.displayName, profile.signedIn, showToast, syncRoomUrl],
  );

  // Hydrate client-side meta, guest identity, Hub bridge, profile, and ?room= deep link
  useEffect(() => {
    const bridge = createHubBridge();
    bridgeRef.current = bridge;

    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      setMeta(loadMetaProgress());
      setGuest(loadGuestIdentity());
      const hasRoomParam =
        typeof window !== "undefined" &&
        Boolean(new URLSearchParams(window.location.search).get("room"));
      if (!hasRoomParam) {
        const rolled = randomStartingDisc();
        setHumanDisc(rolled);
        showToast(
          rolled === BLACK
            ? "Coin flip: You go first (Black)"
            : "Coin flip: CPU goes first (Black)",
          2000,
        );
      }
    });
    void fetch("/api/profile", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            signedIn?: boolean;
            authConfigured?: boolean;
            user?: { displayName?: string; elo?: number } | null;
          } | null,
        ) => {
          if (!active || !data) return;
          setProfile({
            loaded: true,
            signedIn: Boolean(data.signedIn),
            authConfigured: Boolean(data.authConfigured),
            displayName: data.user?.displayName || "",
          });
          if (data.signedIn && typeof data.user?.elo === "number") {
            const serverElo = clampElo(data.user.elo);
            setMeta((prev) => {
              const updated = {
                ...prev,
                elo: serverElo,
                peakElo: Math.max(prev.peakElo, serverElo),
              };
              saveMetaProgress(updated);
              return updated;
            });
          }
        },
      )
      .catch(() => {
        if (active) setProfile((p) => ({ ...p, loaded: true }));
      });

    return () => {
      active = false;
      bridge.destroy();
      bridgeRef.current = null;
      if (aiTimerRef.current) clearTimeout(aiTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (confirmDiffTimerRef.current) clearTimeout(confirmDiffTimerRef.current);
    };
  }, [showToast]);

  // Auto-join ?room=CODE invite links once on initial mount
  useEffect(() => {
    if (initialRoomJoinHandledRef.current || typeof window === "undefined") return;
    initialRoomJoinHandledRef.current = true;
    const roomParam = new URLSearchParams(window.location.search).get("room");
    if (roomParam && /^[A-Za-z0-9]{4,10}$/.test(roomParam.trim())) {
      const code = roomParam.trim();
      void Promise.resolve().then(() => handleJoinOnlineRoom(code));
    }
  }, [handleJoinOnlineRoom]);

  // Start a new match cleanly (<100ms instant reset)
  const startMatch = useCallback(
    (nextMode: GameMode, nextDiff: Difficulty, activeDateKey: string) => {
      if (aiTimerRef.current) {
        clearTimeout(aiTimerRef.current);
        aiTimerRef.current = null;
      }
      if (confirmDiffTimerRef.current) {
        clearTimeout(confirmDiffTimerRef.current);
        confirmDiffTimerRef.current = null;
      }
      setConfirmDifficultyChange(false);
      setPendingCustomElo(null);
      setEloChange(null);
      const nextBoard =
        nextMode === "daily" ? generateDailyBoard(activeDateKey).board : createInitialBoard();
      const nextHumanDisc: Disc =
        nextMode === "classic" || nextMode === "daily" ? randomStartingDisc() : BLACK;

      setMode(nextMode);
      setDifficulty(nextDiff);
      setHumanDisc(nextHumanDisc);
      setBoard(nextBoard);
      setTurn(BLACK);
      setHistory([]);
      setUndoStack([]);
      setLastMoveIndex(null);
      setFlippedIndices([]);
      setHintIndex(null);
      setShakeLevel("none");
      setGameOver(false);
      setShowEndModal(false);
      setScoreSubmitted(false);
      setSubmitError(null);
      setNextMilestone(null);
      setMatchStartMs(Date.now());
      setMatchKey(`m-${Date.now().toString(36)}`);
      streakRef.current = 0;
      setMoveSeq((s) => s + 1);
      if (nextMode === "classic" || nextMode === "daily") {
        showToast(
          nextHumanDisc === BLACK
            ? "Coin flip: You go first (Black)"
            : "Coin flip: CPU goes first (Black)",
          2000,
        );
      }
      if (nextMode !== "online") {
        setOnlineRoom(null);
        setOnlineError(null);
        lastRoomMoveCountRef.current = -1;
        lastRoomStatusRef.current = "";
        syncRoomUrl(null);
      }
    },
    [showToast, syncRoomUrl],
  );

  // Poll active Online room every 1.5s (and immediately on tab focus)
  useEffect(() => {
    if (mode !== "online" || !onlineRoom) return;
    let active = true;
    const roomCode = onlineRoom.code;
    const guestParam = guest.anonId;

    const pollRoom = async () => {
      if (!active || document.visibilityState === "hidden") return;
      try {
        const qs = new URLSearchParams();
        if (guestParam && guestParam !== "guest-init") qs.set("guestId", guestParam);
        const res = await fetch(
          `/api/rooms/${encodeURIComponent(roomCode)}?${qs.toString()}`,
          { cache: "no-store" },
        );
        const data = (await res.json().catch(() => null)) as {
          room?: OnlineRoomState;
        } | null;
        if (!active || !res.ok || !data?.room) return;
        applyIncomingOnlineRoom(data.room, true);
      } catch {
        // Silent retry on next poll tick
      }
    };

    const interval = setInterval(() => {
      void pollRoom();
    }, 1500);
    const onFocus = () => void pollRoom();
    const onVisibility = () => {
      if (document.visibilityState === "visible") void pollRoom();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [applyIncomingOnlineRoom, guest.anonId, mode, onlineRoom]);

  // Local-midnight rollover detection (load, tab focus, visibilitychange, scheduled timer)
  useEffect(() => {
    const checkDateRollover = () => {
      const latest = getLocalDateKey();
      setDateKey((prev) => {
        if (prev !== latest) {
          if (mode === "daily") {
            startMatch("daily", "master", latest);
            showToast(`New Daily Board for ${formatReadableDate(latest)}!`, 2800);
          }
          return latest;
        }
        return prev;
      });
    };

    checkDateRollover();
    const timer = setTimeout(checkDateRollover, msUntilLocalMidnight());

    const onFocus = () => checkDateRollover();
    const onVisibility = () => {
      if (document.visibilityState === "visible") checkDateRollover();
    };

    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [dateKey, mode, startMatch, showToast]);

  const activeTheme = useMemo(
    () => BOARD_THEMES.find((t) => t.id === meta.selectedTheme) ?? BOARD_THEMES[0],
    [meta.selectedTheme],
  );

  const counts = useMemo(() => countDiscs(board), [board]);
  const playerDiscs = humanDisc === BLACK ? counts.black : counts.white;
  const cpuDiscs = humanDisc === BLACK ? counts.white : counts.black;
  const playerCorners = useMemo(() => countCorners(board, humanDisc), [board, humanDisc]);
  const cpuCorners = useMemo(() => countCorners(board, aiDisc), [board, aiDisc]);
  const legalMoves = useMemo(
    () => (gameOver ? [] : getLegalMoves(board, turn)),
    [board, turn, gameOver],
  );

  const maxPlayerFlip = useMemo(() => {
    let max = 0;
    for (const m of history) {
      if (m.player === humanDisc && m.flips.length > max) max = m.flips.length;
    }
    return max;
  }, [history, humanDisc]);

  const activeCpuElo = useMemo(
    () => getCpuElo(mode === "daily" ? "master" : difficulty, meta.customCpuElo),
    [difficulty, meta.customCpuElo, mode],
  );

  const matchScore = useMemo(
    () =>
      calculateMatchScore({
        playerDiscs,
        aiDiscs: cpuDiscs,
        corners: playerCorners,
        maxFlip: maxPlayerFlip,
        difficulty: mode === "daily" ? "master" : difficulty,
        mode,
        customElo: meta.customCpuElo,
      }),
    [playerDiscs, cpuDiscs, playerCorners, maxPlayerFlip, difficulty, mode, meta.customCpuElo],
  );

  const diagnosis = useMemo(
    () =>
      diagnoseMatch(
        board,
        history,
        mode === "online" && onlineRoom?.myColor === WHITE
          ? WHITE
          : mode === "local2p"
            ? BLACK
            : humanDisc,
      ),
    [board, history, humanDisc, mode, onlineRoom?.myColor],
  );

  const activeDisplayName = profile.signedIn ? profile.displayName : guest.displayName;

  const submitScoreToServer = useCallback(
    async (params: {
      nameOverride?: string;
      finalBoard: Board;
      finalHistory: MoveRecord[];
      finalDurationSec: number;
      activeMode: GameMode;
      activeDiff: Difficulty;
      activeDate: string;
    }) => {
      if (params.activeMode === "local2p" || params.activeMode === "online") return;
      const finalCounts = countDiscs(params.finalBoard);
      const finalPlayerDiscs = humanDisc === BLACK ? finalCounts.black : finalCounts.white;
      const finalAiDiscs = humanDisc === BLACK ? finalCounts.white : finalCounts.black;
      const finalCorners = countCorners(params.finalBoard, humanDisc);
      let finalMaxFlip = 0;
      for (const m of params.finalHistory) {
        if (m.player === humanDisc && m.flips.length > finalMaxFlip) finalMaxFlip = m.flips.length;
      }
      const finalScore = calculateMatchScore({
        playerDiscs: finalPlayerDiscs,
        aiDiscs: finalAiDiscs,
        corners: finalCorners,
        maxFlip: finalMaxFlip,
        difficulty: params.activeMode === "daily" ? "master" : params.activeDiff,
        mode: params.activeMode,
        customElo: meta.customCpuElo,
      });

      const resolvedName = (params.nameOverride ?? activeDisplayName).trim();
      if (!profile.signedIn && !resolvedName) return;

      setSubmittingScore(true);
      setSubmitError(null);
      try {
        const res = await fetch("/api/leaderboard", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: params.activeMode === "daily" ? "daily" : "classic",
            dateKey: params.activeDate,
            guestId: profile.signedIn ? undefined : guest.anonId,
            displayName: resolvedName || undefined,
            score: finalScore,
            playerDiscs: finalPlayerDiscs,
            aiDiscs: finalAiDiscs,
            difficulty: params.activeMode === "daily" ? "master" : params.activeDiff,
            corners: finalCorners,
            maxFlip: finalMaxFlip,
            moves: Math.max(1, params.finalHistory.length),
            durationSec: params.finalDurationSec,
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean;
          error?: string;
        } | null;
        if (res.ok && data?.ok) {
          setScoreSubmitted(true);
        } else if (res.status !== 503) {
          setSubmitError(data?.error || "Could not post score.");
        }
      } catch {
        setSubmitError("Could not reach leaderboard.");
      } finally {
        setSubmittingScore(false);
      }
    },
    [activeDisplayName, guest.anonId, humanDisc, meta.customCpuElo, profile.signedIn],
  );

  // Finalize game when neither player has a legal move
  const finalizeGame = useCallback(
    (finalBoard: Board, finalHistory: MoveRecord[]) => {
      const durationSec = Math.max(1, Math.round((Date.now() - matchStartMs) / 1000));
      setMatchDurationSec(durationSec);
      setGameOver(true);

      const finalCounts = countDiscs(finalBoard);
      const finalPlayerDiscs =
        mode === "local2p"
          ? finalCounts.black
          : humanDisc === BLACK
            ? finalCounts.black
            : finalCounts.white;
      const finalAiDiscs =
        mode === "local2p"
          ? finalCounts.white
          : humanDisc === BLACK
            ? finalCounts.white
            : finalCounts.black;
      const won = finalPlayerDiscs > finalAiDiscs;
      const draw = finalPlayerDiscs === finalAiDiscs;
      const finalCorners = countCorners(finalBoard, humanDisc);
      let finalMaxFlip = 0;
      for (const m of finalHistory) {
        if (m.player === humanDisc && m.flips.length > finalMaxFlip) finalMaxFlip = m.flips.length;
      }

      playEndSound(meta.muted, won ? "win" : draw ? "draw" : "loss");
      triggerHaptic(won ? [20, 40, 20, 40, 35] : [30, 30]);

      if (mode !== "local2p" && mode !== "online") {
        const effectiveDiff: Difficulty = mode === "daily" ? "master" : difficulty;
        const oppElo = getCpuElo(effectiveDiff, meta.customCpuElo);
        const outcome: 1 | 0.5 | 0 = won ? 1 : draw ? 0.5 : 0;
        const finalScore = calculateMatchScore({
          playerDiscs: finalPlayerDiscs,
          aiDiscs: finalAiDiscs,
          corners: finalCorners,
          maxFlip: finalMaxFlip,
          difficulty: effectiveDiff,
          mode,
          customElo: meta.customCpuElo,
        });

        setMeta((prev) => {
          const wasGmUnlocked = isGrandmasterUnlocked(prev);
          const { newElo, delta } = calculateEloDelta(prev.elo, oppElo, outcome);
          const updated = recordMatchIntoMeta(prev, {
            won,
            difficulty: effectiveDiff,
            isDaily: mode === "daily",
            dateKey,
            corners: finalCorners,
            maxFlip: finalMaxFlip,
            score: finalScore,
            newElo,
          });
          saveMetaProgress(updated);
          setEloChange({ before: prev.elo, after: newElo, delta });
          persistSignedInElo(newElo);
          setNextMilestone(getClosestNextMilestone(prev, updated));
          if (!wasGmUnlocked && isGrandmasterUnlocked(updated)) {
            showToast("Grandmaster difficulty unlocked!", 3200);
          }
          return updated;
        });

        if (mode === "daily") {
          void bridgeRef.current?.reportProgress({
            date: dateKey,
            status: "solved",
            summaryNote: `${finalPlayerDiscs}–${finalAiDiscs} • Score ${finalScore}`,
            metrics: {
              score: finalScore,
              moves: finalHistory.length,
              solveSeconds: durationSec,
              medal: won ? (finalCorners >= 3 ? "gold" : "silver") : "bronze",
            },
            updatedAt: new Date().toISOString(),
          });
        }

        void bridgeRef.current?.notifyBreakPoint("game_over");

        if (profile.signedIn || guest.displayName.trim()) {
          void submitScoreToServer({
            finalBoard,
            finalHistory,
            finalDurationSec: durationSec,
            activeMode: mode,
            activeDiff: difficulty,
            activeDate: dateKey,
          });
        }
      }

      setTimeout(() => setShowEndModal(true), 320);
    },
    [
      dateKey,
      difficulty,
      guest.displayName,
      humanDisc,
      matchStartMs,
      meta.customCpuElo,
      meta.muted,
      mode,
      persistSignedInElo,
      profile.signedIn,
      showToast,
      submitScoreToServer,
    ],
  );

  const commitMove = useCallback(
    (index: number, player: Disc, currentBoard: Board, currentHistory: MoveRecord[]) => {
      const applied = applyMove(currentBoard, index, player);
      if (!applied) return;

      const { board: nextBoard, flips } = applied;
      const nextCounts = countDiscs(nextBoard);
      const isCorner = (CORNERS as readonly number[]).includes(index);
      const isXSquare = (X_SQUARES as readonly number[]).includes(index);

      const record: MoveRecord = {
        moveNumber: currentHistory.length + 1,
        player,
        index,
        flips,
        blackCount: nextCounts.black,
        whiteCount: nextCounts.white,
        wasCorner: isCorner,
        wasXSquare: isXSquare,
      };
      const nextHistory = [...currentHistory, record];

      // Tactile feedback: sound, haptics, particles, shake
      const isHumanMove = mode === "local2p" || player === humanDisc;
      if (isHumanMove) {
        streakRef.current = flips.length >= 3 || isCorner ? streakRef.current + 1 : 0;
      }
      playPlaceSound(meta.muted, isCorner);
      playFlipCascade(meta.muted, flips.length, isHumanMove ? streakRef.current : 0);
      if (isCorner) {
        triggerHaptic([16, 28, 22]);
        setShakeLevel("lg");
        showToast(isHumanMove ? "Corner Seized! +45" : "CPU took a corner", 1500);
      } else if (flips.length >= 4) {
        triggerHaptic([12, 20, 14]);
        setShakeLevel("sm");
        if (isHumanMove) showToast(`+${flips.length} Chain Flip!`, 1200);
      } else {
        triggerHaptic(10);
        setShakeLevel("none");
      }

      setBurstEvent({
        id: Date.now() + Math.random(),
        originIndex: index,
        flippedIndices: flips,
        isCorner,
        player,
      });

      setBoard(nextBoard);
      setHistory(nextHistory);
      setLastMoveIndex(index);
      setFlippedIndices(flips);
      setHintIndex(null);
      setMoveSeq((s) => s + 1);

      const opponent: Disc = player === BLACK ? WHITE : BLACK;
      const oppMoves = getLegalMoves(nextBoard, opponent);
      if (oppMoves.length > 0) {
        setTurn(opponent);
        return;
      }

      // Opponent has no moves — check if current player can continue
      const selfMoves = getLegalMoves(nextBoard, player);
      if (selfMoves.length > 0) {
        const passRecord: MoveRecord = {
          moveNumber: nextHistory.length + 1,
          player: opponent,
          index: -1,
          flips: [],
          blackCount: nextCounts.black,
          whiteCount: nextCounts.white,
          wasCorner: false,
          wasXSquare: false,
        };
        setHistory([...nextHistory, passRecord]);
        playPassSound(meta.muted);
        showToast(
          mode === "local2p"
            ? opponent === WHITE
              ? "White has no moves — Black goes again!"
              : "Black has no moves — White goes again!"
            : opponent === aiDisc
              ? "CPU passed — your turn again!"
              : "No legal moves — CPU goes again",
          1900,
        );
        setTurn(player);
        return;
      }

      // Neither player can move — match over
      finalizeGame(nextBoard, nextHistory);
    },
    [aiDisc, finalizeGame, humanDisc, meta.muted, mode, showToast],
  );

  const aiThinking = !gameOver && (mode === "classic" || mode === "daily") && turn === aiDisc;

  // Trigger CPU move when it's CPU's turn in Classic / Daily mode
  useEffect(() => {
    if (!aiThinking) return;

    const effectiveDifficulty: Difficulty = mode === "daily" ? "master" : difficulty;
    const delayMs =
      effectiveDifficulty === "grandmaster" ||
      (effectiveDifficulty === "custom" && meta.customCpuElo >= 1900)
        ? 360
        : 300;

    aiTimerRef.current = setTimeout(() => {
      const seed =
        mode === "daily"
          ? hashStringToSeed(`${dateKey}:ply:${history.length}`)
          : undefined;
      const move = chooseAiMove(
        board,
        aiDisc,
        effectiveDifficulty,
        seed,
        effectiveDifficulty === "custom" ? meta.customCpuElo : undefined,
      );
      if (move) {
        commitMove(move.index, aiDisc, board, history);
      }
    }, delayMs);

    return () => {
      if (aiTimerRef.current) {
        clearTimeout(aiTimerRef.current);
        aiTimerRef.current = null;
      }
    };
  }, [aiDisc, aiThinking, board, commitMove, dateKey, difficulty, history, meta.customCpuElo, mode]);

  const handleOnlineMove = useCallback(
    async (index: number) => {
      if (!onlineRoom || onlineSubmittingMove) return;
      if (onlineRoom.status !== "playing" || onlineRoom.turn !== onlineRoom.myColor) return;

      setOnlineSubmittingMove(true);
      try {
        const res = await fetch(`/api/rooms/${encodeURIComponent(onlineRoom.code)}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "move",
            index,
            guestId: profile.signedIn ? undefined : guest.anonId,
          }),
        });
        const data = (await res.json().catch(() => null)) as {
          room?: OnlineRoomState;
          error?: string;
        } | null;
        if (res.ok && data?.room) {
          applyIncomingOnlineRoom(data.room, true);
        } else if (data?.error) {
          showToast(data.error, 1600);
        }
      } catch {
        showToast("Connection hiccup — try tapping again.", 1600);
      } finally {
        setOnlineSubmittingMove(false);
      }
    },
    [applyIncomingOnlineRoom, guest.anonId, onlineRoom, onlineSubmittingMove, profile.signedIn, showToast],
  );

  const handleRequestRematch = useCallback(async () => {
    if (!onlineRoom || rematchPending) return;
    setRematchPending(true);
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(onlineRoom.code)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "rematch",
          guestId: profile.signedIn ? undefined : guest.anonId,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        room?: OnlineRoomState;
      } | null;
      if (res.ok && data?.room) {
        applyIncomingOnlineRoom(data.room, true);
      }
    } finally {
      setRematchPending(false);
    }
  }, [applyIncomingOnlineRoom, guest.anonId, onlineRoom, profile.signedIn, rematchPending]);

  const handleCellSelect = useCallback(
    (index: number) => {
      if (gameOver || aiThinking) return;
      if (mode === "online") {
        void handleOnlineMove(index);
        return;
      }
      if (mode !== "local2p" && turn !== humanDisc) return;

      if (confirmDifficultyChange) {
        setConfirmDifficultyChange(false);
        if (confirmDiffTimerRef.current) {
          clearTimeout(confirmDiffTimerRef.current);
          confirmDiffTimerRef.current = null;
        }
      }

      // Save undo snapshot before human move
      setUndoStack((prev) => [
        ...prev.slice(-15),
        { board: board.slice(), turn, history: history.slice(), lastMoveIndex },
      ]);
      commitMove(index, turn, board, history);
    },
    [
      aiThinking,
      board,
      commitMove,
      confirmDifficultyChange,
      gameOver,
      handleOnlineMove,
      history,
      humanDisc,
      lastMoveIndex,
      mode,
      turn,
    ],
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0 || aiThinking) return;
    const prev = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setBoard(prev.board);
    setTurn(prev.turn);
    setHistory(prev.history);
    setLastMoveIndex(prev.lastMoveIndex);
    setFlippedIndices([]);
    setHintIndex(null);
    setGameOver(false);
    setShowEndModal(false);
    setMoveSeq((s) => s + 1);
    triggerHaptic(8);
  }, [aiThinking, undoStack]);

  const handleHint = useCallback(() => {
    if (gameOver || aiThinking || legalMoves.length === 0) return;
    const best = chooseAiMove(board, turn, "master");
    if (best) {
      setHintIndex(best.index);
      const isCorner = (CORNERS as readonly number[]).includes(best.index);
      showToast(
        isCorner
          ? `Tip: Seize corner ${coordLabel(best.index)}!`
          : `Best line: ${coordLabel(best.index)} (+${best.flips.length})`,
        1800,
      );
      triggerHaptic(8);
    }
  }, [aiThinking, board, gameOver, legalMoves.length, showToast, turn]);

  const handleToggleMute = useCallback(() => {
    setMeta((prev) => {
      const next = { ...prev, muted: !prev.muted };
      saveMetaProgress(next);
      return next;
    });
  }, []);

  const handleSelectTheme = useCallback((themeId: BoardThemeId) => {
    setMeta((prev) => {
      if (!isThemeUnlocked(themeId, prev)) return prev;
      const next = { ...prev, selectedTheme: themeId };
      saveMetaProgress(next);
      return next;
    });
  }, []);

  const handleUpdateDisplayName = useCallback(
    async (newName: string): Promise<string | null> => {
      const trimmed = newName.trim();
      if (!trimmed || trimmed.length > 24) {
        return "Display name must be 1–24 characters.";
      }

      if (profile.signedIn) {
        try {
          const res = await fetch("/api/profile", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ displayName: trimmed }),
          });
          const data = (await res.json().catch(() => null)) as {
            ok?: boolean;
            displayName?: string;
            error?: string;
          } | null;
          if (!res.ok || !data?.ok) {
            return data?.error || "Could not update display name.";
          }
          setProfile((p) => ({ ...p, displayName: data.displayName || trimmed }));
          return null;
        } catch {
          return "Network error updating display name.";
        }
      } else {
        const updatedGuest: GuestIdentity = { ...guest, displayName: trimmed };
        setGuest(updatedGuest);
        saveGuestIdentity(updatedGuest);
        try {
          await fetch("/api/leaderboard", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ guestId: updatedGuest.anonId, displayName: trimmed }),
          });
        } catch {
          // Local save already succeeded
        }
        return null;
      }
    },
    [guest, profile.signedIn],
  );

  const handleSubmitGuestScore = useCallback(
    async (name: string) => {
      const updatedGuest: GuestIdentity = { ...guest, displayName: name };
      setGuest(updatedGuest);
      saveGuestIdentity(updatedGuest);
      await submitScoreToServer({
        nameOverride: name,
        finalBoard: board,
        finalHistory: history,
        finalDurationSec: matchDurationSec,
        activeMode: mode,
        activeDiff: difficulty,
        activeDate: dateKey,
      });
    },
    [board, dateKey, difficulty, guest, history, matchDurationSec, mode, submitScoreToServer],
  );

  const grandmasterUnlocked = isGrandmasterUnlocked(meta);
  const availableDifficulties: readonly Difficulty[] = grandmasterUnlocked
    ? DIFFICULTIES
    : (["casual", "tactician", "master", "custom"] as const);
  const currentDiffIndex = Math.max(0, availableDifficulties.indexOf(difficulty));
  const nextDifficulty: Difficulty =
    availableDifficulties[(currentDiffIndex + 1) % availableDifficulties.length];
  const hasHumanMoved = history.some((m) => m.player === humanDisc);
  const displayedCustomElo = pendingCustomElo ?? meta.customCpuElo;

  const handleAdjustCustomElo = useCallback(
    (nextVal: number) => {
      const clamped = clampElo(nextVal, CUSTOM_ELO_MIN, CUSTOM_ELO_MAX);
      if (mode === "classic" && !gameOver && hasHumanMoved) {
        setPendingCustomElo(clamped);
        return;
      }
      setPendingCustomElo(null);
      setMeta((prev) => {
        const updated = { ...prev, customCpuElo: clamped };
        saveMetaProgress(updated);
        return updated;
      });
    },
    [gameOver, hasHumanMoved, mode],
  );

  const handleApplyPendingCustomElo = useCallback(() => {
    if (pendingCustomElo === null) return;
    const clamped = clampElo(pendingCustomElo, CUSTOM_ELO_MIN, CUSTOM_ELO_MAX);
    setMeta((prev) => {
      const updated = { ...prev, customCpuElo: clamped };
      saveMetaProgress(updated);
      return updated;
    });
    setPendingCustomElo(null);
    triggerHaptic(10);
    startMatch("classic", "custom", dateKey);
    showToast(`Custom CPU set to ${clamped} Elo`, 2000);
  }, [dateKey, pendingCustomElo, showToast, startMatch]);

  const handleCycleDifficulty = useCallback(() => {
    const needsConfirm = mode === "classic" && !gameOver && hasHumanMoved;
    if (needsConfirm && !confirmDifficultyChange) {
      setConfirmDifficultyChange(true);
      triggerHaptic(8);
      if (confirmDiffTimerRef.current) clearTimeout(confirmDiffTimerRef.current);
      confirmDiffTimerRef.current = setTimeout(() => {
        setConfirmDifficultyChange(false);
        confirmDiffTimerRef.current = null;
      }, 3200);
      showToast(
        `Tap again to switch to ${DIFFICULTY_LABELS[nextDifficulty]} (starts new match)`,
        2600,
      );
      return;
    }

    if (confirmDiffTimerRef.current) {
      clearTimeout(confirmDiffTimerRef.current);
      confirmDiffTimerRef.current = null;
    }
    setConfirmDifficultyChange(false);
    triggerHaptic(10);
    startMatch("classic", nextDifficulty, dateKey);
    if (!grandmasterUnlocked && difficulty === "master" && nextDifficulty === "custom") {
      showToast("Custom Elo CPU — beat Master to unlock Grandmaster!", 2800);
    }
  }, [
    confirmDifficultyChange,
    dateKey,
    difficulty,
    gameOver,
    grandmasterUnlocked,
    hasHumanMoved,
    mode,
    nextDifficulty,
    showToast,
    startMatch,
  ]);

  const canInteract =
    mode === "online"
      ? Boolean(
          onlineRoom &&
            onlineRoom.status === "playing" &&
            onlineRoom.myColor !== 0 &&
            onlineRoom.turn === onlineRoom.myColor &&
            !onlineSubmittingMove,
        )
      : !gameOver && !aiThinking && (mode === "local2p" || turn === humanDisc);
  const totalDiscs = counts.black + counts.white;
  const blackPct = totalDiscs > 0 ? (counts.black / totalDiscs) * 100 : 50;

  const shareText = useMemo(
    () =>
      buildShareText({
        isDaily: mode === "daily",
        dateKey,
        board,
        playerDiscs,
        aiDiscs: cpuDiscs,
        score: matchScore,
        corners: playerCorners,
        humanDisc,
      }),
    [board, cpuDiscs, dateKey, humanDisc, matchScore, mode, playerCorners, playerDiscs],
  );

  const coachSummary = useMemo(() => {
    const recentMoves = history
      .slice(-10)
      .map((m) => `${m.player === BLACK ? "B" : "W"}:${coordLabel(m.index)}(+${m.flips.length})`)
      .join(", ");
    const playerColorName = humanDisc === BLACK ? "Black" : "White";
    return `Othello match (${mode}, vs ${DIFFICULTY_LABELS[difficulty]} CPU). Player played ${playerColorName}. Final score: Player ${playerDiscs} vs CPU ${cpuDiscs}. Player corners: ${playerCorners}/4, CPU corners: ${cpuCorners}/4. Biggest player flip: ${maxPlayerFlip}. Diagnosis: ${diagnosis.headline}. Last moves: ${recentMoves}`;
  }, [
    cpuCorners,
    cpuDiscs,
    diagnosis.headline,
    difficulty,
    history,
    humanDisc,
    maxPlayerFlip,
    mode,
    playerCorners,
    playerDiscs,
  ]);

  return (
    <main className="relative flex min-h-dvh w-full flex-col items-center justify-between bg-[radial-gradient(ellipse_at_top,_#122b21_0%,_#0a1410_62%)] px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-[max(0.75rem,env(safe-area-inset-top))] text-[#f4f7f5]">
      {/* Top Compact HUD */}
      <header className="flex w-full max-w-[440px] items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-800/90 shadow ring-1 ring-emerald-400/30"
          >
            <span className="h-4 w-4 rounded-full bg-gradient-to-r from-slate-950 from-50% to-stone-100 to-50% ring-1 ring-amber-300/60" />
          </span>
          <div>
            <div className="flex items-center gap-1.5">
              <h1 className="text-base font-bold leading-none tracking-tight text-white">
                Othello
              </h1>
              <span
                title={`Your Elo rating (Peak: ${meta.peakElo})`}
                className="rounded-md border border-amber-300/25 bg-amber-400/10 px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none text-amber-200"
              >
                {meta.elo} Elo
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-emerald-200/70">
              {mode === "daily"
                ? `Daily • ${formatReadableDate(dateKey)}`
                : mode === "local2p"
                  ? "Pass & Play"
                  : mode === "online"
                    ? onlineRoom
                      ? `Online • Room ${onlineRoom.code}`
                      : "Online 2-Player"
                    : `vs ${DIFFICULTY_LABELS[difficulty]} CPU (${activeCpuElo})`}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setThemesOpen(true)}
            aria-label="Boards and mastery"
            title="Boards & Mastery"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-sm transition hover:bg-white/10 active:scale-95"
          >
            ◆
          </button>
          <button
            type="button"
            onClick={() => setLeaderboardOpen(true)}
            aria-label="Open leaderboard"
            title="Leaderboard"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-sm transition hover:bg-white/10 active:scale-95"
          >
            🏆
          </button>
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={meta.muted ? "Unmute sound" : "Mute sound"}
            title={meta.muted ? "Unmute sound" : "Mute sound"}
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-sm transition hover:bg-white/10 active:scale-95"
          >
            {meta.muted ? "🔇" : "🔊"}
          </button>
          {profile.signedIn ? (
            <SignOutButton className="flex h-11 items-center rounded-xl border border-white/10 bg-white/5 px-2.5 text-xs font-medium text-emerald-100 transition hover:bg-white/10 active:scale-95" />
          ) : profile.authConfigured ? (
            <Link
              href="/auth"
              className="flex h-11 items-center rounded-xl border border-emerald-400/30 bg-emerald-900/50 px-3 text-xs font-semibold text-emerald-200 transition hover:bg-emerald-800/60 active:scale-95"
            >
              Sign in
            </Link>
          ) : null}
        </div>
      </header>

      {/* Score & Turn Tug-of-War Bar */}
      <section
        aria-label="Match scoreboard"
        className="mt-2 w-full max-w-[440px] rounded-2xl border border-white/10 bg-black/30 px-3.5 py-2.5 backdrop-blur-sm"
      >
        <div className="flex items-center justify-between gap-3">
          {/* Black (Player / P1) */}
          <div
            className={`flex items-center gap-2 rounded-xl px-2 py-1 transition ${
              !gameOver && turn === BLACK
                ? "bg-emerald-500/15 ring-1 ring-emerald-400/50"
                : "opacity-75"
            }`}
          >
            <span className="h-5 w-5 rounded-full border border-slate-500 bg-gradient-to-br from-slate-700 to-black shadow" />
            <div>
              <div className="flex items-baseline gap-1.5">
                <span className="font-mono text-lg font-bold leading-none text-white">
                  {counts.black}
                </span>
                <span className="max-w-[78px] truncate text-[11px] font-medium text-emerald-200/80">
                  {mode === "online" && onlineRoom
                    ? onlineRoom.myColor === BLACK
                      ? `${onlineRoom.blackName} (You)`
                      : onlineRoom.blackName
                    : mode === "local2p"
                      ? "Black"
                      : humanDisc === BLACK
                        ? "You"
                        : "CPU"}
                </span>
              </div>
              {mode !== "local2p" && (
                <div className="mt-0.5 font-mono text-[10px] leading-none text-amber-200/70">
                  {mode === "online" && onlineRoom
                    ? `${onlineRoom.blackElo} Elo`
                    : `${humanDisc === BLACK ? meta.elo : activeCpuElo} Elo`}
                </div>
              )}
            </div>
          </div>

          {/* Center Status Pill */}
          <div className="flex flex-col items-center">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-300/90">
              {mode === "online" && onlineRoom
                ? onlineRoom.status === "waiting"
                  ? "Waiting…"
                  : onlineRoom.status === "finished"
                    ? counts.black > counts.white
                      ? `${onlineRoom.blackName} Wins`
                      : counts.black === counts.white
                        ? "Draw"
                        : `${onlineRoom.whiteName || "White"} Wins`
                    : onlineRoom.turn === onlineRoom.myColor
                      ? "Your turn"
                      : `${onlineRoom.turn === BLACK ? onlineRoom.blackName : onlineRoom.whiteName || "Opponent"}'s turn`
                : gameOver
                  ? mode === "local2p"
                    ? counts.black > counts.white
                      ? "Black Wins"
                      : counts.black === counts.white
                        ? "Draw"
                        : "White Wins"
                    : playerDiscs > cpuDiscs
                      ? "Victory"
                      : playerDiscs === cpuDiscs
                        ? "Draw"
                        : "Defeat"
                  : aiThinking
                    ? "CPU thinking…"
                    : mode === "local2p"
                      ? turn === BLACK
                        ? "Black's turn"
                        : "White's turn"
                      : "Your turn"}
            </span>
            {/* 4 Corner Control Pips */}
            <div className="mt-1 flex items-center gap-1" title="Corner control">
              {CORNERS.map((idx) => (
                <span
                  key={idx}
                  className={`h-2 w-2 rotate-45 rounded-[1px] border transition-colors ${
                    board[idx] === BLACK
                      ? "border-emerald-300 bg-slate-950"
                      : board[idx] === WHITE
                        ? "border-amber-300 bg-white"
                        : "border-white/25 bg-transparent"
                  }`}
                />
              ))}
            </div>
          </div>

          {/* White (AI / P2) */}
          <div
            className={`flex items-center gap-2 rounded-xl px-2 py-1 transition ${
              !gameOver && turn === WHITE
                ? "bg-amber-400/15 ring-1 ring-amber-300/50"
                : "opacity-75"
            }`}
          >
            <div className="text-right">
              <div className="flex items-baseline gap-1.5">
                <span className="max-w-[78px] truncate text-[11px] font-medium text-emerald-200/80">
                  {mode === "online" && onlineRoom
                    ? onlineRoom.whiteName
                      ? onlineRoom.myColor === WHITE
                        ? `${onlineRoom.whiteName} (You)`
                        : onlineRoom.whiteName
                      : "Waiting…"
                    : mode === "local2p"
                      ? "White"
                      : humanDisc === WHITE
                        ? "You"
                        : "CPU"}
                </span>
                <span className="font-mono text-lg font-bold leading-none text-white">
                  {counts.white}
                </span>
              </div>
              {mode !== "local2p" && (
                <div className="mt-0.5 font-mono text-[10px] leading-none text-amber-200/70">
                  {mode === "online" && onlineRoom
                    ? onlineRoom.whiteElo
                      ? `${onlineRoom.whiteElo} Elo`
                      : "—"
                    : `${humanDisc === WHITE ? meta.elo : activeCpuElo} Elo`}
                </div>
              )}
            </div>
            <span className="h-5 w-5 rounded-full border border-white bg-gradient-to-br from-white to-stone-300 shadow" />
          </div>
        </div>

        {/* Tug-of-war ratio bar */}
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-stone-200/80">
          <div
            style={{ width: `${blackPct}%` }}
            className="h-full bg-gradient-to-r from-slate-900 to-emerald-500 transition-all duration-300 ease-out"
          />
        </div>
      </section>

      {/* Online Room Compact Banner */}
      {mode === "online" && onlineRoom && (
        <div className="mt-2 flex w-full max-w-[440px] items-center justify-between gap-2 rounded-2xl border border-emerald-400/25 bg-emerald-950/55 px-3 py-2 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                onlineRoom.status === "waiting"
                  ? "animate-pulse bg-amber-400"
                  : "bg-emerald-400"
              }`}
            />
            <span className="truncate font-medium text-emerald-100">
              {onlineRoom.status === "waiting"
                ? `Room ${onlineRoom.code} — Waiting for opponent`
                : `Room ${onlineRoom.code} • Live`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setOnlineModalOpen(true)}
            className="min-h-[36px] shrink-0 rounded-xl bg-emerald-500/20 px-3 text-xs font-semibold text-emerald-200 ring-1 ring-emerald-400/35 transition hover:bg-emerald-500/30 active:scale-95"
          >
            {onlineRoom.status === "waiting" ? "Share Link" : "Room"}
          </button>
        </div>
      )}

      {/* Centerpiece 8x8 Board + Floating Toast */}
      <div className="relative my-2 flex w-full flex-1 items-center justify-center">
        {toast && (
          <div
            role="status"
            aria-live="polite"
            className="animate-toast-pop pointer-events-none absolute -top-1 left-1/2 z-30 whitespace-nowrap rounded-full border border-amber-300/35 bg-[#0e1f18]/95 px-3.5 py-1 text-xs font-semibold text-amber-200 shadow-lg backdrop-blur"
          >
            {toast}
          </div>
        )}

        <OthelloBoard
          board={board}
          legalMoves={legalMoves}
          turn={turn}
          canInteract={canInteract}
          lastMoveIndex={lastMoveIndex}
          flippedIndices={flippedIndices}
          moveSeq={moveSeq}
          hintIndex={hintIndex}
          highlightIndex={gameOver ? diagnosis.highlightIndex : null}
          theme={activeTheme}
          shakeLevel={shakeLevel}
          burstEvent={burstEvent}
          onSelectCell={handleCellSelect}
        />
      </div>

      {/* Bottom Thumb-Zone Controls (>=44px touch targets) */}
      <footer className="w-full max-w-[440px] space-y-2 pt-1">
        {/* Mode Row */}
        <div className="grid grid-cols-4 gap-1 rounded-2xl border border-white/10 bg-black/35 p-1">
          {(
            [
              { id: "classic", label: "Classic" },
              { id: "daily", label: "Daily" },
              { id: "local2p", label: "2P" },
              { id: "online", label: "Online" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (item.id === "online") {
                  setOnlineError(null);
                  setOnlineModalOpen(true);
                } else {
                  startMatch(item.id, difficulty, dateKey);
                }
              }}
              className={`min-h-[44px] rounded-xl text-xs font-semibold transition active:scale-[0.97] ${
                mode === item.id
                  ? "bg-emerald-500 text-slate-950 shadow"
                  : "text-emerald-100/75 hover:bg-white/5 hover:text-white"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Single Guarded CPU Difficulty Cycle Button + Custom Elo Control */}
        {mode === "classic" && (
          <div className="space-y-2">
            <button
              type="button"
              onClick={handleCycleDifficulty}
              aria-label={
                confirmDifficultyChange
                  ? `Confirm changing CPU difficulty to ${DIFFICULTY_LABELS[nextDifficulty]}`
                  : `CPU difficulty ${DIFFICULTY_LABELS[difficulty]} (${activeCpuElo} Elo). Press to switch to ${DIFFICULTY_LABELS[nextDifficulty]}.`
              }
              className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-2xl border px-3.5 py-2 text-xs font-semibold transition-all active:scale-[0.98] ${
                confirmDifficultyChange
                  ? "border-amber-400/70 bg-amber-400/20 text-amber-100 shadow-lg shadow-amber-950/40 ring-1 ring-amber-300/50"
                  : "border-amber-300/20 bg-black/35 text-amber-100 hover:border-amber-300/35 hover:bg-black/45"
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="text-[11px] font-medium uppercase tracking-wider text-amber-200/65">
                  CPU
                </span>
                <span className="truncate text-sm font-bold text-white">
                  {DIFFICULTY_LABELS[difficulty]}
                </span>
                <span className="rounded-md bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-200">
                  {activeCpuElo}
                </span>
                <span
                  aria-hidden="true"
                  className="hidden items-center gap-1 sm:flex"
                  title={
                    grandmasterUnlocked
                      ? "All difficulty tiers unlocked"
                      : "Beat Master to unlock Grandmaster"
                  }
                >
                  {(["casual", "tactician", "master", "grandmaster"] as const).map((level, idx) => {
                    const locked = level === "grandmaster" && !grandmasterUnlocked;
                    const active =
                      difficulty === "custom"
                        ? false
                        : idx <=
                          (["casual", "tactician", "master", "grandmaster"] as const).indexOf(
                            difficulty,
                          );
                    return locked ? (
                      <span
                        key={level}
                        className="ml-0.5 text-[10px] leading-none text-amber-200/50"
                      >
                        🔒
                      </span>
                    ) : (
                      <span
                        key={level}
                        className={`h-1.5 w-1.5 rounded-full transition-colors ${
                          active ? "bg-amber-400" : "bg-white/20"
                        }`}
                      />
                    );
                  })}
                </span>
              </span>

              <span
                className={`shrink-0 rounded-xl px-2.5 py-1 text-[11px] font-bold transition-colors ${
                  confirmDifficultyChange
                    ? "bg-amber-400 text-slate-950"
                    : "bg-white/10 text-amber-200"
                }`}
              >
                {confirmDifficultyChange
                  ? `Confirm → ${DIFFICULTY_LABELS[nextDifficulty]}`
                  : `Next: ${DIFFICULTY_LABELS[nextDifficulty]} ↻`}
              </span>
            </button>

            {difficulty === "custom" && (
              <div className="rounded-2xl border border-amber-300/20 bg-black/35 px-3.5 py-2.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-amber-100">
                    Custom CPU Elo{" "}
                    <span className="ml-1 rounded-md bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                      {getEloTierLabel(displayedCustomElo)}
                    </span>
                  </span>
                  <span className="font-mono text-sm font-bold text-white">
                    {displayedCustomElo} Elo
                  </span>
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleAdjustCustomElo(displayedCustomElo - 50)}
                    disabled={displayedCustomElo <= CUSTOM_ELO_MIN}
                    aria-label="Decrease custom CPU Elo by 50"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/5 font-mono text-xs font-bold text-white transition hover:bg-white/10 active:scale-95 disabled:opacity-35"
                  >
                    −
                  </button>
                  <input
                    type="range"
                    min={CUSTOM_ELO_MIN}
                    max={CUSTOM_ELO_MAX}
                    step={50}
                    value={displayedCustomElo}
                    aria-label="Custom CPU Elo rating"
                    onChange={(e) => handleAdjustCustomElo(Number(e.target.value))}
                    className="h-2 flex-1 cursor-pointer accent-amber-400"
                  />
                  <button
                    type="button"
                    onClick={() => handleAdjustCustomElo(displayedCustomElo + 50)}
                    disabled={displayedCustomElo >= CUSTOM_ELO_MAX}
                    aria-label="Increase custom CPU Elo by 50"
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/5 font-mono text-xs font-bold text-white transition hover:bg-white/10 active:scale-95 disabled:opacity-35"
                  >
                    +
                  </button>
                </div>
                {pendingCustomElo !== null && pendingCustomElo !== meta.customCpuElo && (
                  <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-amber-200/80">
                      Applying restarts your active match
                    </span>
                    <button
                      type="button"
                      onClick={handleApplyPendingCustomElo}
                      className="min-h-[34px] shrink-0 rounded-xl bg-amber-400 px-3 text-xs font-bold text-slate-950 transition hover:bg-amber-300 active:scale-95"
                    >
                      Apply {pendingCustomElo} Elo
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Tactical Action Row */}
        <div className="grid grid-cols-3 gap-2">
          {mode === "online" ? (
            <button
              type="button"
              onClick={() => setOnlineModalOpen(true)}
              className="min-h-[46px] rounded-2xl border border-white/10 bg-white/5 text-xs font-semibold text-white transition hover:bg-white/10 active:scale-[0.97]"
            >
              Invite
            </button>
          ) : (
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0 || aiThinking}
              className="min-h-[46px] rounded-2xl border border-white/10 bg-white/5 text-xs font-semibold text-white transition hover:bg-white/10 active:scale-[0.97] disabled:opacity-35"
            >
              Undo
            </button>
          )}
          <button
            type="button"
            onClick={handleHint}
            disabled={!canInteract || legalMoves.length === 0}
            className="min-h-[46px] rounded-2xl border border-white/10 bg-white/5 text-xs font-semibold text-emerald-200 transition hover:bg-white/10 active:scale-[0.97] disabled:opacity-35"
          >
            Hint
          </button>
          <button
            type="button"
            onClick={() =>
              gameOver
                ? setShowEndModal(true)
                : mode === "online"
                  ? startMatch("classic", difficulty, dateKey)
                  : startMatch(mode, difficulty, dateKey)
            }
            className="min-h-[46px] rounded-2xl border border-emerald-400/30 bg-emerald-600/25 text-xs font-bold text-emerald-200 transition hover:bg-emerald-600/35 active:scale-[0.97]"
          >
            {gameOver ? "Summary" : mode === "online" ? "Leave" : "New Game"}
          </button>
        </div>
      </footer>

      {/* End-of-Run Summary Modal */}
      {showEndModal && (
        <EndMatchModal
          mode={mode}
          difficulty={difficulty}
          cpuElo={activeCpuElo}
          eloChange={eloChange}
          humanDisc={humanDisc}
          dateKey={dateKey}
          board={board}
          blackCount={counts.black}
          whiteCount={counts.white}
          score={matchScore}
          corners={playerCorners}
          maxFlip={maxPlayerFlip}
          diagnosis={diagnosis}
          nextMilestone={nextMilestone}
          signedIn={profile.signedIn}
          displayName={activeDisplayName}
          scoreSubmitted={scoreSubmitted}
          submittingScore={submittingScore}
          submitError={submitError}
          shareText={shareText}
          coachSummary={coachSummary}
          matchKey={matchKey}
          onlineRoom={onlineRoom}
          rematchPending={rematchPending}
          onRequestRematch={() => void handleRequestRematch()}
          onLeaveOnlineRoom={() => startMatch("classic", difficulty, dateKey)}
          onPlayAgain={() => startMatch(mode, difficulty, dateKey)}
          onOpenLeaderboard={() => {
            setShowEndModal(false);
            setLeaderboardOpen(true);
          }}
          onEquipTheme={(id) => {
            handleSelectTheme(id);
            showToast("Board theme equipped!", 1500);
          }}
          onSubmitGuestScore={handleSubmitGuestScore}
          onDismiss={() => setShowEndModal(false)}
        />
      )}

      {/* Leaderboard Drawer */}
      {leaderboardOpen && (
        <LeaderboardDrawer
          initialTab={mode === "daily" ? "daily" : "classic"}
          dateKey={dateKey}
          signedIn={profile.signedIn}
          displayName={activeDisplayName}
          guestId={guest.anonId}
          onUpdateDisplayName={handleUpdateDisplayName}
          onClose={() => setLeaderboardOpen(false)}
        />
      )}

      {/* Online 2-Player Room Modal */}
      {onlineModalOpen && (
        <OnlineRoomModal
          room={mode === "online" ? onlineRoom : null}
          displayName={activeDisplayName}
          busy={onlineBusy}
          error={onlineError}
          onCreateRoom={handleCreateOnlineRoom}
          onJoinRoom={handleJoinOnlineRoom}
          onLeaveRoom={() => {
            setOnlineModalOpen(false);
            startMatch("classic", difficulty, dateKey);
          }}
          onClose={() => setOnlineModalOpen(false)}
        />
      )}

      {/* Board Themes & Mastery Modal */}
      <ThemesModal
        open={themesOpen}
        meta={meta}
        onSelectTheme={(id) => {
          handleSelectTheme(id);
          setThemesOpen(false);
        }}
        onClose={() => setThemesOpen(false)}
      />
    </main>
  );
}
