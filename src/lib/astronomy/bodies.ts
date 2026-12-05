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

export function describeMoonPhase(phaseDeg: number): string {
  const p = ((phaseDeg % 360) + 360) % 360;
  if (p < 22.5 || p >= 337.5) return "New Moon";
  if (p < 67.5) return "Waxing Crescent";
  if (p < 112.5) return "First Quarter";
  if (p < 157.5) return "Waxing Gibbous";
  if (p < 202.5) return "Full Moon";
  if (p < 247.5) return "Waning Gibbous";
  if (p < 292.5) return "Third Quarter";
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
    phaseName: describeMoonPhase(phaseDeg),
  };

  const planets = PLANET_BODIES.map(({ name, body }) =>
    computeBodyPosition(name, body, astroTime, observer, rotEqjHor)
  );

  return { sun, moon, planets };
}
