"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import type { CardinalDirection } from "@/store/useSkyStore";

const CARDINAL_YAW: Record<CardinalDirection, number> = {
  N: 0,
  E: Math.PI / 2,
  S: Math.PI,
  W: (3 * Math.PI) / 2,
};

const DEFAULT_PITCH = (18 * Math.PI) / 180;

interface BasicSkyCameraProps {
  facing: CardinalDirection;
  onAnglesChange?: (azDeg: number, altDeg: number) => void;
}

export default function BasicSkyCamera({
  facing,
  onAnglesChange,
}: BasicSkyCameraProps) {
  const { camera, gl } = useThree();
  const yawRef = useRef(CARDINAL_YAW[facing]);
  const pitchRef = useRef(DEFAULT_PITCH);
  const draggingRef = useRef(false);
  const lastPointerRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const lookTarget = useRef(new THREE.Vector3());

  // Snap camera immediately when cardinal direction button/param changes
  useEffect(() => {
    yawRef.current = CARDINAL_YAW[facing];
    pitchRef.current = DEFAULT_PITCH;
    if (onAnglesChange) {
      const az = ((yawRef.current * 180) / Math.PI) % 360;
      const alt = (pitchRef.current * 180) / Math.PI;
      onAnglesChange(az < 0 ? az + 360 : az, alt);
    }
  }, [facing, onAnglesChange]);

  useEffect(() => {
    const dom = gl.domElement;

    const onPointerDown = (e: PointerEvent) => {
      draggingRef.current = true;
      lastPointerRef.current = { x: e.clientX, y: e.clientY };
      dom.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!draggingRef.current) return;
      const dx = e.clientX - lastPointerRef.current.x;
      const dy = e.clientY - lastPointerRef.current.y;
      lastPointerRef.current = { x: e.clientX, y: e.clientY };

      const sensitivity = 0.004;
      yawRef.current -= dx * sensitivity;
      pitchRef.current = Math.max(
        -0.2,
        Math.min(Math.PI / 2 - 0.03, pitchRef.current + dy * sensitivity)
      );

      if (onAnglesChange) {
        const az = (((yawRef.current * 180) / Math.PI) % 360 + 360) % 360;
        const alt = (pitchRef.current * 180) / Math.PI;
        onAnglesChange(az, alt);
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      if (dom.hasPointerCapture(e.pointerId)) {
        dom.releasePointerCapture(e.pointerId);
      }
    };

    dom.addEventListener("pointerdown", onPointerDown);
    dom.addEventListener("pointermove", onPointerMove);
    dom.addEventListener("pointerup", onPointerUp);
    dom.addEventListener("pointercancel", onPointerUp);

    return () => {
      dom.removeEventListener("pointerdown", onPointerDown);
      dom.removeEventListener("pointermove", onPointerMove);
      dom.removeEventListener("pointerup", onPointerUp);
      dom.removeEventListener("pointercancel", onPointerUp);
    };
  }, [gl, onAnglesChange]);

  useFrame(() => {
    camera.position.set(0, 0, 0);
    const yaw = yawRef.current;
    const pitch = pitchRef.current;
    const cosP = Math.cos(pitch);
    // North = -Z (yaw=0), East = +X (yaw=PI/2), South = +Z (yaw=PI), West = -X (yaw=3PI/2)
    lookTarget.current.set(
      cosP * Math.sin(yaw),
      Math.sin(pitch),
      -cosP * Math.cos(yaw)
    );
    camera.lookAt(lookTarget.current);
  });

  return null;
}
