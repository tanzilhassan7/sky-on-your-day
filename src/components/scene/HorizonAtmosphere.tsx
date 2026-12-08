"use client";

import { useMemo } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { computeSkyTwilightParams } from "./twilight";
import type { SkyTransitionState } from "./transitionTypes";

const HORIZON_RADIUS = 180;

// Three distinct irregular ridge layers (far -> mid -> near) with natural saddles & fine crags
function ridgeElevation(theta: number, layer: "far" | "mid" | "near"): number {
  if (layer === "far") {
    const macro =
      4.4 +
      2.6 * Math.sin(2.0 * theta + 0.35) +
      1.9 * Math.cos(3.0 * theta - 1.2) +
      1.3 * Math.sin(5.0 * theta + 2.4);
    const ridged =
      1.6 * (1.0 - Math.abs(Math.sin(7.0 * theta + 0.9))) +
      0.85 * Math.sin(13.0 * theta - 0.5);
    const fine =
      0.5 * Math.sin(29.0 * theta + 1.7) +
      0.3 * Math.cos(53.0 * theta - 2.1) +
      0.18 * Math.sin(89.0 * theta + 0.4) +
      0.1 * Math.cos(149.0 * theta);
    return Math.max(2.1, macro + ridged + fine);
  }

  if (layer === "mid") {
    const macro =
      2.3 +
      1.4 * Math.sin(3.0 * theta + 1.85) +
      1.05 * Math.cos(5.0 * theta - 0.55) +
      0.75 * (1.0 - Math.abs(Math.sin(9.0 * theta + 0.4)));
    const fine =
      0.34 * Math.sin(23.0 * theta + 0.8) +
      0.22 * Math.cos(47.0 * theta - 1.3) +
      0.12 * Math.sin(97.0 * theta + 2.0);
    return Math.max(0.95, macro + fine);
  }

  // Near foreground ridge (0.2° to ~1.0°)
  const base =
    0.85 +
    0.6 * Math.sin(4.0 * theta + 2.9) +
    0.45 * Math.cos(8.0 * theta - 1.1) +
    0.35 * (1.0 - Math.abs(Math.sin(14.0 * theta + 1.6)));
  const fine =
    0.2 * Math.sin(31.0 * theta + 0.3) +
    0.14 * Math.cos(67.0 * theta - 0.9) +
    0.08 * Math.sin(127.0 * theta + 1.4);
  return Math.max(0.2, base + fine);
}

function buildSilhouetteGeometry(
  radius: number,
  layer: "far" | "mid" | "near"
): { fillGeometry: THREE.BufferGeometry; crestGeometry: THREE.BufferGeometry } {
  const segments = 720;
  const bottomY = -58;
  const positions: number[] = [];
  const worldYs: number[] = [];
  const indices: number[] = [];
  const crestPoints: THREE.Vector3[] = [];

  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const x = Math.sin(theta) * radius;
    const z = -Math.cos(theta) * radius;
    const topY = ridgeElevation(theta, layer);

    positions.push(x, bottomY, z);
    worldYs.push(bottomY);
    positions.push(x, topY, z);
    worldYs.push(topY);

    crestPoints.push(new THREE.Vector3(x, topY, z));

    if (i < segments) {
      const b0 = i * 2;
      const t0 = i * 2 + 1;
      const b1 = (i + 1) * 2;
      const t1 = (i + 1) * 2 + 1;
      indices.push(b0, t0, b1, t0, t1, b1);
    }
  }

  const fillGeometry = new THREE.BufferGeometry();
  fillGeometry.setAttribute(
    "position",
    new THREE.Float32BufferAttribute(positions, 3)
  );
  fillGeometry.setAttribute(
    "aWorldY",
    new THREE.Float32BufferAttribute(worldYs, 1)
  );
  fillGeometry.setIndex(indices);

  const crestGeometry = new THREE.BufferGeometry().setFromPoints(crestPoints);
  return { fillGeometry, crestGeometry };
}

