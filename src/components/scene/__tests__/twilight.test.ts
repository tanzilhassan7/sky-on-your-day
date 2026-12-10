import { describe, expect, it } from "vitest";
import {
  areConstellationsInteractive,
  computeSkyTwilightParams,
  getTwilightStateInfo,
} from "../twilight";

describe("Twilight sky model", () => {
  it("classifies the five solar altitude bands accurately", () => {
    expect(getTwilightStateInfo(12).regime).toBe("daylight");
    expect(getTwilightStateInfo(0.1).regime).toBe("daylight");
    expect(getTwilightStateInfo(-0.1).regime).toBe("civil");
    expect(getTwilightStateInfo(-6).regime).toBe("civil");
    expect(getTwilightStateInfo(-9).regime).toBe("nautical");
    expect(getTwilightStateInfo(-15).regime).toBe("astronomical");
    expect(getTwilightStateInfo(-18.1).regime).toBe("dark");
  });

  it("hides stars and Milky Way in daylight unless forceShowStars is enabled", () => {
    const day = computeSkyTwilightParams(25, false);
    expect(day.showStars).toBe(false);
    expect(day.showPlanets).toBe(false);
    expect(day.starOpacity).toBe(0);
    expect(day.milkyWayOpacity).toBe(0);

    const forced = computeSkyTwilightParams(25, true);
    expect(forced.showStars).toBe(true);
    expect(forced.showPlanets).toBe(true);
    expect(forced.starOpacity).toBe(1);
    expect(forced.milkyWayOpacity).toBe(1);
  });

  it("progressive star mag limit deepens through twilight and Milky Way fades in only past ~ -15 deg", () => {
    const civil = computeSkyTwilightParams(-0.1);
    const nautical = computeSkyTwilightParams(-9);
    const astroEarly = computeSkyTwilightParams(-13);
    const astroLate = computeSkyTwilightParams(-16.5);
    const fullDark = computeSkyTwilightParams(-25);

    expect(civil.showStars).toBe(true);
    expect(civil.showPlanets).toBe(true);
    expect(civil.starMagLimit).toBeLessThan(1.5);
    expect(civil.milkyWayOpacity).toBe(0);

    expect(nautical.starMagLimit).toBeGreaterThan(civil.starMagLimit);
    expect(nautical.starMagLimit).toBeLessThan(astroEarly.starMagLimit);
    expect(nautical.milkyWayOpacity).toBe(0);

    expect(astroEarly.milkyWayOpacity).toBe(0);
    expect(astroLate.milkyWayOpacity).toBeGreaterThan(0.3);
    expect(astroLate.milkyWayOpacity).toBeLessThan(0.7);

    expect(fullDark.milkyWayOpacity).toBe(1);
    expect(fullDark.starOpacity).toBe(1);
    expect(fullDark.starMagLimit).toBeGreaterThanOrEqual(8.0);
  });

  it("hides constellation interactivity in daytime and bright twilight unless forceShowStars is on", () => {
    expect(areConstellationsInteractive(30, false)).toBe(false);
    expect(areConstellationsInteractive(-0.1, false)).toBe(false);
    expect(areConstellationsInteractive(-6, false)).toBe(false);
    expect(areConstellationsInteractive(-6.1, false)).toBe(true);
    expect(areConstellationsInteractive(-25, false)).toBe(true);
    expect(areConstellationsInteractive(30, true)).toBe(true);
    expect(areConstellationsInteractive(-0.1, true)).toBe(true);
  });
});
