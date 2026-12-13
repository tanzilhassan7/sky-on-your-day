"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import * as THREE from "three";
import gsap from "gsap";
import { DateTime } from "luxon";
import {
  computeSkyState,
  type ConstellationRecord,
  type SkyState,
} from "@/lib/astronomy";
import {
  buildShareableSkyUrl,
  encodeSkySearchParams,
  parseSkySearchParams,
} from "@/lib/url/skyParams";
import {
  CARDINAL_AZIMUTH,
  DEFAULT_VIEW_ALT_DEG,
  useSkyStore,
  type CardinalDirection,
} from "@/store/useSkyStore";
import SkyCanvas from "./scene/SkyCanvas";
import {
  areConstellationsInteractive,
  getTwilightStateInfo,
} from "./scene/twilight";
import type { SkyTransitionState } from "./scene/transitionTypes";
import dynamic from "next/dynamic";
import SkyInputForm, {
  formatDisplayDate,
  type SkyFormSubmitPayload,
} from "./ui/SkyInputForm";
import DaytimeNotice from "./ui/DaytimeNotice";
import ConstellationCard from "./ui/ConstellationCard";

const PosterModal = dynamic(() => import("./ui/PosterModal"), { ssr: false });

const emptySubscribe = () => () => {};
const DIRECTIONS: CardinalDirection[] = ["N", "E", "S", "W"];

function shortestAngleDiff(a: number, b: number): number {
  return ((a - b + 540) % 360) - 180;
}

