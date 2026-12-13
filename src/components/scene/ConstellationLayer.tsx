"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import constellationsData from "@/data/constellations.json";
import brightStarsData from "@/data/bright-stars.json";
import {
  angularDistanceDeg,
  applyRotationMatrix,
  eqjFromRaDec,
  findNearestConstellation,
  getConstellationPickThresholdDeg,
  horizontalToThree,
  loadDeepStars,
  prepareConstellationsForHorizon,
  sampleGreatCircleArc,
  type ConstellationRecord,
  type PreparedConstellation,
  type StarRecord,
  type Vec3,
} from "@/lib/astronomy";

const CONSTELLATIONS = constellationsData as ConstellationRecord[];
const INITIAL_CATALOG_STARS = (brightStarsData as StarRecord[]).map((s) => ({
  eqj: eqjFromRaDec(s.ra, s.dec),
  mag: s.mag,
}));
const CONSTELLATION_RADIUS = 212;
const DRAW_DURATION_SEC = 0.9;
const FADE_OUT_DURATION_SEC = 0.42;

const LINE_VERTEX_SHADER = /* glsl */ `
  attribute vec3 aOther;
  attribute float aSide;
  attribute float aEndpoint;
  attribute float aProgress;
  attribute float aSegT;
  attribute float aSegDeg;

  uniform vec2 uResolution;
  uniform float uLineWidthPx;

  varying float vSide;
  varying float vProgress;
  varying float vSegT;
  varying float vSegDeg;
  varying float vWorldY;

  void main() {
    vSide = aSide;
    vProgress = aProgress;
    vSegT = aSegT;
    vSegDeg = aSegDeg;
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

    // Subtle taper near star endpoints capped at 20% of segment length
    float endFrac = min(aSegT, 1.0 - aSegT);
    float fadeSpan = max(0.08, min(0.20, 0.45 / max(aSegDeg, 0.05)));
    float taperWidth = mix(0.65, 1.0, smoothstep(0.02, fadeSpan, endFrac));

    vec2 offsetNdc = (normal * aSide * uLineWidthPx * taperWidth) / max(uResolution, vec2(1.0));
    clipPos.xy += offsetNdc * clipPos.w;
    gl_Position = clipPos;
  }
`;

const LINE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uCoreColor;
  uniform vec3 uEdgeCoolColor;
  uniform vec3 uLeadColor;
  uniform float uDrawProgress;
  uniform float uOpacity;
  uniform float uIsGlowPass;

  varying float vSide;
  varying float vProgress;
  varying float vSegT;
  varying float vSegDeg;
  varying float vWorldY;

  void main() {
    if (vWorldY < -0.01 || uDrawProgress <= 0.001 || uOpacity <= 0.001) discard;

    float feather = 0.035;
    float edge = uDrawProgress * (1.0 + feather);
    float reveal = 1.0 - smoothstep(edge - feather, edge, vProgress);
    if (reveal <= 0.001) discard;

    // Fade line near node stars, capped at 20% of each segment's length so short segments stay bold
    float endFrac = min(vSegT, 1.0 - vSegT);
    float safeDeg = max(0.05, vSegDeg);
    float gapStartFrac = min(0.05, 0.10 / safeDeg);
    float gapFullFrac = max(gapStartFrac + 0.03, min(0.20, 0.45 / safeDeg));
    float endFade = smoothstep(gapStartFrac, gapFullFrac, endFrac);

    float absSide = abs(vSide);
    float profile = uIsGlowPass > 0.5
      ? exp(-absSide * absSide * 2.8)
      : (1.0 - smoothstep(0.25, 1.0, absSide));

    // Faint cool ice-blue tint along edges vs soft ivory-white center
    vec3 baseCol = mix(uCoreColor, uEdgeCoolColor, smoothstep(0.15, 0.95, absSide) * (uIsGlowPass > 0.5 ? 0.55 : 0.35));

    // Brighter leading point traveling along the active drawing tip (~900 ms sweep)
    float tipActive = step(0.005, uDrawProgress) * (1.0 - smoothstep(0.93, 1.0, uDrawProgress));
    float leadPulse = exp(-pow((vProgress - uDrawProgress) / 0.016, 2.0)) * tipActive;
    vec3 col = mix(baseCol, uLeadColor, clamp(leadPulse * 0.85, 0.0, 1.0));
    float leadAlphaBoost = uIsGlowPass > 0.5 ? 1.0 + leadPulse * 1.1 : 1.0 + leadPulse * 0.85;

    float horizonFade = smoothstep(0.0, 0.035, vWorldY);
    float alpha = clamp(reveal * endFade * profile * horizonFade * uOpacity * leadAlphaBoost, 0.0, 1.0);
    gl_FragColor = vec4(col, alpha);
  }
