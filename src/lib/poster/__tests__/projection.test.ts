import { describe, expect, it } from "vitest";
import starsData from "@/data/stars.json";
import {
  applyRotationMatrix,
  computeSkyState,
  eqjFromRaDec,
  horizontalToThree,
  type ObserverLocation,
  type StarRecord,
} from "@/lib/astronomy";
import {
  projectAltAzToStereographic,
  projectHorizontalToStereographic,
  stereographicToCanvasPx,
} from "../projection";
import { buildPosterFilename, encodePosterWithFallback } from "../renderPoster";

const STARS = starsData as StarRecord[];

describe("Poster looking-up stereographic projection", () => {
  it("maps zenith to center and horizon to unit rim", () => {
    const zenith = projectAltAzToStereographic(0, 90);
    expect(zenith).not.toBeNull();
    expect(zenith!.r).toBeCloseTo(0, 6);
    expect(zenith!.nx).toBeCloseTo(0, 6);
    expect(zenith!.ny).toBeCloseTo(0, 6);

    const zenithVec = projectHorizontalToStereographic({ x: 0, y: 1, z: 0 });
    expect(zenithVec).not.toBeNull();
    expect(zenithVec!.r).toBeCloseTo(0, 6);

    const mid = projectAltAzToStereographic(0, 45);
    expect(mid!.r).toBeCloseTo(Math.tan((45 * Math.PI) / 360), 6);
  });

  it("places North top, East LEFT, South bottom, and West right (looking-up)", () => {
    const north = projectAltAzToStereographic(0, 0)!;
    const east = projectAltAzToStereographic(90, 0)!;
    const south = projectAltAzToStereographic(180, 0)!;
    const west = projectAltAzToStereographic(270, 0)!;

    expect(north.nx).toBeCloseTo(0, 6);
    expect(north.ny).toBeCloseTo(-1, 6);

    expect(east.nx).toBeCloseTo(-1, 6);
    expect(east.ny).toBeCloseTo(0, 6);

    expect(south.nx).toBeCloseTo(0, 6);
    expect(south.ny).toBeCloseTo(1, 6);

    expect(west.nx).toBeCloseTo(1, 6);
    expect(west.ny).toBeCloseTo(0, 6);

    const pxNorth = stereographicToCanvasPx(north, 1754, 2100, 1300);
    const pxEast = stereographicToCanvasPx(east, 1754, 2100, 1300);
    const pxSouth = stereographicToCanvasPx(south, 1754, 2100, 1300);
    const pxWest = stereographicToCanvasPx(west, 1754, 2100, 1300);

    expect(pxNorth.y).toBeLessThan(pxSouth.y);
    expect(pxEast.x).toBeLessThan(pxWest.x);
  });

  it("matches Three.js horizontal-to-stereographic mapping and rejects below-horizon points", () => {
    const eastHor = horizontalToThree({ x: 0, y: -1, z: 0 });
    const eastProj = projectHorizontalToStereographic(eastHor)!;
    expect(eastProj.nx).toBeCloseTo(-1, 6);
    expect(eastProj.ny).toBeCloseTo(0, 6);

    const southWestHighHor = horizontalToThree({
      x: -Math.SQRT1_2 * 0.5,
      y: Math.SQRT1_2 * 0.5,
      z: Math.SQRT1_2,
    });
    const swProj = projectHorizontalToStereographic(southWestHighHor)!;
    expect(swProj.nx).toBeGreaterThan(0);
    expect(swProj.ny).toBeGreaterThan(0);

    expect(projectAltAzToStereographic(120, -5)).toBeNull();
    expect(projectHorizontalToStereographic({ x: 0, y: -0.2, z: -0.98 })).toBeNull();
  });

  it("matches expected chart positions for Delhi 2026-12-05 21:00 (Polaris, Capella, Betelgeuse, Saturn)", () => {
    const delhi: ObserverLocation = {
      name: "Delhi, India",
      latitude: 28.65195,
      longitude: 77.23149,
      timezone: "Asia/Kolkata",
    };
    const sky = computeSkyState({ date: "2026-12-05", time: "21:00", place: delhi });

    const projectStarByHip = (hip: number) => {
      const s = STARS.find((item) => item.hip === hip)!;
      const horThree = horizontalToThree(
        applyRotationMatrix(sky.rotEqjHor, eqjFromRaDec(s.ra, s.dec))
      );
      return projectHorizontalToStereographic(horThree)!;
    };

    const polaris = projectStarByHip(11767);
    const capella = projectStarByHip(24608);
    const betelgeuse = projectStarByHip(27989);
    const saturn = projectHorizontalToStereographic(
      sky.planets.find((p) => p.name === "Saturn")!.three
    )!;

    console.log(
      `\n[Delhi 2026-12-05 21:00 Chart Coords (horizon r=1, center 0,0, x right, y down)]` +
        `\n  Polaris    = (${polaris.nx.toFixed(3)}, ${polaris.ny.toFixed(3)})` +
        `\n  Capella    = (${capella.nx.toFixed(3)}, ${capella.ny.toFixed(3)})` +
        `\n  Betelgeuse = (${betelgeuse.nx.toFixed(3)}, ${betelgeuse.ny.toFixed(3)})` +
        `\n  Saturn     = (${saturn.nx.toFixed(3)}, ${saturn.ny.toFixed(3)})`
    );

    expect(polaris.nx).toBeCloseTo(0.0, 1);
    expect(polaris.ny).toBeCloseTo(-0.59, 1);

    expect(capella.nx).toBeCloseTo(-0.34, 1);
    expect(capella.ny).toBeCloseTo(-0.26, 1);

    expect(betelgeuse.nx).toBeCloseTo(-0.63, 1);
    expect(betelgeuse.ny).toBeCloseTo(0.06, 1);

    expect(saturn.nx).toBeCloseTo(0.15, 1);
    expect(saturn.ny).toBeCloseTo(0.24, 1);
  });

  it("formats poster PNG filenames using letters, digits, spaces, and hyphens only", () => {
    const fn = buildPosterFilename("São Paulo, Brazil / SP", "2026-12-05", "ink");
    expect(fn.endsWith(".png")).toBe(true);
    const stem = fn.slice(0, -4);
    expect(/^[a-zA-Z0-9 -]+$/.test(stem)).toBe(true);
  });

  it("falls back from 3508x4961 to 2480x3508 when the larger canvas fails or is clamped", async () => {
    const attempted: Array<[number, number]> = [];
    const fallbackOut = await encodePosterWithFallback(async (w, h) => {
      attempted.push([w, h]);
      if (w === 3508 && h === 4961) return null;
      return { mockBlobSize: 1234 };
    });

    expect(attempted).toEqual([
      [3508, 4961],
      [2480, 3508],
    ]);
    expect(fallbackOut).not.toBeNull();
    expect(fallbackOut!.usedFallback).toBe(true);
    expect(fallbackOut!.width).toBe(2480);
    expect(fallbackOut!.height).toBe(3508);
  });
});
