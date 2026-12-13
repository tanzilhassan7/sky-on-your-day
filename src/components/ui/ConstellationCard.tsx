"use client";

import type { ConstellationRecord } from "@/lib/astronomy";

interface ConstellationCardProps {
  constellation: ConstellationRecord | null;
  visible: boolean;
}

export default function ConstellationCard({
  constellation,
  visible,
}: ConstellationCardProps) {
  if (!constellation || !visible) {
    return null;
  }

  const brightest = constellation.brightestStar;

  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none absolute bottom-24 left-1/2 z-30 w-[min(320px,calc(100vw-24px))] -translate-x-1/2 border border-[#B89B5E]/60 bg-[#07080C]/92 px-4 py-2.5 text-center sm:bottom-16 lg:bottom-auto lg:top-4 lg:w-auto lg:min-w-[230px]"
    >
      <div className="flex items-baseline justify-center gap-2">
        <span className="font-serif text-[22px] leading-none tracking-tight text-[#EDE6D6]">
          {constellation.name}
        </span>
        <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#B89B5E]">
          {constellation.desig}
        </span>
      </div>
      {brightest && (
        <div className="mt-1.5 border-t border-[#EDE6D6]/12 pt-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-[#EDE6D6]/75">
          Brightest ·{" "}
          <span className="text-[#EDE6D6]">{brightest.name}</span>{" "}
          <span className="text-[#B89B5E]">({brightest.mag.toFixed(2)} mag)</span>
        </div>
      )}
    </div>
  );
}