function formatSiderealHours(hours: number): string {
  const totalMinutes = Math.round(hours * 60) % (24 * 60);
  const hh = Math.floor(totalMinutes / 60);
  const mm = totalMinutes % 60;
  return `${String(hh).padStart(2, "0")}h ${String(mm).padStart(2, "0")}m`;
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
    caption,
    showStarsInDaytime,
    viewAzDeg,
    viewAltDeg,
    fovDeg,
    viewVersion,
    showTempStarLabels,
    setDate,
    setTime,
    setPlace,
    setCaption,
    setFacing,
    setViewAngles,
    setShowStarsInDaytime,
    setShowTempStarLabels,
  } = useSkyStore();

  const [cameraTelemetry, setCameraTelemetry] = useState<{
    az: number;
    alt: number;
    fov: number;
  } | null>(null);

  const [formExpanded, setFormExpanded] = useState(true);
  const [isAnimating, setIsAnimating] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [posterOpen, setPosterOpen] = useState(false);
  const [activeConstellation, setActiveConstellation] =
    useState<ConstellationRecord | null>(null);

  const transitionRef = useRef<SkyTransitionState>({
    active: false,
    spinAngle: 0,
    trailAngle: 0,
    trailStrength: 0,
    progress: 1,
    poleAxis: new THREE.Vector3(0, 1, 0),
    prevSky: null,
    targetSky: null,
  });

  const timelineRef = useRef<gsap.core.Timeline | null>(null);
  const dateCounterRef = useRef<HTMLDivElement>(null);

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

  // Hydrate initial sky & view from shareable URL params
  useEffect(() => {
    const parsed = parseSkySearchParams(window.location.search);
    if (parsed.date) setDate(parsed.date);
    if (parsed.time) setTime(parsed.time);
    if (parsed.place) setPlace(parsed.place);
    if (parsed.caption !== undefined) setCaption(parsed.caption);
    if (parsed.labels) setShowTempStarLabels(true);

    if (parsed.azDeg !== undefined) {
      setViewAngles(
        parsed.azDeg,
        parsed.altDeg ?? DEFAULT_VIEW_ALT_DEG,
        parsed.fovDeg
      );
    } else if (parsed.altDeg !== undefined || parsed.fovDeg !== undefined) {
      setViewAngles(
        CARDINAL_AZIMUTH.N,
        parsed.altDeg ?? DEFAULT_VIEW_ALT_DEG,
        parsed.fovDeg
      );
    }
  }, [
    setDate,
    setTime,
    setPlace,
    setCaption,
    setViewAngles,
    setShowTempStarLabels,
  ]);

  useEffect(() => {
    return () => {
      timelineRef.current?.kill();
    };
  }, []);

  const skyResult = useMemo(() => {
    if (!mounted) return { sky: null as SkyState | null, error: null as string | null };
    try {
      return {
        sky: computeSkyState({ date, time, place }),
        error: null as string | null,
      };
    } catch (err) {
      return {
        sky: null as SkyState | null,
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

  const finishTransition = useCallback(() => {
    transitionRef.current.active = false;
    transitionRef.current.spinAngle = 0;
    transitionRef.current.trailAngle = 0;
    transitionRef.current.trailStrength = 0;
    transitionRef.current.progress = 1;
    setIsAnimating(false);
  }, []);

  const skipTransition = useCallback(() => {
    const tl = timelineRef.current;
    timelineRef.current = null;
    if (tl) {
      tl.kill();
    }
    finishTransition();
  }, [finishTransition]);

  // Allow Escape key to skip active time-travel animation
  useEffect(() => {
    if (!isAnimating) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        skipTransition();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isAnimating, skipTransition]);

  const handleFormSubmit = useCallback(
    (payload: SkyFormSubmitPayload) => {
      let nextSky: SkyState;
      try {
        nextSky = computeSkyState({
          date: payload.date,
          time: payload.time,
          place: payload.place,
        });
      } catch {
        return;
      }

      const prevSky = skyResult.sky;

      // Update store & shareable URL
      setDate(payload.date);
      setTime(payload.time);
      setPlace(payload.place);
      setCaption(payload.caption);
      setShowStarsInDaytime(false);
      setFormExpanded(false);

      const query = encodeSkySearchParams(payload);
      window.history.replaceState(null, "", `?${query}`);

      timelineRef.current?.kill();

      if (reducedMotion) {
        finishTransition();
        return;
      }

      const pole = new THREE.Vector3(
        nextSky.poleOfDateThree.x,
        nextSky.poleOfDateThree.y,
        nextSky.poleOfDateThree.z
      ).normalize();

      const startMs = prevSky
        ? prevSky.time.utcDate.getTime()
        : Date.now();
      const targetMs = nextSky.time.utcDate.getTime();

      transitionRef.current = {
        active: true,
        spinAngle: -4 * Math.PI,
        trailAngle: 0,
        trailStrength: 0,
        progress: 0,
        poleAxis: pole,
        prevSky,
        targetSky: nextSky,
      };

      const animProxy = {
        spinAngle: -4 * Math.PI,
        trailAngle: 0,
        trailStrength: 0,
        progress: 0,
        timeMs: startMs,
      };

      setIsAnimating(true);

      const tl = gsap.timeline({
        onUpdate: () => {
          transitionRef.current.spinAngle = animProxy.spinAngle;
          transitionRef.current.trailAngle = animProxy.trailAngle;
          transitionRef.current.trailStrength = animProxy.trailStrength;
          transitionRef.current.progress = animProxy.progress;

          if (dateCounterRef.current) {
            const dt = DateTime.fromMillis(Math.round(animProxy.timeMs), {
              zone: nextSky.observer.timezone,
            });
            dateCounterRef.current.textContent = dt.isValid
              ? dt.toFormat("dd LLL yyyy · HH:mm")
              : `${formatDisplayDate(payload.date)} · ${payload.time}`;
          }
        },
        onComplete: () => {
          timelineRef.current = null;
          finishTransition();
        },
      });

      tl.to(
        animProxy,
        {
          spinAngle: 0,
          progress: 1,
          timeMs: targetMs,
          duration: 4.0,
          ease: "power3.inOut",
        },
        0
      );
      // Shorter bright-star arcs ramp up before peak speed (~1.7s) and fade as sphere decelerates
      tl.to(
        animProxy,
        {
          trailAngle: 0.036,
          trailStrength: 1.0,
          duration: 1.65,
          ease: "power2.out",
        },
        0
      );
      tl.to(
        animProxy,
        {
          trailAngle: 0,
          trailStrength: 0,
          duration: 1.95,
          ease: "power2.out",
        },
        1.85
      );

      timelineRef.current = tl;
    },
    [
      skyResult.sky,
      reducedMotion,
      setDate,
      setTime,
      setPlace,
      setCaption,
      setShowStarsInDaytime,
      finishTransition,
    ]
  );

  async function handleCopyShareLink() {
    const url = buildShareableSkyUrl(
      window.location.origin,
      window.location.pathname,
      { date, time, place, caption }
    );
    window.history.replaceState(null, "", `?${encodeSkySearchParams({ date, time, place, caption })}`);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      setCopiedUrl(false);
    }
  }

  const sky = skyResult.sky;
  const showStars = sky ? !sky.isDaytime || showStarsInDaytime : true;
  const twilightInfo = sky ? getTwilightStateInfo(sky.sun.altitudeDeg) : null;
  const constellationsInteractive = sky
    ? areConstellationsInteractive(sky.sun.altitudeDeg, showStarsInDaytime)
    : false;
  const activeAzDeg = cameraTelemetry ? cameraTelemetry.az : viewAzDeg;
  const activeAltDeg = cameraTelemetry ? cameraTelemetry.alt : viewAltDeg;
  const activeFovDeg = cameraTelemetry ? cameraTelemetry.fov : fovDeg;

  const activeDirection = cameraTelemetry
    ? DIRECTIONS.find(
        (dir) =>
          Math.abs(shortestAngleDiff(cameraTelemetry.az, CARDINAL_AZIMUTH[dir])) <=
          3
      )
    : undefined;

  const hudVisibilityClass = isAnimating
    ? "opacity-15 pointer-events-none transition-opacity duration-500"
    : "opacity-100 transition-opacity duration-500";

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#07080C] text-[#EDE6D6]">
      {sky && (
        <SkyCanvas
          sky={sky}
          showStars={showStars}
          forceShowStars={showStarsInDaytime}
          isAnimating={isAnimating}
          idlePaused={formExpanded || posterOpen || activeConstellation !== null}
          viewAzDeg={viewAzDeg}
          viewAltDeg={viewAltDeg}
          fovDeg={fovDeg}
          viewVersion={viewVersion}
          reducedMotion={reducedMotion}
          showTempStarLabels={showTempStarLabels}
          transitionRef={transitionRef}
          onCameraChange={handleCameraChange}
          onActiveConstellationChange={setActiveConstellation}
        />
      )}

      <ConstellationCard
        constellation={activeConstellation}
        visible={constellationsInteractive && !isAnimating}
      />

      {skyResult.error && (
        <div className="p-6 font-mono text-xs text-[#EDE6D6]">
          Error computing sky: {skyResult.error}
        </div>
      )}

      {/* Top-left editorial masthead, input form & daytime notice */}
      <div
        className={`pointer-events-none absolute left-3 right-3 top-3 z-30 sm:left-4 sm:right-auto sm:top-4 ${hudVisibilityClass}`}
      >
        <SkyInputForm
          key={`${date}-${time}-${place.latitude}-${place.longitude}-${caption}`}
          initialDate={date}
          initialTime={time}
          initialPlace={place}
          initialCaption={caption}
          isExpanded={formExpanded}
          onToggleExpand={setFormExpanded}
          onSubmit={handleFormSubmit}
        />

        {sky?.isDaytime && !isAnimating && (
          <DaytimeNotice
            sunAltitudeDeg={sky.sun.altitudeDeg}
            showStarsInDaytime={showStarsInDaytime}
            onToggleShowStars={setShowStarsInDaytime}
          />
        )}

        {sky?.time.dstNote && !isAnimating && (
          <div className="pointer-events-auto mt-2 max-w-[352px] border border-[#EDE6D6]/20 bg-[#07080C]/90 px-3 py-2 font-mono text-[10px] text-[#EDE6D6]/75">
            {sky.time.dstNote}
          </div>
        )}
      </div>

      {/* Compass bearings, FOV readout, and share link (bottom dock on mobile, top-right on desktop) */}
      <div
        className={`pointer-events-none absolute bottom-3 left-3 right-3 z-30 flex flex-col-reverse items-center gap-1.5 sm:bottom-auto sm:left-auto sm:right-4 sm:top-4 sm:flex-col sm:items-end sm:gap-2 ${hudVisibilityClass}`}
      >
        <div className="pointer-events-auto flex items-center gap-1.5 border border-[#B89B5E]/35 bg-[#07080C]/90 px-2.5 py-1.5 font-mono text-[11px]">
          {DIRECTIONS.map((dir) => {
            const isActive = activeDirection === dir;
            return (
              <button
                key={dir}
                type="button"
                onClick={() => setFacing(dir)}
                className={`cursor-pointer border px-2 py-0.5 ${
                  isActive
                    ? "border-[#B89B5E] bg-[#B89B5E]/22 text-[#B89B5E]"
                    : "border-[#EDE6D6]/20 bg-transparent text-[#EDE6D6] hover:border-[#B89B5E]/60"
                }`}
              >
                {dir}
              </button>
            );
          })}

          <span className="mx-1 h-3.5 w-px bg-[#EDE6D6]/20" aria-hidden="true" />

          <button
            type="button"
            disabled={!sky}
            onClick={() => setPosterOpen(true)}
            className="cursor-pointer border border-[#B89B5E]/60 px-2 py-0.5 text-[10px] uppercase tracking-[0.14em] text-[#B89B5E] hover:border-[#B89B5E] hover:bg-[#B89B5E]/15 disabled:opacity-40"
          >
            Poster
          </button>

          <button
            type="button"
            onClick={handleCopyShareLink}
            className="cursor-pointer border border-[#EDE6D6]/20 px-2 py-0.5 text-[10px] uppercase tracking-[0.14em] text-[#EDE6D6]/85 hover:border-[#B89B5E] hover:text-[#B89B5E]"
          >
            {copiedUrl ? "Copied" : "Share"}
          </button>
        </div>

        <div className="border-r border-[#B89B5E]/40 bg-[#07080C]/80 px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.16em] text-[#EDE6D6]/75">
          AZ {activeAzDeg.toFixed(0).padStart(3, "0")}° · ALT{" "}
          {activeAltDeg >= 0 ? "+" : ""}
          {activeAltDeg.toFixed(0)}° · FOV{" "}
          {activeFovDeg.toFixed(0)}°
        </div>
      </div>

      {/* Bottom-left coordinate telemetry */}
      {sky && (
        <div
          className={`pointer-events-none absolute bottom-4 left-4 z-20 hidden border-t border-[#EDE6D6]/20 bg-[#07080C]/78 pt-2 font-mono text-[10px] uppercase tracking-[0.15em] text-[#EDE6D6]/70 sm:block ${hudVisibilityClass}`}
        >
          <div>
            {Math.abs(sky.observer.latitude).toFixed(3)}°{" "}
            {sky.observer.latitude >= 0 ? "N" : "S"} ·{" "}
            {Math.abs(sky.observer.longitude).toFixed(3)}°{" "}
            {sky.observer.longitude >= 0 ? "E" : "W"}
          </div>
          <div className="mt-0.5 text-[#B89B5E]/90">
            LST {formatSiderealHours(sky.localSiderealTimeHours)} ·{" "}
            {sky.time.utcIso.slice(0, 16).replace("T", " ")} UTC
          </div>
        </div>
      )}

      {/* Bottom-right celestial summary & optional inscription */}
      {sky && twilightInfo && (
        <div
          className={`pointer-events-none absolute bottom-4 right-4 z-20 hidden border-t border-[#EDE6D6]/20 bg-[#07080C]/78 pt-2 text-right sm:block ${hudVisibilityClass}`}
        >
          {caption && (
            <div className="mb-1 font-serif text-base italic text-[#EDE6D6]/90">
              “{caption}”
            </div>
          )}
          <div className="font-mono text-[10px] uppercase tracking-[0.15em] text-[#EDE6D6]/70">
            Moon · {sky.moon.phaseName}{" "}
            {Math.round(sky.moon.illuminatedFraction * 100)}% · Sun{" "}
            {sky.sun.altitudeDeg >= 0 ? "+" : ""}
            {sky.sun.altitudeDeg.toFixed(1)}° ·{" "}
            <span className="text-[#B89B5E]">{twilightInfo.label}</span>
          </div>
        </div>
      )}

      {/* Time-travel rolling date counter + skip button */}
      {isAnimating && (
        <div
          role="status"
          aria-live="polite"
          className="pointer-events-auto absolute bottom-16 left-1/2 z-40 flex w-[calc(100vw-24px)] max-w-[380px] -translate-x-1/2 items-center justify-between gap-4 border border-[#B89B5E]/60 bg-[#07080C]/92 px-4 py-3 sm:bottom-10 sm:w-auto sm:max-w-none sm:px-5"
        >
          <div>
            <div className="font-mono text-[9px] uppercase tracking-[0.22em] text-[#B89B5E]">
              Slewing Celestial Sphere
            </div>
            <div
              ref={dateCounterRef}
              className="mt-0.5 font-mono text-sm tracking-[0.1em] text-[#EDE6D6] sm:text-base sm:tracking-[0.12em]"
            >
              {formatDisplayDate(date)} · {time}
            </div>
          </div>
          <button
            type="button"
            onClick={skipTransition}
            className="cursor-pointer border border-[#B89B5E] px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-[#B89B5E] hover:bg-[#B89B5E]/20"
          >
            Skip
          </button>
        </div>
      )}
      {sky && posterOpen && (
        <PosterModal
          key={`${sky.time.utcIso}-${sky.observer.latitude}-${sky.observer.longitude}-${showStars}`}
          open={posterOpen}
          sky={sky}
          caption={caption}
          defaultShowStars={showStars}
          onClose={() => setPosterOpen(false)}
        />
      )}
    </div>
  );
}
