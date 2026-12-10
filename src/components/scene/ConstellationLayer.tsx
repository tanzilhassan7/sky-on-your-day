"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useThree } from "@react-three/fiber";
import gsap from "gsap";
import constellationsData from "@/data/constellations.json";
import {
  findNearestConstellation,
  getConstellationPickThresholdDeg,
  prepareConstellationsForHorizon,
  sampleGreatCircleArc,
  type ConstellationRecord,
  type PreparedConstellation,
} from "@/lib/astronomy";

const CONSTELLATIONS = constellationsData as ConstellationRecord[];
const CONSTELLATION_RADIUS = 212;
const DRAW_DURATION_SEC = 0.9;

const RIBBON_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aOther;
  attribute float aSide;
  attribute float aEndpoint;
  attribute float aProgress;

  uniform vec2 uResolution;
  uniform float uLineWidthPx;

  varying float vSide;
  varying float vProgress;
  varying float vWorldY;

  void main() {
    vSide = aSide;
    vProgress = aProgress;
    vWorldY = position.y / ${CONSTELLATION_RADIUS.toFixed(1)};

    vec4 clipPos = projectionMatrix * viewMatrix * vec4(position, 1.0);
    vec4 clipOther = projectionMatrix * viewMatrix * vec4(aOther, 1.0);

    vec2 ndcPos = clipPos.xy / max(abs(clipPos.w), 0.0001);
    vec2 ndcOther = clipOther.xy / max(abs(clipOther.w), 0.0001);

    vec2 screenDelta = (ndcOther - ndcPos) * uResolution * 0.5;
    vec2 tangent = length(screenDelta) > 0.001
      ? normalize(screenDelta) * (aEndpoint < 0.5 ? 1.0 : -1.0)
      : vec2(1.0, 0.0);
    vec2 normal = vec2(-tangent.y, tangent.x);

    vec2 offsetNdc = (normal * aSide * uLineWidthPx * 2.0) / max(uResolution, vec2(1.0));
    clipPos.xy += offsetNdc * clipPos.w;
    gl_Position = clipPos;
  }
`;

const RIBBON_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uColor;
  uniform float uDrawProgress;
  uniform float uOpacity;

  varying float vSide;
  varying float vProgress;
  varying float vWorldY;

  void main() {
    if (vWorldY < -0.01 || uDrawProgress <= 0.001 || uOpacity <= 0.001) discard;

    float feather = 0.04;
    float edge = uDrawProgress * (1.0 + feather);
    float reveal = 1.0 - smoothstep(edge - feather, edge, vProgress);
    if (reveal <= 0.001) discard;

    float aaEdge = 1.0 - smoothstep(0.45, 1.0, abs(vSide));
    float horizonFade = smoothstep(0.0, 0.035, vWorldY);
    float alpha = reveal * aaEdge * horizonFade * uOpacity;
    gl_FragColor = vec4(uColor, alpha);
  }
`;

