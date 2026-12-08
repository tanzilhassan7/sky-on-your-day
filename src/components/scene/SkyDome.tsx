"use client";

import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { computeSkyTwilightParams } from "./twilight";
import type { SkyTransitionState } from "./transitionTypes";

const SKY_DOME_RADIUS = 235;

const SKY_DOME_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_DOME_FRAGMENT_SHADER = /* glsl */ `
  uniform float uSunAlt;
  uniform vec3 uSunDir;
  uniform vec3 uZenithColor;
  uniform vec3 uMidSkyColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uCityGlowColor;
  uniform vec3 uAirglowColor;
  uniform vec3 uSolarGlowColor;
  uniform float uSolarGlowStrength;
  varying vec3 vWorldDir;

  float hash13(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }

  float valueNoise3D(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec3 u = f * f * (3.0 - 2.0 * f);

    float n000 = hash13(i + vec3(0.0, 0.0, 0.0));
    float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
    float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
    float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
    float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
    float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
    float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
    float n111 = hash13(i + vec3(1.0, 1.0, 1.0));

    float nx00 = mix(n000, n100, u.x);
    float nx10 = mix(n010, n110, u.x);
    float nx01 = mix(n001, n101, u.x);
    float nx11 = mix(n011, n111, u.x);

    float nxy0 = mix(nx00, nx10, u.y);
    float nxy1 = mix(nx01, nx11, u.y);
    return mix(nxy0, nxy1, u.z);
  }

  float fbm3D(vec3 p) {
    float v = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 3; i++) {
      v += amp * valueNoise3D(p);
      p = p * 2.05 + vec3(1.7, 9.2, 4.3);
      amp *= 0.5;
    }
    return v;
  }

  // Interleaved gradient noise for triangular-PDF dithering (eliminates 8-bit banding)
  float ign(vec2 coord) {
    return fract(52.9829189 * fract(dot(coord, vec2(0.06711056, 0.00583715))));
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float y = clamp(dir.y, -0.25, 1.0);
    float alt = max(y, 0.0);

    // Base altitude gradient driven by solar depression: zenith -> mid-sky -> horizon
    vec3 sky = mix(uHorizonColor, uMidSkyColor, smoothstep(0.0, 0.24, alt));
    sky = mix(sky, uZenithColor, smoothstep(0.18, 0.78, alt));

    // Night-only distant city horizon scatter & subtle green-blue airglow
    float nightWeight = 1.0 - smoothstep(-16.0, -4.0, uSunAlt);
    if (nightWeight > 0.001) {
      float azWave = 0.72 + 0.28 * sin(atan(dir.x, -dir.z) * 2.0 + 0.7);
      float cityMask = exp(-alt * 11.5) * azWave * smoothstep(-0.08, 0.01, y);
      sky += uCityGlowColor * cityMask * 0.28 * nightWeight;

      float airglowBand = smoothstep(0.03, 0.18, alt) * (1.0 - smoothstep(0.28, 0.72, alt));
      float airglowNoise = fbm3D(dir * 3.4 + vec3(0.0, 2.5, 1.1));
      float airglowMask = smoothstep(0.38, 0.78, airglowNoise) * airglowBand;
      sky += uAirglowColor * airglowMask * 0.16 * nightWeight;
    }

    // Directional solar horizon glow during twilight and daylight
    if (uSolarGlowStrength > 0.001) {
      vec3 sunDir = normalize(uSunDir);
      vec2 horDir = normalize(vec2(dir.x, dir.z) + vec2(1e-5, 0.0));
      vec2 sunHor = normalize(vec2(sunDir.x, sunDir.z) + vec2(1e-5, 0.0));
      float azAlign = max(dot(horDir, sunHor), 0.0);
      float horizonArc = exp(-alt * 6.8) * smoothstep(-0.08, 0.02, y);
      sky += uSolarGlowColor * horizonArc * (0.28 + 0.72 * pow(azAlign, 2.4)) * uSolarGlowStrength * 0.44;

      float sunDot = max(dot(dir, sunDir), 0.0);
      float aureole = pow(sunDot, 14.0) * smoothstep(-0.05, 0.04, y) * smoothstep(-8.0, 12.0, uSunAlt);
      sky += uSolarGlowColor * aureole * 0.28;
    }

    // Cap below bloom threshold so the sky dome never triggers star bloom
    sky = min(sky, vec3(0.84));

    // Triangular-PDF dithering in output space
    float dither = (ign(gl_FragCoord.xy) + ign(gl_FragCoord.xy + vec2(3.7, 5.1)) - 1.0) / 255.0;
    gl_FragColor = vec4(max(sky + vec3(dither * 0.75), vec3(0.0)), 1.0);
  }
`;

