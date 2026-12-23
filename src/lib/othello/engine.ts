export type Disc = 1 | -1; // 1 = Black (moves first / human default), -1 = White (AI default)
export type Cell = 0 | Disc;
export type Board = Cell[]; // length 64, row-major (r * 8 + c)

export type Difficulty = "casual" | "tactician" | "master" | "grandmaster" | "custom";
export type GameMode = "classic" | "daily" | "local2p" | "online";

export const DIFFICULTIES: readonly Difficulty[] = [
  "casual",
  "tactician",
  "master",
  "grandmaster",
  "custom",
];

export const DIFFICULTY_LABELS: Record<Difficulty, string> = {
  casual: "Casual",
  tactician: "Tactician",
  master: "Master",
  grandmaster: "Grandmaster",
  custom: "Custom",
};

export const DEFAULT_PLAYER_ELO = 1200;
export const MIN_ELO = 400;
export const MAX_ELO = 2400;
export const CUSTOM_ELO_MIN = 600;
export const CUSTOM_ELO_MAX = 2200;
export const DEFAULT_CUSTOM_CPU_ELO = 1350;

export const CPU_FIXED_ELO: Record<Exclude<Difficulty, "custom">, number> = {
  casual: 800,
  tactician: 1200,
  master: 1600,
  grandmaster: 2000,
};

export function clampElo(elo: number, min = MIN_ELO, max = MAX_ELO): number {
  if (!Number.isFinite(elo)) return DEFAULT_PLAYER_ELO;
  return Math.max(min, Math.min(max, Math.round(elo)));
}

export function getCpuElo(
  difficulty: Difficulty,
  customElo = DEFAULT_CUSTOM_CPU_ELO,
): number {
  if (difficulty === "custom") {
    return clampElo(customElo, CUSTOM_ELO_MIN, CUSTOM_ELO_MAX);
  }
  return CPU_FIXED_ELO[difficulty];
}

export function getEloTierLabel(elo: number): string {
  if (elo < 800) return "Novice";
  if (elo < 1050) return "Casual";
  if (elo < 1350) return "Tactician";
  if (elo < 1550) return "Expert";
  if (elo < 1850) return "Master";
  if (elo < 2100) return "Grandmaster";
  return "Apex";
}

export function calculateEloDelta(
  playerElo: number,
  opponentElo: number,
  outcome: 1 | 0.5 | 0,
  kFactor = 32,
): { newElo: number; delta: number } {
  const expected = 1 / (1 + Math.pow(10, (opponentElo - playerElo) / 400));
  const rawDelta = Math.round(kFactor * (outcome - expected));
  const newElo = clampElo(playerElo + rawDelta);
  return { newElo, delta: newElo - playerElo };
}

export function randomStartingDisc(): Disc {
  return Math.random() < 0.5 ? BLACK : WHITE;
}

export interface LegalMove {
  index: number;
  row: number;
  col: number;
  flips: number[];
}

export interface MoveRecord {
  moveNumber: number;
  player: Disc;
  index: number; // -1 if forced pass
  flips: number[];
  blackCount: number;
  whiteCount: number;
  wasCorner: boolean;
  wasXSquare: boolean;
}

export interface MatchDiagnosis {
  headline: string;
  detail: string;
  highlightIndex: number | null;
}

export const BLACK: Disc = 1;
export const WHITE: Disc = -1;
export const CORNERS = [0, 7, 56, 63] as const;
export const X_SQUARES = [9, 14, 49, 54] as const;

const DIRECTIONS: readonly [number, number][] = [
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, -1],
  [0, 1],
  [1, -1],
  [1, 0],
  [1, 1],
];

// Classic Othello positional weight table
const POSITION_WEIGHTS = [
  120, -25,  20,   5,   5,  20, -25, 120,
  -25, -45,  -5,  -5,  -5,  -5, -45, -25,
   20,  -5,  15,   3,   3,  15,  -5,  20,
    5,  -5,   3,   3,   3,   3,  -5,   5,
    5,  -5,   3,   3,   3,   3,  -5,   5,
   20,  -5,  15,   3,   3,  15,  -5,  20,
  -25, -45,  -5,  -5,  -5,  -5, -45, -25,
  120, -25,  20,   5,   5,  20, -25, 120,
];

// Adjacent corner for each X-square and C-square so we don't penalize once the corner is owned
const CORNER_ADJACENCY: Record<number, number> = {
  1: 0, 8: 0, 9: 0,
  6: 7, 14: 7, 15: 7,
  48: 56, 49: 56, 57: 56,
  54: 63, 55: 63, 62: 63,
};

