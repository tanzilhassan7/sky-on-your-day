"use client";

import { useEffect, useRef, useState } from "react";
import type { SkyState } from "@/lib/astronomy";
import {
  buildPosterFilename,
  FALLBACK_POSTER_HEIGHT,
  FALLBACK_POSTER_WIDTH,
  POSTER_HEIGHT,
  POSTER_WIDTH,
  renderPosterToCanvas,
  type PosterTheme,
} from "@/lib/poster/renderPoster";

interface PosterModalProps {
  open: boolean;
  sky: SkyState;
  caption: string;
  defaultShowStars: boolean;
  onClose: () => void;
}

const PREVIEW_WIDTH = 990;
const PREVIEW_HEIGHT = Math.round(
  (PREVIEW_WIDTH * POSTER_HEIGHT) / POSTER_WIDTH
);

async function tryEncodePosterPng(
  sky: SkyState,
  caption: string,
  theme: PosterTheme,
  showStars: boolean,
  targetWidth: number,
  targetHeight: number
): Promise<{ blob: Blob; width: number; height: number } | null> {
  try {
    const offscreen = document.createElement("canvas");
    await renderPosterToCanvas({
      canvas: offscreen,
      sky,
      caption,
      theme,
      showStars,
      width: targetWidth,
      height: targetHeight,
    });

    // Some browsers silently clamp oversized canvas dimensions
    if (offscreen.width !== targetWidth || offscreen.height !== targetHeight) {
      return null;
    }

    const blob = await new Promise<Blob | null>((resolve) =>
      offscreen.toBlob(resolve, "image/png")
    );
    if (!blob || blob.size === 0) {
      return null;
    }

    return { blob, width: offscreen.width, height: offscreen.height };
  } catch {
    return null;
  }
}

