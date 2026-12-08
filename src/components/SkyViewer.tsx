"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";
import { computeSkyState } from "@/lib/astronomy";
import {
  CARDINAL_AZIMUTH,
  clampFov,
  DEFAULT_FOV_DEG,
  DEFAULT_VIEW_ALT_DEG,
  useSkyStore,
  type CardinalDirection,
} from "@/store/useSkyStore";
import SkyCanvas from "./scene/SkyCanvas";

const emptySubscribe = () => () => {};
const DIRECTIONS: CardinalDirection[] = ["N", "E", "S", "W"];

function shortestAngleDiff(a: number, b: number): number {
  return ((a - b + 540) % 360) - 180;
}

function subscribeReducedMotion(callback: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", callback);
  return () => mq.removeEventListener("change", callback);
}

function getReducedMotionSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export default function SkyViewer() {
  const {
    date,
    time,
    place,
    showStarsInDaytime,
    viewAzDeg,
    viewAltDeg,
    fovDeg,
    viewVersion,
    showTempStarLabels,
    setDate,
    setTime,
    setFacing,
    setViewAngles,
    setShowStarsInDaytime,
    setShowTempStarLabels,
  } = useSkyStore();

  const [cameraTelemetry, setCameraTelemetry] = useState<{
    az: number;
    alt: number;
    fov: number;
  }>({
    az: 0,
    alt: DEFAULT_VIEW_ALT_DEG,
    fov: DEFAULT_FOV_DEG,
  });

  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const reducedMotion = useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotionSnapshot,
    () => false
  );

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const d = params.get("date");
    const t = params.get("time");
    if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) setDate(d);
    if (t && /^\d{2}:\d{2}$/.test(t)) setTime(t);

    if (params.get("labels") === "1") {
      setShowTempStarLabels(true);
    }

    const f = params.get("facing")?.toUpperCase();
    const azParam = params.get("az");
    const altParam = params.get("alt");
    const fovParam = params.get("fov");

    const parsedAlt =
      altParam !== null && !Number.isNaN(Number(altParam))
        ? Math.max(-8, Math.min(85, Number(altParam)))
        : undefined;
    const parsedFov =
      fovParam !== null && !Number.isNaN(Number(fovParam))
        ? clampFov(Number(fovParam))
        : undefined;

    if (azParam !== null && !Number.isNaN(Number(azParam))) {
      setViewAngles(Number(azParam), parsedAlt ?? DEFAULT_VIEW_ALT_DEG, parsedFov);
    } else if (f === "N" || f === "E" || f === "S" || f === "W") {
      if (parsedFov !== undefined) {
        setViewAngles(
          CARDINAL_AZIMUTH[f],
          parsedAlt ?? DEFAULT_VIEW_ALT_DEG,
          parsedFov
        );
      } else {
        setFacing(f, parsedAlt);
      }
    } else if (parsedAlt !== undefined || parsedFov !== undefined) {
      setViewAngles(
        CARDINAL_AZIMUTH.N,
        parsedAlt ?? DEFAULT_VIEW_ALT_DEG,
        parsedFov
      );
    }
  }, [setDate, setTime, setFacing, setViewAngles, setShowTempStarLabels]);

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

  const handleCameraChange = useCallback(
    (az: number, alt: number, fov: number) => {
      setCameraTelemetry({ az, alt, fov });
    },
    []
  );

  const sky = skyResult.sky;
  const showStars = sky ? !sky.isDaytime || showStarsInDaytime : true;

  // Highlight cardinal button only when camera azimuth actually matches that bearing
  const activeDirection = DIRECTIONS.find(
    (dir) =>
      Math.abs(shortestAngleDiff(cameraTelemetry.az, CARDINAL_AZIMUTH[dir])) <=
      3
  );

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
          fovDeg={fovDeg}
          viewVersion={viewVersion}
          reducedMotion={reducedMotion}
          showTempStarLabels={showTempStarLabels}
          onCameraChange={handleCameraChange}
        />
      )}

      {skyResult.error && (
        <div style={{ padding: "24px", fontFamily: "monospace" }}>
          Error computing sky: {skyResult.error}
        </div>
      )}

      {/* Minimal Phase 3 telemetry & compass bar */}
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
            AZ {cameraTelemetry.az.toFixed(0)}° ALT{" "}
            {cameraTelemetry.alt.toFixed(0)}° FOV{" "}
            {cameraTelemetry.fov.toFixed(0)}°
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
          {DIRECTIONS.map((dir) => {
            const isActive = activeDirection === dir;
            return (
              <button
                key={dir}
                type="button"
                onClick={() => setFacing(dir)}
                style={{
                  cursor: "pointer",
                  padding: "3px 8px",
                  border: isActive
                    ? "1px solid #B89B5E"
                    : "1px solid rgba(237, 230, 214, 0.2)",
                  background: isActive
                    ? "rgba(184, 155, 94, 0.22)"
                    : "transparent",
                  color: isActive ? "#B89B5E" : "#EDE6D6",
                }}
              >
                {dir}
              </button>
            );
          })}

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
