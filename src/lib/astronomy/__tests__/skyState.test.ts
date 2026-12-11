import { describe, expect, it } from "vitest";
import * as Astronomy from "astronomy-engine";
import starsData from "@/data/stars.json";
import {
  applyRotationMatrix,
  eqjFromRaDec,
  horizontalToAltAz,
} from "../coordinates";
import { describeMoonPhase } from "../bodies";
import { computeSkyState } from "../skyState";
import type { ObserverLocation, StarRecord } from "../types";

const STARS = starsData as StarRecord[];

const NORTHERN_LOCATIONS: ObserverLocation[] = [
  { name: "London", latitude: 51.5074, longitude: -0.1278, timezone: "Europe/London" },
  { name: "New York", latitude: 40.7128, longitude: -74.006, timezone: "America/New_York" },
  { name: "Tokyo", latitude: 35.6762, longitude: 139.6503, timezone: "Asia/Tokyo" },
  { name: "Reykjavik", latitude: 64.1466, longitude: -21.9426, timezone: "Atlantic/Reykjavik" },
  { name: "Cairo", latitude: 30.0444, longitude: 31.2357, timezone: "Africa/Cairo" },
  { name: "Tromso", latitude: 69.6492, longitude: 18.9553, timezone: "Europe/Oslo" },
];

const DATES_FROM_2000 = ["2000-01-15", "2024-06-21", "2055-09-22", "2099-12-21"];

function parseDmsToDeg(dms: string): number {
  const match = /^([+-]?)(\d+)°(\d+)'([\d.]+)"$/.exec(dms.trim());
  if (!match) {
    throw new Error(`Invalid DMS string: ${dms}`);
  }
  const sign = match[1] === "-" ? -1 : 1;
  const deg = Number(match[2]);
  const min = Number(match[3]);
  const sec = Number(match[4]);
  return sign * (deg + min / 60 + sec / 3600);
}

function shortestSignedDegDiff(computed: number, reference: number): number {
  return ((computed - reference + 540) % 360) - 180;
}

function findStarByHip(hip: number): StarRecord {
  const star = STARS.find((s) => s.hip === hip);
  if (!star) {
    throw new Error(`Star HIP ${hip} not found in stars.json`);
  }
  return star;
}

interface StellariumStarCheck {
  label: string;
  hip: number;
  stellariumAzDms: string;
  stellariumAltDms: string;
}

