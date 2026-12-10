"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import type {
  CelestialBodyState,
  MoonState,
  SolarSystemBodyName,
} from "@/lib/astronomy";
import { computeSkyTwilightParams, smoothstep } from "./twilight";
import type { SkyTransitionState } from "./transitionTypes";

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
  uniform float uSkyWash;
  varying vec3 vWorldNormal;
  void main() {
    float ndotl = dot(normalize(vWorldNormal), normalize(uSunDir));
    float lit = smoothstep(-0.04, 0.08, ndotl);
    float limb = 0.75 + 0.25 * max(ndotl, 0.0);
    vec3 sunlit = vec3(0.93, 0.90, 0.84) * limb;
    vec3 earthshine = vec3(0.06, 0.08, 0.12);
    vec3 color = mix(earthshine, sunlit, lit);
    float alpha = mix(1.0 - 0.85 * uSkyWash, 1.0, lit);
    gl_FragColor = vec4(color, alpha);
  }
`;

const PLANET_APPEARANCE: Record<
  Exclude<SolarSystemBodyName, "Sun" | "Moon">,
  { color: string; size: number }
> = {
  Mercury: { color: "#d6cec0", size: 0.44 },
  Venus: { color: "#fff3d6", size: 0.68 },
  Mars: { color: "#e07e56", size: 0.52 },
  Jupiter: { color: "#f0dec0", size: 0.62 },
  Saturn: { color: "#e5cf9a", size: 0.54 },
  Uranus: { color: "#9cc4cc", size: 0.28 },
  Neptune: { color: "#7698d4", size: 0.24 },
};

function interpolateDir(
  out: THREE.Vector3,
  a: { x: number; y: number; z: number },
  b: { x: number; y: number; z: number },
  t: number
): THREE.Vector3 {
  out.set(
    a.x + (b.x - a.x) * t,
    a.y + (b.y - a.y) * t,
    a.z + (b.z - a.z) * t
  );
  if (out.lengthSq() < 1e-6) {
    out.set(b.x, b.y, b.z);
  }
  return out.normalize();
}

interface SolarSystemBodiesProps {
  sun: CelestialBodyState;
  moon: MoonState;
  planets: CelestialBodyState[];
  showPlanetsInDaytime: boolean;
  transitionRef: React.RefObject<SkyTransitionState>;
}

export default function SolarSystemBodies({
  sun,
  moon,
  planets,
  showPlanetsInDaytime,
  transitionRef,
}: SolarSystemBodiesProps) {
  const moonMaterialRef = useRef<THREE.ShaderMaterial>(null);
  const sunMeshRef = useRef<THREE.Mesh>(null);
  const moonMeshRef = useRef<THREE.Mesh>(null);
  const planetRefs = useRef<(THREE.Mesh | null)[]>([]);
  const planetMatRefs = useRef<(THREE.MeshBasicMaterial | null)[]>([]);
  const tmpDir = useRef(new THREE.Vector3());
  const tmpSunDir = useRef(new THREE.Vector3());
  const tmpMoonDir = useRef(new THREE.Vector3());

  const moonSunDir = useMemo(() => {
    const sx = sun.three.x * sun.distanceAu - moon.three.x * moon.distanceAu;
    const sy = sun.three.y * sun.distanceAu - moon.three.y * moon.distanceAu;
    const sz = sun.three.z * sun.distanceAu - moon.three.z * moon.distanceAu;
    return new THREE.Vector3(sx, sy, sz).normalize();
  }, [sun, moon]);

  const moonUniforms = useMemo(
    () => ({
      uSunDir: { value: new THREE.Vector3(1, 0, 0) },
      uSkyWash: { value: 0 },
    }),
    []
  );

  useLayoutEffect(() => {
    const mat = moonMaterialRef.current;
    if (!mat) return;
    mat.uniforms.uSunDir.value.copy(moonSunDir);
  }, [moonSunDir]);

  useFrame(() => {
    const tr = transitionRef.current;
    const isAnim = Boolean(tr && tr.active && tr.prevSky && tr.targetSky);

    const activeSun =
      isAnim && tr?.prevSky && tr?.targetSky
        ? interpolateDir(
            tmpSunDir.current,
            tr.prevSky.sun.three,
            tr.targetSky.sun.three,
            tr.progress
          )
        : tmpSunDir.current.set(sun.three.x, sun.three.y, sun.three.z);

    if (sunMeshRef.current) {
      sunMeshRef.current.visible = activeSun.y > -0.035;
      sunMeshRef.current.position.set(
        activeSun.x * BODY_RADIUS,
        activeSun.y * BODY_RADIUS,
        activeSun.z * BODY_RADIUS
      );
    }

    const activeMoon =
      isAnim && tr?.prevSky && tr?.targetSky
        ? interpolateDir(
            tmpMoonDir.current,
            tr.prevSky.moon.three,
            tr.targetSky.moon.three,
            tr.progress
          )
        : tmpMoonDir.current.set(moon.three.x, moon.three.y, moon.three.z);

    if (moonMeshRef.current) {
      moonMeshRef.current.visible = activeMoon.y > -0.035;
      moonMeshRef.current.position.set(
        activeMoon.x * MOON_RADIUS,
        activeMoon.y * MOON_RADIUS,
        activeMoon.z * MOON_RADIUS
      );
    }

    const activeSunAlt =
      isAnim && tr?.prevSky && tr?.targetSky
        ? tr.prevSky.sun.altitudeDeg +
          (tr.targetSky.sun.altitudeDeg - tr.prevSky.sun.altitudeDeg) *
            tr.progress
        : sun.altitudeDeg;
    const tw = computeSkyTwilightParams(activeSunAlt, showPlanetsInDaytime);

    if (moonMaterialRef.current) {
      moonMaterialRef.current.uniforms.uSkyWash.value = tw.ridgeDayTint;
      if (isAnim && tr?.prevSky && tr?.targetSky) {
        const sDist =
          tr.prevSky.sun.distanceAu +
          (tr.targetSky.sun.distanceAu - tr.prevSky.sun.distanceAu) * tr.progress;
        const mDist =
          tr.prevSky.moon.distanceAu +
          (tr.targetSky.moon.distanceAu - tr.prevSky.moon.distanceAu) * tr.progress;
        moonMaterialRef.current.uniforms.uSunDir.value
          .set(
            activeSun.x * sDist - activeMoon.x * mDist,
            activeSun.y * sDist - activeMoon.y * mDist,
            activeSun.z * sDist - activeMoon.z * mDist
          )
          .normalize();
      } else {
        moonMaterialRef.current.uniforms.uSunDir.value.copy(moonSunDir);
      }
    }

    for (let i = 0; i < planets.length; i++) {
      const mesh = planetRefs.current[i];
      const mat = planetMatRefs.current[i];
      if (!mesh || !mat) continue;
      const pTarget = tr?.active && tr.targetSky ? tr.targetSky.planets[i] : planets[i];
      const pPrev = tr?.active && tr.prevSky ? tr.prevSky.planets[i] : pTarget;
      const dir =
        isAnim && tr
          ? interpolateDir(tmpDir.current, pPrev.three, pTarget.three, tr.progress)
          : tmpDir.current.set(
              pTarget.three.x,
              pTarget.three.y,
              pTarget.three.z
            );
      const mag =
        isAnim && tr
          ? pPrev.magnitude + (pTarget.magnitude - pPrev.magnitude) * tr.progress
          : pTarget.magnitude;

      const altDeg = Math.asin(Math.max(-1, Math.min(1, dir.y))) * (180 / Math.PI);
      const sinAlt = Math.sin((Math.max(0, altDeg) * Math.PI) / 180);
      const airmass =
        altDeg > 0
          ? 1 / (sinAlt + 0.50572 * Math.pow(altDeg + 6.07995, -1.6364))
          : 40;
      const effMag = mag + 0.25 * Math.max(0, airmass - 1);

      const magCut =
        1 -
        smoothstep(tw.starMagLimit - 0.85, tw.starMagLimit + 0.55, effMag);
      const magAlpha = Math.max(
        0.16,
        Math.min(1.0, 0.96 * Math.pow(10, -0.095 * Math.max(0, effMag + 0.15)))
      );
      const horizonFade = smoothstep(-0.01, 0.035, dir.y);
      const opacity =
        tw.showPlanets && dir.y > -0.01 ? magCut * magAlpha * horizonFade : 0;

      mat.opacity = opacity;
      mesh.visible = opacity > 0.015;
      mesh.position.set(
        dir.x * BODY_RADIUS,
        dir.y * BODY_RADIUS,
        dir.z * BODY_RADIUS
      );
    }
  });

  return (
    <group>
      <mesh ref={sunMeshRef} visible={sun.altitudeDeg > -2}>
        <sphereGeometry args={[3.4, 24, 24]} />
        <meshBasicMaterial color="#f6dfb0" />
      </mesh>

      <mesh ref={moonMeshRef} visible={moon.altitudeDeg > -2}>
        <sphereGeometry args={[4.2, 36, 36]} />
        <shaderMaterial
          ref={moonMaterialRef}
          vertexShader={MOON_VERTEX_SHADER}
          fragmentShader={MOON_FRAGMENT_SHADER}
          uniforms={moonUniforms}
          transparent
        />
      </mesh>

      {planets.map((planet, idx) => {
        const style =
          PLANET_APPEARANCE[
            planet.name as Exclude<SolarSystemBodyName, "Sun" | "Moon">
          ];
        return (
          <mesh
            key={planet.name}
            ref={(el) => {
              planetRefs.current[idx] = el;
            }}
          >
            <sphereGeometry args={[style.size, 16, 16]} />
            <meshBasicMaterial
              ref={(el) => {
                planetMatRefs.current[idx] = el;
              }}
              color={style.color}
              transparent
            />
          </mesh>
        );
      })}
    </group>
  );
}