export default function PosterModal({
  open,
  sky,
  caption,
  defaultShowStars,
  onClose,
}: PosterModalProps) {
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);
  const [theme, setTheme] = useState<PosterTheme>("ink");
  const [includeStars, setIncludeStars] = useState(defaultShowStars);
  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;

    let cancelled = false;
    void renderPosterToCanvas({
      canvas,
      sky,
      caption,
      theme,
      showStars: includeStars,
      width: PREVIEW_WIDTH,
      height: PREVIEW_HEIGHT,
    }).catch((err) => {
      if (!cancelled) {
        setExportStatus(
          err instanceof Error ? err.message : "Failed to render poster preview"
        );
      }
    });

    return () => {
      cancelled = true;
    };
  }, [open, sky, caption, theme, includeStars]);

  async function handleDownloadPng() {
    if (exporting) return;
    setExporting(true);
    setExportStatus("Rendering A3 300 dpi chart (3508 × 4961)…");

    try {
      let encoded = await tryEncodePosterPng(
        sky,
        caption,
        theme,
        includeStars,
        POSTER_WIDTH,
        POSTER_HEIGHT
      );
      let usedFallback = false;

      if (!encoded) {
        usedFallback = true;
        encoded = await tryEncodePosterPng(
          sky,
          caption,
          theme,
          includeStars,
          FALLBACK_POSTER_WIDTH,
          FALLBACK_POSTER_HEIGHT
        );
      }

      if (!encoded) {
        throw new Error("Browser failed to encode poster PNG");
      }

      const filename = buildPosterFilename(
        sky.observer.name,
        sky.time.localDate,
        theme
      );
      const url = URL.createObjectURL(encoded.blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 4000);

      setExportStatus(
        usedFallback
          ? `Canvas limit reached — downloaded fallback ${encoded.width} × ${encoded.height} PNG (${filename})`
          : `Downloaded ${encoded.width} × ${encoded.height} PNG (${filename})`
      );
    } catch (err) {
      setExportStatus(
        err instanceof Error ? err.message : "Poster download failed"
      );
    } finally {
      setExporting(false);
    }
  }

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Printable A3 Star Atlas Poster"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#07080C]/92 p-3 sm:p-6"
    >
      <div className="flex max-h-[calc(100dvh-24px)] w-full max-w-[920px] flex-col border border-[#B89B5E]/50 bg-[#07080C] text-[#EDE6D6] sm:max-h-[calc(100dvh-48px)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDE6D6]/15 px-4 py-3 sm:px-5">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.2em] text-[#B89B5E]">
              Stereographic Print Edition · A3 300 DPI
            </div>
            <h2 className="mt-0.5 font-serif text-2xl leading-none tracking-tight text-[#EDE6D6]">
              Atlas Poster Preview
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close poster preview"
            className="cursor-pointer border border-[#EDE6D6]/25 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.16em] text-[#EDE6D6]/80 hover:border-[#B89B5E] hover:text-[#B89B5E]"
          >
            Close
          </button>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto md:grid-cols-[1fr_270px]">
          <div className="flex items-center justify-center border-b border-[#EDE6D6]/12 bg-[#0E1424]/70 p-4 md:border-b-0 md:border-r md:p-6">
            <canvas
              ref={previewCanvasRef}
              width={PREVIEW_WIDTH}
              height={PREVIEW_HEIGHT}
              aria-label="Live preview of A3 star atlas poster"
              className="max-h-[58dvh] w-auto max-w-full border border-[#B89B5E]/35 md:max-h-[68dvh]"
            />
          </div>

          <div className="flex flex-col justify-between gap-5 p-4 sm:p-5">
            <div className="space-y-5">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#EDE6D6]/70">
                  Paper Theme
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {(["ink", "ivory"] as const).map((t) => {
                    const active = theme === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        onClick={() => {
                          setTheme(t);
                          setExportStatus(null);
                        }}
                        className={`cursor-pointer border px-3 py-2 font-mono text-[11px] uppercase tracking-[0.14em] ${
                          active
                            ? "border-[#B89B5E] bg-[#B89B5E]/20 text-[#B89B5E]"
                            : "border-[#EDE6D6]/20 bg-[#0E1424] text-[#EDE6D6]/80 hover:border-[#B89B5E]/60"
                        }`}
                      >
                        {t}
                      </button>
                    );
                  })}
                </div>
              </div>

              {sky.isDaytime && (
                <label className="flex cursor-pointer items-start gap-2.5 border border-[#EDE6D6]/15 bg-[#0E1424] px-3 py-2.5 font-mono text-[11px] text-[#EDE6D6]/85">
                  <input
                    type="checkbox"
                    checked={includeStars}
                    onChange={(e) => setIncludeStars(e.target.checked)}
                    className="mt-0.5 accent-[#B89B5E]"
                  />
                  <span>Include stars & constellation lines (daytime override)</span>
                </label>
              )}

              <div className="border-t border-[#EDE6D6]/15 pt-4 font-mono text-[10px] leading-relaxed text-[#EDE6D6]/70">
                <div>FORMAT · 3508 × 4961 PX PNG (2480 × 3508 FALLBACK)</div>
                <div className="mt-1">
                  PROJECTION · STEREOGRAPHIC (N TOP, E LEFT, S BOTTOM, W RIGHT)
                </div>
                <div className="mt-1">
                  SUN ALTITUDE · {sky.sun.altitudeDeg >= 0 ? "+" : ""}
                  {sky.sun.altitudeDeg.toFixed(1)}°
                </div>
                <div className="mt-1 text-[#B89B5E]">
                  {sky.observer.name} · {sky.time.localDate}
                </div>
              </div>
            </div>

            <div>
              {exportStatus && (
                <div
                  role="status"
                  className="mb-3 break-words border border-[#EDE6D6]/20 bg-[#0E1424] px-3 py-2 font-mono text-[10px] text-[#EDE6D6]/85"
                >
                  {exportStatus}
                </div>
              )}

              <button
                type="button"
                disabled={exporting}
                onClick={handleDownloadPng}
                className="w-full cursor-pointer border border-[#B89B5E] bg-[#B89B5E]/18 px-3 py-2.5 font-mono text-xs uppercase tracking-[0.16em] text-[#EDE6D6] hover:bg-[#B89B5E]/32 disabled:cursor-wait disabled:opacity-60"
              >
                {exporting
                  ? "Generating A3 PNG..."
                  : "Download A3 PNG (3508×4961)"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
