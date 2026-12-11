import {
  applyRotationMatrix,
  DEG2RAD,
  eqjFromRaDegDec,
  horizontalToThree,
  RAD2DEG,
} from "./coordinates";
import type { ConstellationRecord, Vec3 } from "./types";

export const DEFAULT_CONSTELLATION_THRESHOLD_DEG = 4.5;

export interface CelestialSegment {
  a: Vec3;
  b: Vec3;
}

export interface PreparedConstellation {
  record: ConstellationRecord;
  /** Great-circle segments in Three.js horizontal unit space clipped strictly above horizon */
  segments: CelestialSegment[];
}

export interface ConstellationHit {
  constellation: ConstellationRecord;
  angularDistanceDeg: number;
  segments: CelestialSegment[];
}

function dotVec3(u: Vec3, v: Vec3): number {
  return u.x * v.x + u.y * v.y + u.z * v.z;
}

function crossVec3(u: Vec3, v: Vec3): Vec3 {
  return {
    x: u.y * v.z - u.z * v.y,
    y: u.z * v.x - u.x * v.z,
    z: u.x * v.y - u.y * v.x,
  };
}

export function normalizeVec3(v: Vec3): Vec3 {
  const len = Math.hypot(v.x, v.y, v.z);
  if (len < 1e-12) return { x: 0, y: 1, z: 0 };
  return { x: v.x / len, y: v.y / len, z: v.z / len };
}

function clampDot(d: number): number {
  return Math.max(-1, Math.min(1, d));
}

/**
 * Computes the great-circle angular separation between two vectors in degrees [0, 180].
 */
export function angularDistanceDeg(u: Vec3, v: Vec3): number {
  const nu = normalizeVec3(u);
  const nv = normalizeVec3(v);
  return Math.acos(clampDot(dotVec3(nu, nv))) * RAD2DEG;
}

/**
 * Computes the shortest angular distance in degrees from a pointer ray to the
 * shortest great-circle arc connecting segA and segB on the unit sphere.
 * Handles segments crossing RA 0/360 seamlessly in 3D unit-vector space.
 */
export function greatCircleArcAngularDistanceDeg(
  ray: Vec3,
  segA: Vec3,
  segB: Vec3
): number {
  const p = normalizeVec3(ray);
  const a = normalizeVec3(segA);
  const b = normalizeVec3(segB);

  const abDot = clampDot(dotVec3(a, b));
  if (abDot > 0.99999999) {
    return angularDistanceDeg(p, a);
  }

  const n = crossVec3(a, b);
  const nLenSq = dotVec3(n, n);
  if (nLenSq < 1e-12) {
    // Antipodal endpoints: fall back to closer endpoint
    return Math.min(angularDistanceDeg(p, a), angularDistanceDeg(p, b));
  }

  const invNLen = 1 / Math.sqrt(nLenSq);
  const nHat: Vec3 = { x: n.x * invNLen, y: n.y * invNLen, z: n.z * invNLen };
  const pDotN = dotVec3(p, nHat);
  const projRaw: Vec3 = {
    x: p.x - pDotN * nHat.x,
    y: p.y - pDotN * nHat.y,
    z: p.z - pDotN * nHat.z,
  };
  const projLenSq = dotVec3(projRaw, projRaw);
  if (projLenSq < 1e-12) {
    // Ray sits at a pole of the great circle (~90 deg from the plane)
    return Math.min(angularDistanceDeg(p, a), angularDistanceDeg(p, b));
  }

  const invProjLen = 1 / Math.sqrt(projLenSq);
  const q: Vec3 = {
    x: projRaw.x * invProjLen,
    y: projRaw.y * invProjLen,
    z: projRaw.z * invProjLen,
  };

  // q lies on the minor great-circle arc AB iff angle(A,Q) + angle(Q,B) == angle(A,B)
  const lenAB = Math.acos(abDot);
  const lenAQ = Math.acos(clampDot(dotVec3(a, q)));
  const lenQB = Math.acos(clampDot(dotVec3(q, b)));

  if (lenAQ + lenQB <= lenAB + 1e-6) {
    return Math.acos(clampDot(dotVec3(p, q))) * RAD2DEG;
  }

  return Math.min(angularDistanceDeg(p, a), angularDistanceDeg(p, b));
}

