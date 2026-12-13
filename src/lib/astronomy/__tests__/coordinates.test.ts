import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { decodeDeepStarsBinary } from "../deepStars";
import * as Astronomy from "astronomy-engine";
import * as THREE from "three";
import {
  applyRotationMatrix,
  eqjFromRaDec,
  eqjToNasaSvMapUv,
  eqjToThree,
  eqjToThreeMatrixElements,
  horizontalToAltAz,
  horizontalToThree,
  kastenYoungAirmass,
  normalizeRaDeg,
  threeToHorizontal,
  unwrapRaDegPolyline,
} from "../coordinates";
import { bvToRgb } from "../color";
import {
  splitPolylineAtRaSeam,
  toPositiveRaDeg,
} from "../../../../scripts/build-sky-data";
import starsData from "@/data/stars.json";
import starsDeepData from "@/data/stars-deep.json";
import constellationsData from "@/data/constellations.json";
import milkyWayData from "@/data/milky-way.json";
import type {
  ConstellationRecord,
  MilkyWayLayer,
  StarRecord,
} from "../types";

const stars = starsData as StarRecord[];
const starsDeep = starsDeepData as [number, number, number, number | null][];
const constellations = constellationsData as ConstellationRecord[];
const milkyWay = milkyWayData as MilkyWayLayer[];

