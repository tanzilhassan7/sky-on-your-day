import { describe, expect, it } from "vitest";
import { horizontalToThree } from "@/lib/astronomy";
import {
  projectAltAzToStereographic,
  projectHorizontalToStereographic,
  stereographicToCanvasPx,
} from "../projection";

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

    // North top (ny = -1)
    expect(north.nx).toBeCloseTo(0, 6);
    expect(north.ny).toBeCloseTo(-1, 6);

    // East LEFT (nx = -1)
    expect(east.nx).toBeCloseTo(-1, 6);
    expect(east.ny).toBeCloseTo(0, 6);

    // South bottom (ny = +1)
    expect(south.nx).toBeCloseTo(0, 6);
    expect(south.ny).toBeCloseTo(1, 6);

    // West right (nx = +1)
    expect(west.nx).toBeCloseTo(1, 6);
    expect(west.ny).toBeCloseTo(0, 6);

    // Confirm pixel coordinates on an A3 chart canvas match orientation
    const pxNorth = stereographicToCanvasPx(north, 1754, 2100, 1300);
    const pxEast = stereographicToCanvasPx(east, 1754, 2100, 1300);
    const pxSouth = stereographicToCanvasPx(south, 1754, 2100, 1300);
    const pxWest = stereographicToCanvasPx(west, 1754, 2100, 1300);

    expect(pxNorth.y).toBeLessThan(pxSouth.y);
    expect(pxEast.x).toBeLessThan(pxWest.x);
  });

  it("matches Three.js horizontal-to-stereographic mapping and rejects below-horizon points", () => {
    // Astronomy Horizontal frame: x=North, y=West, z=Zenith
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
    // South (+ny) and West (+nx)
    expect(swProj.nx).toBeGreaterThan(0);
    expect(swProj.ny).toBeGreaterThan(0);

    expect(projectAltAzToStereographic(120, -5)).toBeNull();
    expect(projectHorizontalToStereographic({ x: 0, y: -0.2, z: -0.98 })).toBeNull();
  });
});