/**
 * Clips a Three.js horizontal-space unit-sphere segment strictly to above-horizon
 * points (y > 0). Returns null if the minor arc lies completely at or below y = 0.
 */
export function clipSegmentAboveHorizon(
  aThree: Vec3,
  bThree: Vec3
): [Vec3, Vec3] | null {
  const a = normalizeVec3(aThree);
  const b = normalizeVec3(bThree);

  if (a.y <= 0 && b.y <= 0) {
    return null;
  }
  if (a.y > 0 && b.y > 0) {
    return [a, b];
  }

  // Exact great-circle crossing at horizon y = 0: non-negative linear combination preserves minor arc
  const wa = Math.abs(b.y);
  const wb = Math.abs(a.y);
  const horizonPt = normalizeVec3({
    x: a.x * wa + b.x * wb,
    y: 0,
    z: a.z * wa + b.z * wb,
  });

  return a.y > 0 ? [a, horizonPt] : [horizonPt, b];
}

/**
 * Converts a constellation's RA/Dec polylines (including lines crossing RA 0/360)
 * into unit EQJ segments.
 */
export function extractEquatorialSegments(
  lines: [number, number][][]
): CelestialSegment[] {
  const segments: CelestialSegment[] = [];
  for (const poly of lines) {
    for (let i = 0; i < poly.length - 1; i++) {
      const a = eqjFromRaDegDec(poly[i][0], poly[i][1]);
      const b = eqjFromRaDegDec(poly[i + 1][0], poly[i + 1][1]);
      const diffSq =
        (a.x - b.x) * (a.x - b.x) +
        (a.y - b.y) * (a.y - b.y) +
        (a.z - b.z) * (a.z - b.z);
      if (diffSq > 1e-10) {
        segments.push({ a, b });
      }
    }
  }
  return segments;
}

/**
 * Transforms all constellations into Three.js horizontal space and clips segments
 * above the horizon for fast pointer picking and brass overlay rendering.
 */
export function prepareConstellationsForHorizon(
  constellations: ConstellationRecord[],
  rotEqjHor: number[][]
): PreparedConstellation[] {
  const prepared: PreparedConstellation[] = [];

  for (const record of constellations) {
    const eqjSegments = extractEquatorialSegments(record.lines);
    const horSegments: CelestialSegment[] = [];

    for (const seg of eqjSegments) {
      const aThree = horizontalToThree(applyRotationMatrix(rotEqjHor, seg.a));
      const bThree = horizontalToThree(applyRotationMatrix(rotEqjHor, seg.b));
      const clipped = clipSegmentAboveHorizon(aThree, bThree);
      if (clipped) {
        horSegments.push({ a: clipped[0], b: clipped[1] });
      }
    }

    if (horSegments.length > 0) {
      prepared.push({ record, segments: horSegments });
    }
  }

  return prepared;
}

/**
 * Finds the nearest above-horizon constellation by shortest angular distance from
 * the pointer ray to any great-circle arc segment. Ignores rays below the horizon.
 */
export function findNearestConstellation(
  pointerRayThree: Vec3,
  prepared: PreparedConstellation[],
  maxThresholdDeg = DEFAULT_CONSTELLATION_THRESHOLD_DEG
): ConstellationHit | null {
  const ray = normalizeVec3(pointerRayThree);
  if (ray.y <= 0) {
    return null;
  }

  let best: PreparedConstellation | null = null;
  let bestDistDeg = Infinity;

  for (const item of prepared) {
    for (const seg of item.segments) {
      const distDeg = greatCircleArcAngularDistanceDeg(ray, seg.a, seg.b);
      if (distDeg < bestDistDeg) {
        bestDistDeg = distDeg;
        best = item;
      }
    }
  }

  if (!best || bestDistDeg > maxThresholdDeg) {
    return null;
  }

  return {
    constellation: best.record,
    angularDistanceDeg: bestDistDeg,
    segments: best.segments,
  };
}

/**
 * Subdivides a great-circle arc between two unit vectors into smooth points on a sphere of given radius.
 */