`;

const NODE_VERTEX_SHADER = /* glsl */ `
  attribute float aAppearT;
  attribute float aWeight;

  uniform float uPixelRatio;

  varying float vAppearT;
  varying float vWeight;
  varying float vWorldY;

  void main() {
    vAppearT = aAppearT;
    vWeight = aWeight;
    vWorldY = position.y / ${CONSTELLATION_RADIUS.toFixed(1)};
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
    gl_PointSize = (18.0 + 7.0 * aWeight) * uPixelRatio;
  }
`;

const NODE_FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uDotColor;
  uniform vec3 uHaloColor;
  uniform float uDrawProgress;
  uniform float uOpacity;

  varying float vAppearT;
  varying float vWeight;
  varying float vWorldY;

  void main() {
    if (vWorldY < -0.01 || uOpacity <= 0.001) discard;
    float nodeReveal = smoothstep(vAppearT - 0.03, vAppearT + 0.05, uDrawProgress);
    if (nodeReveal <= 0.001) discard;

    float d = length(gl_PointCoord - vec2(0.5)) * 2.0;
    if (d > 1.0) discard;

    // Tiny soft node dot + soft white-blue halo so the constellation pattern reads cleanly
    float centerDot = exp(-d * d * 44.0) * 0.38;
    float halo = exp(-d * d * 4.5) * (0.14 + 0.13 * vWeight);
    float horizonFade = smoothstep(0.0, 0.035, vWorldY);

    vec3 col = mix(uHaloColor, uDotColor, smoothstep(0.0, 0.25, centerDot));
    float alpha = clamp((centerDot + halo) * nodeReveal * horizonFade * uOpacity, 0.0, 1.0);
    gl_FragColor = vec4(col, alpha);
  }
`;

interface ConstellationNode {
  pos: Vec3;
  appearT: number;
  weight: number;
}

function estimateNodeWeight(
  unitHor: Vec3,
  horStars: Array<{ three: Vec3; mag: number }>
): number {
  let bestDot = 0.99996; // within ~0.5 deg
  let bestMag = 3.5;
  for (let i = 0; i < horStars.length; i++) {
    const s = horStars[i];
    const dot =
      unitHor.x * s.three.x + unitHor.y * s.three.y + unitHor.z * s.three.z;
    if (dot > bestDot) {
      bestDot = dot;
      bestMag = s.mag;
    }
  }
  return Math.max(0.15, Math.min(1.0, (4.8 - bestMag) / 4.8));
}

