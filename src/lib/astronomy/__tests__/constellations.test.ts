import { describe, expect, it } from "vitest";
import constellationsData from "@/data/constellations.json";
import { eqjFromRaDegDec } from "../coordinates";
import {
  angularDistanceDeg,
  clipSegmentAboveHorizon,
  computeSegmentEndFadeBounds,
  computeTrimmedPolylinePoints,
  evaluateSegmentEndFade,
  extractEquatorialSegments,
  findNearestConstellation,
  greatCircleArcAngularDistanceDeg,
  prepareConstellationsForHorizon,
} from "../constellations";
import { computeSkyState } from "../skyState";
import type { ConstellationRecord, ObserverLocation } from "../types";

const CONSTELLATIONS = constellationsData as ConstellationRecord[];

describe("Constellation great-circle picking & data", () => {
  it("measures angular distance to the interior great-circle arc, not only endpoints", () => {
    const a = eqjFromRaDegDec(40, 0);
    const b = eqjFromRaDegDec(80, 0); // 40 deg arc along celestial equator
    const midpoint = eqjFromRaDegDec(60, 0);
    const slightlyOffMidpoint = eqjFromRaDegDec(60, 2.0);
    const pastEndpoint = eqjFromRaDegDec(88, 0);

    expect(angularDistanceDeg(midpoint, a)).toBeCloseTo(20, 5);
    expect(angularDistanceDeg(midpoint, b)).toBeCloseTo(20, 5);
    expect(greatCircleArcAngularDistanceDeg(midpoint, a, b)).toBeCloseTo(0, 6);
    expect(
      greatCircleArcAngularDistanceDeg(slightlyOffMidpoint, a, b)
    ).toBeCloseTo(2.0, 5);
    // Beyond endpoint B (88 deg vs 80 deg) must clamp to B (8 deg), not project onto full circle (0 deg)
    expect(greatCircleArcAngularDistanceDeg(pastEndpoint, a, b)).toBeCloseTo(
      8.0,
      5
    );
  });

  it("handles segments that cross the RA 0/360 boundary continuously", () => {
    // Unsplit polyline directly bridging RA 355 -> RA 5 across 0/360
    const segs = extractEquatorialSegments([
      [
        [355, 20],
        [5, 25],
      ],
    ]);
    expect(segs).toHaveLength(1);

    // Mid-crossing ray at RA 0 deg (360 deg), Dec ~22.57 deg lies right on the 10-deg arc, ~5 deg from either endpoint
    const seamRay = eqjFromRaDegDec(0, 22.57);
    const distAcrossSeam = greatCircleArcAngularDistanceDeg(
      seamRay,
      segs[0].a,
      segs[0].b
    );
    expect(distAcrossSeam).toBeLessThan(0.15);

    // Also verify real split segments in Andromeda (RA 0/360 seam)
    const andromeda = CONSTELLATIONS.find((c) => c.id === "And")!;
    const andSegs = extractEquatorialSegments(andromeda.lines);
    const andSeam = eqjFromRaDegDec(0, 39.714251);
    const minDist = Math.min(
      ...andSegs.map((s) =>
        greatCircleArcAngularDistanceDeg(andSeam, s.a, s.b)
      )
    );
    expect(minDist).toBeLessThan(0.01);
  });

  it("ignores segments and pointer rays below the horizon and clips crossing arcs cleanly", () => {
    // Segment completely below horizon -> null
    expect(
      clipSegmentAboveHorizon({ x: 0, y: -0.2, z: -1 }, { x: 0.2, y: -0.5, z: -1 })
    ).toBeNull();

    // Segment crossing horizon -> clipped endpoint has y == 0
    const clipped = clipSegmentAboveHorizon(
      { x: 0, y: 0.4, z: -1 },
      { x: 0, y: -0.4, z: -1 }
    );
    expect(clipped).not.toBeNull();
    expect(clipped![0].y).toBeGreaterThan(0);
    expect(clipped![1].y).toBeCloseTo(0, 6);

    const mockPrepared = [
      {
        record: CONSTELLATIONS[0],
        segments: [{ a: { x: 0, y: 0.5, z: -0.866 }, b: { x: 0.2, y: 0.5, z: -0.84 } }],
      },
    ];
    // Below-horizon pointer ray never picks
    expect(
      findNearestConstellation({ x: 0, y: -0.1, z: -0.99 }, mockPrepared, 10)
    ).toBeNull();
    // Above-horizon pointer ray near segment picks cleanly
    const hit = findNearestConstellation(
      { x: 0.1, y: 0.51, z: -0.855 },
      mockPrepared,
      4.5
    );
    expect(hit).not.toBeNull();
    expect(hit!.constellation.id).toBe(CONSTELLATIONS[0].id);
  });

  it("records verified brightest stars from HYG for all constellations and picks Orion/Crux on sky", () => {
    expect(CONSTELLATIONS.every((c) => c.brightestStar !== null)).toBe(true);
    const orion = CONSTELLATIONS.find((c) => c.id === "Ori")!;
    const uma = CONSTELLATIONS.find((c) => c.id === "UMa")!;
    const crux = CONSTELLATIONS.find((c) => c.id === "Cru")!;
    expect(orion.brightestStar?.name).toBe("Rigel");
    expect(uma.brightestStar?.name).toBe("Alioth");
    expect(crux.brightestStar?.name).toBe("Acrux");

    // Pick Crux in Sydney 2026-06-15 21:00 by pointing near one of its segments
    const sydney: ObserverLocation = {
      name: "Sydney",
      latitude: -33.86785,
      longitude: 151.20732,
      timezone: "Australia/Sydney",
    };
    const sky = computeSkyState({ date: "2026-06-15", time: "21:00", place: sydney });
    const prepared = prepareConstellationsForHorizon(CONSTELLATIONS, sky.rotEqjHor);
    const cruxPrepared = prepared.find((p) => p.record.id === "Cru")!;
    expect(cruxPrepared).toBeDefined();
    const hit = findNearestConstellation(
      cruxPrepared.segments[0].a,
      prepared,
      4.5
    );
    expect(hit?.constellation.id).toBe("Cru");
  });

  it("renders every segment of Orion, Crux, and Ursa Major with non-zero visible length and end fade <= 20%", () => {
    for (const id of ["Ori", "Cru", "UMa"]) {
      const record = CONSTELLATIONS.find((c) => c.id === id)!;
      const segs = extractEquatorialSegments(record.lines);
      expect(segs.length).toBeGreaterThan(0);

      for (const seg of segs) {
        const segDeg = angularDistanceDeg(seg.a, seg.b);
        expect(segDeg).toBeGreaterThan(0);

        const { gapStartFrac, gapFullFrac } = computeSegmentEndFadeBounds(segDeg);
        expect(gapFullFrac).toBeLessThanOrEqual(0.2);
        expect(gapStartFrac).toBeLessThan(gapFullFrac);
        expect(evaluateSegmentEndFade(0.5, segDeg)).toBe(1);

        // Numerical integral of fade across segment must confirm significant visible span
        const samples = 40;
        let visibleSum = 0;
        for (let i = 0; i <= samples; i++) {
          const w = i === 0 || i === samples ? 0.5 : 1;
          visibleSum += w * evaluateSegmentEndFade(i / samples, segDeg);
        }
        const visibleDeg = (visibleSum / samples) * segDeg;
        expect(visibleDeg).toBeGreaterThan(0.5 * segDeg);

        // Even at small pixel scales with a large requested trimPx, 2D trimmed length remains > 0
        const rawPxLen = segDeg * 12;
        const trimmed = computeTrimmedPolylinePoints(
          [
            { x: 0, y: 0 },
            { x: rawPxLen, y: 0 },
          ],
          50
        );
        expect(trimmed).toHaveLength(2);
        const drawnLen = Math.hypot(
          trimmed[1].x - trimmed[0].x,
          trimmed[1].y - trimmed[0].y
        );
        expect(drawnLen).toBeGreaterThanOrEqual(rawPxLen * 0.6 - 1e-6);
        expect(drawnLen).toBeGreaterThan(0);
      }
    }
  });
});