function runStellariumCase(
  caseName: string,
  utcIso: string,
  latitude: number,
  longitude: number,
  checks: StellariumStarCheck[]
) {
  const astroTime = Astronomy.MakeTime(new Date(utcIso));
  const observer = new Astronomy.Observer(latitude, longitude, 0);
  const rot = Astronomy.Rotation_EQJ_HOR(astroTime, observer);

  const rows: string[] = [];
  for (const check of checks) {
    const star = findStarByHip(check.hip);
    const eqj = eqjFromRaDec(star.ra, star.dec);
    const hor = applyRotationMatrix(rot.rot, eqj);
    const { azimuthDeg, altitudeDeg } = horizontalToAltAz(hor);

    const refAz = parseDmsToDeg(check.stellariumAzDms);
    const refAlt = parseDmsToDeg(check.stellariumAltDms);
    const diffAz = shortestSignedDegDiff(azimuthDeg, refAz);
    const diffAlt = altitudeDeg - refAlt;

    rows.push(
      `  ${check.label.padEnd(15)} | comp=(${azimuthDeg.toFixed(4)}°, ${altitudeDeg.toFixed(4)}°) | stell=(${refAz.toFixed(4)}°, ${refAlt.toFixed(4)}°) | diff=(${diffAz >= 0 ? "+" : ""}${diffAz.toFixed(4)}°, ${diffAlt >= 0 ? "+" : ""}${diffAlt.toFixed(4)}°)`
    );

    expect(Math.abs(diffAz)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(diffAlt)).toBeLessThanOrEqual(0.5);
  }

  console.log(`\n[${caseName} | ${utcIso} | (${latitude}, ${longitude})]\n${rows.join("\n")}`);
}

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

  it("Stellarium reference case 1 (unrefracted): Delhi, 2026-12-05 10:00:00 UTC", () => {
    runStellariumCase("Case 1: Delhi", "2026-12-05T10:00:00Z", 28.65195, 77.23149, [
      {
        label: "Capella",
        hip: 24608,
        stellariumAzDms: `027°38'39.1"`,
        stellariumAltDms: `-06°19'17.4"`,
      },
      {
        label: "Aldebaran",
        hip: 21421,
        stellariumAzDms: `054°43'25.1"`,
        stellariumAltDms: `-22°26'45.8"`,
      },
      {
        label: "Polaris",
        hip: 11767,
        stellariumAzDms: `000°40'43.5"`,
        stellariumAltDms: `+28°30'12.3"`,
      },
    ]);
  });

  it("Stellarium reference case 2 (unrefracted): Sydney, 2026-06-15 15:30:00 UTC", () => {
    runStellariumCase("Case 2: Sydney", "2026-06-15T15:30:00Z", -33.86785, 151.20732, [
      {
        label: "Antares",
        hip: 80763,
        stellariumAzDms: `271°07'35.1"`,
        stellariumAltDms: `+54°43'25.8"`,
      },
      {
        label: "Spica",
        hip: 65474,
        stellariumAzDms: `262°31'03.2"`,
        stellariumAltDms: `+09°12'33.1"`,
      },
      {
        label: "Alpha Centauri",
        hip: 71683,
        stellariumAzDms: `215°48'41.5"`,
        stellariumAltDms: `+39°52'04.3"`,
      },
    ]);
  });

  it("Stellarium reference case 3 (unrefracted): London, 1969-07-20 17:30:00 UTC", () => {
    runStellariumCase("Case 3: London", "1969-07-20T17:30:00Z", 51.50853, -0.12574, [
      {
        label: "Vega",
        hip: 91262,
        stellariumAzDms: `070°52'26.6"`,
        stellariumAltDms: `+36°06'21.6"`,
      },
      {
        label: "Arcturus",
        hip: 69673,
        stellariumAzDms: `158°03'17.9"`,
        stellariumAltDms: `+56°19'32.3"`,
      },
      {
        label: "Altair",
        hip: 97649,
        stellariumAzDms: `079°34'07.1"`,
        stellariumAltDms: `+02°56'36.0"`,
      },
    ]);
  });

  it("matches expected Sun, Moon, and Jupiter positions for London on 1969-07-20 at 21:00 local", () => {
    const london: ObserverLocation = {
      name: "London, England, United Kingdom",
      latitude: 51.50853,
      longitude: -0.12574,
      timezone: "Europe/London",
    };

    const sky = computeSkyState({
      date: "1969-07-20",
      time: "21:00",
      place: london,
    });

    // Sun: az ~304°, alt ~ -0.1° (just below horizon -> civil twilight)
    expect(Math.abs(shortestSignedDegDiff(sky.sun.azimuthDeg, 304))).toBeLessThan(1.5);
    expect(sky.sun.altitudeDeg).toBeCloseTo(-0.1, 0);
    expect(sky.sun.altitudeDeg).toBeLessThan(0.5);
    expect(sky.sun.altitudeDeg).toBeGreaterThan(-1.0);

    // Moon: az ~236°, alt ~18°, ~33% lit waxing -> Waxing Crescent
    expect(Math.abs(shortestSignedDegDiff(sky.moon.azimuthDeg, 236))).toBeLessThan(1.5);
    expect(sky.moon.altitudeDeg).toBeCloseTo(18, 0);
    expect(sky.moon.illuminatedFraction).toBeCloseTo(0.33, 1);
    expect(sky.moon.phaseDeg).toBeGreaterThan(0);
    expect(sky.moon.phaseDeg).toBeLessThan(84);
    expect(sky.moon.phaseName).toBe("Waxing Crescent");

    // Jupiter: az ~244°, alt ~20°
    const jupiter = sky.planets.find((p) => p.name === "Jupiter");
    expect(jupiter).toBeDefined();
    expect(Math.abs(shortestSignedDegDiff(jupiter!.azimuthDeg, 244))).toBeLessThan(1.5);
    expect(jupiter!.altitudeDeg).toBeCloseTo(20, 0);
  });

  it("names Moon phases: New under 1% lit, Full over 99% regardless of angle, Quarter within ±6°", () => {
    // Under 1% lit -> New Moon regardless of phase angle
    expect(describeMoonPhase(0, 0)).toBe("New Moon");
    expect(describeMoonPhase(15, 0.009)).toBe("New Moon");
    expect(describeMoonPhase(345, 0.005)).toBe("New Moon");
    // 1%..~44% lit waxing -> Waxing Crescent
    expect(describeMoonPhase(12, 0.011)).toBe("Waxing Crescent");
    expect(describeMoonPhase(70, 0.33)).toBe("Waxing Crescent");
    expect(describeMoonPhase(83.9, 0.44)).toBe("Waxing Crescent");

    // Quarter only within +-6 deg of 90 and 270
    expect(describeMoonPhase(84, 0.448)).toBe("First Quarter");
    expect(describeMoonPhase(90, 0.5)).toBe("First Quarter");
    expect(describeMoonPhase(96, 0.552)).toBe("First Quarter");

    // Above 96 deg and <= 99% lit -> Waxing Gibbous
    expect(describeMoonPhase(96.1, 0.56)).toBe("Waxing Gibbous");
    expect(describeMoonPhase(168, 0.989)).toBe("Waxing Gibbous");

    // Over 99% lit -> Full Moon regardless of phase angle
    expect(describeMoonPhase(165, 0.991)).toBe("Full Moon");
    expect(describeMoonPhase(180, 1.0)).toBe("Full Moon");
    expect(describeMoonPhase(195, 0.992)).toBe("Full Moon");

    expect(describeMoonPhase(192, 0.989)).toBe("Waning Gibbous");
    expect(describeMoonPhase(263.9, 0.56)).toBe("Waning Gibbous");

    expect(describeMoonPhase(264, 0.552)).toBe("Third Quarter");
    expect(describeMoonPhase(270, 0.5)).toBe("Third Quarter");
    expect(describeMoonPhase(276, 0.448)).toBe("Third Quarter");

    expect(describeMoonPhase(276.1, 0.44)).toBe("Waning Crescent");
    expect(describeMoonPhase(348, 0.011)).toBe("Waning Crescent");
  });
});
