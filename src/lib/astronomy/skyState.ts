import * as Astronomy from "astronomy-engine";
import starsData from "@/data/stars.json";
import { computeSolarSystemBodies } from "./bodies";
import {
  applyRotationMatrix,
  eqjFromRaDec,
  getJ2000PoleThree,
  getPoleOfDateThree,
  horizontalToAltAz,
  horizontalToThree,
} from "./coordinates";
import { resolveLocalTimeToUtc } from "./time";
import type {
  DstPreference,
  ObserverLocation,
  SkyState,
  StarRecord,
} from "./types";

const STARS = starsData as StarRecord[];
const POLARIS_HIP = 11767;
const POLARIS_STAR: StarRecord =
  STARS.find((s) => s.hip === POLARIS_HIP) ?? {
    ra: 2.52975,
    dec: 89.264109,
    mag: 1.97,
    ci: 0.636,
    proper: "Polaris",
    hip: POLARIS_HIP,
  };

export interface ComputeSkyInput {
  date: string; // YYYY-MM-DD
  time?: string; // HH:mm, defaults to 21:00
  place: ObserverLocation;
  dstPreference?: DstPreference;
}

/**
 * Computes the complete sky snapshot for a local date, time, and observer location
 * without atmospheric refraction.
 */
export function computeSkyState(input: ComputeSkyInput): SkyState {
  const timeResolution = resolveLocalTimeToUtc({
    date: input.date,
    time: input.time,
    timezone: input.place.timezone,
    dstPreference: input.dstPreference,
  });

  const astroTime = Astronomy.MakeTime(timeResolution.utcDate);
  const observer = new Astronomy.Observer(
    input.place.latitude,
    input.place.longitude,
    input.place.elevationMeters ?? 0
  );

  const rotMatrix = Astronomy.Rotation_EQJ_HOR(astroTime, observer);
  const rotEqjHor = rotMatrix.rot;

  const { sun, moon, planets } = computeSolarSystemBodies(
    astroTime,
    observer,
    rotEqjHor
  );

  // Local Apparent Sidereal Time in hours [0, 24)
  const gastHours = Astronomy.SiderealTime(astroTime);
  const lstHours =
    (((gastHours + input.place.longitude / 15) % 24) + 24) % 24;

  // Polaris horizontal coordinates (unrefracted)
  const polarisEqj = eqjFromRaDec(POLARIS_STAR.ra, POLARIS_STAR.dec);
  const polarisHor = applyRotationMatrix(rotEqjHor, polarisEqj);
  const polarisAltAz = horizontalToAltAz(polarisHor);

  return {
    time: timeResolution,
    observer: input.place,
    localSiderealTimeHours: lstHours,
    rotEqjHor,
    j2000PoleThree: getJ2000PoleThree(rotEqjHor),
    poleOfDateThree: getPoleOfDateThree(astroTime, observer),
    sun,
    moon,
    planets,
    isDaytime: sun.altitudeDeg > 0,
    polaris: {
      raHours: POLARIS_STAR.ra,
      decDeg: POLARIS_STAR.dec,
      altitudeDeg: polarisAltAz.altitudeDeg,
      azimuthDeg: polarisAltAz.azimuthDeg,
      three: horizontalToThree(polarisHor),
    },
  };
}