function buildValleyHazeGeometry(radius: number, maxHeight: number): THREE.BufferGeometry {
  const segments = 180;
  const bottomY = -4;
  const positions: number[] = [];
  const norms: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const x = Math.sin(theta) * radius;
    const z = -Math.cos(theta) * radius;

    positions.push(x, bottomY, z);
    norms.push(0);
    positions.push(x, maxHeight, z);
    norms.push(1);

    if (i < segments) {
      const b0 = i * 2;
      const t0 = i * 2 + 1;
      const b1 = (i + 1) * 2;
      const t1 = (i + 1) * 2 + 1;
      indices.push(b0, t0, b1, t0, t1, b1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("aNormY", new THREE.Float32BufferAttribute(norms, 1));
  geo.setIndex(indices);
  return geo;
}

const RIDGE_VERTEX_SHADER = /* glsl */ `
  attribute float aWorldY;
  varying float vWorldY;
  void main() {
    vWorldY = aWorldY;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RIDGE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uCrestColor;
  uniform vec3 uBaseColor;
  varying float vWorldY;
  void main() {
    float t = smoothstep(-2.0, 7.0, vWorldY);
    vec3 col = mix(uBaseColor, uCrestColor, t);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const VALLEY_HAZE_VERTEX_SHADER = /* glsl */ `
  attribute float aNormY;
  varying float vNormY;
  void main() {
    vNormY = aNormY;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const VALLEY_HAZE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uMistColor;
  uniform float uStrength;
  varying float vNormY;
  void main() {
    float fade = (1.0 - smoothstep(0.15, 1.0, vNormY)) * smoothstep(0.0, 0.25, vNormY);
    gl_FragColor = vec4(uMistColor, fade * uStrength);
  }
`;

const GROUND_VERTEX_SHADER = /* glsl */ `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const GROUND_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uHorizonMist;
  uniform vec3 uMidSlope;
  uniform vec3 uDeepInk;
  varying vec3 vWorldDir;

  float ign(vec2 coord) {
    return fract(52.9829189 * fract(dot(coord, vec2(0.06711056, 0.00583715))));
  }

  void main() {
    float negAlt = clamp(-normalize(vWorldDir).y, 0.0, 1.0);
    vec3 col = mix(uHorizonMist, uMidSlope, smoothstep(0.0, 0.09, negAlt));
    col = mix(col, uDeepInk, smoothstep(0.09, 0.34, negAlt));
    float dither = (ign(gl_FragCoord.xy) + ign(gl_FragCoord.xy + vec2(2.3, 7.1)) - 1.0) / 255.0;
    gl_FragColor = vec4(max(col + vec3(dither * 0.75), vec3(0.0)), 1.0);
  }
`;

interface HorizonAtmosphereProps {
  sunAltitudeDeg: number;
  forceShowStars: boolean;
  transitionRef: React.RefObject<SkyTransitionState>;
}

const NIGHT_COLORS = {
  farCrest: new THREE.Color("#162038"),
  farBase: new THREE.Color("#1C2842"),
  midCrest: new THREE.Color("#0E1526"),
  midBase: new THREE.Color("#151F36"),
  nearCrest: new THREE.Color("#080B13"),
  nearBase: new THREE.Color("#0D1322"),
  farHaze: new THREE.Color("#212D48"),
  nearHaze: new THREE.Color("#1A243B"),
  groundMist: new THREE.Color("#0E1526"),
  groundMid: new THREE.Color("#080B13"),
  groundDeep: new THREE.Color("#05060A"),
};

const DAY_COLORS = {
  farCrest: new THREE.Color("#45648B"),
  farBase: new THREE.Color("#5679A3"),
  midCrest: new THREE.Color("#294162"),
  midBase: new THREE.Color("#365379"),
  nearCrest: new THREE.Color("#141F33"),
  nearBase: new THREE.Color("#1C2C46"),
  farHaze: new THREE.Color("#6B93BE"),
  nearHaze: new THREE.Color("#547AA6"),
  groundMist: new THREE.Color("#243A59"),
  groundMid: new THREE.Color("#111A29"),
  groundDeep: new THREE.Color("#070B12"),
};

export default function HorizonAtmosphere({
  sunAltitudeDeg,
  forceShowStars,
  transitionRef,
}: HorizonAtmosphereProps) {
  const farRidge = useMemo(() => buildSilhouetteGeometry(195, "far"), []);
  const midRidge = useMemo(() => buildSilhouetteGeometry(189, "mid"), []);
  const nearRidge = useMemo(() => buildSilhouetteGeometry(183, "near"), []);

  const farValleyHaze = useMemo(() => buildValleyHazeGeometry(192, 10.5), []);
  const nearValleyHaze = useMemo(() => buildValleyHazeGeometry(186, 6.5), []);

  const farRidgeUniforms = useMemo(
    () => ({
      uCrestColor: { value: new THREE.Color("#162038") },
      uBaseColor: { value: new THREE.Color("#1C2842") },
    }),
    []
  );

  const midRidgeUniforms = useMemo(
    () => ({
      uCrestColor: { value: new THREE.Color("#0E1526") },
      uBaseColor: { value: new THREE.Color("#151F36") },
    }),
    []
  );

  const nearRidgeUniforms = useMemo(
    () => ({
      uCrestColor: { value: new THREE.Color("#080B13") },
      uBaseColor: { value: new THREE.Color("#0D1322") },
    }),
    []
  );

  const farHazeUniforms = useMemo(
    () => ({
      uMistColor: { value: new THREE.Color("#212D48") },
      uStrength: { value: 0.42 },
    }),
    []
  );

  const nearHazeUniforms = useMemo(
    () => ({
      uMistColor: { value: new THREE.Color("#1A243B") },
      uStrength: { value: 0.38 },
    }),
    []
  );

  const groundUniforms = useMemo(
    () => ({
      uHorizonMist: { value: new THREE.Color("#0E1526") },
      uMidSlope: { value: new THREE.Color("#080B13") },
      uDeepInk: { value: new THREE.Color("#05060A") },
    }),
    []
  );

  useFrame(() => {
    const tr = transitionRef.current;
    const isAnim = Boolean(tr && tr.active && tr.prevSky && tr.targetSky);
    const activeSunAlt =
      isAnim && tr?.prevSky && tr?.targetSky
        ? tr.prevSky.sun.altitudeDeg +
          (tr.targetSky.sun.altitudeDeg - tr.prevSky.sun.altitudeDeg) *
            tr.progress
        : sunAltitudeDeg;
    const t = computeSkyTwilightParams(activeSunAlt, forceShowStars).ridgeDayTint;

    farRidgeUniforms.uCrestColor.value.lerpColors(NIGHT_COLORS.farCrest, DAY_COLORS.farCrest, t);
    farRidgeUniforms.uBaseColor.value.lerpColors(NIGHT_COLORS.farBase, DAY_COLORS.farBase, t);
    midRidgeUniforms.uCrestColor.value.lerpColors(NIGHT_COLORS.midCrest, DAY_COLORS.midCrest, t);
    midRidgeUniforms.uBaseColor.value.lerpColors(NIGHT_COLORS.midBase, DAY_COLORS.midBase, t);
    nearRidgeUniforms.uCrestColor.value.lerpColors(NIGHT_COLORS.nearCrest, DAY_COLORS.nearCrest, t);
    nearRidgeUniforms.uBaseColor.value.lerpColors(NIGHT_COLORS.nearBase, DAY_COLORS.nearBase, t);
    farHazeUniforms.uMistColor.value.lerpColors(NIGHT_COLORS.farHaze, DAY_COLORS.farHaze, t);
    nearHazeUniforms.uMistColor.value.lerpColors(NIGHT_COLORS.nearHaze, DAY_COLORS.nearHaze, t);
    groundUniforms.uHorizonMist.value.lerpColors(NIGHT_COLORS.groundMist, DAY_COLORS.groundMist, t);
    groundUniforms.uMidSlope.value.lerpColors(NIGHT_COLORS.groundMid, DAY_COLORS.groundMid, t);
    groundUniforms.uDeepInk.value.lerpColors(NIGHT_COLORS.groundDeep, DAY_COLORS.groundDeep, t);
  });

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
    for (let deg = 0; deg < 360; deg += 5) {
      const rad = (deg * Math.PI) / 180;
      const x = Math.sin(rad) * HORIZON_RADIUS;
      const z = -Math.cos(rad) * HORIZON_RADIUS;
      const h =
        deg % 90 === 0
          ? 2.4
          : deg % 45 === 0
            ? 1.7
            : deg % 15 === 0
              ? 1.15
              : 0.6;
      positions.push(x, 0, z, x, h, z);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    return geo;
  }, []);

  return (
    <group>
      {/* Far mountain ridge silhouette */}
      <mesh geometry={farRidge.fillGeometry}>
        <shaderMaterial
          vertexShader={RIDGE_VERTEX_SHADER}
          fragmentShader={RIDGE_FRAGMENT_SHADER}
          uniforms={farRidgeUniforms}
          side={THREE.DoubleSide}
        />
      </mesh>
      <lineLoop geometry={farRidge.crestGeometry}>
        <lineBasicMaterial color="#314166" transparent opacity={0.55} />
      </lineLoop>

      {/* Valley haze between far and mid ridges */}
      <mesh geometry={farValleyHaze}>
        <shaderMaterial
          vertexShader={VALLEY_HAZE_VERTEX_SHADER}
          fragmentShader={VALLEY_HAZE_FRAGMENT_SHADER}
          uniforms={farHazeUniforms}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Mid mountain ridge silhouette */}
      <mesh geometry={midRidge.fillGeometry}>
        <shaderMaterial
          vertexShader={RIDGE_VERTEX_SHADER}
          fragmentShader={RIDGE_FRAGMENT_SHADER}
          uniforms={midRidgeUniforms}
          side={THREE.DoubleSide}
        />
      </mesh>
      <lineLoop geometry={midRidge.crestGeometry}>
        <lineBasicMaterial color="#233050" transparent opacity={0.62} />
      </lineLoop>

      {/* Valley haze between mid and foreground ridges */}
      <mesh geometry={nearValleyHaze}>
        <shaderMaterial
          vertexShader={VALLEY_HAZE_VERTEX_SHADER}
          fragmentShader={VALLEY_HAZE_FRAGMENT_SHADER}
          uniforms={nearHazeUniforms}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Foreground low foothills silhouette */}
      <mesh geometry={nearRidge.fillGeometry}>
        <shaderMaterial
          vertexShader={RIDGE_VERTEX_SHADER}
          fragmentShader={RIDGE_FRAGMENT_SHADER}
          uniforms={nearRidgeUniforms}
          side={THREE.DoubleSide}
        />
      </mesh>
      <lineLoop geometry={nearRidge.crestGeometry}>
        <lineBasicMaterial color="#182138" transparent opacity={0.72} />
      </lineLoop>

      {/* Dithered dark-navy-to-ink ground gradient below the horizon */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.35, 0]}>
        <circleGeometry args={[HORIZON_RADIUS + 45, 72]} />
        <shaderMaterial
          vertexShader={GROUND_VERTEX_SHADER}
          fragmentShader={GROUND_FRAGMENT_SHADER}
          uniforms={groundUniforms}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Brass compass horizon reference ring and 5/15/45-degree ticks */}
      <lineLoop geometry={ringGeometry}>
        <lineBasicMaterial color="#B89B5E" transparent opacity={0.44} />
      </lineLoop>
      <lineSegments geometry={tickGeometry}>
        <lineBasicMaterial color="#B89B5E" transparent opacity={0.6} />
      </lineSegments>
    </group>
  );
}
