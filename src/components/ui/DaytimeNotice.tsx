"use client";

interface DaytimeNoticeProps {
  sunAltitudeDeg: number;
  showStarsInDaytime: boolean;
  onToggleShowStars: (show: boolean) => void;
}

export default function DaytimeNotice({
  sunAltitudeDeg,
  showStarsInDaytime,
  onToggleShowStars,
}: DaytimeNoticeProps) {
  return (
    <div
      role="status"
      className="pointer-events-auto mt-3 w-full border border-[#B89B5E]/55 bg-[#0E1424]/95 px-4 py-3 text-[#EDE6D6] sm:max-w-[352px]"
    >
      <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#B89B5E]">
        Daylight Observation
      </div>
      <p className="mt-1 font-mono text-xs leading-relaxed text-[#EDE6D6]/90">
        The Sun stands {sunAltitudeDeg.toFixed(1)}° above the horizon at this
        time, washing out the stars.
      </p>
      <button
        type="button"
        onClick={() => onToggleShowStars(!showStarsInDaytime)}
        className="mt-2.5 cursor-pointer border border-[#B89B5E] bg-[#B89B5E]/15 px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-[#EDE6D6] hover:bg-[#B89B5E]/30"
      >
        {showStarsInDaytime
          ? "Restore daytime sky"
          : "Show the stars anyway"}
      </button>
    </div>
  );
}
