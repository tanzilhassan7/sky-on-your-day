"use client";

import { useMemo } from "react";
import * as THREE from "three";

const HORIZON_RADIUS = 195;

export default function HorizonReference() {
  const ringGeometry = useMemo(() => {
    const points: THREE.Vector3[] = [];
    const segments = 180;
    for (let i = 0; i <= segments; i++) {
      const theta = (i / segments) * Math.PI * 2;
      points.push(
        new THREE.Vector3(
          Math.sin(theta) * HORIZON_RADIUS,
          0,
          -Math.cos(theta) * HORIZON_RADIUS
        )
      );
    }
    return new THREE.BufferGeometry().setFromPoints(points);
  }, []);

  const tickGeometry = useMemo(() => {
    const positions: number[] = [];
    for (let deg = 0; deg < 360; deg += 15) {
      const rad = (deg * Math.PI) / 180;
      const x = Math.sin(rad) * HORIZON_RADIUS;
      const z = -Math.cos(rad) * HORIZON_RADIUS;
      const h = deg % 90 === 0 ? 3.5 : deg % 45 === 0 ? 2.2 : 1.1;
      positions.push(x, 0, z, x, h, z);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    return geo;
  }, []);

  return (
    <group>
      {/* Below-horizon mask so subterranean stars stay occluded */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.3, 0]}>
        <circleGeometry args={[HORIZON_RADIUS + 40, 72]} />
        <meshBasicMaterial color="#07080C" side={THREE.DoubleSide} />
      </mesh>

      {/* Hairline horizon ring */}
      <lineLoop geometry={ringGeometry}>
        <lineBasicMaterial color="#B89B5E" transparent opacity={0.6} />
      </lineLoop>

      {/* 15-degree horizon ticks */}
      <lineSegments geometry={tickGeometry}>
        <lineBasicMaterial color="#B89B5E" transparent opacity={0.5} />
      </lineSegments>
    </group>
  );
}