export function createInitialBoard(): Board {
  const board: Board = new Array(64).fill(0);
  board[3 * 8 + 3] = WHITE; // D4
  board[3 * 8 + 4] = BLACK; // E4
  board[4 * 8 + 3] = BLACK; // D5
  board[4 * 8 + 4] = WHITE; // E5
  return board;
}

export function cloneBoard(board: Board): Board {
  return board.slice();
}

export function countDiscs(board: Board): { black: number; white: number; empty: number } {
  let black = 0;
  let white = 0;
  for (let i = 0; i < 64; i++) {
    if (board[i] === BLACK) black++;
    else if (board[i] === WHITE) white++;
  }
  return { black, white, empty: 64 - black - white };
}

export function countCorners(board: Board, player: Disc): number {
  let count = 0;
  for (const idx of CORNERS) {
    if (board[idx] === player) count++;
  }
  return count;
}

export function getFlipsForMove(board: Board, index: number, player: Disc): number[] {
  if (board[index] !== 0) return [];
  const row = index >> 3;
  const col = index & 7;
  const opponent: Disc = (player === BLACK ? WHITE : BLACK);
  const flips: number[] = [];

  for (let d = 0; d < 8; d++) {
    const [dr, dc] = DIRECTIONS[d];
    let r = row + dr;
    let c = col + dc;
    const line: number[] = [];

    while (r >= 0 && r < 8 && c >= 0 && c < 8) {
      const idx = (r << 3) | c;
      const cell = board[idx];
      if (cell === opponent) {
        line.push(idx);
      } else if (cell === player) {
        if (line.length > 0) {
          for (let k = 0; k < line.length; k++) flips.push(line[k]);
        }
        break;
      } else {
        break;
      }
      r += dr;
      c += dc;
    }
  }

  return flips;
}

export function getLegalMoves(board: Board, player: Disc): LegalMove[] {
  const moves: LegalMove[] = [];
  for (let i = 0; i < 64; i++) {
    if (board[i] !== 0) continue;
    const flips = getFlipsForMove(board, i, player);
    if (flips.length > 0) {
      moves.push({ index: i, row: i >> 3, col: i & 7, flips });
    }
  }
  return moves;
}

export function applyMove(board: Board, index: number, player: Disc): { board: Board; flips: number[] } | null {
  const flips = getFlipsForMove(board, index, player);
  if (flips.length === 0) return null;
  const next = board.slice();
  next[index] = player;
  for (let i = 0; i < flips.length; i++) {
    next[flips[i]] = player;
  }
  return { board: next, flips };
}

export function isGameOver(board: Board): boolean {
  return getLegalMoves(board, BLACK).length === 0 && getLegalMoves(board, WHITE).length === 0;
}

export function coordLabel(index: number): string {
  if (index < 0 || index >= 64) return "PASS";
  const col = String.fromCharCode(65 + (index & 7));
  const row = (index >> 3) + 1;
  return `${col}${row}`;
}

