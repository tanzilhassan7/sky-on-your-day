"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";

const HORIZON_RADIUS = 185;
const HAZE_RADIUS = 208;

const HAZE_VERTEX_SHADER = /* glsl */ `
  varying float vNormY;
  void main() {
    vNormY = normalize(position).y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const HAZE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uSunAlt;
  uniform vec3 uNightHaze;
  uniform vec3 uTwilightHaze;
  varying float vNormY;
  void main() {
    float alt = vNormY;
    float upperBand = exp(-max(alt, 0.0) * 7.2);
    float lowerBand = exp(-max(-alt, 0.0) * 14.0);
    float band = alt >= 0.0 ? upperBand : lowerBand * 0.55;

    float twilight = smoothstep(-18.0, 6.0, uSunAlt);
    vec3 col = mix(uNightHaze, uTwilightHaze, twilight * 0.65);
    gl_FragColor = vec4(col, band * 0.55);
  }
`;

// Lower, asymmetric, irregular silhouette with fine craggy ridge detail
function ridgeElevation(theta: number, layer: "far" | "near"): number {
  if (layer === "far") {
    // Broad asymmetric massifs + irregular saddles + fine rocky profile (~0.4° to ~2.1°)
    const macro =
      1.85 +
      1.45 * Math.sin(2.0 * theta + 0.35) +
      1.15 * Math.cos(3.0 * theta - 1.2) +
      0.85 * Math.sin(5.0 * theta + 2.4);
    const ridged =
      1.1 * (1.0 - Math.abs(Math.sin(7.0 * theta + 0.9))) +
      0.65 * Math.sin(13.0 * theta - 0.5);
    const fine =
      0.42 * Math.sin(29.0 * theta + 1.7) +
      0.26 * Math.cos(53.0 * theta - 2.1) +
      0.16 * Math.sin(89.0 * theta + 0.4) +
      0.09 * Math.cos(143.0 * theta);
    return Math.max(0.55, macro + ridged + fine);
  }

  // Foreground low foothills (~0.1° to ~1.1°) with fine scrub/ridge texture
  const base =
    0.95 +
    0.7 * Math.sin(3.0 * theta + 2.05) +
    0.52 * Math.cos(6.0 * theta - 0.75) +
    0.42 * (1.0 - Math.abs(Math.sin(11.0 * theta + 1.1)));
  const fine =
    0.26 * Math.sin(27.0 * theta + 0.6) +
    0.18 * Math.cos(61.0 * theta - 1.4) +
    0.11 * Math.sin(113.0 * theta + 2.2) +
    0.06 * Math.cos(179.0 * theta);
  return Math.max(0.15, base + fine);
}

