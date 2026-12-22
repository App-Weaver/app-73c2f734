"use client";

import {
  BOARD_THEMES,
  getMilestones,
  isThemeUnlocked,
  type BoardThemeId,
  type MetaProgress,
} from "@/lib/othello/meta";

interface ThemesModalProps {
  open: boolean;
  meta: MetaProgress;
  onSelectTheme: (id: BoardThemeId) => void;
  onClose: () => void;
}

export function ThemesModal({ open, meta, onSelectTheme, onClose }: ThemesModalProps) {
  if (!open) return null;
  const milestones = getMilestones(meta);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Board themes and mastery"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 backdrop-blur-sm sm:items-center"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-sheet-up flex max-h-[88vh] w-full max-w-md flex-col rounded-3xl border border-white/15 bg-[#0f1d17] p-5 text-[#f4f7f5] shadow-2xl">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-bold">Boards & Mastery</h2>
            <p className="text-xs text-emerald-100/65">
              {meta.wins} Wins • {meta.totalCorners} Corners • {meta.dailyCompletedDates.length} Daily Boards
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close boards and mastery"
            className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/15 bg-white/5 text-sm font-semibold hover:bg-white/10"
          >
            ✕
          </button>
        </div>

        <div className="mt-4 flex-1 space-y-4 overflow-y-auto pr-0.5">
          {/* Themes */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-300/80">
              Board Themes
            </h3>
            <div className="mt-2 grid grid-cols-2 gap-2">
              {BOARD_THEMES.map((t) => {
                const unlocked = isThemeUnlocked(t.id, meta);
                const selected = meta.selectedTheme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    disabled={!unlocked}
                    onClick={() => onSelectTheme(t.id)}
                    className={`flex flex-col items-start rounded-2xl border p-3 text-left transition ${
                      selected
                        ? "border-emerald-400 bg-emerald-950/60 ring-1 ring-emerald-400/50"
                        : unlocked
                          ? "border-white/10 bg-white/5 hover:bg-white/10"
                          : "border-white/5 bg-black/30 opacity-60"
                    }`}
                  >
                    <div className="flex w-full items-center justify-between">
                      <span
                        className={`h-6 w-6 rounded-lg border border-white/20 ${t.boardBg}`}
                      />
                      <span className="text-[10px] font-semibold text-emerald-300">
                        {selected ? "Active" : unlocked ? "Unlocked" : "Locked"}
                      </span>
                    </div>
                    <p className="mt-2 text-xs font-bold text-white">{t.name}</p>
                    <p className="mt-0.5 text-[11px] leading-snug text-emerald-100/65">
                      {unlocked ? t.subtitle : t.unlockHint}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Cumulative Milestones */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-emerald-300/80">
              Mastery Milestones
            </h3>
            <div className="mt-2 space-y-2">
              {milestones.map((m) => (
                <div
                  key={m.id}
                  className="rounded-xl border border-white/10 bg-white/5 p-3"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-white">{m.title}</span>
                    <span
                      className={`font-mono font-bold ${
                        m.unlocked ? "text-emerald-300" : "text-emerald-100/60"
                      }`}
                    >
                      {m.unlocked ? "✓ Done" : `${m.current}/${m.target}`}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-emerald-100/60">{m.rewardLabel}</p>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-black/40">
                    <div
                      style={{
                        width: `${Math.min(100, Math.round((m.current / m.target) * 100))}%`,
                      }}
                      className={`h-full rounded-full ${
                        m.unlocked ? "bg-emerald-400" : "bg-amber-400/80"
                      }`}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