describe("Axis mapping & coordinate transforms", () => {
  it("maps Horizontal (x=N, y=W, z=Zenith) to Three.js (North=-Z, East=+X, Zenith=+Y)", () => {
    expect(horizontalToThree({ x: 1, y: 0, z: 0 })).toEqual({
      x: -0,
      y: 0,
      z: -1,
    });
    expect(horizontalToThree({ x: 0, y: -1, z: 0 })).toEqual({
      x: 1,
      y: 0,
      z: -0,
    });
    expect(horizontalToThree({ x: -1, y: 0, z: 0 })).toEqual({
      x: -0,
      y: 0,
      z: 1,
    });
    expect(horizontalToThree({ x: 0, y: 1, z: 0 })).toEqual({
      x: -1,
      y: 0,
      z: -0,
    });
    expect(horizontalToThree({ x: 0, y: 0, z: 1 })).toEqual({
      x: -0,
      y: 1,
      z: -0,
    });
  });

  it("preserves right-handedness (det = +1) and round-trips horizontal <-> Three.js", () => {
    const e1 = horizontalToThree({ x: 1, y: 0, z: 0 });
    const e2 = horizontalToThree({ x: 0, y: 1, z: 0 });
    const e3 = horizontalToThree({ x: 0, y: 0, z: 1 });
    const det =
      e1.x * (e2.y * e3.z - e2.z * e3.y) -
      e1.y * (e2.x * e3.z - e2.z * e3.x) +
      e1.z * (e2.x * e3.y - e2.y * e3.x);
    expect(det).toBe(1);

    const sample = { x: 0.42, y: -0.71, z: 0.56 };
    const roundTrip = threeToHorizontal(horizontalToThree(sample));
    expect(roundTrip.x).toBeCloseTo(sample.x, 12);
    expect(roundTrip.y).toBeCloseTo(sample.y, 12);
    expect(roundTrip.z).toBeCloseTo(sample.z, 12);
  });

  it("computes clockwise azimuth from North and altitude from horizontal vector", () => {
    expect(horizontalToAltAz({ x: 1, y: 0, z: 0 })).toEqual({
      altitudeDeg: 0,
      azimuthDeg: 0,
    });
    expect(horizontalToAltAz({ x: 0, y: -1, z: 0 })).toEqual({
      altitudeDeg: 0,
      azimuthDeg: 90,
    });
    expect(horizontalToAltAz({ x: -1, y: 0, z: 0 })).toEqual({
      altitudeDeg: 0,
      azimuthDeg: 180,
    });
    expect(horizontalToAltAz({ x: 0, y: 1, z: 0 })).toEqual({
      altitudeDeg: 0,
      azimuthDeg: 270,
    });
    expect(horizontalToAltAz({ x: 0, y: 0, z: 1 }).altitudeDeg).toBeCloseTo(
      90,
      10
    );
  });

  it("matches Astronomy.RotateVector for Rotation_EQJ_HOR", () => {
    const date = new Date("2024-09-22T21:00:00Z");
    const astroTime = Astronomy.MakeTime(date);
    const observer = new Astronomy.Observer(35.6762, 139.6503, 0);
    const rot = Astronomy.Rotation_EQJ_HOR(astroTime, observer);
    const eqj = eqjFromRaDec(6.752481, -16.716116); // Sirius

    const rotatedCustom = applyRotationMatrix(rot.rot, eqj);
    const rotatedEngine = Astronomy.RotateVector(
      rot,
      new Astronomy.Vector(eqj.x, eqj.y, eqj.z, astroTime)
    );

    expect(rotatedCustom.x).toBeCloseTo(rotatedEngine.x, 12);
    expect(rotatedCustom.y).toBeCloseTo(rotatedEngine.y, 12);
    expect(rotatedCustom.z).toBeCloseTo(rotatedEngine.z, 12);
  });

  it("eqjToThreeMatrixElements matches eqjToThree via THREE.Matrix4", () => {
    const date = new Date("2026-12-05T15:30:00Z");
    const observer = new Astronomy.Observer(28.65195, 77.23149, 227);
    const rot = Astronomy.Rotation_EQJ_HOR(Astronomy.MakeTime(date), observer);
    const eqj = eqjFromRaDec(5.27815, 45.997991); // Capella

    const direct = eqjToThree(eqj, rot.rot);
    const mat = new THREE.Matrix4().set(...eqjToThreeMatrixElements(rot.rot));
    const vec = new THREE.Vector3(eqj.x, eqj.y, eqj.z).applyMatrix4(mat);

    expect(vec.x).toBeCloseTo(direct.x, 12);
    expect(vec.y).toBeCloseTo(direct.y, 12);
    expect(vec.z).toBeCloseTo(direct.z, 12);
  });

  it("maps B-V color index to blue-white for hot stars and amber for cool stars", () => {
    const hot = bvToRgb(-0.25);
    const cool = bvToRgb(1.65);
    expect(hot[2]).toBeGreaterThan(hot[0]); // blue > red
    expect(cool[0]).toBeGreaterThan(cool[2]); // red > blue
  });

  it("maps EQJ vectors to NASA SVS 2020 celestial plate carree UVs (0h center, RA increasing left)", () => {
    const ra0 = eqjToNasaSvMapUv(eqjFromRaDec(0, 0));
    expect(ra0.u).toBeCloseTo(0.5, 6);
    expect(ra0.v).toBeCloseTo(0.5, 6);

    const ra6 = eqjToNasaSvMapUv(eqjFromRaDec(6, 0));
    expect(ra6.u).toBeCloseTo(0.25, 6);

    const ra18 = eqjToNasaSvMapUv(eqjFromRaDec(18, 0));
    expect(ra18.u).toBeCloseTo(0.75, 6);

    const northPole = eqjToNasaSvMapUv(eqjFromRaDec(0, 90));
    expect(northPole.v).toBeCloseTo(1.0, 6);
  });

  it("computes Kasten-Young airmass accurately from zenith to horizon", () => {
    expect(kastenYoungAirmass(90)).toBeCloseTo(1.0, 2);
    expect(kastenYoungAirmass(30)).toBeCloseTo(1.995, 2);
    expect(kastenYoungAirmass(10)).toBeCloseTo(5.6, 1);
    expect(kastenYoungAirmass(0)).toBeCloseTo(37.9, 0);
  });
});

