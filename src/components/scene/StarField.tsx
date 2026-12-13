"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import brightStarsData from "@/data/bright-stars.json";
import {
  bvToRgb,
  eqjFromRaDec,
  eqjToThreeMatrixElements,
  loadDeepStars,
  type DeepStarTuple,
  type StarRecord,
} from "@/lib/astronomy";
import { computeSkyTwilightParams } from "./twilight";
import type { SkyTransitionState } from "./transitionTypes";

const FRAME0_STARS: DeepStarTuple[] = (brightStarsData as StarRecord[]).map(
  (s) => [s.ra, s.dec, s.mag, s.ci]
);
const SKY_RADIUS = 220;

const VERTEX_SHADER = /* glsl */ `
  attribute float aMag;
  attribute vec3 aColor;
  attribute float aSeed;
  uniform float uPixelRatio;
  uniform float uFovScale;
  varying vec3 vColor;
  varying float vWorldY;
  varying float vSeed;
  varying float vEffMag;
  varying float vDeltaAirmass;

  void main() {
    vColor = aColor;
    vSeed = aSeed;

    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    float normY = worldPos.y / ${SKY_RADIUS.toFixed(1)};
    vWorldY = normY;

    // Kasten-Young (1989) airmass with ~0.25 mag/airmass V-band extinction
    float altDeg = degrees(asin(clamp(normY, 0.0, 1.0)));
    float sinAlt = sin(radians(altDeg));
    float airmass = 1.0 / (sinAlt + 0.50572 * pow(altDeg + 6.07995, -1.6364));
    float deltaAirmass = max(airmass - 1.0, 0.0);
    vDeltaAirmass = deltaAirmass;

    float extMag = 0.25 * deltaAirmass;
    float effMag = aMag + extMag;
    vEffMag = effMag;

    // Point size scales from post-extinction magnitude so bright stars near horizon shrink naturally
    float magClamped = clamp(effMag, -1.5, 9.5);
    float baseSize = 11.4 * pow(10.0, -0.132 * magClamped);
    float brightExtra = magClamped < 1.0 ? (1.0 - magClamped) * 2.2 : 0.0;
    float size = clamp(baseSize + brightExtra, 1.35, 22.0);

    gl_Position = projectionMatrix * viewMatrix * worldPos;
    gl_PointSize = clamp(size * uPixelRatio * uFovScale, 1.35, 24.0 * uPixelRatio);
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  uniform float uMagLimit;
  uniform float uTime;
  uniform float uTwinkleStrength;
  varying vec3 vColor;
  varying float vWorldY;
  varying float vSeed;
  varying float vEffMag;
  varying float vDeltaAirmass;

  void main() {
    if (vWorldY < -0.015 || uOpacity <= 0.001) discard;
    float magCut = smoothstep(uMagLimit + 0.55, uMagLimit - 0.85, vEffMag);
    if (magCut <= 0.001) discard;
    float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
    if (d > 1.0) discard;

    // Sharp pinpoint stellar core + soft inner halo + post-extinction bright-star glare
    float core = exp(-d * d * 18.0);
    float innerHalo = 0.36 * exp(-d * d * 4.2);
    float glareFactor = clamp((1.1 - vEffMag) * 0.45, 0.0, 1.05);
    float wideGlare = glareFactor * 0.24 * exp(-d * d * 1.35);
    float shape = core + innerHalo + wideGlare;

    // Brightness falls with post-extinction magnitude
    float baseAlpha = clamp(0.96 * pow(10.0, -0.105 * max(0.0, vEffMag + 0.15)), 0.08, 1.0);

    // Wavelength-dependent Rayleigh extinction: blue dims faster than red, warming low stars
    vec3 extTint = pow(vec3(10.0), -0.24 * vec3(0.14, 0.25, 0.42) * vDeltaAirmass);

    // Scintillation stronger near horizon, calm near zenith
    float horizonProx = 1.0 - smoothstep(0.0, 0.45, max(vWorldY, 0.0));
    float wave = sin(uTime * 3.4 + vSeed) * cos(uTime * 2.1 + vSeed * 1.7);
    float twinkle = 1.0 + uTwinkleStrength * (0.03 + 0.22 * horizonProx) * wave;

    // Bright-star HDR boost scales strictly with post-extinction magnitude (suppressed during dusk)
    float duskWeight = smoothstep(-2.0, -14.0, uMagLimit > 7.0 ? -18.0 : (uMagLimit - 1.15) * -2.6);
    float hdrBoost = (vEffMag < 1.0
      ? (0.45 + (1.0 - vEffMag) * 0.65)
      : (vEffMag < 1.8 ? (1.8 - vEffMag) * 0.2 : 0.0)) * (0.35 + 0.65 * duskWeight);

    float horizonFade = smoothstep(-0.01, 0.035, vWorldY);
    vec3 hdrColor = vColor * extTint * (1.0 + hdrBoost * (core + wideGlare * 0.4)) * twinkle;
    float alpha = clamp(shape * baseAlpha * magCut * horizonFade * uOpacity, 0.0, 1.0);
    gl_FragColor = vec4(hdrColor, alpha);
  }
`;

