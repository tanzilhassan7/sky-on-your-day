"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type {
  CelestialBodyState,
  MoonState,
  SolarSystemBodyName,
} from "@/lib/astronomy";

const BODY_RADIUS = 185;
const MOON_RADIUS = 175;

const MOON_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldNormal;
  void main() {
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const MOON_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uSunDir;
  varying vec3 vWorldNormal;
  void main() {
    float ndotl = dot(normalize(vWorldNormal), normalize(uSunDir));
    float lit = smoothstep(-0.04, 0.08, ndotl);
    float limb = 0.75 + 0.25 * max(ndotl, 0.0);
    vec3 sunlit = vec3(0.93, 0.90, 0.84) * limb;
    vec3 earthshine = vec3(0.06, 0.08, 0.12);
    vec3 color = mix(earthshine, sunlit, lit);
    gl_FragColor = vec4(color, 1.0);
  }
`;

const PLANET_APPEARANCE: Record<
  Exclude<SolarSystemBodyName, "Sun" | "Moon">,
  { color: string; size: number }
> = {
  Mercury: { color: "#c9c4b8", size: 0.72 },
  Venus: { color: "#f5ebd4", size: 1.15 },
  Mars: { color: "#d67b54", size: 0.92 },
  Jupiter: { color: "#e6d3b3", size: 1.1 },
  Saturn: { color: "#dec792", size: 0.95 },
  Uranus: { color: "#9cc4cc", size: 0.65 },
  Neptune: { color: "#7698d4", size: 0.62 },
};

interface SolarSystemBodiesProps {
  sun: CelestialBodyState;
  moon: MoonState;
  planets: CelestialBodyState[];
  showPlanetsInDaytime: boolean;
}

export default function SolarSystemBodies({
  sun,
  moon,
  planets,
  showPlanetsInDaytime,
}: SolarSystemBodiesProps) {
  const moonMaterialRef = useRef<THREE.ShaderMaterial>(null);

  const moonSunDir = useMemo(() => {
    const sx = sun.three.x * sun.distanceAu - moon.three.x * moon.distanceAu;
    const sy = sun.three.y * sun.distanceAu - moon.three.y * moon.distanceAu;
    const sz = sun.three.z * sun.distanceAu - moon.three.z * moon.distanceAu;
    return new THREE.Vector3(sx, sy, sz).normalize();
  }, [sun, moon]);

  const moonUniforms = useMemo(
    () => ({
      uSunDir: { value: new THREE.Vector3(1, 0, 0) },
    }),
    []
  );

  useLayoutEffect(() => {
    const mat = moonMaterialRef.current;
    if (!mat) return;
    mat.uniforms.uSunDir.value.copy(moonSunDir);
  }, [moonSunDir]);

  const sunPos: [number, number, number] = [
    sun.three.x * BODY_RADIUS,
    sun.three.y * BODY_RADIUS,
    sun.three.z * BODY_RADIUS,
  ];

  const moonPos: [number, number, number] = [
    moon.three.x * MOON_RADIUS,
    moon.three.y * MOON_RADIUS,
    moon.three.z * MOON_RADIUS,
  ];

  return (
    <group>
      {/* Sun */}
      {sun.altitudeDeg > -2 && (
        <mesh position={sunPos}>
          <sphereGeometry args={[3.4, 24, 24]} />
          <meshBasicMaterial color="#f6dfb0" />
        </mesh>
      )}

      {/* Moon with physically oriented Sun-lit phase */}
      {moon.altitudeDeg > -2 && (
        <mesh position={moonPos}>
          <sphereGeometry args={[3.0, 32, 32]} />
          <shaderMaterial
            ref={moonMaterialRef}
            vertexShader={MOON_VERTEX_SHADER}
            fragmentShader={MOON_FRAGMENT_SHADER}
            uniforms={moonUniforms}
          />
        </mesh>
      )}

      {/* Planets */}
      {planets.map((planet) => {
        if (!planet.aboveHorizon && planet.altitudeDeg < -0.5) return null;
        if (sun.aboveHorizon && !showPlanetsInDaytime) return null;

        const style =
          PLANET_APPEARANCE[
            planet.name as Exclude<SolarSystemBodyName, "Sun" | "Moon">
          ];
        const pos: [number, number, number] = [
          planet.three.x * BODY_RADIUS,
          planet.three.y * BODY_RADIUS,
          planet.three.z * BODY_RADIUS,
        ];

        return (
          <mesh key={planet.name} position={pos}>
            <sphereGeometry args={[style.size, 16, 16]} />
            <meshBasicMaterial color={style.color} />
          </mesh>
        );
      })}
    </group>
  );
}
