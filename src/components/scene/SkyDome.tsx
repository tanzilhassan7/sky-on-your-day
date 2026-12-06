"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";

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
  uniform vec3 uZenithColor;
  uniform vec3 uMidSkyColor;
  uniform vec3 uHorizonColor;
  uniform vec3 uCityGlowColor;
  uniform vec3 uAirglowColor;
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

    // Base altitude gradient: deep ink at zenith -> navy mid-sky -> faint horizon glow
    vec3 sky = mix(uHorizonColor, uMidSkyColor, smoothstep(0.0, 0.24, alt));
    sky = mix(sky, uZenithColor, smoothstep(0.18, 0.78, alt));

    // Very subtle warm tint near the lower horizon for distant city light scatter
    float azWave = 0.72 + 0.28 * sin(atan(dir.x, -dir.z) * 2.0 + 0.7);
    float cityMask = exp(-alt * 11.5) * azWave * smoothstep(-0.08, 0.01, y);
    sky += uCityGlowColor * cityMask * 0.28;

    // Faint organic airglow variation at low-to-mid elevations
    float airglowBand = smoothstep(0.03, 0.18, alt) * (1.0 - smoothstep(0.28, 0.72, alt));
    float airglowNoise = fbm3D(dir * 3.4 + vec3(0.0, 2.5, 1.1));
    float airglowMask = smoothstep(0.38, 0.78, airglowNoise) * airglowBand;
    sky += uAirglowColor * airglowMask * 0.16;

    // Gentle twilight lift when Sun is near/above horizon
    float twilight = smoothstep(-16.0, 4.0, uSunAlt);
    sky = mix(sky, sky * 1.65 + vec3(0.012, 0.018, 0.032), twilight * 0.65);

    // Triangular-PDF dithering in output space
    float dither = (ign(gl_FragCoord.xy) + ign(gl_FragCoord.xy + vec2(3.7, 5.1)) - 1.0) / 255.0;
    gl_FragColor = vec4(max(sky + vec3(dither * 0.75), vec3(0.0)), 1.0);
  }
`;

interface SkyDomeProps {
  sunAltitudeDeg: number;
}

export default function SkyDome({ sunAltitudeDeg }: SkyDomeProps) {
  const matRef = useRef<THREE.ShaderMaterial>(null);

  const uniforms = useMemo(
    () => ({
      uSunAlt: { value: -20 },
      uZenithColor: { value: new THREE.Color("#040509") },
      uMidSkyColor: { value: new THREE.Color("#070B14") },
      uHorizonColor: { value: new THREE.Color("#111A2D") },
      uCityGlowColor: { value: new THREE.Color("#4A3022") },
      uAirglowColor: { value: new THREE.Color("#182433") },
    }),
    []
  );

  useLayoutEffect(() => {
    const mat = matRef.current;
    if (!mat) return;
    mat.uniforms.uSunAlt.value = sunAltitudeDeg;
  }, [sunAltitudeDeg]);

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