describe("Longitude conversion & 0/360 seam handling", () => {
  it("converts negative d3-celestial longitudes to [0, 360) by adding 360", () => {
    expect(normalizeRaDeg(0)).toBe(0);
    expect(normalizeRaDeg(45.5)).toBe(45.5);
    expect(normalizeRaDeg(-5.4658)).toBeCloseTo(354.5342, 6);
    expect(normalizeRaDeg(-180)).toBe(180);
    expect(toPositiveRaDeg(-0.1721)).toBeCloseTo(359.8279, 6);
  });

  it("splits polylines that cross the 0/360 RA boundary cleanly", () => {
    const crossing: [number, number][] = [
      [10, 30],
      [350, 40], // crosses 0 -> 360 (true delta = -20 deg)
    ];
    const split = splitPolylineAtRaSeam(crossing);
    expect(split).toHaveLength(2);
    expect(split[0][0]).toEqual([10, 30]);
    expect(split[0][1]).toEqual([0, 35]);
    expect(split[1][0]).toEqual([360, 35]);
    expect(split[1][1]).toEqual([350, 40]);

    const nonCrossing: [number, number][] = [
      [170, -50],
      [182, -52],
    ];
    expect(splitPolylineAtRaSeam(nonCrossing)).toEqual([nonCrossing]);
  });

  it("unwraps RA polylines continuously across 0/360", () => {
    const unwrapped = unwrapRaDegPolyline([
      [354.5, 43],
      [9.2, 33.7],
    ]);
    expect(unwrapped[0][0]).toBeCloseTo(354.5, 6);
    expect(unwrapped[1][0]).toBeCloseTo(369.2, 6);
  });
});

describe("Generated HYG & d3-celestial datasets", () => {
  it("excludes the Sun (Sol) and keeps mag <= 6.5 in stars.json and mag <= 8.0 in stars-deep.json", () => {
    expect(stars.length).toBeGreaterThan(8000);
    expect(stars.some((s) => s.proper === "Sol")).toBe(false);
    expect(stars.every((s) => s.mag <= 6.5)).toBe(true);
    expect(stars.every((s) => s.ra >= 0 && s.ra < 24)).toBe(true);
    expect(stars.every((s) => s.dec >= -90 && s.dec <= 90)).toBe(true);

    expect(starsDeep.length).toBeGreaterThan(40000);
    expect(starsDeep.every(([, , mag]) => mag <= 8.0 && mag > -2.0)).toBe(true);
    expect(starsDeep.every(([ra, dec]) => ra >= 0 && ra < 24 && dec >= -90 && dec <= 90)).toBe(true);

    // Packed public/data/stars-deep.bin must match stars-deep.json within 1e-5 precision
    const binPath = path.resolve(process.cwd(), "public/data/stars-deep.bin");
    const rawBin = fs.readFileSync(binPath);
    const ab = rawBin.buffer.slice(rawBin.byteOffset, rawBin.byteOffset + rawBin.byteLength);
    const decoded = decodeDeepStarsBinary(ab);
    expect(decoded.length).toBe(starsDeep.length);
    for (let i = 0; i < decoded.length; i++) {
      expect(decoded[i][0]).toBeCloseTo(starsDeep[i][0], 5);
      expect(decoded[i][1]).toBeCloseTo(starsDeep[i][1], 5);
      expect(decoded[i][2]).toBeCloseTo(starsDeep[i][2], 2);
      if (starsDeep[i][3] === null) {
        expect(decoded[i][3]).toBeNull();
      } else {
        expect(decoded[i][3]).toBeCloseTo(starsDeep[i][3]!, 2);
      }
    }
  });

  it("stores constellation and Milky Way longitudes in [0, 360]", () => {
    expect(constellations.length).toBe(89);
    for (const c of constellations) {
      expect(c.center[0]).toBeGreaterThanOrEqual(0);
      expect(c.center[0]).toBeLessThan(360);
      for (const poly of c.lines) {
        for (const [ra, dec] of poly) {
          expect(ra).toBeGreaterThanOrEqual(0);
          expect(ra).toBeLessThanOrEqual(360);
          expect(dec).toBeGreaterThanOrEqual(-90);
          expect(dec).toBeLessThanOrEqual(90);
        }
      }
    }

    expect(milkyWay.length).toBe(5);
    for (const layer of milkyWay) {
      for (const poly of layer.polygons) {
        for (const ring of poly) {
          for (const [ra] of ring) {
            expect(ra).toBeGreaterThanOrEqual(0);
            expect(ra).toBeLessThan(360);
          }
        }
      }
    }
  });
});