export function sampleGreatCircleArc(
  aUnit: Vec3,
  bUnit: Vec3,
  radius: number,
  maxStepDeg = 2.5
): Vec3[] {
  const a = normalizeVec3(aUnit);
  const b = normalizeVec3(bUnit);
  const dot = clampDot(dotVec3(a, b));
  const angleRad = Math.acos(dot);
  const angleDeg = angleRad * RAD2DEG;
  const steps = Math.max(1, Math.ceil(angleDeg / maxStepDeg));
  const sinAngle = Math.sin(angleRad);

  const pts: Vec3[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    let p: Vec3;
    if (sinAngle < 1e-6) {
      p = normalizeVec3({
        x: a.x + (b.x - a.x) * t,
        y: a.y + (b.y - a.y) * t,
        z: a.z + (b.z - a.z) * t,
      });
    } else {
      const wA = Math.sin((1 - t) * angleRad) / sinAngle;
      const wB = Math.sin(t * angleRad) / sinAngle;
      p = {
        x: a.x * wA + b.x * wB,
        y: a.y * wA + b.y * wB,
        z: a.z * wA + b.z * wB,
      };
    }
    pts.push({ x: p.x * radius, y: p.y * radius, z: p.z * radius });
  }
  return pts;
}

/**
 * Computes a sensible pointer-picking threshold in degrees given current vertical FOV.
 */
export function getConstellationPickThresholdDeg(fovDeg: number): number {
  return Math.min(5.0, Math.max(2.2, fovDeg * 0.06));
}

export function radToDeg(rad: number): number {
  return rad * RAD2DEG;
}

export function degToRad(deg: number): number {
  return deg * DEG2RAD;
}

/**
 * Computes normalized [0, 0.5] end-fade boundaries for a constellation segment of
 * angular length `segDeg`. Caps fade at each end to at most 20% of segment length
 * so at least 60% of the middle remains at full visibility on short segments.
 */
export function computeSegmentEndFadeBounds(segDeg: number): {
  gapStartFrac: number;
  gapFullFrac: number;
} {
  const safeDeg = Math.max(0.05, segDeg);
  const gapStartFrac = Math.min(0.05, 0.1 / safeDeg);
  const gapFullFrac = Math.max(
    gapStartFrac + 0.03,
    Math.min(0.2, 0.45 / safeDeg)
  );
  return { gapStartFrac, gapFullFrac };
}

/**
 * Evaluates the end-fade multiplier [0, 1] at normalized position `segT` in [0, 1]
 * along a segment of angular length `segDeg` degrees. Matches the WebGL line shader.
 */
export function evaluateSegmentEndFade(segT: number, segDeg: number): number {
  const { gapStartFrac, gapFullFrac } = computeSegmentEndFadeBounds(segDeg);
  const u = Math.min(segT, 1 - segT);
  const t = Math.max(0, Math.min(1, (u - gapStartFrac) / (gapFullFrac - gapStartFrac)));
  return t * t * (3 - 2 * t);
}

/**
 * Computes trimmed 2D polyline points for a constellation segment, capping the trim
 * at each end to at most 20% of total polyline length so short segments never vanish.
 */
export function computeTrimmedPolylinePoints(
  pts: ReadonlyArray<{ x: number; y: number }>,
  trimPx: number
): Array<{ x: number; y: number }> {
  if (pts.length < 2) return [];

  let totalLen = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    totalLen += Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
  }
  if (totalLen <= 1e-4) return [];

  const maxTrimEachEnd = totalLen * 0.2;
  const effectiveTrim = Math.min(trimPx, maxTrimEachEnd);

  const first = pts[0];
  const second = pts[1];
  const last = pts[pts.length - 1];
  const prev = pts[pts.length - 2];

  const startDx = second.x - first.x;
  const startDy = second.y - first.y;
  const startLen = Math.hypot(startDx, startDy);

  const endDx = last.x - prev.x;
  const endDy = last.y - prev.y;
  const endLen = Math.hypot(endDx, endDy);

  const sTrim = Math.min(effectiveTrim, startLen * 0.45);
  const eTrim = Math.min(effectiveTrim, endLen * 0.45);

  const out: Array<{ x: number; y: number }> = [
    {
      x: first.x + (startLen > 0 ? (startDx / startLen) * sTrim : 0),
      y: first.y + (startLen > 0 ? (startDy / startLen) * sTrim : 0),
    },
  ];
  for (let i = 1; i < pts.length - 1; i++) {
    out.push({ x: pts[i].x, y: pts[i].y });
  }
  out.push({
    x: last.x - (endLen > 0 ? (endDx / endLen) * eTrim : 0),
    y: last.y - (endLen > 0 ? (endDy / endLen) * eTrim : 0),
  });
  return out;
}