export function hashStringToSeed(str: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a balanced, deterministic Daily Othello opening board from YYYY-MM-DD.
 * Plays 10 seeded opening plies avoiding corners so the human (Black) starts in a
 * rich, dynamic mid-opening position that resolves in ~2-4 minutes.
 */
export function generateDailyBoard(dateKey: string): { board: Board; openingMoves: string[] } {
  const rng = createRng(hashStringToSeed(`othello-daily-v1:${dateKey}`));
  let board = createInitialBoard();
  let turn: Disc = BLACK;
  const openingMoves: string[] = [];

  for (let ply = 0; ply < 10; ply++) {
    const moves = getLegalMoves(board, turn);
    if (moves.length === 0) {
      turn = turn === BLACK ? WHITE : BLACK;
      continue;
    }
    // Prefer non-corner, non-X-square moves so the player gets the decisive corner battles
    const safeMoves = moves.filter(
      (m) =>
        !(CORNERS as readonly number[]).includes(m.index) &&
        !(X_SQUARES as readonly number[]).includes(m.index),
    );
    const pool = safeMoves.length > 0 ? safeMoves : moves;
    const pick = pool[Math.floor(rng() * pool.length)];
    const applied = applyMove(board, pick.index, turn);
    if (applied) {
      board = applied.board;
      openingMoves.push(coordLabel(pick.index));
    }
    turn = turn === BLACK ? WHITE : BLACK;
  }

  // Ensure Black has at least 2 legal moves to start cleanly
  if (getLegalMoves(board, BLACK).length < 2) {
    return { board: createInitialBoard(), openingMoves: [] };
  }

  return { board, openingMoves };
}

function evaluateBoard(board: Board, player: Disc): number {
  const opp: Disc = player === BLACK ? WHITE : BLACK;
  let myDiscs = 0;
  let oppDiscs = 0;
  let posScore = 0;
  let myFrontier = 0;
  let oppFrontier = 0;

  for (let i = 0; i < 64; i++) {
    const cell = board[i];
    if (cell === 0) continue;

    let w = POSITION_WEIGHTS[i];
    const adjCorner = CORNER_ADJACENCY[i];
    if (adjCorner !== undefined && board[adjCorner] !== 0) {
      w = board[adjCorner] === cell ? 18 : 6;
    }

    if (cell === player) {
      myDiscs++;
      posScore += w;
    } else {
      oppDiscs++;
      posScore -= w;
    }

    // Check if frontier disc (adjacent to an empty square)
    const r = i >> 3;
    const c = i & 7;
    let isFrontier = false;
    for (let d = 0; d < 8; d++) {
      const nr = r + DIRECTIONS[d][0];
      const nc = c + DIRECTIONS[d][1];
      if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && board[(nr << 3) | nc] === 0) {
        isFrontier = true;
        break;
      }
    }
    if (isFrontier) {
      if (cell === player) myFrontier++;
      else oppFrontier++;
    }
  }

  const totalDiscs = myDiscs + oppDiscs;
  const empty = 64 - totalDiscs;

  if (empty === 0) {
    if (myDiscs > oppDiscs) return 10000 + (myDiscs - oppDiscs);
    if (myDiscs < oppDiscs) return -10000 + (myDiscs - oppDiscs);
    return 0;
  }

  const myMoves = getLegalMoves(board, player).length;
  const oppMoves = getLegalMoves(board, opp).length;

  if (myMoves === 0 && oppMoves === 0) {
    if (myDiscs > oppDiscs) return 10000 + (myDiscs - oppDiscs);
    if (myDiscs < oppDiscs) return -10000 + (myDiscs - oppDiscs);
    return 0;
  }

  const mobility = myMoves + oppMoves > 0 ? ((myMoves - oppMoves) / (myMoves + oppMoves)) * 85 : 0;
  const frontier = myFrontier + oppFrontier > 0 ? ((oppFrontier - myFrontier) / (myFrontier + oppFrontier)) * 35 : 0;
  const discParity = totalDiscs > 46 ? (myDiscs - oppDiscs) * 6 : (myDiscs - oppDiscs) * -0.5;

  return posScore + mobility + frontier + discParity;
}

function orderMoves(moves: LegalMove[]): LegalMove[] {
  return moves.slice().sort((a, b) => POSITION_WEIGHTS[b.index] - POSITION_WEIGHTS[a.index]);
}

function alphabeta(
  board: Board,
  depth: number,
  alpha: number,
  beta: number,
  currentPlayer: Disc,
  maximizingPlayer: Disc,
): number {
  const moves = getLegalMoves(board, currentPlayer);
  const opp: Disc = currentPlayer === BLACK ? WHITE : BLACK;

  if (depth === 0) {
    return evaluateBoard(board, maximizingPlayer);
  }

  if (moves.length === 0) {
    const oppMoves = getLegalMoves(board, opp);
    if (oppMoves.length === 0) {
      return evaluateBoard(board, maximizingPlayer);
    }
    return alphabeta(board, depth - 1, alpha, beta, opp, maximizingPlayer);
  }

  const ordered = orderMoves(moves);
  const isMax = currentPlayer === maximizingPlayer;

  if (isMax) {
    let value = -Infinity;
    for (let i = 0; i < ordered.length; i++) {
      const next = applyMove(board, ordered[i].index, currentPlayer)!.board;
      const score = alphabeta(next, depth - 1, alpha, beta, opp, maximizingPlayer);
      if (score > value) value = score;
      if (value > alpha) alpha = value;
      if (alpha >= beta) break;
    }
    return value;
  } else {
    let value = Infinity;
    for (let i = 0; i < ordered.length; i++) {
      const next = applyMove(board, ordered[i].index, currentPlayer)!.board;
      const score = alphabeta(next, depth - 1, alpha, beta, opp, maximizingPlayer);
      if (score < value) value = score;
      if (value < beta) beta = value;
      if (alpha >= beta) break;
    }
    return value;
  }
}

