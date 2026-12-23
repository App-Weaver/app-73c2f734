"use client";

import type { Board, Difficulty, Disc } from "./engine";
import {
  BLACK,
  CORNERS,
  CUSTOM_ELO_MAX,
  CUSTOM_ELO_MIN,
  DEFAULT_CUSTOM_CPU_ELO,
  DEFAULT_PLAYER_ELO,
  WHITE,
  clampElo,
} from "./engine";

export type BoardThemeId = "emerald" | "kyoto" | "midnight" | "crimson";

export interface BoardTheme {
  id: BoardThemeId;
  name: string;
  subtitle: string;
  unlockHint: string;
  boardBg: string;
  cellBg: string;
  cellBorder: string;
  frameBg: string;
  accentHex: string;
  blackDisc: string;
  whiteDisc: string;
}

export const BOARD_THEMES: BoardTheme[] = [
  {
    id: "emerald",
    name: "Tournament Felt",
    subtitle: "Classic emerald baize & walnut frame",
    unlockHint: "Unlocked by default",
    boardBg: "bg-[#0d5c42]",
    cellBg: "bg-[#0f6b4d]",
    cellBorder: "border-[#084531]",
    frameBg: "bg-gradient-to-b from-[#3c2718] to-[#26180e]",
    accentHex: "#10B981",
    blackDisc: "from-slate-700 via-slate-900 to-black border-slate-600/50",
    whiteDisc: "from-white via-stone-100 to-stone-300 border-white/80",
  },
  {
    id: "kyoto",
    name: "Kyoto Matcha",
    subtitle: "Warm cedar wood & porcelain stones",
    unlockHint: "Win 1 match against AI",
    boardBg: "bg-[#4d6b43]",
    cellBg: "bg-[#5a7a4f]",
    cellBorder: "border-[#3c5434]",
    frameBg: "bg-gradient-to-b from-[#6b4827] to-[#4a3018]",
    accentHex: "#84CC16",
    blackDisc: "from-zinc-700 via-zinc-900 to-black border-amber-300/30",
    whiteDisc: "from-amber-50 via-stone-100 to-stone-200 border-amber-100",
  },
  {
    id: "midnight",
    name: "Midnight Slate",
    subtitle: "Obsidian teal & brushed brass",
    unlockHint: "Capture 4 total corners across matches",
    boardBg: "bg-[#163142]",
    cellBg: "bg-[#1c3d52]",
    cellBorder: "border-[#0f2431]",
    frameBg: "bg-gradient-to-b from-[#25303d] to-[#141b24]",
    accentHex: "#38BDF8",
    blackDisc: "from-slate-700 via-slate-950 to-black border-sky-400/30",
    whiteDisc: "from-sky-50 via-slate-100 to-slate-300 border-sky-200/80",
  },
  {
    id: "crimson",
    name: "Grandmaster Velvet",
    subtitle: "Deep burgundy felt & gilded discs",
    unlockHint: "Beat Master CPU or finish 1 Daily Board",
    boardBg: "bg-[#611d2a]",
    cellBg: "bg-[#732333]",
    cellBorder: "border-[#4a141f]",
    frameBg: "bg-gradient-to-b from-[#3b251c] to-[#21130e]",
    accentHex: "#F59E0B",
    blackDisc: "from-neutral-700 via-neutral-900 to-black border-amber-400/40",
    whiteDisc: "from-amber-50 via-stone-100 to-amber-100 border-amber-200",
  },
];

export interface MetaProgress {
  gamesPlayed: number;
  wins: number;
  masterWins: number;
  grandmasterWins: number;
  totalCorners: number;
  bestFlipChain: number;
  bestScore: number;
  elo: number;
  peakElo: number;
  customCpuElo: number;
  dailyCompletedDates: string[]; // cumulative, never resets on missed days
  selectedTheme: BoardThemeId;
  muted: boolean;
}

export function isGrandmasterUnlocked(meta: MetaProgress): boolean {
  return meta.masterWins >= 1 || meta.grandmasterWins >= 1;
}

export interface MilestoneStatus {
  id: string;
  title: string;
  rewardLabel: string;
  current: number;
  target: number;
  unlocked: boolean;
  themeId?: BoardThemeId;
}

const META_STORAGE_KEY = "othello_meta_v1";
const GUEST_STORAGE_KEY = "othello_guest_v1";

export interface GuestIdentity {
  anonId: string;
  displayName: string;
}

