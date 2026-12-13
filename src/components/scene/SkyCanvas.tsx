"use client";

import { useRef } from "react";
import { Canvas } from "@react-three/fiber";
import type { ConstellationRecord, SkyState } from "@/lib/astronomy";
import SkyCameraRig from "./SkyCameraRig";
import SkyDome from "./SkyDome";
import StarField from "./StarField";
import StarTrails from "./StarTrails";
import MilkyWayLayer from "./MilkyWayLayer";
import SolarSystemBodies from "./SolarSystemBodies";
import HorizonAtmosphere from "./HorizonAtmosphere";
import ConstellationLayer from "./ConstellationLayer";
import { areConstellationsInteractive } from "./twilight";
import Effects from "./Effects";
import {
  LabelProjector,
  useSkyOverlayLabels,
} from "./ProjectedLabelsLayer";
import type { CameraMotionState, SkyTransitionState } from "./transitionTypes";

interface SkyCanvasProps {
  sky: SkyState;
  showStars: boolean;
  forceShowStars: boolean;
  isAnimating?: boolean;
  idlePaused?: boolean;
  viewAzDeg: number;
  viewAltDeg: number;
  fovDeg: number;
  viewVersion: number;
  reducedMotion: boolean;
  showTempStarLabels: boolean;
  transitionRef: React.RefObject<SkyTransitionState>;
  onCameraChange?: (azDeg: number, altDeg: number, fovDeg: number) => void;
  onActiveConstellationChange?: (constellation: ConstellationRecord | null) => void;
}

export default function SkyCanvas({
  sky,
  showStars,
  forceShowStars,
  isAnimating = false,
  idlePaused = false,
  viewAzDeg,
  viewAltDeg,
  fovDeg,
  viewVersion,
  reducedMotion,
  showTempStarLabels,
  transitionRef,
  onCameraChange,
  onActiveConstellationChange,
}: SkyCanvasProps) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const cameraMotionRef = useRef<CameraMotionState>({
    yawRad: (viewAzDeg * Math.PI) / 180,
    pitchRad: (viewAltDeg * Math.PI) / 180,
    parallaxX: 0,
    parallaxY: 0,
    velYawRad: 0,
    velPitchRad: 0,
    reducedMotion,
  });
  const constellationsInteractive = areConstellationsInteractive(
    sky.sun.altitudeDeg,
    forceShowStars
  );
  const overlayLabels = useSkyOverlayLabels(
    sky,
    showTempStarLabels,
    showStars
  );

  return (
    <div style={{ position: "relative", width: "100%", height: "100%", touchAction: "none" }}>
      <Canvas
        dpr={[1, 2]}
        camera={{ position: [0, 0, 0], fov: fovDeg, near: 0.1, far: 1000 }}
        gl={{ antialias: true, powerPreference: "high-performance" }}
        style={{ width: "100%", height: "100%", display: "block", touchAction: "none" }}
      >
        <color attach="background" args={["#040509"]} />
        <SkyCameraRig
          viewAzDeg={viewAzDeg}
          viewAltDeg={viewAltDeg}
          fovDeg={fovDeg}
          viewVersion={viewVersion}
          reducedMotion={reducedMotion}
          idlePaused={idlePaused || isAnimating}
          cameraMotionRef={cameraMotionRef}
          onCameraChange={onCameraChange}
        />
        <SkyDome
          sunAltitudeDeg={sky.sun.altitudeDeg}
          sunDirThree={sky.sun.three}
          forceShowStars={forceShowStars}
          transitionRef={transitionRef}
        />
        <MilkyWayLayer
          rotEqjHor={sky.rotEqjHor}
          sunAltitudeDeg={sky.sun.altitudeDeg}
          forceShowStars={forceShowStars}
          transitionRef={transitionRef}
        />
        <StarField
          rotEqjHor={sky.rotEqjHor}
          sunAltitudeDeg={sky.sun.altitudeDeg}
          forceShowStars={forceShowStars}
          fovDeg={fovDeg}
          reducedMotion={reducedMotion}
          transitionRef={transitionRef}
        />
        <StarTrails
          rotEqjHor={sky.rotEqjHor}
          sunAltitudeDeg={sky.sun.altitudeDeg}
          forceShowStars={forceShowStars}
          transitionRef={transitionRef}
        />
        <ConstellationLayer
          rotEqjHor={sky.rotEqjHor}
          interactive={constellationsInteractive}
          isAnimating={isAnimating}
          fovDeg={fovDeg}
          reducedMotion={reducedMotion}
          onActiveChange={onActiveConstellationChange}
        />
        <SolarSystemBodies
          sun={sky.sun}
          moon={sky.moon}
          planets={sky.planets}
          showPlanetsInDaytime={forceShowStars}
          transitionRef={transitionRef}
        />
        <HorizonAtmosphere
          sunAltitudeDeg={sky.sun.altitudeDeg}
          forceShowStars={forceShowStars}
          transitionRef={transitionRef}
          cameraMotionRef={cameraMotionRef}
        />
        <LabelProjector items={overlayLabels} containerRef={overlayRef} />
        <Effects />
      </Canvas>
      <div
        ref={overlayRef}
        style={{
          position: "absolute",
          inset: 0,
          overflow: "hidden",
          pointerEvents: "none",
        }}
      />
    </div>
  );
}
