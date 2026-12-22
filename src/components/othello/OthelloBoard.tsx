"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  BLACK,
  CORNERS,
  WHITE,
  type Board,
  type Disc,
  type LegalMove,
} from "@/lib/othello/engine";
import type { BoardTheme } from "@/lib/othello/meta";

export interface BurstEvent {
  id: number;
  originIndex: number;
  flippedIndices: number[];
  isCorner: boolean;
  player: Disc;
}

interface OthelloBoardProps {
  board: Board;
  legalMoves: LegalMove[];
  turn: Disc;
  canInteract: boolean;
  lastMoveIndex: number | null;
  flippedIndices: number[];
  moveSeq: number;
  hintIndex: number | null;
  highlightIndex: number | null;
  theme: BoardTheme;
  shakeLevel: "none" | "sm" | "lg";
  burstEvent: BurstEvent | null;
  onSelectCell: (index: number) => void;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  decay: number;
  color: string;
}

const STAR_POINTS: readonly [number, number][] = [
  [2, 2],
  [2, 6],
  [6, 2],
  [6, 6],
];

export function OthelloBoard({
  board,
  legalMoves,
  turn,
  canInteract,
  lastMoveIndex,
  flippedIndices,
  moveSeq,
  hintIndex,
  highlightIndex,
  theme,
  shakeLevel,
  burstEvent,
  onSelectCell,
}: OthelloBoardProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<Particle[]>([]);
  const rafRef = useRef<number | null>(null);

  const legalMap = useMemo(() => {
    const map = new Map<number, LegalMove>();
    for (const m of legalMoves) map.set(m.index, m);
    return map;
  }, [legalMoves]);

  const previewFlips = useMemo(() => {
    if (!canInteract || hoveredIndex === null) return new Set<number>();
    const move = legalMap.get(hoveredIndex);
    return move ? new Set(move.flips) : new Set<number>();
  }, [canInteract, hoveredIndex, legalMap]);

  const flippedSet = useMemo(() => new Set(flippedIndices), [flippedIndices]);

  // Spawn directional particle burst on impact (respects prefers-reduced-motion)
  useEffect(() => {
    if (!burstEvent || typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;

    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
      canvas.width = Math.round(rect.width * dpr);
      canvas.height = Math.round(rect.height * dpr);
    }

    const cellW = rect.width / 8;
    const cellH = rect.height / 8;
    const originR = burstEvent.originIndex >> 3;
    const originC = burstEvent.originIndex & 7;
    const ox = (originC + 0.5) * cellW;
    const oy = (originR + 0.5) * cellH;

    const baseColors = burstEvent.isCorner
      ? ["#FBBF24", "#FDE68A", "#FFFFFF", theme.accentHex]
      : burstEvent.player === BLACK
        ? ["#34D399", "#94A3B8", "#E2E8F0"]
        : ["#F8FAFC", "#FDE68A", "#A7F3D0"];

    const count = burstEvent.isCorner ? 26 : burstEvent.flippedIndices.length >= 4 ? 18 : 10;
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
      const speed = (burstEvent.isCorner ? 1.8 : 1.1) + Math.random() * 2.4;
      particlesRef.current.push({
        x: ox,
        y: oy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: (burstEvent.isCorner ? 3.2 : 2.2) + Math.random() * 2.2,
        alpha: 1,
        decay: 0.025 + Math.random() * 0.02,
        color: baseColors[i % baseColors.length],
      });
    }

    // Subtle sparkles at each flipped disc
    for (const fIdx of burstEvent.flippedIndices.slice(0, 8)) {
      const fr = fIdx >> 3;
      const fc = fIdx & 7;
      const fx = (fc + 0.5) * cellW;
      const fy = (fr + 0.5) * cellH;
      for (let k = 0; k < 3; k++) {
        const a = Math.random() * Math.PI * 2;
        particlesRef.current.push({
          x: fx,
          y: fy,
          vx: Math.cos(a) * (0.6 + Math.random() * 1.1),
          vy: Math.sin(a) * (0.6 + Math.random() * 1.1),
          size: 1.8 + Math.random() * 1.6,
          alpha: 0.85,
          decay: 0.032 + Math.random() * 0.018,
          color: baseColors[k % baseColors.length],
        });
      }
    }

    if (rafRef.current !== null) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const tick = () => {
      const curRect = canvas.getBoundingClientRect();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, curRect.width, curRect.height);

      const next: Particle[] = [];
      for (const p of particlesRef.current) {
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.94;
        p.vy *= 0.94;
        p.alpha -= p.decay;
        if (p.alpha > 0.02) {
          ctx.globalAlpha = Math.max(0, p.alpha);
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
          next.push(p);
        }
      }
      ctx.globalAlpha = 1;
      particlesRef.current = next;

      if (next.length > 0) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        rafRef.current = null;
      }
    };

    rafRef.current = requestAnimationFrame(tick);
  }, [burstEvent, theme.accentHex]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  const shakeClass =
    shakeLevel === "lg"
      ? "animate-shake-lg"
      : shakeLevel === "sm"
        ? "animate-shake-sm"
        : "";

  const originRow = lastMoveIndex !== null ? lastMoveIndex >> 3 : 0;
  const originCol = lastMoveIndex !== null ? lastMoveIndex & 7 : 0;

  return (
    <div
      key={`shake-${moveSeq}-${shakeLevel}`}
      className={`relative mx-auto w-full max-w-[min(92vw,440px)] select-none rounded-2xl p-2 shadow-[0_20px_50px_rgba(0,0,0,0.55)] ring-1 ring-white/10 ${theme.frameBg} ${shakeClass}`}
    >
      {/* Inner recessed board */}
      <div
        className={`relative aspect-square w-full overflow-hidden rounded-xl border border-black/40 shadow-inner ${theme.boardBg}`}
      >
        {/* Classic 4 Othello star points */}
        {STAR_POINTS.map(([r, c]) => (
          <span
            key={`star-${r}-${c}`}
            aria-hidden="true"
            style={{
              left: `${(c / 8) * 100}%`,
              top: `${(r / 8) * 100}%`,
            }}
            className="pointer-events-none absolute z-10 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/45 ring-1 ring-white/15"
          />
        ))}

        {/* 8x8 Grid */}
        <div
          role="grid"
          aria-label="Othello 8 by 8 board"
          className="grid h-full w-full grid-cols-8 grid-rows-8"
        >
          {board.map((cell, idx) => {
            const row = idx >> 3;
            const col = idx & 7;
            const legal = canInteract ? legalMap.get(idx) : undefined;
            const isLast = lastMoveIndex === idx;
            const isFlipped = flippedSet.has(idx);
            const isHint = hintIndex === idx;
            const isHighlight = highlightIndex === idx;
            const isPreviewFlip = previewFlips.has(idx);
            const isCornerSquare = (CORNERS as readonly number[]).includes(idx);

            // Wave stagger delay outward from placed disc
            const dist = Math.max(Math.abs(row - originRow), Math.abs(col - originCol));
            const flipDelayMs = isFlipped ? Math.min(dist * 45, 320) : 0;

            return (
              <button
                key={idx}
                type="button"
                role="gridcell"
                aria-label={`Row ${row + 1} Column ${String.fromCharCode(65 + col)}${
                  cell === BLACK ? ", Black disc" : cell === WHITE ? ", White disc" : legal ? `, Legal move flipping ${legal.flips.length}` : ", Empty"
                }`}
                disabled={!legal}
                onClick={() => {
                  if (legal) {
                    setHoveredIndex(null);
                    onSelectCell(idx);
                  }
                }}
                onMouseEnter={() => {
                  if (legal) setHoveredIndex(idx);
                }}
                onMouseLeave={() => {
                  if (hoveredIndex === idx) setHoveredIndex(null);
                }}
                className={`group relative flex items-center justify-center border-[0.5px] transition-colors duration-150 focus:outline-none focus-visible:z-20 focus-visible:ring-2 focus-visible:ring-amber-300 ${theme.cellBg} ${theme.cellBorder} ${
                  legal ? "cursor-pointer hover:bg-white/10 active:bg-white/15" : "cursor-default"
                } ${isHint ? "bg-amber-400/20 ring-2 ring-inset ring-amber-300" : ""} ${
                  isHighlight ? "ring-2 ring-inset ring-rose-400/90" : ""
                }`}
              >
                {/* Subtle corner marker tint */}
                {isCornerSquare && cell === 0 && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-1 rounded-sm border border-amber-300/15"
                  />
                )}

                {/* Legal Move Affordance */}
                {legal && cell === 0 && (
                  <span
                    className={`pointer-events-none flex items-center justify-center rounded-full transition-transform duration-150 group-hover:scale-110 ${
                      isCornerSquare
                        ? "h-6 w-6 border-2 border-amber-300/80 bg-amber-300/20 shadow-[0_0_12px_rgba(251,191,36,0.45)] animate-legal-pulse"
                        : turn === BLACK
                          ? "h-5 w-5 border-2 border-black/55 bg-black/25 animate-legal-pulse"
                          : "h-5 w-5 border-2 border-white/70 bg-white/25 animate-legal-pulse"
                    }`}
                  >
                    <span className="font-mono text-[10px] font-bold text-white/90 opacity-0 transition-opacity group-hover:opacity-100">
                      +{legal.flips.length}
                    </span>
                  </span>
                )}

                {/* Disc */}
                {cell !== 0 && (
                  <span
                    key={isLast || isFlipped ? `m-${moveSeq}-${idx}` : `s-${idx}`}
                    style={
                      isFlipped
                        ? { animationDelay: `${flipDelayMs}ms` }
                        : undefined
                    }
                    className={`relative block h-[80%] w-[80%] rounded-full border bg-gradient-to-br shadow-[0_4px_10px_rgba(0,0,0,0.45),inset_0_2px_3px_rgba(255,255,255,0.22)] ${
                      cell === BLACK ? theme.blackDisc : theme.whiteDisc
                    } ${isLast ? "animate-disc-place" : ""} ${
                      isFlipped ? "animate-disc-flip" : ""
                    } ${
                      isPreviewFlip ? "ring-2 ring-amber-300/75" : ""
                    }`}
                  >
                    {/* Last move indicator dot */}
                    {isLast && (
                      <span
                        aria-hidden="true"
                        className={`absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full ${
                          cell === BLACK
                            ? "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]"
                            : "bg-amber-500 shadow-[0_0_6px_rgba(245,158,11,0.9)]"
                        }`}
                      />
                    )}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Particle burst canvas overlay */}
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-20 h-full w-full"
        />
      </div>
    </div>
  );
}