function buildConstellationGeometries(
  constellation: PreparedConstellation,
  horStars: Array<{ three: Vec3; mag: number }>
): {
  lineGeometry: THREE.BufferGeometry;
  nodeGeometry: THREE.BufferGeometry;
} {
  const microSegments: Array<{
    p0: Vec3;
    p1: Vec3;
    t0: number;
    t1: number;
    segT0: number;
    segT1: number;
    segDeg: number;
  }> = [];

  const nodes: ConstellationNode[] = [];
  const pushOrUpdateNode = (unit: Vec3, t: number) => {
    for (const n of nodes) {
      if (angularDistanceDeg(n.pos, unit) < 0.08) {
        n.appearT = Math.min(n.appearT, t);
        return;
      }
    }
    nodes.push({
      pos: unit,
      appearT: t,
      weight: estimateNodeWeight(unit, horStars),
    });
  };

  const segCount = constellation.segments.length;
  for (let s = 0; s < segCount; s++) {
    const seg = constellation.segments[s];
    const segDeg = Math.max(0.2, angularDistanceDeg(seg.a, seg.b));
    const pts = sampleGreatCircleArc(seg.a, seg.b, CONSTELLATION_RADIUS, 2.5);
    const segStart = s / segCount;
    const segSpan = 1 / segCount;
    const subCount = pts.length - 1;

    // Exclude synthetic clipped horizon y==0 crossings from star node dots
    if (seg.a.y > 0.002) pushOrUpdateNode(seg.a, segStart);
    if (seg.b.y > 0.002) pushOrUpdateNode(seg.b, segStart + segSpan);

    for (let k = 0; k < subCount; k++) {
      const f0 = k / subCount;
      const f1 = (k + 1) / subCount;
      microSegments.push({
        p0: pts[k],
        p1: pts[k + 1],
        t0: segStart + f0 * segSpan,
        t1: segStart + f1 * segSpan,
        segT0: f0,
        segT1: f1,
        segDeg,
      });
    }
  }

  const quadCount = microSegments.length;
  const positions = new Float32Array(quadCount * 4 * 3);
  const others = new Float32Array(quadCount * 4 * 3);
  const sides = new Float32Array(quadCount * 4);
  const endpoints = new Float32Array(quadCount * 4);
  const progresses = new Float32Array(quadCount * 4);
  const segTs = new Float32Array(quadCount * 4);
  const segDegs = new Float32Array(quadCount * 4);
  const indices: number[] = [];

  for (let i = 0; i < quadCount; i++) {
    const m = microSegments[i];
    const baseV = i * 4;
    const vData = [
      { pos: m.p0, other: m.p1, side: -1, end: 0, prog: m.t0, st: m.segT0 },
      { pos: m.p0, other: m.p1, side: 1, end: 0, prog: m.t0, st: m.segT0 },
      { pos: m.p1, other: m.p0, side: -1, end: 1, prog: m.t1, st: m.segT1 },
      { pos: m.p1, other: m.p0, side: 1, end: 1, prog: m.t1, st: m.segT1 },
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
      segTs[idx] = vData[j].st;
      segDegs[idx] = m.segDeg;
    }

    indices.push(baseV, baseV + 1, baseV + 2, baseV + 1, baseV + 3, baseV + 2);
  }

  const lineGeometry = new THREE.BufferGeometry();
  lineGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  lineGeometry.setAttribute("aOther", new THREE.BufferAttribute(others, 3));
  lineGeometry.setAttribute("aSide", new THREE.BufferAttribute(sides, 1));
  lineGeometry.setAttribute("aEndpoint", new THREE.BufferAttribute(endpoints, 1));
  lineGeometry.setAttribute("aProgress", new THREE.BufferAttribute(progresses, 1));
  lineGeometry.setAttribute("aSegT", new THREE.BufferAttribute(segTs, 1));
  lineGeometry.setAttribute("aSegDeg", new THREE.BufferAttribute(segDegs, 1));
  lineGeometry.setIndex(indices);
  lineGeometry.computeBoundingSphere();

  const nodePositions = new Float32Array(nodes.length * 3);
  const nodeAppear = new Float32Array(nodes.length);
  const nodeWeights = new Float32Array(nodes.length);
  for (let i = 0; i < nodes.length; i++) {
    nodePositions[i * 3] = nodes[i].pos.x * CONSTELLATION_RADIUS;
    nodePositions[i * 3 + 1] = nodes[i].pos.y * CONSTELLATION_RADIUS;
    nodePositions[i * 3 + 2] = nodes[i].pos.z * CONSTELLATION_RADIUS;
    nodeAppear[i] = nodes[i].appearT;
    nodeWeights[i] = nodes[i].weight;
  }

  const nodeGeometry = new THREE.BufferGeometry();
  nodeGeometry.setAttribute(
    "position",
    new THREE.BufferAttribute(nodePositions, 3)
  );
  nodeGeometry.setAttribute(
    "aAppearT",
    new THREE.BufferAttribute(nodeAppear, 1)
  );
  nodeGeometry.setAttribute("aWeight", new THREE.BufferAttribute(nodeWeights, 1));
  nodeGeometry.computeBoundingSphere();

  return { lineGeometry, nodeGeometry };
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
  const coreMatRef = useRef<THREE.ShaderMaterial>(null);
  const glowMatRef = useRef<THREE.ShaderMaterial>(null);
  const nodeMatRef = useRef<THREE.ShaderMaterial>(null);

  const animRef = useRef({
    mode: "idle" as "idle" | "drawing" | "fading",
    startMs: 0,
    startProgress: 0,
    startOpacity: 0,
    progress: 0,
    opacity: 0,
  });
  const touchDownRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const activeIdRef = useRef<string | null>(null);
  const renderedIdRef = useRef<string | null>(null);
  const rayTmp = useRef(new THREE.Vector3());

  const [renderedConstellation, setRenderedConstellation] =
    useState<PreparedConstellation | null>(null);

  const [catalogStars, setCatalogStars] = useState(INITIAL_CATALOG_STARS);

  useEffect(() => {
    let cancelled = false;
    loadDeepStars()
      .then((stars) => {
        if (cancelled) return;
        const filtered: Array<{ eqj: Vec3; mag: number }> = [];
        for (let i = 0; i < stars.length; i++) {
          const [ra, dec, mag] = stars[i];
          if (mag <= 5.8) {
            filtered.push({ eqj: eqjFromRaDec(ra, dec), mag });
          }
        }
        setCatalogStars(filtered);
      })
      .catch(() => {
        // Keep bright stars fallback
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const prepared = useMemo(
    () => prepareConstellationsForHorizon(CONSTELLATIONS, rotEqjHor),
    [rotEqjHor]
  );

  const horStars = useMemo(
    () =>
      catalogStars.map((s) => ({
        three: horizontalToThree(applyRotationMatrix(rotEqjHor, s.eqj)),
        mag: s.mag,
      })),
    [catalogStars, rotEqjHor]
  );

  const geometries = useMemo(
    () =>
      renderedConstellation
        ? buildConstellationGeometries(renderedConstellation, horStars)
        : null,
    [renderedConstellation, horStars]
  );

  useEffect(() => {
    return () => {
      geometries?.lineGeometry.dispose();
      geometries?.nodeGeometry.dispose();
    };
  }, [geometries]);

  const coreUniforms = useMemo(
    () => ({
      uCoreColor: { value: new THREE.Color("#EDE6D6") },
      uEdgeCoolColor: { value: new THREE.Color("#B8CEE8") },
      uLeadColor: { value: new THREE.Color("#FFFFFF") },
      uDrawProgress: { value: 0 },
      uOpacity: { value: 0 },
      uLineWidthPx: { value: 1.15 },
      uIsGlowPass: { value: 0 },
      uResolution: { value: new THREE.Vector2(1280, 800) },
    }),
    []
  );

  const glowUniforms = useMemo(
    () => ({
      uCoreColor: { value: new THREE.Color("#EDE6D6") },
      uEdgeCoolColor: { value: new THREE.Color("#A8C4E6") },
      uLeadColor: { value: new THREE.Color("#E8F0FF") },
      uDrawProgress: { value: 0 },
      uOpacity: { value: 0 },
      uLineWidthPx: { value: 4.2 },
      uIsGlowPass: { value: 1 },
      uResolution: { value: new THREE.Vector2(1280, 800) },
    }),
    []
  );

  const nodeUniforms = useMemo(
    () => ({
      uDotColor: { value: new THREE.Color("#EDE6D6") },
      uHaloColor: { value: new THREE.Color("#B8D4FA") },
      uDrawProgress: { value: 0 },
      uOpacity: { value: 0 },
      uPixelRatio: { value: 1 },
    }),
    []
  );

  useEffect(() => {
    if (coreMatRef.current) {
      coreMatRef.current.uniforms.uResolution.value.set(size.width, size.height);
    }
    if (glowMatRef.current) {
      glowMatRef.current.uniforms.uResolution.value.set(size.width, size.height);
    }
    if (nodeMatRef.current) {
      nodeMatRef.current.uniforms.uPixelRatio.value = Math.min(gl.getPixelRatio(), 2);
    }
  }, [gl, size.width, size.height]);

  const syncUniforms = useCallback(() => {
    const p = animRef.current.progress;
    const o = animRef.current.opacity;
    if (coreMatRef.current) {
      coreMatRef.current.uniforms.uDrawProgress.value = p;
      coreMatRef.current.uniforms.uOpacity.value = 0.56 * o;
    }
    if (glowMatRef.current) {
      glowMatRef.current.uniforms.uDrawProgress.value = p;
      glowMatRef.current.uniforms.uOpacity.value = 0.1 * o;
    }
    if (nodeMatRef.current) {
      nodeMatRef.current.uniforms.uDrawProgress.value = p;
      nodeMatRef.current.uniforms.uOpacity.value = o;
    }
  }, []);

  const animateSelection = useCallback(
    (next: PreparedConstellation | null) => {
      const nextId = next?.record.id ?? null;
      if (nextId === activeIdRef.current) return;

      activeIdRef.current = nextId;
      onActiveChange?.(next?.record ?? null);

      if (next) {
        if (renderedIdRef.current !== next.record.id) {
          animRef.current.progress = 0;
          animRef.current.opacity = 1;
          renderedIdRef.current = next.record.id;
          setRenderedConstellation(next);
        } else {
          animRef.current.opacity = 1;
        }

        if (reducedMotion) {
          animRef.current.mode = "idle";
          animRef.current.progress = 1;
          animRef.current.opacity = 1;
          syncUniforms();
          return;
        }

        animRef.current.mode = "drawing";
        animRef.current.startMs = performance.now();
        animRef.current.startProgress = animRef.current.progress;
        syncUniforms();
      } else if (renderedIdRef.current !== null) {
        if (reducedMotion || animRef.current.opacity <= 0.01) {
          animRef.current.mode = "idle";
          animRef.current.progress = 0;
          animRef.current.opacity = 0;
          syncUniforms();
          renderedIdRef.current = null;
          setRenderedConstellation(null);
          return;
        }

        animRef.current.mode = "fading";
        animRef.current.startMs = performance.now();
        animRef.current.startOpacity = animRef.current.opacity;
      }
    },
    [onActiveChange, reducedMotion, syncUniforms]
  );

  // Immediately clear/reset WebGL draw state if sky changes, disabled, or time-travel runs
  useEffect(() => {
    if (!interactive || isAnimating) {
      activeIdRef.current = null;
      animRef.current.mode = "idle";
      animRef.current.progress = 0;
      animRef.current.opacity = 0;
      syncUniforms();
    }
  }, [interactive, isAnimating, rotEqjHor, syncUniforms]);

  useFrame(() => {
    const a = animRef.current;
    if (a.mode === "drawing") {
      const durationMs = Math.max(
        180,
        DRAW_DURATION_SEC * 1000 * (1 - a.startProgress)
      );
      const u = Math.min(1, Math.max(0, (performance.now() - a.startMs) / durationMs));
      const eased = 1 - (1 - u) * (1 - u);
      a.progress = a.startProgress + (1 - a.startProgress) * eased;
      a.opacity = 1;
      syncUniforms();
      if (u >= 1) {
        a.mode = "idle";
      }
    } else if (a.mode === "fading") {
      const durationMs = Math.max(
        160,
        FADE_OUT_DURATION_SEC * 1000 * a.startOpacity
      );
      const u = Math.min(1, Math.max(0, (performance.now() - a.startMs) / durationMs));
      const eased = 1 - (1 - u) * (1 - u);
      a.opacity = a.startOpacity * (1 - eased);
      syncUniforms();
      if (u >= 1) {
        a.mode = "idle";
        a.progress = 0;
        a.opacity = 0;
        renderedIdRef.current = null;
        setRenderedConstellation(null);
      }
    } else if (renderedIdRef.current !== null) {
      syncUniforms();
    }
  });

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
      if (movedPx >= 8) return;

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

  if (!interactive || isAnimating || !renderedConstellation || !geometries) {
    return null;
  }

  return (
    <group>
      {/* Wide, very faint additive glow pass (8-12% opacity) */}
      <mesh
        geometry={geometries.lineGeometry}
        frustumCulled={false}
        renderOrder={-3}
      >
        <shaderMaterial
          ref={glowMatRef}
          vertexShader={LINE_VERTEX_SHADER}
          fragmentShader={LINE_FRAGMENT_SHADER}
          uniforms={glowUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Crisp thin ivory-white core pass (1-1.25 CSS px, 45-60% opacity) */}
      <mesh
        geometry={geometries.lineGeometry}
        frustumCulled={false}
        renderOrder={-2}
      >
        <shaderMaterial
          ref={coreMatRef}
          vertexShader={LINE_VERTEX_SHADER}
          fragmentShader={LINE_FRAGMENT_SHADER}
          uniforms={coreUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
          side={THREE.DoubleSide}
        />
      </mesh>

      {/* Tiny soft node dot + soft white-blue halo on highlighted stars */}
      <points
        geometry={geometries.nodeGeometry}
        frustumCulled={false}
        renderOrder={-1}
      >
        <shaderMaterial
          ref={nodeMatRef}
          vertexShader={NODE_VERTEX_SHADER}
          fragmentShader={NODE_FRAGMENT_SHADER}
          uniforms={nodeUniforms}
          transparent
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </points>
    </group>
  );
}