export function getDefaultMeta(): MetaProgress {
  return {
    gamesPlayed: 0,
    wins: 0,
    masterWins: 0,
    grandmasterWins: 0,
    totalCorners: 0,
    bestFlipChain: 0,
    bestScore: 0,
    elo: DEFAULT_PLAYER_ELO,
    peakElo: DEFAULT_PLAYER_ELO,
    customCpuElo: DEFAULT_CUSTOM_CPU_ELO,
    dailyCompletedDates: [],
    selectedTheme: "emerald",
    muted: false,
  };
}

export function loadMetaProgress(): MetaProgress {
  if (typeof window === "undefined") return getDefaultMeta();
  try {
    const raw = window.localStorage.getItem(META_STORAGE_KEY);
    if (!raw) return getDefaultMeta();
    const parsed = JSON.parse(raw) as Partial<MetaProgress> & {
      hardWins?: number;
      extremeWins?: number;
    };
    const elo = typeof parsed.elo === "number" ? clampElo(parsed.elo) : DEFAULT_PLAYER_ELO;
    const peakElo =
      typeof parsed.peakElo === "number" ? Math.max(elo, clampElo(parsed.peakElo)) : elo;
    const customCpuElo =
      typeof parsed.customCpuElo === "number"
        ? clampElo(parsed.customCpuElo, CUSTOM_ELO_MIN, CUSTOM_ELO_MAX)
        : DEFAULT_CUSTOM_CPU_ELO;
    return {
      ...getDefaultMeta(),
      ...parsed,
      masterWins: parsed.masterWins ?? parsed.hardWins ?? 0,
      grandmasterWins: parsed.grandmasterWins ?? parsed.extremeWins ?? 0,
      elo,
      peakElo,
      customCpuElo,
      dailyCompletedDates: Array.isArray(parsed.dailyCompletedDates)
        ? parsed.dailyCompletedDates.filter((d): d is string => typeof d === "string")
        : [],
    };
  } catch {
    return getDefaultMeta();
  }
}

export function saveMetaProgress(meta: MetaProgress): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(META_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Ignore quota errors
  }
}