function buildRibbonGeometry(
  constellation: PreparedConstellation
): THREE.BufferGeometry {
  const microSegments: Array<{
    p0: { x: number; y: number; z: number };
    p1: { x: number; y: number; z: number };
    t0: number;
    t1: number;
  }> = [];

  const segCount = constellation.segments.length;
  for (let s = 0; s < segCount; s++) {
    const seg = constellation.segments[s];
    const pts = sampleGreatCircleArc(seg.a, seg.b, CONSTELLATION_RADIUS, 2.5);
    const segStart = s / segCount;
    const segSpan = 1 / segCount;
    const subCount = pts.length - 1;

    for (let k = 0; k < subCount; k++) {
      microSegments.push({
        p0: pts[k],
        p1: pts[k + 1],
        t0: segStart + (k / subCount) * segSpan,
        t1: segStart + ((k + 1) / subCount) * segSpan,
      });
    }
  }

  const quadCount = microSegments.length;
  const positions = new Float32Array(quadCount * 4 * 3);
  const others = new Float32Array(quadCount * 4 * 3);
  const sides = new Float32Array(quadCount * 4);
  const endpoints = new Float32Array(quadCount * 4);
  const progresses = new Float32Array(quadCount * 4);
  const indices: number[] = [];

  for (let i = 0; i < quadCount; i++) {
    const m = microSegments[i];
    const baseV = i * 4;

    const vData = [
      { pos: m.p0, other: m.p1, side: -1, end: 0, prog: m.t0 },
      { pos: m.p0, other: m.p1, side: 1, end: 0, prog: m.t0 },
      { pos: m.p1, other: m.p0, side: -1, end: 1, prog: m.t1 },
      { pos: m.p1, other: m.p0, side: 1, end: 1, prog: m.t1 },
    ];

    for (let j = 0; j < 4; j++) {
      const idx = baseV + j;
      positions[idx * 3] = vData[j].pos.x;
      positions[idx * 3 + 1] = vData[j].pos.y;
      positions[idx * 3 + 2] = vData[j].pos.z;

      others[idx * 3] = vData[j].other.x;
      others[idx * 3 + 1] = vData[j].other.y;
      others[idx * 3 + 2] = vData[j].other.z;

      sides[idx] = vData[j].side;
      endpoints[idx] = vData[j].end;
      progresses[idx] = vData[j].prog;
    }

    indices.push(baseV, baseV + 1, baseV + 2, baseV + 1, baseV + 3, baseV + 2);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("aOther", new THREE.BufferAttribute(others, 3));
  geo.setAttribute("aSide", new THREE.BufferAttribute(sides, 1));
  geo.setAttribute("aEndpoint", new THREE.BufferAttribute(endpoints, 1));
  geo.setAttribute("aProgress", new THREE.BufferAttribute(progresses, 1));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

interface ConstellationLayerProps {
  rotEqjHor: number[][];
  interactive: boolean;
  isAnimating: boolean;
  fovDeg: number;
  reducedMotion: boolean;
  onActiveChange?: (constellation: ConstellationRecord | null) => void;
}

export default function ConstellationLayer({
  rotEqjHor,
  interactive,
  isAnimating,
  fovDeg,
  reducedMotion,
  onActiveChange,
}: ConstellationLayerProps) {
  const { gl, camera, size } = useThree();
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const tweenRef = useRef<gsap.core.Tween | null>(null);
  const drawStateRef = useRef({ progress: 0 });
  const touchDownRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const activeIdRef = useRef<string | null>(null);
  const renderedIdRef = useRef<string | null>(null);
  const rayTmp = useRef(new THREE.Vector3());

  const [renderedConstellation, setRenderedConstellation] =
    useState<PreparedConstellation | null>(null);

  const prepared = useMemo(
    () => prepareConstellationsForHorizon(CONSTELLATIONS, rotEqjHor),
    [rotEqjHor]
  );

  const geometry = useMemo(
    () =>
      renderedConstellation ? buildRibbonGeometry(renderedConstellation) : null,
    [renderedConstellation]
  );

  useEffect(() => {
    return () => {
      geometry?.dispose();
    };
  }, [geometry]);

  const uniforms = useMemo(
    () => ({
      uColor: { value: new THREE.Color("#B89B5E") },
      uDrawProgress: { value: 0 },
      uOpacity: { value: 0.88 },
      uLineWidthPx: { value: 1.65 },
      uResolution: { value: new THREE.Vector2(1280, 800) },
    }),
    []
  );

  useEffect(() => {
    const mat = matRef.current;
    if (!mat) return;
    mat.uniforms.uResolution.value.set(size.width, size.height);
  }, [size.width, size.height]);

  const syncDrawUniform = useCallback(() => {
    if (matRef.current) {
      matRef.current.uniforms.uDrawProgress.value =
        drawStateRef.current.progress;
    }
  }, []);

  const animateSelection = useCallback(
    (next: PreparedConstellation | null) => {
      const nextId = next?.record.id ?? null;
      if (nextId === activeIdRef.current) return;

      activeIdRef.current = nextId;
      onActiveChange?.(next?.record ?? null);
      tweenRef.current?.kill();

      if (next) {
        if (renderedIdRef.current !== next.record.id) {
          drawStateRef.current.progress = 0;
          syncDrawUniform();
          renderedIdRef.current = next.record.id;
          setRenderedConstellation(next);
        }

        if (reducedMotion) {
          drawStateRef.current.progress = 1;
          syncDrawUniform();
          return;
        }

        const remaining = 1 - drawStateRef.current.progress;
        tweenRef.current = gsap.to(drawStateRef.current, {
          progress: 1,
          duration: Math.max(0.18, DRAW_DURATION_SEC * remaining),
          ease: "power2.out",
          onUpdate: syncDrawUniform,
        });
      } else if (renderedIdRef.current !== null) {
        if (reducedMotion || drawStateRef.current.progress <= 0.01) {
          drawStateRef.current.progress = 0;
          syncDrawUniform();
          tweenRef.current = gsap.to(drawStateRef.current, {
            progress: 0,
            duration: 0,
            onComplete: () => {
              renderedIdRef.current = null;
              setRenderedConstellation(null);
            },
          });
          return;
        }

        tweenRef.current = gsap.to(drawStateRef.current, {
          progress: 0,
          duration: Math.max(
            0.18,
            DRAW_DURATION_SEC * drawStateRef.current.progress
          ),
          ease: "power2.inOut",
          onUpdate: syncDrawUniform,
          onComplete: () => {
            renderedIdRef.current = null;
            setRenderedConstellation(null);
          },
        });
      }
    },
    [onActiveChange, reducedMotion, syncDrawUniform]
  );

  // Immediately clear/reset WebGL draw state if sky changes, disabled, or time-travel runs
  useEffect(() => {
    if (!interactive || isAnimating) {
      tweenRef.current?.kill();
      activeIdRef.current = null;
      drawStateRef.current.progress = 0;
      syncDrawUniform();
    }
  }, [interactive, isAnimating, rotEqjHor, syncDrawUniform]);

  // Cleanup any running GSAP tween on unmount
  useEffect(() => {
    return () => {
      tweenRef.current?.kill();
    };
  }, []);

  // Passive desktop hover + mobile tap listeners (never interfere with SkyCameraRig drag/pinch)
  useEffect(() => {
    const dom = gl.domElement;

    const pickFromClientPoint = (
      clientX: number,
      clientY: number
    ): PreparedConstellation | null => {
      const rect = dom.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      if (
        clientX < rect.left ||
        clientX > rect.right ||
        clientY < rect.top ||
        clientY > rect.bottom
      ) {
        return null;
      }

      const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = -((clientY - rect.top) / rect.height) * 2 + 1;

      camera.updateMatrixWorld();
      rayTmp.current.set(ndcX, ndcY, 0.5).unproject(camera).normalize();

      const liveFov =
        camera instanceof THREE.PerspectiveCamera ? camera.fov : fovDeg;
      const threshold = getConstellationPickThresholdDeg(liveFov);
      const hit = findNearestConstellation(rayTmp.current, prepared, threshold);
      if (!hit) return null;
      return (
        prepared.find((p) => p.record.id === hit.constellation.id) ?? null
      );
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === "touch") {
        touchDownRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (touchDownRef.current.size > 1) {
          touchDownRef.current.clear();
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
      if (!interactive || isAnimating || e.buttons !== 0) {
        animateSelection(null);
        return;
      }
      animateSelection(pickFromClientPoint(e.clientX, e.clientY));
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType !== "touch") return;
      const down = touchDownRef.current.get(e.pointerId);
      touchDownRef.current.delete(e.pointerId);
      if (!down || !interactive || isAnimating) return;

      const movedPx = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      if (movedPx >= 8) return; // Drag-to-look pan, not a tap

      const hit = pickFromClientPoint(e.clientX, e.clientY);
      if (!hit || hit.record.id === activeIdRef.current) {
        animateSelection(null);
      } else {
        animateSelection(hit);
      }
    };

    const onPointerCancel = (e: PointerEvent) => {
      touchDownRef.current.delete(e.pointerId);
    };

    const onPointerLeave = () => {
      animateSelection(null);
    };

    dom.addEventListener("pointerdown", onPointerDown, { passive: true });
    dom.addEventListener("pointermove", onPointerMove, { passive: true });
    dom.addEventListener("pointerup", onPointerUp, { passive: true });
    dom.addEventListener("pointercancel", onPointerCancel, { passive: true });
    dom.addEventListener("pointerleave", onPointerLeave, { passive: true });

    return () => {
      dom.removeEventListener("pointerdown", onPointerDown);
      dom.removeEventListener("pointermove", onPointerMove);
      dom.removeEventListener("pointerup", onPointerUp);
      dom.removeEventListener("pointercancel", onPointerCancel);
      dom.removeEventListener("pointerleave", onPointerLeave);
    };
  }, [
    gl,
    camera,
    prepared,
    interactive,
    isAnimating,
    fovDeg,
    animateSelection,
  ]);

  if (!interactive || isAnimating || !renderedConstellation || !geometry) {
    return null;
  }

  return (
    <mesh geometry={geometry} frustumCulled={false} renderOrder={-2}>
      <shaderMaterial
        ref={matRef}
        vertexShader={RIBBON_VERTEX_SHADER}
        fragmentShader={RIBBON_FRAGMENT_SHADER}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}
