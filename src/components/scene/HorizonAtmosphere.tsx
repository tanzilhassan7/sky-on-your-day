"use client";

import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { computeSkyTwilightParams } from "./twilight";
import { computeLayerParallaxOffset } from "./cameraMotion";
import type { CameraMotionState, SkyTransitionState } from "./transitionTypes";

// Astronomical 0° compass reference sits cleanly inside all three ridge layers
const HORIZON_RADIUS = 160;
const FG_MIST_RADIUS = 167;
const NEAR_RIDGE_RADIUS = 173;
const NEAR_HAZE_RADIUS = 180;
const MID_RIDGE_RADIUS = 187;
const FAR_HAZE_RADIUS = 194;
const FAR_RIDGE_RADIUS = 201;

// Parallax weights scale monotonically from distant mountain silhouette -> foreground mist
const PARALLAX_SCALE = {
  farRidge: 0.22,
  farHaze: 0.46,
  midRidge: 0.72,
  nearHaze: 1.04,
  nearRidge: 1.32,
  fgMist: 1.45,
};

// Three distinct irregular ridge layers (far -> mid -> near) with natural saddles & fine crags
function ridgeElevation(
  theta: number,
  layer: "far" | "mid" | "near",
  radius: number
): number {
  const radScale = radius / 190;
  if (layer === "far") {
    const macro =
      4.5 +
      2.65 * Math.sin(2.0 * theta + 0.35) +
      1.95 * Math.cos(3.0 * theta - 1.2) +
      1.35 * Math.sin(5.0 * theta + 2.4);
    const ridged =
      1.65 * (1.0 - Math.abs(Math.sin(7.0 * theta + 0.9))) +
      0.9 * Math.sin(13.0 * theta - 0.5);
    const fine =
      0.5 * Math.sin(29.0 * theta + 1.7) +
      0.3 * Math.cos(53.0 * theta - 2.1) +
      0.18 * Math.sin(89.0 * theta + 0.4) +
      0.1 * Math.cos(149.0 * theta);
    return Math.max(2.2, macro + ridged + fine) * radScale;
  }

  if (layer === "mid") {
    const macro =
      2.35 +
      1.45 * Math.sin(3.0 * theta + 1.85) +
      1.05 * Math.cos(5.0 * theta - 0.55) +
      0.78 * (1.0 - Math.abs(Math.sin(9.0 * theta + 0.4)));
    const fine =
      0.34 * Math.sin(23.0 * theta + 0.8) +
      0.22 * Math.cos(47.0 * theta - 1.3) +
      0.12 * Math.sin(97.0 * theta + 2.0);
    return Math.max(1.0, macro + fine) * radScale;
  }

  // Near foreground foothills (~0.15° to ~0.95°)
  const base =
    0.88 +
    0.62 * Math.sin(4.0 * theta + 2.9) +
    0.46 * Math.cos(8.0 * theta - 1.1) +
    0.36 * (1.0 - Math.abs(Math.sin(14.0 * theta + 1.6)));
  const fine =
    0.2 * Math.sin(31.0 * theta + 0.3) +
    0.14 * Math.cos(67.0 * theta - 0.9) +
    0.08 * Math.sin(127.0 * theta + 1.4);
  return Math.max(0.22, base + fine) * radScale;
}

