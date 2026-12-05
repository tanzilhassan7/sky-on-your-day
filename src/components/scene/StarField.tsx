"use client";

import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useThree } from "@react-three/fiber";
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
  uniform float uPixelRatio;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vWorldY;

  void main() {
    vColor = aColor;
    vAlpha = aAlpha;
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldY = worldPos.y;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
    gl_PointSize = clamp(aSize * uPixelRatio, 2.0, 20.0 * uPixelRatio);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vWorldY;

  void main() {
    if (vWorldY < -1.0 || uOpacity <= 0.001) discard;
    float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
    if (d > 1.0) discard;
    float halo = exp(-d * d * 2.4);
    float core = 0.55 * exp(-d * d * 9.0);
    float intensity = min(1.0, halo + core);
    float horizonFade = smoothstep(-1.0, 2.0, vWorldY);
    gl_FragColor = vec4(vColor, intensity * vAlpha * horizonFade * uOpacity);
  }
`;

interface StarFieldProps {
  rotEqjHor: number[][];
  visible: boolean;
}

export default function StarField({ rotEqjHor, visible }: StarFieldProps) {
  const pointsRef = useRef<THREE.Points>(null);
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const { gl } = useThree();

  const geometry = useMemo(() => {
    const count = STARS.length;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const alphas = new Float32Array(count);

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
      sizes[i] = Math.max(
        2.2,
        Math.min(16.0, 11.2 * Math.pow(10, -0.135 * magClamped))
      );
      alphas[i] = Math.max(
        0.34,
        Math.min(1.0, Math.pow(10, -0.1 * (magClamped + 0.3)))
      );
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute("aAlpha", new THREE.BufferAttribute(alphas, 1));
    geo.computeBoundingSphere();
    return geo;
  }, []);

  const uniforms = useMemo(
    () => ({
      uPixelRatio: { value: 1 },
      uOpacity: { value: 1 },
    }),
    []
  );

  useLayoutEffect(() => {
    const mat = materialRef.current;
    if (!mat) return;
    mat.uniforms.uPixelRatio.value = gl.getPixelRatio();
    mat.uniforms.uOpacity.value = visible ? 1.0 : 0.0;
  }, [gl, visible]);

  useLayoutEffect(() => {
    const pts = pointsRef.current;
    if (!pts) return;
    pts.matrixAutoUpdate = false;
    pts.matrix.set(...eqjToThreeMatrixElements(rotEqjHor));
    pts.updateMatrixWorld(true);
  }, [rotEqjHor]);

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
