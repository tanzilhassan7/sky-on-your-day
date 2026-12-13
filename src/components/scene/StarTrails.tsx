"use client";

import { useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import starsData from "@/data/bright-stars.json";
import {
  bvToRgb,
  eqjFromRaDec,
  eqjToThreeMatrixElements,
  type StarRecord,
} from "@/lib/astronomy";
import { computeSkyTwilightParams } from "./twilight";
import type { SkyTransitionState } from "./transitionTypes";

// Bright stars only (mag <= 2.3): fewer, cleaner, iconic sky arcs
const STARS = (starsData as StarRecord[]).filter((s) => s.mag <= 2.3);
const TRAIL_RADIUS = 219.5;
const ARC_SEGMENTS = 6;

const TRAIL_VERTEX_SHADER = /* glsl */ `
  attribute float aStep;
  attribute vec3 aColor;
  attribute float aAlpha;
  uniform vec3 uPoleAxis;
  uniform float uTrailAngle;
  varying float vStep;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vWorldY;

  vec3 rotateAroundAxis(vec3 v, vec3 k, float theta) {
    float c = cos(theta);
    float s = sin(theta);
    return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c);
  }

  void main() {
    vStep = aStep;
    vColor = aColor;
    vAlpha = aAlpha;

    vec4 worldHead = modelMatrix * vec4(position, 1.0);
    // Trail stretches backward opposite the spin direction around the celestial pole
    vec3 trailed = rotateAroundAxis(worldHead.xyz, normalize(uPoleAxis), -aStep * uTrailAngle);
    vWorldY = trailed.y / ${TRAIL_RADIUS.toFixed(1)};
    gl_Position = projectionMatrix * viewMatrix * vec4(trailed, 1.0);
  }
`;

const TRAIL_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTrailStrength;
  uniform float uOpacity;
  varying float vStep;
  varying vec3 vColor;
  varying float vAlpha;
  varying float vWorldY;

  void main() {
    if (vWorldY < -0.015 || uTrailStrength <= 0.001 || uOpacity <= 0.001) discard;
    float tailFade = pow(max(0.0, 1.0 - vStep), 1.9);
    float horizonFade = smoothstep(-0.01, 0.04, vWorldY);
    float alpha = tailFade * vAlpha * uTrailStrength * horizonFade * uOpacity;
    gl_FragColor = vec4(vColor, alpha);
  }
`;

interface StarTrailsProps {
  rotEqjHor: number[][];
  sunAltitudeDeg: number;
  forceShowStars: boolean;
  transitionRef: React.RefObject<SkyTransitionState>;
}

export default function StarTrails({
  rotEqjHor,
  sunAltitudeDeg,
  forceShowStars,
  transitionRef,
}: StarTrailsProps) {
  const linesRef = useRef<THREE.LineSegments>(null);
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const baseMatrix = useRef(new THREE.Matrix4());
  const spinQuat = useRef(new THREE.Quaternion());
  const spinMatrix = useRef(new THREE.Matrix4());

  const geometry = useMemo(() => {
    const vertsPerStar = ARC_SEGMENTS * 2;
    const totalVerts = STARS.length * vertsPerStar;
    const positions = new Float32Array(totalVerts * 3);
    const colors = new Float32Array(totalVerts * 3);
    const steps = new Float32Array(totalVerts);
    const alphas = new Float32Array(totalVerts);

    for (let i = 0; i < STARS.length; i++) {
      const s = STARS[i];
      const u = eqjFromRaDec(s.ra, s.dec);
      const px = u.x * TRAIL_RADIUS;
      const py = u.y * TRAIL_RADIUS;
      const pz = u.z * TRAIL_RADIUS;
      const [r, g, b] = bvToRgb(s.ci);
      const alpha = Math.max(
        0.24,
        Math.min(0.75, 0.68 * Math.pow(10, -0.14 * Math.max(0, s.mag + 0.2)))
      );

      for (let seg = 0; seg < ARC_SEGMENTS; seg++) {
        const s0 = seg / ARC_SEGMENTS;
        const s1 = (seg + 1) / ARC_SEGMENTS;
        const v0 = i * vertsPerStar + seg * 2;
        const v1 = v0 + 1;

        positions[v0 * 3] = px;
        positions[v0 * 3 + 1] = py;
        positions[v0 * 3 + 2] = pz;
        positions[v1 * 3] = px;
        positions[v1 * 3 + 1] = py;
        positions[v1 * 3 + 2] = pz;

        colors[v0 * 3] = r;
        colors[v0 * 3 + 1] = g;
        colors[v0 * 3 + 2] = b;
        colors[v1 * 3] = r;
        colors[v1 * 3 + 1] = g;
        colors[v1 * 3 + 2] = b;

        steps[v0] = s0;
        steps[v1] = s1;
        alphas[v0] = alpha;
        alphas[v1] = alpha;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    geo.setAttribute("aStep", new THREE.BufferAttribute(steps, 1));
    geo.setAttribute("aAlpha", new THREE.BufferAttribute(alphas, 1));
    geo.computeBoundingSphere();
    return geo;
  }, []);

  const uniforms = useMemo(
    () => ({
      uPoleAxis: { value: new THREE.Vector3(0, 1, 0) },
      uTrailAngle: { value: 0 },
      uTrailStrength: { value: 0 },
      uOpacity: { value: 1 },
    }),
    []
  );

  useFrame(() => {
    const lines = linesRef.current;
    const mat = materialRef.current;
    const tr = transitionRef.current;
    if (!lines || !mat) return;

    const isAnim = Boolean(tr && tr.active && tr.prevSky && tr.targetSky);
    const activeSunAlt =
      isAnim && tr?.prevSky && tr?.targetSky
        ? tr.prevSky.sun.altitudeDeg +
          (tr.targetSky.sun.altitudeDeg - tr.prevSky.sun.altitudeDeg) *
            tr.progress
        : sunAltitudeDeg;
    const tw = computeSkyTwilightParams(activeSunAlt, forceShowStars);

    const showTrails = Boolean(
      tr &&
        tr.active &&
        tr.trailAngle > 0.0004 &&
        tr.trailStrength > 0.004 &&
        tw.starOpacity > 0.01
    );
    lines.visible = showTrails;
    if (!showTrails || !tr) return;

    const activeRot = tr.targetSky ? tr.targetSky.rotEqjHor : rotEqjHor;
    baseMatrix.current.set(...eqjToThreeMatrixElements(activeRot));
    spinQuat.current.setFromAxisAngle(tr.poleAxis, tr.spinAngle);
    spinMatrix.current.makeRotationFromQuaternion(spinQuat.current);
    spinMatrix.current.multiply(baseMatrix.current);

    lines.matrixAutoUpdate = false;
    lines.matrix.copy(spinMatrix.current);
    lines.updateMatrixWorld(true);

    mat.uniforms.uPoleAxis.value.copy(tr.poleAxis);
    mat.uniforms.uTrailAngle.value = tr.trailAngle;
    mat.uniforms.uTrailStrength.value = tr.trailStrength;
    mat.uniforms.uOpacity.value = tw.starOpacity;
  });

  return (
    <lineSegments
      ref={linesRef}
      geometry={geometry}
      frustumCulled={false}
      visible={false}
    >
      <shaderMaterial
        ref={materialRef}
        vertexShader={TRAIL_VERTEX_SHADER}
        fragmentShader={TRAIL_FRAGMENT_SHADER}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </lineSegments>
  );
}
