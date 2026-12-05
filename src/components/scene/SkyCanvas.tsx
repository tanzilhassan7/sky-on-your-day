"use client";

import { useRef } from "react";
import { Canvas } from "@react-three/fiber";
import type { SkyState } from "@/lib/astronomy";
import StarField from "./StarField";
import SolarSystemBodies from "./SolarSystemBodies";
import HorizonReference from "./HorizonReference";
import BasicSkyCamera from "./BasicSkyCamera";
import {
  LabelProjector,
  useSkyOverlayLabels,
} from "./ProjectedLabelsLayer";

interface SkyCanvasProps {
  sky: SkyState;
  showStars: boolean;
  viewAzDeg: number;
  viewAltDeg: number;
  viewVersion: number;
  showTempLabels: boolean;
  onCameraAnglesChange?: (azDeg: number, altDeg: number) => void;
}

export default function SkyCanvas({
  sky,
  showStars,
  viewAzDeg,
  viewAltDeg,
  viewVersion,
  showTempLabels,
  onCameraAnglesChange,
}: SkyCanvasProps) {
  const overlayRef = useRef<HTMLDivElement>(null);
  const overlayLabels = useSkyOverlayLabels(sky, showTempLabels, showStars);

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }}>
      <Canvas
        dpr={[1, 2]}
        camera={{ position: [0, 0, 0], fov: 74, near: 0.1, far: 1000 }}
        gl={{ antialias: true, powerPreference: "high-performance" }}
        style={{ width: "100%", height: "100%", display: "block" }}
      >
        <color attach="background" args={["#07080C"]} />
        <BasicSkyCamera
          viewAzDeg={viewAzDeg}
          viewAltDeg={viewAltDeg}
          viewVersion={viewVersion}
          onAnglesChange={onCameraAnglesChange}
        />
        <StarField rotEqjHor={sky.rotEqjHor} visible={showStars} />
        <SolarSystemBodies
          sun={sky.sun}
          moon={sky.moon}
          planets={sky.planets}
          showPlanetsInDaytime={showStars}
        />
        <HorizonReference />
        <LabelProjector items={overlayLabels} containerRef={overlayRef} />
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