export function loadGuestIdentity(): GuestIdentity {
  if (typeof window === "undefined") {
    return { anonId: "guest-ssr", displayName: "" };
  }
  try {
    const raw = window.localStorage.getItem(GUEST_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<GuestIdentity>;
      if (typeof parsed.anonId === "string" && parsed.anonId.trim()) {
        return {
          anonId: parsed.anonId.trim(),
          displayName: typeof parsed.displayName === "string" ? parsed.displayName : "",
        };
      }
    }
  } catch {
    // fall through
  }
  const anonId =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `g-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const identity: GuestIdentity = { anonId, displayName: "" };
  saveGuestIdentity(identity);
  return identity;
}

export function saveGuestIdentity(identity: GuestIdentity): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(GUEST_STORAGE_KEY, JSON.stringify(identity));
  } catch {
    // Ignore storage errors
  }
}

export function getMilestones(meta: MetaProgress): MilestoneStatus[] {
  return [
    {
      id: "first-win",
      title: "First Victory",
      rewardLabel: "Unlocks Kyoto Matcha board",
      current: Math.min(meta.wins, 1),
      target: 1,
      unlocked: meta.wins >= 1,
      themeId: "kyoto",
    },
    {
      id: "corner-hunter",
      title: "Corner Hunter",
      rewardLabel: "Unlocks Midnight Slate board",
      current: Math.min(meta.totalCorners, 4),
      target: 4,
      unlocked: meta.totalCorners >= 4,
      themeId: "midnight",
    },
    {
      id: "master-badge",
      title: "Master Mode Victor",
      rewardLabel: "Unlocks Grandmaster difficulty & Velvet board",
      current: Math.min(meta.masterWins + meta.grandmasterWins, 1),
      target: 1,
      unlocked: isGrandmasterUnlocked(meta),
      themeId: "crimson",
    },
    {
      id: "daily-regular",
      title: "Daily Strategist (3 Days)",
      rewardLabel: "Cumulative Daily mastery badge",
      current: Math.min(meta.dailyCompletedDates.length, 3),
      target: 3,
      unlocked: meta.dailyCompletedDates.length >= 3,
    },
    {
      id: "chain-master",
      title: "6-Disc Chain Flip",
      rewardLabel: "Chain Reaction mastery",
      current: Math.min(meta.bestFlipChain, 6),
      target: 6,
      unlocked: meta.bestFlipChain >= 6,
    },
    {
      id: "grandmaster-slayer",
      title: "Beat Grandmaster CPU",
      rewardLabel: "Grandmaster Mastery Crown",
      current: Math.min(meta.grandmasterWins, 1),
      target: 1,
      unlocked: meta.grandmasterWins >= 1,
    },
  ];
}

export function isThemeUnlocked(themeId: BoardThemeId, meta: MetaProgress): boolean {
  if (themeId === "emerald") return true;
  if (themeId === "crimson") {
    return isGrandmasterUnlocked(meta) || meta.dailyCompletedDates.length >= 1;
  }
  const ms = getMilestones(meta).find((m) => m.themeId === themeId);
  return ms ? ms.unlocked : false;
}

export function getClosestNextMilestone(
  prevMeta: MetaProgress,
  nextMeta: MetaProgress,
): { milestone: MilestoneStatus; justUnlocked: boolean } | null {
  const prevList = getMilestones(prevMeta);
  const nextList = getMilestones(nextMeta);

  // If something was just unlocked on this run, celebrate it first!
  for (let i = 0; i < nextList.length; i++) {
    if (nextList[i].unlocked && !prevList[i].unlocked) {
      return { milestone: nextList[i], justUnlocked: true };
    }
  }

  // Otherwise pick the locked milestone with highest percentage completion
  const locked = nextList.filter((m) => !m.unlocked);
  if (locked.length === 0) return null;
  locked.sort((a, b) => b.current / b.target - a.current / a.target);
  return { milestone: locked[0], justUnlocked: false };
}

export function recordMatchIntoMeta(
  prev: MetaProgress,
  result: {
    won: boolean;
    difficulty: Difficulty;
    isDaily: boolean;
    dateKey: string;
    corners: number;
    maxFlip: number;
    score: number;
    newElo?: number;
  },
): MetaProgress {
  const dailySet = new Set(prev.dailyCompletedDates);
  if (result.isDaily) {
    dailySet.add(result.dateKey);
  }
  const nextElo = result.newElo !== undefined ? clampElo(result.newElo) : prev.elo;
  return {
    ...prev,
    gamesPlayed: prev.gamesPlayed + 1,
    wins: prev.wins + (result.won ? 1 : 0),
    masterWins:
      prev.masterWins + (result.won && result.difficulty === "master" ? 1 : 0),
    grandmasterWins:
      prev.grandmasterWins + (result.won && result.difficulty === "grandmaster" ? 1 : 0),
    totalCorners: prev.totalCorners + result.corners,
    bestFlipChain: Math.max(prev.bestFlipChain, result.maxFlip),
    bestScore: Math.max(prev.bestScore, result.score),
    elo: nextElo,
    peakElo: Math.max(prev.peakElo, nextElo),
    dailyCompletedDates: Array.from(dailySet).sort(),
  };
}

/**
 * Generates a compact, spoiler-free shareable result card (4x4 quadrant summary).
 */
export function buildShareText(params: {
  isDaily: boolean;
  dateKey: string;
  board: Board;
  playerDiscs: number;
  aiDiscs: number;
  score: number;
  corners: number;
  humanDisc?: Disc;
}): string {
  const { isDaily, dateKey, board, playerDiscs, aiDiscs, score, corners, humanDisc = BLACK } = params;
  const header = isDaily
    ? `Othello Daily • ${dateKey}`
    : `Othello Match`;
  const outcome =
    playerDiscs > aiDiscs ? "WIN" : playerDiscs === aiDiscs ? "DRAW" : "LOSS";

  // 4x4 condensed grid (each cell represents a 2x2 block's majority)
  const rows: string[] = [];
  for (let br = 0; br < 4; br++) {
    let line = "";
    for (let bc = 0; bc < 4; bc++) {
      let b = 0;
      let w = 0;
      for (let dr = 0; dr < 2; dr++) {
        for (let dc = 0; dc < 2; dc++) {
          const val = board[(br * 2 + dr) * 8 + (bc * 2 + dc)];
          if (val === BLACK) b++;
          else if (val === WHITE) w++;
        }
      }
      line += b > w ? "⚫" : w > b ? "⚪" : "🟩";
    }
    rows.push(line);
  }

  const cornerStr = CORNERS.map((idx) => (board[idx] === humanDisc ? "◆" : "◇")).join("");
  return `${header}\n${outcome} ${playerDiscs}–${aiDiscs} • Score ${score} • Corners ${corners}/4 (${cornerStr})\n${rows.join("\n")}`;
}