function buildSilhouetteGeometry(
  radius: number,
  layer: "far" | "mid" | "near"
): { fillGeometry: THREE.BufferGeometry; crestGeometry: THREE.BufferGeometry } {
  const segments = 720;
  const bottomY = -68;
  const positions: number[] = [];
  const worldYs: number[] = [];
  const indices: number[] = [];
  const crestPoints: THREE.Vector3[] = [];

  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const x = Math.sin(theta) * radius;
    const z = -Math.cos(theta) * radius;
    const topY = ridgeElevation(theta, layer, radius);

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

function buildValleyHazeGeometry(
  radius: number,
  maxHeight: number,
  bottomY = -5
): THREE.BufferGeometry {
  const segments = 240;
  const positions: number[] = [];
  const norms: number[] = [];
  const thetas: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const theta = (i / segments) * Math.PI * 2;
    const x = Math.sin(theta) * radius;
    const z = -Math.cos(theta) * radius;

    positions.push(x, bottomY, z);
    norms.push(0);
    thetas.push(theta);

    positions.push(x, maxHeight, z);
    norms.push(1);
    thetas.push(theta);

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
  geo.setAttribute("aTheta", new THREE.Float32BufferAttribute(thetas, 1));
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
    float t = smoothstep(-2.5, 7.2, vWorldY);
    vec3 col = mix(uBaseColor, uCrestColor, t);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const VALLEY_HAZE_VERTEX_SHADER = /* glsl */ `
  attribute float aNormY;
  attribute float aTheta;
  varying float vNormY;
  varying float vTheta;
  void main() {
    vNormY = aNormY;
    vTheta = aTheta;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const VALLEY_HAZE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uMistColor;
  uniform float uStrength;
  uniform float uTime;
  uniform float uSeed;
  varying float vNormY;
  varying float vTheta;

  void main() {
    // Organic wispy mist variation settling in mountain hollows
    float wisp =
      0.80 +
      0.13 * sin(vTheta * 5.0 + uSeed + uTime * 0.045) +
      0.07 * cos(vTheta * 11.0 - uSeed * 1.7 - uTime * 0.03);
    float fade = (1.0 - smoothstep(0.14, 1.0, vNormY)) * smoothstep(0.0, 0.24, vNormY);
    gl_FragColor = vec4(uMistColor, clamp(fade * uStrength * wisp, 0.0, 1.0));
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
  cameraMotionRef: React.RefObject<CameraMotionState>;
}

const NIGHT_COLORS = {
  farCrest: new THREE.Color("#1E2C4D"),
  farBase: new THREE.Color("#293B62"),
  midCrest: new THREE.Color("#111B31"),
  midBase: new THREE.Color("#1B2947"),
  nearCrest: new THREE.Color("#070A12"),
  nearBase: new THREE.Color("#0E1526"),
  farHaze: new THREE.Color("#2D3E63"),
  nearHaze: new THREE.Color("#202E4C"),
  fgMist: new THREE.Color("#151F35"),
  groundMist: new THREE.Color("#0E1526"),
  groundMid: new THREE.Color("#080B13"),
  groundDeep: new THREE.Color("#05060A"),
};

const DAY_COLORS = {
  farCrest: new THREE.Color("#4B6D96"),
  farBase: new THREE.Color("#6388B4"),
  midCrest: new THREE.Color("#2B4467"),
  midBase: new THREE.Color("#3D5E86"),
  nearCrest: new THREE.Color("#141F33"),
  nearBase: new THREE.Color("#1E304D"),
  farHaze: new THREE.Color("#78A1CC"),
  nearHaze: new THREE.Color("#5B82AF"),
  fgMist: new THREE.Color("#436791"),
  groundMist: new THREE.Color("#243A59"),
  groundMid: new THREE.Color("#111A29"),
  groundDeep: new THREE.Color("#070B12"),
};

export default function HorizonAtmosphere({
  sunAltitudeDeg,
  forceShowStars,
  transitionRef,
  cameraMotionRef,
}: HorizonAtmosphereProps) {
  const farGroupRef = useRef<THREE.Group>(null);
  const farHazeGroupRef = useRef<THREE.Group>(null);
  const midGroupRef = useRef<THREE.Group>(null);
  const nearHazeGroupRef = useRef<THREE.Group>(null);
  const nearGroupRef = useRef<THREE.Group>(null);
  const fgMistGroupRef = useRef<THREE.Group>(null);
  const farHazeMatRef = useRef<THREE.ShaderMaterial>(null);
  const nearHazeMatRef = useRef<THREE.ShaderMaterial>(null);
  const fgMistMatRef = useRef<THREE.ShaderMaterial>(null);
  const hazeElapsedRef = useRef(0);

  const farRidge = useMemo(
    () => buildSilhouetteGeometry(FAR_RIDGE_RADIUS, "far"),
    []
  );
  const midRidge = useMemo(
    () => buildSilhouetteGeometry(MID_RIDGE_RADIUS, "mid"),
    []
  );
  const nearRidge = useMemo(
    () => buildSilhouetteGeometry(NEAR_RIDGE_RADIUS, "near"),
    []
  );

  const farValleyHaze = useMemo(
    () => buildValleyHazeGeometry(FAR_HAZE_RADIUS, 11.2),
    []
  );
  const nearValleyHaze = useMemo(
    () => buildValleyHazeGeometry(NEAR_HAZE_RADIUS, 6.8),
    []
  );
  const fgMistGeometry = useMemo(
    () => buildValleyHazeGeometry(FG_MIST_RADIUS, 2.5, -2.5),
    []
  );

  const farRidgeUniforms = useMemo(
    () => ({
      uCrestColor: { value: NIGHT_COLORS.farCrest.clone() },
      uBaseColor: { value: NIGHT_COLORS.farBase.clone() },
    }),
    []
  );

  const midRidgeUniforms = useMemo(
    () => ({
      uCrestColor: { value: NIGHT_COLORS.midCrest.clone() },
      uBaseColor: { value: NIGHT_COLORS.midBase.clone() },
    }),
    []
  );

  const nearRidgeUniforms = useMemo(
    () => ({
      uCrestColor: { value: NIGHT_COLORS.nearCrest.clone() },
      uBaseColor: { value: NIGHT_COLORS.nearBase.clone() },
    }),
    []
  );

  const farHazeUniforms = useMemo(
    () => ({
      uMistColor: { value: NIGHT_COLORS.farHaze.clone() },
      uStrength: { value: 0.54 },
      uTime: { value: 0 },
      uSeed: { value: 0.4 },
    }),
    []
  );

  const nearHazeUniforms = useMemo(
    () => ({
      uMistColor: { value: NIGHT_COLORS.nearHaze.clone() },
      uStrength: { value: 0.48 },
      uTime: { value: 0 },
      uSeed: { value: 2.3 },
    }),
    []
  );

  const fgMistUniforms = useMemo(
    () => ({
      uMistColor: { value: NIGHT_COLORS.fgMist.clone() },
      uStrength: { value: 0.28 },
      uTime: { value: 0 },
      uSeed: { value: 4.1 },
    }),
    []
  );

  const groundUniforms = useMemo(
    () => ({
      uHorizonMist: { value: NIGHT_COLORS.groundMist.clone() },
      uMidSlope: { value: NIGHT_COLORS.groundMid.clone() },
      uDeepInk: { value: NIGHT_COLORS.groundDeep.clone() },
    }),
    []
  );

  useFrame((_, delta) => {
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
    fgMistUniforms.uMistColor.value.lerpColors(NIGHT_COLORS.fgMist, DAY_COLORS.fgMist, t);
    groundUniforms.uHorizonMist.value.lerpColors(NIGHT_COLORS.groundMist, DAY_COLORS.groundMist, t);
    groundUniforms.uMidSlope.value.lerpColors(NIGHT_COLORS.groundMid, DAY_COLORS.groundMid, t);
    groundUniforms.uDeepInk.value.lerpColors(NIGHT_COLORS.groundDeep, DAY_COLORS.groundDeep, t);

    const motion = cameraMotionRef.current;
    if (!motion.reducedMotion) {
      hazeElapsedRef.current += Math.min(delta, 0.05);
      const tHaze = hazeElapsedRef.current;
      if (farHazeMatRef.current) farHazeMatRef.current.uniforms.uTime.value = tHaze;
      if (nearHazeMatRef.current) nearHazeMatRef.current.uniforms.uTime.value = tHaze;
      if (fgMistMatRef.current) fgMistMatRef.current.uniforms.uTime.value = tHaze;
    }

    const applyParallax = (
      group: THREE.Group | null,
      parallaxScale: number
    ) => {
      if (!group) return;
      const offset = computeLayerParallaxOffset({
        yawRad: motion.yawRad,
        pitchRad: motion.pitchRad,
        parallaxX: motion.parallaxX,
        parallaxY: motion.parallaxY,
        velYawRad: motion.velYawRad,
        parallaxScale,
        reducedMotion: motion.reducedMotion,
      });
      group.position.set(offset.x, offset.y, offset.z);
    };

    applyParallax(farGroupRef.current, PARALLAX_SCALE.farRidge);
    applyParallax(farHazeGroupRef.current, PARALLAX_SCALE.farHaze);
    applyParallax(midGroupRef.current, PARALLAX_SCALE.midRidge);
    applyParallax(nearHazeGroupRef.current, PARALLAX_SCALE.nearHaze);
    applyParallax(nearGroupRef.current, PARALLAX_SCALE.nearRidge);
    applyParallax(fgMistGroupRef.current, PARALLAX_SCALE.fgMist);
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
          ? 2.15
          : deg % 45 === 0
            ? 1.5
            : deg % 15 === 0
              ? 1.0
              : 0.55;
      positions.push(x, 0, z, x, h, z);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    return geo;
  }, []);

  return (
    <group>
      {/* Far mountain ridge silhouette */}
      <group ref={farGroupRef}>
        <mesh geometry={farRidge.fillGeometry}>
          <shaderMaterial
            vertexShader={RIDGE_VERTEX_SHADER}
            fragmentShader={RIDGE_FRAGMENT_SHADER}
            uniforms={farRidgeUniforms}
            side={THREE.DoubleSide}
          />
        </mesh>
        <lineLoop geometry={farRidge.crestGeometry}>
          <lineBasicMaterial color="#3E5380" transparent opacity={0.58} />
        </lineLoop>
      </group>

      {/* Valley haze between far and mid ridges */}
      <group ref={farHazeGroupRef}>
        <mesh geometry={farValleyHaze}>
          <shaderMaterial
            ref={farHazeMatRef}
            vertexShader={VALLEY_HAZE_VERTEX_SHADER}
            fragmentShader={VALLEY_HAZE_FRAGMENT_SHADER}
            uniforms={farHazeUniforms}
            transparent
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      </group>

      {/* Mid mountain ridge silhouette */}
      <group ref={midGroupRef}>
        <mesh geometry={midRidge.fillGeometry}>
          <shaderMaterial
            vertexShader={RIDGE_VERTEX_SHADER}
            fragmentShader={RIDGE_FRAGMENT_SHADER}
            uniforms={midRidgeUniforms}
            side={THREE.DoubleSide}
          />
        </mesh>
        <lineLoop geometry={midRidge.crestGeometry}>
          <lineBasicMaterial color="#2A3B62" transparent opacity={0.65} />
        </lineLoop>
      </group>

      {/* Valley haze between mid and foreground ridges */}
      <group ref={nearHazeGroupRef}>
        <mesh geometry={nearValleyHaze}>
          <shaderMaterial
            ref={nearHazeMatRef}
            vertexShader={VALLEY_HAZE_VERTEX_SHADER}
            fragmentShader={VALLEY_HAZE_FRAGMENT_SHADER}
            uniforms={nearHazeUniforms}
            transparent
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      </group>

      {/* Foreground low foothills silhouette */}
      <group ref={nearGroupRef}>
        <mesh geometry={nearRidge.fillGeometry}>
          <shaderMaterial
            vertexShader={RIDGE_VERTEX_SHADER}
            fragmentShader={RIDGE_FRAGMENT_SHADER}
            uniforms={nearRidgeUniforms}
            side={THREE.DoubleSide}
          />
        </mesh>
        <lineLoop geometry={nearRidge.crestGeometry}>
          <lineBasicMaterial color="#18233C" transparent opacity={0.75} />
        </lineLoop>
      </group>

      {/* Soft mist skimming the foothills ahead of the ground plane */}
      <group ref={fgMistGroupRef}>
        <mesh geometry={fgMistGeometry}>
          <shaderMaterial
            ref={fgMistMatRef}
            vertexShader={VALLEY_HAZE_VERTEX_SHADER}
            fragmentShader={VALLEY_HAZE_FRAGMENT_SHADER}
            uniforms={fgMistUniforms}
            transparent
            depthWrite={false}
            side={THREE.DoubleSide}
          />
        </mesh>
      </group>

      {/* Dithered dark-navy-to-ink ground gradient below the horizon */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.35, 0]}>
        <circleGeometry args={[245, 72]} />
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