interface StarFieldProps {
  rotEqjHor: number[][];
  sunAltitudeDeg: number;
  forceShowStars: boolean;
  fovDeg: number;
  reducedMotion: boolean;
  transitionRef: React.RefObject<SkyTransitionState>;
}

export default function StarField({
  rotEqjHor,
  sunAltitudeDeg,
  forceShowStars,
  fovDeg,
  reducedMotion,
  transitionRef,
}: StarFieldProps) {
  const pointsRef = useRef<THREE.Points>(null);
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const baseMatrix = useRef(new THREE.Matrix4());
  const spinQuat = useRef(new THREE.Quaternion());
  const spinMatrix = useRef(new THREE.Matrix4());
  const { gl } = useThree();
  const [starTuples, setStarTuples] = useState<DeepStarTuple[]>(FRAME0_STARS);

  useEffect(() => {
    let cancelled = false;
    loadDeepStars()
      .then((stars) => {
        if (!cancelled) {
          setStarTuples(stars);
        }
      })
      .catch(() => {
        // Keep bright-star fallback if network fails
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const geometry = useMemo(() => {
    const count = starTuples.length;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const mags = new Float32Array(count);
    const seeds = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const [ra, dec, mag, ci] = starTuples[i];
      const u = eqjFromRaDec(ra, dec);
      positions[i * 3] = u.x * SKY_RADIUS;
      positions[i * 3 + 1] = u.y * SKY_RADIUS;
      positions[i * 3 + 2] = u.z * SKY_RADIUS;

      const [r, g, b] = bvToRgb(ci);
      colors[i * 3] = r;
      colors[i * 3 + 1] = g;
      colors[i * 3 + 2] = b;

      mags[i] = Math.max(-1.5, Math.min(8.0, mag));
      // Deterministic phase derived from catalog RA/Dec (not random)
      seeds[i] = (ra * 13.7 + dec * 7.3) % (Math.PI * 2);
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
    geo.setAttribute("aMag", new THREE.BufferAttribute(mags, 1));
    geo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
    geo.computeBoundingSphere();
    return geo;
  }, [starTuples]);

  useEffect(() => {
    return () => {
      geometry.dispose();
    };
  }, [geometry]);

  const uniforms = useMemo(
    () => ({
      uPixelRatio: { value: 1 },
      uOpacity: { value: 1 },
      uMagLimit: { value: 8.2 },
      uTime: { value: 0 },
      uTwinkleStrength: { value: 1 },
      uFovScale: { value: 1 },
    }),
    []
  );

  useLayoutEffect(() => {
    const mat = materialRef.current;
    if (!mat) return;
    mat.uniforms.uPixelRatio.value = Math.min(gl.getPixelRatio(), 2);
    mat.uniforms.uTwinkleStrength.value = reducedMotion ? 0.0 : 1.0;
    mat.uniforms.uFovScale.value = Math.max(0.85, Math.min(1.35, 74 / fovDeg));
  }, [gl, reducedMotion, fovDeg]);

  useLayoutEffect(() => {
    const pts = pointsRef.current;
    if (!pts) return;
    baseMatrix.current.set(...eqjToThreeMatrixElements(rotEqjHor));
    pts.matrixAutoUpdate = false;
    pts.matrix.copy(baseMatrix.current);
    pts.updateMatrixWorld(true);
  }, [rotEqjHor]);

  useFrame((_, delta) => {
    const mat = materialRef.current;
    const pts = pointsRef.current;
    const tr = transitionRef.current;

    const isAnim = Boolean(tr && tr.active && tr.prevSky && tr.targetSky);
    const activeSunAlt =
      isAnim && tr?.prevSky && tr?.targetSky
        ? tr.prevSky.sun.altitudeDeg +
          (tr.targetSky.sun.altitudeDeg - tr.prevSky.sun.altitudeDeg) *
            tr.progress
        : sunAltitudeDeg;
    const tw = computeSkyTwilightParams(activeSunAlt, forceShowStars);

    if (mat) {
      if (!reducedMotion) {
        mat.uniforms.uTime.value += Math.min(delta, 0.05);
      }
      mat.uniforms.uOpacity.value = tw.starOpacity;
      mat.uniforms.uMagLimit.value = tw.starMagLimit;
    }
    if (pts && tr) {
      if (tr.active) {
        const activeRot = tr.targetSky ? tr.targetSky.rotEqjHor : rotEqjHor;
        baseMatrix.current.set(...eqjToThreeMatrixElements(activeRot));
        spinQuat.current.setFromAxisAngle(tr.poleAxis, tr.spinAngle);
        spinMatrix.current.makeRotationFromQuaternion(spinQuat.current);
        spinMatrix.current.multiply(baseMatrix.current);
        pts.matrixAutoUpdate = false;
        pts.matrix.copy(spinMatrix.current);
        pts.updateMatrixWorld(true);
      } else {
        pts.matrix.copy(baseMatrix.current);
        pts.updateMatrixWorld(true);
      }
    }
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