function buildSilhouetteGeometry(
  radius: number,
  layer: "far" | "near"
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
  uniform vec3 uMidColor;
  uniform vec3 uBaseColor;
  varying float vWorldY;
  void main() {
    // Rich dark navy-to-ink gradient across the ridge and below horizon (no flat black bar)
    float crestMix = smoothstep(-2.0, 4.5, vWorldY);
    float depthMix = smoothstep(-48.0, 0.0, vWorldY);
    vec3 col = mix(uBaseColor, uMidColor, depthMix);
    col = mix(col, uCrestColor, crestMix);
    gl_FragColor = vec4(col, 1.0);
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
  void main() {
    // Angle-based dark gradient below horizon: subtle navy mist near horizon fading to deep ink
    float negAlt = clamp(-normalize(vWorldDir).y, 0.0, 1.0);
    vec3 col = mix(uHorizonMist, uMidSlope, smoothstep(0.0, 0.08, negAlt));
    col = mix(col, uDeepInk, smoothstep(0.08, 0.30, negAlt));
    gl_FragColor = vec4(col, 1.0);
  }
`;

interface HorizonAtmosphereProps {
  sunAltitudeDeg: number;
}

export default function HorizonAtmosphere({
  sunAltitudeDeg,
}: HorizonAtmosphereProps) {
  const hazeMatRef = useRef<THREE.ShaderMaterial>(null);

  const hazeUniforms = useMemo(
    () => ({
      uSunAlt: { value: -20 },
      uNightHaze: { value: new THREE.Color("#131D36") },
      uTwilightHaze: { value: new THREE.Color("#26324E") },
    }),
    []
  );

  useLayoutEffect(() => {
    const mat = hazeMatRef.current;
    if (!mat) return;
    mat.uniforms.uSunAlt.value = sunAltitudeDeg;
  }, [sunAltitudeDeg]);

  const farRidge = useMemo(() => buildSilhouetteGeometry(192, "far"), []);
  const nearRidge = useMemo(() => buildSilhouetteGeometry(186, "near"), []);

  const farRidgeUniforms = useMemo(
    () => ({
      uCrestColor: { value: new THREE.Color("#12192D") },
      uMidColor: { value: new THREE.Color("#0B101D") },
      uBaseColor: { value: new THREE.Color("#090D18") },
    }),
    []
  );

  const nearRidgeUniforms = useMemo(
    () => ({
      uCrestColor: { value: new THREE.Color("#0A0E19") },
      uMidColor: { value: new THREE.Color("#0A0E19") },
      uBaseColor: { value: new THREE.Color("#0D1322") },
    }),
    []
  );

  const groundUniforms = useMemo(
    () => ({
      uHorizonMist: { value: new THREE.Color("#11182A") },
      uMidSlope: { value: new THREE.Color("#0A0D16") },
      uDeepInk: { value: new THREE.Color("#07080C") },
    }),
    []
  );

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
      {/* Atmospheric horizon haze dome */}
      <mesh>
        <sphereGeometry args={[HAZE_RADIUS, 48, 32]} />
        <shaderMaterial
          ref={hazeMatRef}
          vertexShader={HAZE_VERTEX_SHADER}
          fragmentShader={HAZE_FRAGMENT_SHADER}
          uniforms={hazeUniforms}
          transparent
          depthWrite={false}
          side={THREE.BackSide}
        />
      </mesh>

      {/* Distant irregular mountain ridge silhouette */}
      <mesh geometry={farRidge.fillGeometry}>
        <shaderMaterial
          vertexShader={RIDGE_VERTEX_SHADER}
          fragmentShader={RIDGE_FRAGMENT_SHADER}
          uniforms={farRidgeUniforms}
          side={THREE.DoubleSide}
        />
      </mesh>
      <lineLoop geometry={farRidge.crestGeometry}>
        <lineBasicMaterial color="#2C395A" transparent opacity={0.62} />
      </lineLoop>

      {/* Foreground irregular foothills silhouette */}
      <mesh geometry={nearRidge.fillGeometry}>
        <shaderMaterial
          vertexShader={RIDGE_VERTEX_SHADER}
          fragmentShader={RIDGE_FRAGMENT_SHADER}
          uniforms={nearRidgeUniforms}
          side={THREE.DoubleSide}
        />
      </mesh>
      <lineLoop geometry={nearRidge.crestGeometry}>
        <lineBasicMaterial color="#1E2840" transparent opacity={0.7} />
      </lineLoop>

      {/* Radial dark-navy-to-ink ground gradient below the horizon */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.35, 0]}>
        <circleGeometry args={[HORIZON_RADIUS + 40, 72]} />
        <shaderMaterial
          vertexShader={GROUND_VERTEX_SHADER}
          fragmentShader={GROUND_FRAGMENT_SHADER}
          uniforms={groundUniforms}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Brass compass horizon reference ring and 5/15/45-degree ticks */}
      <lineLoop geometry={ringGeometry}>
        <lineBasicMaterial color="#B89B5E" transparent opacity={0.42} />
      </lineLoop>
      <lineSegments geometry={tickGeometry}>
        <lineBasicMaterial color="#B89B5E" transparent opacity={0.58} />
      </lineSegments>
    </group>
  );
}
