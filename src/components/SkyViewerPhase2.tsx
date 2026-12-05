"use client";

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { computeSkyState } from "@/lib/astronomy";
import {
  CARDINAL_AZIMUTH,
  useSkyStore,
  type CardinalDirection,
} from "@/store/useSkyStore";
import SkyCanvas from "./scene/SkyCanvas";

const emptySubscribe = () => () => {};
const DIRECTIONS: CardinalDirection[] = ["N", "E", "S", "W"];

export default function SkyViewerPhase2() {
  const {
    date,
    time,
    place,
    showStarsInDaytime,
    facing,
    viewAzDeg,
    viewAltDeg,
    viewVersion,
    showTempLabels,
    setDate,
    setTime,
    setFacing,
    setViewAngles,
    setShowStarsInDaytime,
    setShowTempLabels,
  } = useSkyStore();

  const [cameraAngles, setCameraAngles] = useState<{ az: number; alt: number }>({
    az: 0,
    alt: 18,
  });

  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  // Allow ?date=...&time=...&facing=N|E|S|W&az=...&alt=... for Phase 2 verification
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const d = params.get("date");
    const t = params.get("time");
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) setDate(d);
    if (t && /^\d{2}:\d{2}$/.test(t)) setTime(t);

    const f = params.get("facing")?.toUpperCase();
    const azParam = params.get("az");
    const altParam = params.get("alt");
    const parsedAlt =
      altParam !== null && !Number.isNaN(Number(altParam))
        ? Math.max(-10, Math.min(85, Number(altParam)))
        : undefined;

    if (azParam !== null && !Number.isNaN(Number(azParam))) {
      setViewAngles(Number(azParam), parsedAlt ?? 18);
    } else if (f === "N" || f === "E" || f === "S" || f === "W") {
      setFacing(f, parsedAlt);
    } else if (parsedAlt !== undefined) {
      setViewAngles(CARDINAL_AZIMUTH.N, parsedAlt);
    }
  }, [setDate, setTime, setFacing, setViewAngles]);

  const skyResult = useMemo(() => {
    if (!mounted) return { sky: null, error: null as string | null };
    try {
      return {
        sky: computeSkyState({ date, time, place }),
        error: null as string | null,
      };
    } catch (err) {
      return {
        sky: null,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }, [mounted, date, time, place]);

  const handleAnglesChange = useCallback((az: number, alt: number) => {
    setCameraAngles({ az, alt });
  }, []);

  const sky = skyResult.sky;
  const showStars = sky ? !sky.isDaytime || showStarsInDaytime : true;

  return (
    <div
      style={{
        position: "relative",
        width: "100vw",
        height: "100vh",
        overflow: "hidden",
        backgroundColor: "#07080C",
        color: "#EDE6D6",
      }}
    >
      {sky && (
        <SkyCanvas
          sky={sky}
          showStars={showStars}
          viewAzDeg={viewAzDeg}
          viewAltDeg={viewAltDeg}
          viewVersion={viewVersion}
          showTempLabels={showTempLabels}
          onCameraAnglesChange={handleAnglesChange}
        />
      )}

      {skyResult.error && (
        <div style={{ padding: "24px", fontFamily: "monospace" }}>
          Error computing sky: {skyResult.error}
        </div>
      )}

      {/* Minimal Phase 2 verification bar */}
      <div
        style={{
          position: "absolute",
          top: 12,
          left: 12,
          right: 12,
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "12px",
          pointerEvents: "none",
          fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace",
          fontSize: "12px",
        }}
      >
        <div
          style={{
            pointerEvents: "auto",
            background: "rgba(7, 8, 12, 0.8)",
            border: "1px solid rgba(184, 155, 94, 0.35)",
            padding: "6px 10px",
          }}
        >
          <span>{place.name}</span>
          <span style={{ color: "#B89B5E" }}> · </span>
          <span>
            {date} {time} ({place.timezone})
          </span>
          <span style={{ color: "#B89B5E" }}> · </span>
          <span>
            AZ {cameraAngles.az.toFixed(0)}° ALT {cameraAngles.alt.toFixed(0)}°
          </span>
        </div>

        <div
          style={{
            pointerEvents: "auto",
            display: "flex",
            alignItems: "center",
            gap: "6px",
            background: "rgba(7, 8, 12, 0.8)",
            border: "1px solid rgba(184, 155, 94, 0.35)",
            padding: "4px 8px",
          }}
        >
          {DIRECTIONS.map((dir) => (
            <button
              key={dir}
              type="button"
              onClick={() => setFacing(dir)}
              style={{
                cursor: "pointer",
                padding: "3px 8px",
                border:
                  facing === dir
                    ? "1px solid #B89B5E"
                    : "1px solid rgba(237, 230, 214, 0.2)",
                background:
                  facing === dir ? "rgba(184, 155, 94, 0.2)" : "transparent",
                color: facing === dir ? "#B89B5E" : "#EDE6D6",
              }}
            >
              {dir}
            </button>
          ))}

          <button
            type="button"
            onClick={() =>
              setViewAngles(
                cameraAngles.az,
                Math.min(80, cameraAngles.alt + 15)
              )
            }
            style={{
              cursor: "pointer",
              padding: "3px 6px",
              border: "1px solid rgba(237, 230, 214, 0.2)",
              background: "transparent",
              color: "#EDE6D6",
            }}
          >
            Tilt +
          </button>
          <button
            type="button"
            onClick={() =>
              setViewAngles(
                cameraAngles.az,
                Math.max(0, cameraAngles.alt - 15)
              )
            }
            style={{
              cursor: "pointer",
              padding: "3px 6px",
              border: "1px solid rgba(237, 230, 214, 0.2)",
              background: "transparent",
              color: "#EDE6D6",
            }}
          >
            Tilt -
          </button>

          <label
            style={{
              marginLeft: "8px",
              display: "inline-flex",
              alignItems: "center",
              gap: "4px",
              cursor: "pointer",
            }}
          >
            <input
              type="checkbox"
              checked={showTempLabels}
              onChange={(e) => setShowTempLabels(e.target.checked)}
            />
            <span>Labels</span>
          </label>

          {sky?.isDaytime && (
            <button
              type="button"
              onClick={() => setShowStarsInDaytime(!showStarsInDaytime)}
              style={{
                marginLeft: "8px",
                cursor: "pointer",
                padding: "3px 8px",
                border: "1px solid #B89B5E",
                color: "#B89B5E",
                background: "transparent",
              }}
            >
              {showStarsInDaytime ? "Hide daytime stars" : "Show stars anyway"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
