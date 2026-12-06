"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import starsData from "@/data/stars.json";
import {
  bvToRgb,
  eqjFromRaDec,
  eqjToThreeMatrixElements,
  type StarRecord,
} from "@/lib/astronomy";

const STARS = starsData as StarRecord[];
const SKY_RADIUS = 220;

const VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aAlpha;
  attribute float aSeed;
  attribute float aBoost;
  uniform float uPixelRatio;
  uniform float uFovScale;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vWorldY;
  varying float vSeed;
  varying float vBoost;

  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vSeed = aSeed;
    vBoost = aBoost;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldY = worldPos.y / ${SKY_RADIUS.toFixed(1)};
    gl_Position = projectionMatrix * viewMatrix * worldPos;
    gl_PointSize = clamp(aSize * uPixelRatio * uFovScale, 2.0, 28.0 * uPixelRatio);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  uniform float uTime;
  uniform float uTwinkleStrength;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vWorldY;
  varying float vSeed;
  varying float vBoost;

  void main() {
    if (vWorldY < -0.015 || uOpacity <= 0.001) discard;
    float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
    if (d > 1.0) discard;

    // Bright pinpoint core + soft outer halo so magnitude differences are distinct
    float core = exp(-d * d * 9.5);
    float halo = 0.52 * exp(-d * d * 2.1);
    float shape = core + halo;

    // Scintillation stronger near horizon (vWorldY close to 0), calm near zenith
    float horizonProx = 1.0 - smoothstep(0.0, 0.45, max(vWorldY, 0.0));
    float wave = sin(uTime * 3.4 + vSeed) * cos(uTime * 2.1 + vSeed * 1.7);
    float twinkle = 1.0 + uTwinkleStrength * (0.04 + 0.24 * horizonProx) * wave;

    float horizonFade = smoothstep(-0.01, 0.035, vWorldY);
    // Brightest stars exceed 1.0 in core so restrained bloom triggers only on them
    vec3 hdrColor = vColor * (1.0 + vBoost * core) * twinkle;
    float alpha = clamp(shape * vAlpha * horizonFade * uOpacity, 0.0, 1.0);
    gl_FragColor = vec4(hdrColor, alpha);
  }
`;

interface StarFieldProps {
  rotEqjHor: number[][];
  visible: boolean;
  fovDeg: number;
  reducedMotion: boolean;
}

export default function StarField({
  rotEqjHor,
  visible,
  fovDeg,
  reducedMotion,
}: StarFieldProps) {
  const pointsRef = useRef<THREE.Points>(null);
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const { gl } = useThree();

  const geometry = useMemo(() => {
    const count = STARS.length;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const alphas = new Float32Array(count);
    const seeds = new Float32Array(count);
    const boosts = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const s = STARS[i];
      const u = eqjFromRaDec(s.ra, s.dec);
      positions[i * 3] = u.x * SKY_RADIUS;
      positions[i * 3 + 1] = u.y * SKY_RADIUS;
      positions[i * 3 + 2] = u.z * SKY_RADIUS;

      const [r, g, b] = bvToRgb(s.ci);
      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = b;

      const magClamped = Math.max(-1.5, Math.min(6.5, s.mag));
      // Obvious dynamic range across magnitudes: Sirius ~25px, Capella ~16px, Polaris ~8px, mag 6.5 ~2.4px
      sizes[i] = Math.max(
        2.4,
        Math.min(25.0, 15.8 * Math.pow(10, -0.148 * magClamped))
      );
      alphas[i] = Math.max(
        0.4,
        Math.min(1.0, 0.96 * Math.pow(10, -0.078 * Math.max(0, magClamped + 0.2)))
      );
      // Deterministic phase derived from catalog RA/Dec (not random)
      seeds[i] = (s.ra * 13.7 + s.dec * 7.3) % (Math.PI * 2);
      // Only stars brighter than mag ~1.4 push past bloom threshold 1.05
      boosts[i] = magClamped < 1.4 ? (1.4 - magClamped) * 0.55 : 0.0;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute("aAlpha", new THREE.BufferAttribute(alphas, 1));
    geo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
    geo.setAttribute("aBoost", new THREE.BufferAttribute(boosts, 1));
    geo.computeBoundingSphere();
    return geo;
  }, []);

  const uniforms = useMemo(
    () => ({
      uPixelRatio: { value: 1 },
      uOpacity: { value: 1 },
      uTime: { value: 0 },
      uTwinkleStrength: { value: 1 },
      uFovScale: { value: 1 },
    }),
    []
  );

  useLayoutEffect(() => {
    const mat = materialRef.current;
    if (!mat) return;
    mat.uniforms.uPixelRatio.value = gl.getPixelRatio();
    mat.uniforms.uOpacity.value = visible ? 1.0 : 0.0;
    mat.uniforms.uTwinkleStrength.value = reducedMotion ? 0.0 : 1.0;
    mat.uniforms.uFovScale.value = Math.max(0.85, Math.min(1.35, 74 / fovDeg));
  }, [gl, visible, reducedMotion, fovDeg]);

  useLayoutEffect(() => {
    const pts = pointsRef.current;
    if (!pts) return;
    pts.matrixAutoUpdate = false;
    pts.matrix.set(...eqjToThreeMatrixElements(rotEqjHor));
    pts.updateMatrixWorld(true);
  }, [rotEqjHor]);

  useFrame((_, delta) => {
    const mat = materialRef.current;
    if (!mat || reducedMotion) return;
    mat.uniforms.uTime.value += Math.min(delta, 0.05);
  });

  return (
    <points ref={pointsRef} geometry={geometry} frustumCulled={false}>
      <shaderMaterial
        ref={materialRef}
        vertexShader={VERTEX_SHADER}
        fragmentShader={FRAGMENT_SHADER}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
}
