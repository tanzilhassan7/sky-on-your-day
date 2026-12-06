"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { MAX_FOV_DEG, MIN_FOV_DEG } from "@/store/useSkyStore";

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const PARALLAX_AMPLITUDE_RAD = 1.2 * DEG2RAD;
const MIN_PITCH_RAD = -8 * DEG2RAD;
const MAX_PITCH_RAD = Math.PI / 2 - 0.03;

interface SkyCameraRigProps {
  viewAzDeg: number;
  viewAltDeg: number;
  fovDeg: number;
  viewVersion: number;
  reducedMotion: boolean;
  onCameraChange?: (azDeg: number, altDeg: number, fovDeg: number) => void;
}

export default function SkyCameraRig({
  viewAzDeg,
  viewAltDeg,
  fovDeg,
  viewVersion,
  reducedMotion,
  onCameraChange,
}: SkyCameraRigProps) {
  const { gl } = useThree();
  const targetYawRef = useRef(viewAzDeg * DEG2RAD);
  const targetPitchRef = useRef(viewAltDeg * DEG2RAD);
  const targetFovRef = useRef(fovDeg);

  const yawRef = useRef(viewAzDeg * DEG2RAD);
  const pitchRef = useRef(viewAltDeg * DEG2RAD);
  const fovRef = useRef(fovDeg);

  // Subtle mouse-move parallax
  const pointerNormRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const parallaxRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  // Pointer drag + pinch zoom tracking
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchDistRef = useRef<number | null>(null);
  const lastReportRef = useRef<{ az: number; alt: number; fov: number }>({
    az: viewAzDeg,
    alt: viewAltDeg,
    fov: fovDeg,
  });
  const lookTarget = useRef(new THREE.Vector3());

  // Sync camera immediately when store preset / URL query changes
  useEffect(() => {
    const yaw = viewAzDeg * DEG2RAD;
    const pitch = Math.max(MIN_PITCH_RAD, Math.min(MAX_PITCH_RAD, viewAltDeg * DEG2RAD));
    const clampedFov = Math.max(MIN_FOV_DEG, Math.min(MAX_FOV_DEG, fovDeg));

    targetYawRef.current = yaw;
    targetPitchRef.current = pitch;
    targetFovRef.current = clampedFov;
    yawRef.current = yaw;
    pitchRef.current = pitch;
    fovRef.current = clampedFov;

    const azNorm = ((viewAzDeg % 360) + 360) % 360;
    lastReportRef.current = { az: azNorm, alt: viewAltDeg, fov: clampedFov };
    if (onCameraChange) {
      onCameraChange(azNorm, viewAltDeg, clampedFov);
    }
  }, [viewAzDeg, viewAltDeg, fovDeg, viewVersion, onCameraChange]);

  useEffect(() => {
    const dom = gl.domElement;

    const getPinchDistance = (): number | null => {
      if (pointersRef.current.size !== 2) return null;
      const pts = Array.from(pointersRef.current.values());
      return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
    };

    const onPointerDown = (e: PointerEvent) => {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointersRef.current.size === 2) {
        pinchDistRef.current = getPinchDistance();
      }
      dom.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = dom.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        pointerNormRef.current = {
          x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
          y: ((e.clientY - rect.top) / rect.height) * 2 - 1,
        };
      }

      const prev = pointersRef.current.get(e.pointerId);
      if (!prev) return;

      if (pointersRef.current.size === 1) {
        const dx = e.clientX - prev.x;
        const dy = e.clientY - prev.y;
        pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

        // Scale sensitivity gently with current FOV so zoomed-in dragging feels steady
        const fovScale = fovRef.current / 74;
        const sensitivity = 0.0038 * fovScale;
        targetYawRef.current -= dx * sensitivity;
        targetPitchRef.current = Math.max(
          MIN_PITCH_RAD,
          Math.min(MAX_PITCH_RAD, targetPitchRef.current + dy * sensitivity)
        );
      } else if (pointersRef.current.size === 2) {
        pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const nextDist = getPinchDistance();
        if (nextDist && pinchDistRef.current) {
          const delta = pinchDistRef.current - nextDist;
          targetFovRef.current = Math.max(
            MIN_FOV_DEG,
            Math.min(MAX_FOV_DEG, targetFovRef.current + delta * 0.12)
          );
          pinchDistRef.current = nextDist;
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      pointersRef.current.delete(e.pointerId);
      if (pointersRef.current.size < 2) {
        pinchDistRef.current = null;
      }
      if (dom.hasPointerCapture(e.pointerId)) {
        dom.releasePointerCapture(e.pointerId);
      }
    };

    const onPointerLeave = () => {
      pointerNormRef.current = { x: 0, y: 0 };
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      targetFovRef.current = Math.max(
        MIN_FOV_DEG,
        Math.min(MAX_FOV_DEG, targetFovRef.current + e.deltaY * 0.035)
      );
    };

    dom.addEventListener("pointerdown", onPointerDown);
    dom.addEventListener("pointermove", onPointerMove);
    dom.addEventListener("pointerup", onPointerUp);
    dom.addEventListener("pointercancel", onPointerUp);
    dom.addEventListener("pointerleave", onPointerLeave);
    dom.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      dom.removeEventListener("pointerdown", onPointerDown);
      dom.removeEventListener("pointermove", onPointerMove);
      dom.removeEventListener("pointerup", onPointerUp);
      dom.removeEventListener("pointercancel", onPointerUp);
      dom.removeEventListener("pointerleave", onPointerLeave);
      dom.removeEventListener("wheel", onWheel);
    };
  }, [gl]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const damp = reducedMotion ? 1 : 1 - Math.exp(-12 * dt);
    const parallaxDamp = reducedMotion ? 0 : 1 - Math.exp(-5 * dt);

    yawRef.current += (targetYawRef.current - yawRef.current) * damp;
    pitchRef.current += (targetPitchRef.current - pitchRef.current) * damp;
    fovRef.current += (targetFovRef.current - fovRef.current) * damp;

    if (reducedMotion) {
      parallaxRef.current.x = 0;
      parallaxRef.current.y = 0;
    } else {
      const targetPx = pointerNormRef.current.x * PARALLAX_AMPLITUDE_RAD;
      const targetPy = -pointerNormRef.current.y * PARALLAX_AMPLITUDE_RAD;
      parallaxRef.current.x += (targetPx - parallaxRef.current.x) * parallaxDamp;
      parallaxRef.current.y += (targetPy - parallaxRef.current.y) * parallaxDamp;
    }

    const activeCam = state.camera;
    if (
      activeCam instanceof THREE.PerspectiveCamera &&
      Math.abs(activeCam.fov - fovRef.current) > 0.01
    ) {
      activeCam.fov = fovRef.current;
      activeCam.updateProjectionMatrix();
    }

    activeCam.position.set(0, 0, 0);
    const yaw = yawRef.current + parallaxRef.current.x;
    const pitch = Math.max(
      MIN_PITCH_RAD,
      Math.min(MAX_PITCH_RAD, pitchRef.current + parallaxRef.current.y)
    );
    const cosP = Math.cos(pitch);
    lookTarget.current.set(
      cosP * Math.sin(yaw),
      Math.sin(pitch),
      -cosP * Math.cos(yaw)
    );
    activeCam.lookAt(lookTarget.current);

    if (onCameraChange) {
      const azDeg = (((yawRef.current * RAD2DEG) % 360) + 360) % 360;
      const altDeg = pitchRef.current * RAD2DEG;
      const fovNow = fovRef.current;
      const last = lastReportRef.current;
      if (
        Math.abs(azDeg - last.az) > 0.2 ||
        Math.abs(altDeg - last.alt) > 0.2 ||
        Math.abs(fovNow - last.fov) > 0.2
      ) {
        lastReportRef.current = { az: azDeg, alt: altDeg, fov: fovNow };
        onCameraChange(azDeg, altDeg, fovNow);
      }
    }
  });

  return null;
}
