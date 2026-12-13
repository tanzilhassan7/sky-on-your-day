"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { MAX_FOV_DEG, MIN_FOV_DEG } from "@/store/useSkyStore";
import {
  clampPitchRad,
  clampSigned,
  MAX_INERTIA_SPEED_RAD_S,
  MAX_PITCH_RAD,
  MIN_PITCH_RAD,
  stepCameraTargets,
} from "./cameraMotion";
import type { CameraMotionState } from "./transitionTypes";

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;
const PARALLAX_AMPLITUDE_RAD = 1.2 * DEG2RAD;
const INERTIA_RELEASE_WINDOW_MS = 95;

interface SkyCameraRigProps {
  viewAzDeg: number;
  viewAltDeg: number;
  fovDeg: number;
  viewVersion: number;
  reducedMotion: boolean;
  idlePaused: boolean;
  cameraMotionRef: React.RefObject<CameraMotionState>;
  onCameraChange?: (azDeg: number, altDeg: number, fovDeg: number) => void;
}

export default function SkyCameraRig({
  viewAzDeg,
  viewAltDeg,
  fovDeg,
  viewVersion,
  reducedMotion,
  idlePaused,
  cameraMotionRef,
  onCameraChange,
}: SkyCameraRigProps) {
  const { gl } = useThree();
  const targetYawRef = useRef(viewAzDeg * DEG2RAD);
  const targetPitchRef = useRef(viewAltDeg * DEG2RAD);
  const targetFovRef = useRef(fovDeg);

  const yawRef = useRef(viewAzDeg * DEG2RAD);
  const pitchRef = useRef(viewAltDeg * DEG2RAD);
  const fovRef = useRef(fovDeg);

  // Subtle normalized pointer parallax [-1, 1]
  const pointerNormRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const parallaxNormRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  // Pointer drag, inertia velocity, and pinch zoom tracking
  const pointersRef = useRef<
    Map<number, { x: number; y: number; tMs: number; totalDist: number }>
  >(new Map());
  const pinchDistRef = useRef<number | null>(null);
  const dragVelRef = useRef<{ yaw: number; pitch: number; lastMoveMs: number }>({
    yaw: 0,
    pitch: 0,
    lastMoveMs: 0,
  });
  const inertiaVelRef = useRef<{ yaw: number; pitch: number }>({
    yaw: 0,
    pitch: 0,
  });
  const lastInteractionMsRef = useRef<number>(0);

  const lastReportRef = useRef<{ az: number; alt: number; fov: number }>({
    az: viewAzDeg,
    alt: viewAltDeg,
    fov: fovDeg,
  });
  const lookTarget = useRef(new THREE.Vector3());

  // Clear inertia when user switches to reduced motion
  useEffect(() => {
    if (reducedMotion) {
      inertiaVelRef.current = { yaw: 0, pitch: 0 };
      dragVelRef.current = { yaw: 0, pitch: 0, lastMoveMs: 0 };
    }
  }, [reducedMotion]);

  // Sync camera immediately when store preset / URL query changes
  useEffect(() => {
    const yaw = viewAzDeg * DEG2RAD;
    const pitch = clampPitchRad(viewAltDeg * DEG2RAD);
    const clampedFov = Math.max(MIN_FOV_DEG, Math.min(MAX_FOV_DEG, fovDeg));

    targetYawRef.current = yaw;
    targetPitchRef.current = pitch;
    targetFovRef.current = clampedFov;
    yawRef.current = yaw;
    pitchRef.current = pitch;
    fovRef.current = clampedFov;
    inertiaVelRef.current = { yaw: 0, pitch: 0 };
    dragVelRef.current = { yaw: 0, pitch: 0, lastMoveMs: 0 };
    lastInteractionMsRef.current =
      typeof performance !== "undefined" ? performance.now() : 0;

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
      const now = performance.now();
      pointersRef.current.set(e.pointerId, {
        x: e.clientX,
        y: e.clientY,
        tMs: now,
        totalDist: 0,
      });
      inertiaVelRef.current = { yaw: 0, pitch: 0 };
      dragVelRef.current = { yaw: 0, pitch: 0, lastMoveMs: now };
      lastInteractionMsRef.current = now;

      if (pointersRef.current.size === 2) {
        pinchDistRef.current = getPinchDistance();
      }
      dom.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      const rect = dom.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        pointerNormRef.current = {
          x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
          y: ((e.clientY - rect.top) / rect.height) * 2 - 1,
        };
      }

      const prev = pointersRef.current.get(e.pointerId);
      if (!prev) return;

      lastInteractionMsRef.current = now;

      if (pointersRef.current.size === 1) {
        const dx = e.clientX - prev.x;
        const dy = e.clientY - prev.y;
        const dtSec = Math.max(0.004, (now - prev.tMs) / 1000);
        const totalDist = prev.totalDist + Math.hypot(dx, dy);

        pointersRef.current.set(e.pointerId, {
          x: e.clientX,
          y: e.clientY,
          tMs: now,
          totalDist,
        });

        // Scale sensitivity gently with current FOV so zoomed-in dragging feels steady
        const fovScale = fovRef.current / 74;
        const sensitivity = 0.0038 * fovScale;
        const dYaw = -dx * sensitivity;
        const dPitch = dy * sensitivity;

        targetYawRef.current += dYaw;
        targetPitchRef.current = clampPitchRad(targetPitchRef.current + dPitch);

        const instYaw = clampSigned(dYaw / dtSec, MAX_INERTIA_SPEED_RAD_S);
        const instPitch = clampSigned(dPitch / dtSec, MAX_INERTIA_SPEED_RAD_S);
        const blend = 0.6;
        dragVelRef.current = {
          yaw: dragVelRef.current.yaw * (1 - blend) + instYaw * blend,
          pitch: dragVelRef.current.pitch * (1 - blend) + instPitch * blend,
          lastMoveMs: now,
        };
      } else if (pointersRef.current.size === 2) {
        pointersRef.current.set(e.pointerId, {
          x: e.clientX,
          y: e.clientY,
          tMs: now,
          totalDist: prev.totalDist,
        });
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
      const prev = pointersRef.current.get(e.pointerId);
      const wasSinglePointer = pointersRef.current.size === 1;
      pointersRef.current.delete(e.pointerId);

      const now = performance.now();
      if (pointersRef.current.size < 2) {
        pinchDistRef.current = null;
      }

      if (
        wasSinglePointer &&
        prev &&
        prev.totalDist > 6 &&
        now - dragVelRef.current.lastMoveMs <= INERTIA_RELEASE_WINDOW_MS
      ) {
        inertiaVelRef.current = {
          yaw: dragVelRef.current.yaw,
          pitch: dragVelRef.current.pitch,
        };
      } else if (pointersRef.current.size === 0) {
        inertiaVelRef.current = { yaw: 0, pitch: 0 };
      }

      dragVelRef.current = { yaw: 0, pitch: 0, lastMoveMs: now };
      lastInteractionMsRef.current = now;

      if (dom.hasPointerCapture(e.pointerId)) {
        dom.releasePointerCapture(e.pointerId);
      }
    };

    const onPointerLeave = () => {
      pointerNormRef.current = { x: 0, y: 0 };
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      lastInteractionMsRef.current = performance.now();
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
    const nowMs = performance.now();
    const isDragging = pointersRef.current.size > 0;
    const secondsSinceInteraction =
      Math.max(0, nowMs - lastInteractionMsRef.current) / 1000;

    const stepped = stepCameraTargets({
      dt,
      targetYawRad: targetYawRef.current,
      targetPitchRad: targetPitchRef.current,
      velYawRad: inertiaVelRef.current.yaw,
      velPitchRad: inertiaVelRef.current.pitch,
      reducedMotion,
      isDragging,
      idlePaused,
      secondsSinceInteraction,
    });
    targetYawRef.current = stepped.targetYawRad;
    targetPitchRef.current = stepped.targetPitchRad;
    inertiaVelRef.current.yaw = stepped.velYawRad;
    inertiaVelRef.current.pitch = stepped.velPitchRad;

    const damp = reducedMotion ? 1 : 1 - Math.exp(-12 * dt);
    const parallaxDamp = reducedMotion ? 0 : 1 - Math.exp(-5 * dt);

    yawRef.current += (targetYawRef.current - yawRef.current) * damp;
    pitchRef.current += (targetPitchRef.current - pitchRef.current) * damp;
    fovRef.current += (targetFovRef.current - fovRef.current) * damp;

    if (reducedMotion) {
      parallaxNormRef.current.x = 0;
      parallaxNormRef.current.y = 0;
    } else {
      parallaxNormRef.current.x +=
        (pointerNormRef.current.x - parallaxNormRef.current.x) * parallaxDamp;
      parallaxNormRef.current.y +=
        (-pointerNormRef.current.y - parallaxNormRef.current.y) * parallaxDamp;
    }

    const activeCam = state.camera;
    if (
      activeCam instanceof THREE.PerspectiveCamera &&
      Math.abs(activeCam.fov - fovRef.current) > 0.01
    ) {
      activeCam.fov = fovRef.current;
      activeCam.updateProjectionMatrix();
    }

    // Camera stays strictly centered at origin so celestial coordinates remain exact
    activeCam.position.set(0, 0, 0);
    const yaw = yawRef.current + parallaxNormRef.current.x * PARALLAX_AMPLITUDE_RAD;
    const pitch = Math.max(
      MIN_PITCH_RAD,
      Math.min(
        MAX_PITCH_RAD,
        pitchRef.current + parallaxNormRef.current.y * PARALLAX_AMPLITUDE_RAD
      )
    );
    const cosP = Math.cos(pitch);
    lookTarget.current.set(
      cosP * Math.sin(yaw),
      Math.sin(pitch),
      -cosP * Math.cos(yaw)
    );
    activeCam.lookAt(lookTarget.current);

    cameraMotionRef.current.yawRad = yaw;
    cameraMotionRef.current.pitchRad = pitch;
    cameraMotionRef.current.parallaxX = parallaxNormRef.current.x;
    cameraMotionRef.current.parallaxY = parallaxNormRef.current.y;
    cameraMotionRef.current.velYawRad = inertiaVelRef.current.yaw;
    cameraMotionRef.current.velPitchRad = inertiaVelRef.current.pitch;
    cameraMotionRef.current.reducedMotion = reducedMotion;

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