export function chooseAiMove(
  board: Board,
  player: Disc,
  difficulty: Difficulty,
  seed?: number,
  customElo?: number,
): LegalMove | null {
  const moves = getLegalMoves(board, player);
  if (moves.length === 0) return null;
  if (moves.length === 1) return moves[0];

  const rng = seed !== undefined ? createRng(seed) : Math.random;
  const { empty } = countDiscs(board);

  if (difficulty === "custom") {
    const elo = clampElo(customElo ?? DEFAULT_CUSTOM_CPU_ELO, CUSTOM_ELO_MIN, CUSTOM_ELO_MAX);
    if (elo < 950) {
      // Lower Elo: occasional blunder + high positional noise scaled by Elo
      const blunderChance = Math.max(0, (900 - elo) / 1000);
      if (rng() < blunderChance) {
        return moves[Math.floor(rng() * moves.length)];
      }
      const noise = 50 + ((950 - elo) / 350) * 90;
      const scored = moves.map((m) => {
        const next = applyMove(board, m.index, player)!.board;
        const score = evaluateBoard(next, player) + (rng() - 0.5) * noise;
        return { move: m, score };
      });
      scored.sort((a, b) => b.score - a.score);
      return scored[0].move;
    }

    const opp: Disc = player === BLACK ? WHITE : BLACK;
    const ordered = orderMoves(moves);
    let baseDepth = 2;
    let jitter = 0;

    if (elo < 1350) {
      baseDepth = 2;
      jitter = Math.round(40 - ((elo - 950) / 400) * 28);
    } else if (elo < 1750) {
      baseDepth = elo >= 1550 && empty <= 7 ? empty : 3;
      jitter = Math.round(12 - ((elo - 1350) / 400) * 10);
    } else if (elo < 2050) {
      baseDepth = empty <= 8 ? empty : 4;
      jitter = Math.max(0, Math.round(2 - ((elo - 1750) / 300) * 2));
    } else {
      baseDepth = empty <= 9 ? empty : 5;
      jitter = 0;
    }

    let bestMove = ordered[0];
    let bestScore = -Infinity;
    for (let i = 0; i < ordered.length; i++) {
      const m = ordered[i];
      const next = applyMove(board, m.index, player)!.board;
      const score =
        alphabeta(next, baseDepth - 1, -Infinity, Infinity, opp, player) +
        (jitter > 0 ? (rng() - 0.5) * jitter : 0);
      if (score > bestScore) {
        bestScore = score;
        bestMove = m;
      }
    }
    return bestMove;
  }

  if (difficulty === "casual") {
    // 1-ply positional with generous noise so beginners have room to outplay
    const scored = moves.map((m) => {
      const next = applyMove(board, m.index, player)!.board;
      const score = evaluateBoard(next, player) + (rng() - 0.5) * 70;
      return { move: m, score };
    });
    scored.sort((a, b) => b.score - a.score);
    return scored[0].move;
  }

  const baseDepth =
    difficulty === "grandmaster"
      ? empty <= 9
        ? empty
        : 5
      : difficulty === "master"
        ? empty <= 7
          ? empty
          : 3
        : 2; // tactician

  const opp: Disc = player === BLACK ? WHITE : BLACK;
  const ordered = orderMoves(moves);
  let bestMove = ordered[0];
  let bestScore = -Infinity;
  const jitter =
    difficulty === "tactician" ? 18 : difficulty === "master" ? 4 : 0;

  for (let i = 0; i < ordered.length; i++) {
    const m = ordered[i];
    const next = applyMove(board, m.index, player)!.board;
    const score =
      alphabeta(next, baseDepth - 1, -Infinity, Infinity, opp, player) +
      (jitter > 0 ? (rng() - 0.5) * jitter : 0);
    if (score > bestScore) {
      bestScore = score;
      bestMove = m;
    }
  }

  return bestMove;
}

export function calculateMatchScore(params: {
  playerDiscs: number;
  aiDiscs: number;
  corners: number;
  maxFlip: number;
  difficulty: Difficulty;
  mode: GameMode;
  customElo?: number;
}): number {
  const { playerDiscs, aiDiscs, corners, maxFlip, difficulty, mode, customElo } = params;
  const margin = playerDiscs - aiDiscs;
  const won = margin > 0;
  const draw = margin === 0;
  const diffMult =
    mode === "daily"
      ? 1.25
      : difficulty === "custom"
        ? 0.85 +
          ((clampElo(customElo ?? DEFAULT_CUSTOM_CPU_ELO, CUSTOM_ELO_MIN, CUSTOM_ELO_MAX) -
            CUSTOM_ELO_MIN) /
            (CUSTOM_ELO_MAX - CUSTOM_ELO_MIN)) *
            0.75
        : difficulty === "grandmaster"
          ? 1.5
          : difficulty === "master"
            ? 1.25
            : difficulty === "tactician"
              ? 1.05
              : 0.9;

  const base = won ? 500 : draw ? 250 : 80;
  const marginPoints = Math.max(-150, margin * 12);
  const tacticalBonus = corners * 45 + Math.min(maxFlip, 14) * 10;
  return Math.max(10, Math.round((base + marginPoints + tacticalBonus) * diffMult));
}

