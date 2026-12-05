import { describe, expect, it } from "vitest";
import { computeSkyState } from "../skyState";
import type { ObserverLocation } from "../types";

const NORTHERN_LOCATIONS: ObserverLocation[] = [
  { name: "London", latitude: 51.5074, longitude: -0.1278, timezone: "Europe/London" },
  { name: "New York", latitude: 40.7128, longitude: -74.006, timezone: "America/New_York" },
  { name: "Tokyo", latitude: 35.6762, longitude: 139.6503, timezone: "Asia/Tokyo" },
  { name: "Reykjavik", latitude: 64.1466, longitude: -21.9426, timezone: "Atlantic/Reykjavik" },
  { name: "Cairo", latitude: 30.0444, longitude: 31.2357, timezone: "Africa/Cairo" },
  { name: "Tromso", latitude: 69.6492, longitude: 18.9553, timezone: "Europe/Oslo" },
];

const DATES_FROM_2000 = ["2000-01-15", "2024-06-21", "2055-09-22", "2099-12-21"];

describe("Sky state & astronomy verification", () => {
  it("places Polaris altitude within 1 degree of observer latitude across northern locations (2000 onward)", () => {
    for (const place of NORTHERN_LOCATIONS) {
      for (const date of DATES_FROM_2000) {
        const sky = computeSkyState({ date, time: "22:00", place });
        const diff = Math.abs(sky.polaris.altitudeDeg - place.latitude);
        expect(diff).toBeLessThanOrEqual(1.0);
      }
    }
  });

  it("detects daytime when the Sun is above the horizon", () => {
    const london: ObserverLocation = {
      name: "London",
      latitude: 51.5074,
      longitude: -0.1278,
      timezone: "Europe/London",
    };

    const noon = computeSkyState({
      date: "2024-06-21",
      time: "13:00",
      place: london,
    });
    expect(noon.sun.altitudeDeg).toBeGreaterThan(50);
    expect(noon.isDaytime).toBe(true);

    const midnight = computeSkyState({
      date: "2024-12-21",
      time: "23:30",
      place: london,
    });
    expect(midnight.sun.altitudeDeg).toBeLessThan(-50);
    expect(midnight.isDaytime).toBe(false);
  });

  it("computes accurate Moon phase angles and all 7 planets", () => {
    const greenwich: ObserverLocation = {
      name: "Greenwich",
      latitude: 51.4769,
      longitude: 0,
      timezone: "Europe/London",
    };

    // Full Moon occurred on 2024-01-25 at 17:54 UTC
    const fullMoonSky = computeSkyState({
      date: "2024-01-25",
      time: "18:00",
      place: greenwich,
    });
    expect(Math.abs(fullMoonSky.moon.phaseDeg - 180)).toBeLessThan(2);
    expect(fullMoonSky.moon.illuminatedFraction).toBeGreaterThan(0.99);
    expect(fullMoonSky.moon.phaseName).toBe("Full Moon");
    expect(fullMoonSky.planets).toHaveLength(7);
  });

  // Pending user-supplied Stellarium reference values (without atmospheric refraction)
  it.todo("Stellarium reference case 1 (unrefracted) — awaiting user-supplied values");
  it.todo("Stellarium reference case 2 (unrefracted) — awaiting user-supplied values");
  it.todo("Stellarium reference case 3 (unrefracted) — awaiting user-supplied values");
});