interface SkyDomeProps {
  sunAltitudeDeg: number;
  sunDirThree: { x: number; y: number; z: number };
  forceShowStars: boolean;
  transitionRef: React.RefObject<SkyTransitionState>;
}

export default function SkyDome({
  sunAltitudeDeg,
  sunDirThree,
  forceShowStars,
  transitionRef,
}: SkyDomeProps) {
  const matRef = useRef<THREE.ShaderMaterial>(null);

  const uniforms = useMemo(
    () => ({
      uSunAlt: { value: -20 },
      uSunDir: { value: new THREE.Vector3(0, -1, 0) },
      uZenithColor: { value: new THREE.Color("#040509") },
      uMidSkyColor: { value: new THREE.Color("#070B14") },
      uHorizonColor: { value: new THREE.Color("#111A2D") },
      uCityGlowColor: { value: new THREE.Color("#4A3022") },
      uAirglowColor: { value: new THREE.Color("#182433") },
      uSolarGlowColor: { value: new THREE.Color("#DE8952") },
      uSolarGlowStrength: { value: 0 },
    }),
    []
  );

  useFrame(() => {
    const mat = matRef.current;
    if (!mat) return;
    const tr = transitionRef.current;
    const isAnim = Boolean(tr && tr.active && tr.prevSky && tr.targetSky);

    let activeSunAlt = sunAltitudeDeg;
    let sx = sunDirThree.x;
    let sy = sunDirThree.y;
    let sz = sunDirThree.z;

    if (isAnim && tr?.prevSky && tr?.targetSky) {
      const t = tr.progress;
      activeSunAlt =
        tr.prevSky.sun.altitudeDeg +
        (tr.targetSky.sun.altitudeDeg - tr.prevSky.sun.altitudeDeg) * t;
      sx =
        tr.prevSky.sun.three.x +
        (tr.targetSky.sun.three.x - tr.prevSky.sun.three.x) * t;
      sy =
        tr.prevSky.sun.three.y +
        (tr.targetSky.sun.three.y - tr.prevSky.sun.three.y) * t;
      sz =
        tr.prevSky.sun.three.z +
        (tr.targetSky.sun.three.z - tr.prevSky.sun.three.z) * t;
    }

    const tw = computeSkyTwilightParams(activeSunAlt, forceShowStars);
    mat.uniforms.uSunAlt.value = tw.effectiveSunAltDeg;
    mat.uniforms.uSunDir.value.set(sx, sy, sz).normalize();
    mat.uniforms.uZenithColor.value.setRGB(...tw.zenithColor);
    mat.uniforms.uMidSkyColor.value.setRGB(...tw.midSkyColor);
    mat.uniforms.uHorizonColor.value.setRGB(...tw.horizonColor);
    mat.uniforms.uSolarGlowColor.value.setRGB(...tw.solarGlowColor);
    mat.uniforms.uSolarGlowStrength.value = tw.solarGlowStrength;
  });

  return (
    <mesh frustumCulled={false} renderOrder={-10}>
      <sphereGeometry args={[SKY_DOME_RADIUS, 64, 48]} />
      <shaderMaterial
        ref={matRef}
        vertexShader={SKY_DOME_VERTEX_SHADER}
        fragmentShader={SKY_DOME_FRAGMENT_SHADER}
        uniforms={uniforms}
        depthWrite={false}
        side={THREE.BackSide}
      />
    </mesh>
  );
}
