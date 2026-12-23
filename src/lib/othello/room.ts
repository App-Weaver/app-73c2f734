import { BLACK, WHITE, type Board, type Disc } from "./engine";

export type RoomStatus = "waiting" | "playing" | "finished";

export interface OnlineRoomState {
  code: string;
  board: Board;
  turn: Disc;
  blackName: string;
  blackElo: number;
  whiteName: string | null;
  whiteElo: number | null;
  status: RoomStatus;
  lastMoveIndex: number | null;
  lastFlips: number[];
  moveCount: number;
  lastPassNotice: string | null;
  rematchBlack: boolean;
  rematchWhite: boolean;
  myColor: Disc | 0;
}

export function encodeBoard(board: Board): string {
  let out = "";
  for (let i = 0; i < 64; i++) {
    out += board[i] === BLACK ? "B" : board[i] === WHITE ? "W" : ".";
  }
  return out;
}

export function decodeBoard(encoded: string): Board {
  const board: Board = new Array(64).fill(0);
  for (let i = 0; i < 64 && i < encoded.length; i++) {
    const ch = encoded[i];
    if (ch === "B") board[i] = BLACK;
    else if (ch === "W") board[i] = WHITE;
  }
  return board;
}
