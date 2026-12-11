import * as Astronomy from "astronomy-engine";
import {
  applyRotationMatrix,
  eqjFromRaDec,
  horizontalToAltAz,
  horizontalToThree,
} from "./coordinates";
import type {
  CelestialBodyState,
  MoonState,
  SolarSystemBodyName,
} from "./types";

const PLANET_BODIES: readonly {
  name: Exclude<SolarSystemBodyName, "Sun" | "Moon">;
  body: Astronomy.Body;
}[] = [
  { name: "Mercury", body: Astronomy.Body.Mercury },
  { name: "Venus", body: Astronomy.Body.Venus },
  { name: "Mars", body: Astronomy.Body.Mars },
  { name: "Jupiter", body: Astronomy.Body.Jupiter },
  { name: "Saturn", body: Astronomy.Body.Saturn },
  { name: "Uranus", body: Astronomy.Body.Uranus },
  { name: "Neptune", body: Astronomy.Body.Neptune },
];

export function describeMoonPhase(
  phaseDeg: number,
  illuminatedFraction?: number
): string {
  const p = ((phaseDeg % 360) + 360) % 360;
  const illum =
    illuminatedFraction ?? (1 - Math.cos((p * Math.PI) / 180)) * 0.5;

  if (illum < 0.01) return "New Moon";
  if (illum > 0.99) return "Full Moon";
  if (p >= 84 && p <= 96) return "First Quarter";
  if (p >= 264 && p <= 276) return "Third Quarter";
  if (p < 84) return "Waxing Crescent";
  if (p < 180) return "Waxing Gibbous";
  if (p < 264) return "Waning Gibbous";
  return "Waning Crescent";
}

function computeBodyPosition(
  name: SolarSystemBodyName,
  body: Astronomy.Body,
  astroTime: Astronomy.AstroTime,
  observer: Astronomy.Observer,
  rotEqjHor: number[][]
): CelestialBodyState {
  // J2000 equatorial coordinates with aberration, matching Rotation_EQJ_HOR
  const eq = Astronomy.Equator(body, astroTime, observer, false, true);
  const eqj = eqjFromRaDec(eq.ra, eq.dec);
  const horizontal = applyRotationMatrix(rotEqjHor, eqj);
  const three = horizontalToThree(horizontal);
  const { altitudeDeg, azimuthDeg } = horizontalToAltAz(horizontal);
  const illum = Astronomy.Illumination(body, astroTime);

  return {
    name,
    raHours: eq.ra,
    decDeg: eq.dec,
    altitudeDeg,
    azimuthDeg,
    magnitude: illum.mag,
    distanceAu: eq.dist,
    eqj,
    horizontal,
    three,
    aboveHorizon: altitudeDeg > 0,
  };
}

export function computeSolarSystemBodies(
  astroTime: Astronomy.AstroTime,
  observer: Astronomy.Observer,
  rotEqjHor: number[][]
): {
  sun: CelestialBodyState;
  moon: MoonState;
  planets: CelestialBodyState[];
} {
  const sun = computeBodyPosition(
    "Sun",
    Astronomy.Body.Sun,
    astroTime,
    observer,
    rotEqjHor
  );

  const moonBase = computeBodyPosition(
    "Moon",
    Astronomy.Body.Moon,
    astroTime,
    observer,
    rotEqjHor
  );
  const moonIllum = Astronomy.Illumination(Astronomy.Body.Moon, astroTime);
  const phaseDeg = Astronomy.MoonPhase(astroTime);

  const moon: MoonState = {
    ...moonBase,
    name: "Moon",
    phaseDeg,
    illuminatedFraction: moonIllum.phase_fraction,
    phaseAngleDeg: moonIllum.phase_angle,
    phaseName: describeMoonPhase(phaseDeg, moonIllum.phase_fraction),
  };

  const planets = PLANET_BODIES.map(({ name, body }) =>
    computeBodyPosition(name, body, astroTime, observer, rotEqjHor)
  );

  return { sun, moon, planets };
}
