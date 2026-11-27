import React from 'react';
import { CheckCircle2, Gift, Target } from 'lucide-react';
import { retroAudio } from '../game/audio';

interface DailyMissionProgressBarProps {
  completedCount: number;
  totalCount: number;
  unclaimedCount: number;
  onOpenMissions: () => void;
}

export const DailyMissionProgressBar: React.FC<DailyMissionProgressBarProps> = ({
  completedCount,
  totalCount,
  unclaimedCount,
  onOpenMissions,
}) => {
  const safeTotal = Math.max(0, totalCount);
  const safeCompleted = Math.min(safeTotal, Math.max(0, completedCount));
  const percentage = safeTotal > 0 ? Math.round((safeCompleted / safeTotal) * 100) : 0;
  const isAllComplete = safeTotal > 0 && safeCompleted >= safeTotal;

  const dividerPositions: number[] = [];
  for (let i = 1; i < safeTotal; i++) {
    dividerPositions.push((i / safeTotal) * 100);
  }

  return (
    <div
      id="header-daily-missions-progress-strip"
      className="w-full shrink-0 z-20 border-b border-white/10 bg-[#0a0a0a] px-2 sm:px-6 md:px-10 py-1 sm:py-1.5"
    >
      <button
        type="button"
        id="btn-header-missions-progress-bar"
        onClick={() => {
          retroAudio.playSelect();
          onOpenMissions();
        }}
        className="group flex w-full items-center gap-2 sm:gap-3 text-left focus:outline-none focus-visible:ring-1 focus-visible:ring-[#f7d302] rounded cursor-pointer"
        title={`Daily Missions Progress: ${percentage}% (${safeCompleted}/${safeTotal} completed)${
          unclaimedCount > 0 ? ` — ${unclaimedCount} reward${unclaimedCount > 1 ? 's' : ''} ready to claim!` : ''
        } — Click to view missions`}
      >
        {/* Left Label */}
        <div className="flex items-center gap-1.5 shrink-0">
          {isAllComplete ? (
            <CheckCircle2 className="size-3 sm:size-3.5 text-[#73bf2e] shrink-0" />
          ) : (
            <Target className="size-3 sm:size-3.5 text-[#f7d302] shrink-0 group-hover:scale-110 transition-transform" />
          )}
          <span className="font-mono text-[9px] sm:text-[10px] font-black uppercase tracking-wider text-white/70 group-hover:text-white transition-colors">
            <span className="hidden xs:inline sm:inline">DAILY </span>MISSIONS
          </span>
        </div>

        {/* Visual Progress Track */}
        <div
          role="progressbar"
          aria-label="Daily missions completion percentage"
          aria-valuenow={percentage}
          aria-valuemin={0}
          aria-valuemax={100}
          className="relative flex-1 h-2 sm:h-2.5 rounded-full bg-white/10 border border-white/15 overflow-hidden group-hover:border-white/30 transition-colors"
        >
          <svg
            className="block h-full w-full"
            viewBox="0 0 100 10"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="daily-missions-bar-grad-progress" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#f59e0b" />
                <stop offset="55%" stopColor="#f7d302" />
                <stop offset="100%" stopColor="#73bf2e" />
              </linearGradient>
              <linearGradient id="daily-missions-bar-grad-complete" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#73bf2e" />
                <stop offset="100%" stopColor="#a3e635" />
              </linearGradient>
            </defs>

            {percentage > 0 && (
              <rect
                x={0}
                y={0}
                width={percentage}
                height={10}
                fill={
                  isAllComplete
                    ? 'url(#daily-missions-bar-grad-complete)'
                    : 'url(#daily-missions-bar-grad-progress)'
                }
                className="transition-all duration-500 ease-out"
              />
            )}

            {dividerPositions.map((pos) => (
              <line
                key={pos}
                x1={pos}
                y1={0}
                x2={pos}
                y2={10}
                stroke="#0a0a0a"
                strokeWidth="0.7"
                strokeOpacity="0.85"
              />
            ))}
          </svg>
        </div>

        {/* Right Percentage & Claim Readout */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 font-mono">
          {unclaimedCount > 0 && (
            <span className="hidden sm:inline-flex items-center gap-1 rounded bg-[#f7d302] px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-black animate-pulse">
              <Gift className="size-2.5" />
              CLAIM ({unclaimedCount})
            </span>
          )}

          <span
            id="header-missions-progress-pct"
            className={`text-[10px] sm:text-xs font-black tabular-nums tracking-wider ${
              isAllComplete
                ? 'text-[#73bf2e]'
                : percentage > 0
                ? 'text-[#f7d302]'
                : 'text-white/50'
            }`}
          >
            {percentage}%
          </span>

          <span className="text-[9px] sm:text-[10px] font-bold tabular-nums text-white/45">
            ({safeCompleted}/{safeTotal})
          </span>
        </div>
      </button>
    </div>
  );
};