export function diagnoseMatch(
  board: Board,
  history: MoveRecord[],
  humanDisc: Disc = BLACK,
): MatchDiagnosis {
  const oppDisc: Disc = humanDisc === BLACK ? WHITE : BLACK;
  const { black, white } = countDiscs(board);
  const myDiscs = humanDisc === BLACK ? black : white;
  const oppDiscs = humanDisc === BLACK ? white : black;
  const myCorners = countCorners(board, humanDisc);
  const oppCorners = countCorners(board, oppDisc);

  const oppBigFlip = history
    .filter((m) => m.player === oppDisc && m.index >= 0)
    .sort((a, b) => b.flips.length - a.flips.length)[0];
  const myBigFlip = history
    .filter((m) => m.player === humanDisc && m.index >= 0)
    .sort((a, b) => b.flips.length - a.flips.length)[0];
  const myPasses = history.filter((m) => m.player === humanDisc && m.index === -1).length;
  const xSquareBlunder = history.find((m) => m.player === humanDisc && m.wasXSquare);

  if (myDiscs > oppDiscs) {
    if (myCorners >= 3) {
      return {
        headline: "Corner Dominance",
        detail: `You locked down ${myCorners} of 4 corners, anchoring stable edges to close out ${myDiscs}–${oppDiscs}.`,
        highlightIndex: CORNERS.find((c) => board[c] === humanDisc) ?? null,
      };
    }
    if (myBigFlip && myBigFlip.flips.length >= 5) {
      return {
        headline: "Decisive Counter-Flip",
        detail: `Your move at ${coordLabel(myBigFlip.index)} flipped ${myBigFlip.flips.length} discs and swung momentum your way.`,
        highlightIndex: myBigFlip.index,
      };
    }
    return {
      headline: "Clean Endgame Control",
      detail: `Steady mobility and edge positioning sealed a ${myDiscs}–${oppDiscs} victory.`,
      highlightIndex: myBigFlip?.index ?? null,
    };
  }

  if (myDiscs === oppDiscs) {
    return {
      headline: "Deadlocked Finish",
      detail: `Both sides fought to a ${myDiscs}–${oppDiscs} draw. One extra corner would have broken the tie.`,
      highlightIndex: null,
    };
  }

  // Loss diagnosis — pinpoint why so the player spots an immediate counter-strategy
  if (oppCorners >= 3 && oppCorners > myCorners) {
    return {
      headline: `Lost the Corner Battle (${myCorners} vs ${oppCorners})`,
      detail: xSquareBlunder
        ? `Playing ${coordLabel(xSquareBlunder.index)} early opened a corner. Avoid X-squares until you control the corner.`
        : `Opponent claimed ${oppCorners} corners. Next run, starve their mobility before touching edge squares.`,
      highlightIndex: xSquareBlunder?.index ?? (CORNERS.find((c) => board[c] === oppDisc) ?? null),
    };
  }

  if (myPasses >= 2) {
    return {
      headline: `Mobility Squeezed (${myPasses} Forced Passes)`,
      detail: "Taking too many discs early ran you out of safe moves. Stay quiet in the mid-game to keep options open.",
      highlightIndex: oppBigFlip?.index ?? null,
    };
  }

  if (oppBigFlip && oppBigFlip.flips.length >= 5) {
    return {
      headline: `Late Swing at ${coordLabel(oppBigFlip.index)}`,
      detail: `Opponent's ${oppBigFlip.flips.length}-disc flip at ${coordLabel(oppBigFlip.index)} turned the endgame. Guard long diagonals late.`,
      highlightIndex: oppBigFlip.index,
    };
  }

  return {
    headline: "Narrow Endgame Margin",
    detail: `Fell short ${myDiscs}–${oppDiscs}. Hold corners and aim for the last move in each quadrant.`,
    highlightIndex: oppBigFlip?.index ?? null,
  };
}
