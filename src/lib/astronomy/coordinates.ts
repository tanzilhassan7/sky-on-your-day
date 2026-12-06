import * as Astronomy from "astronomy-engine";
import type { Vec3 } from "./types";

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;
export const HOUR2RAD = Math.PI / 12;

/**
 * Converts J2000 Equatorial (RA in hours, Dec in degrees) to a unit Cartesian vector
 * in the EQJ frame: u = (cos d cos a, cos d sin a, sin d).
 */
export function eqjFromRaDec(raHours: number, decDeg: number): Vec3 {
  const a = raHours * HOUR2RAD;
  const d = decDeg * DEG2RAD;
  const cosD = Math.cos(d);
  return {
    x: cosD * Math.cos(a),
    y: cosD * Math.sin(a),
    z: Math.sin(d),
  };
}

/**
 * Converts J2000 Equatorial (RA in degrees [0, 360), Dec in degrees) to EQJ unit vector.
 */
export function eqjFromRaDegDec(raDeg: number, decDeg: number): Vec3 {
  return eqjFromRaDec(raDeg / 15, decDeg);
}

/**
 * Normalizes d3-celestial longitudes (-180..180) to [0, 360) by adding 360 to negatives.
 */
export function normalizeRaDeg(lonDeg: number): number {
  const shifted = lonDeg < 0 ? lonDeg + 360 : lonDeg;
  return ((shifted % 360) + 360) % 360;
}

/**
 * Unwraps a sequence of [raDeg, decDeg] points so consecutive points never jump
 * by more than 180 degrees in RA across the 0/360 boundary.
 */
export function unwrapRaDegPolyline(
  points: [number, number][]
): [number, number][] {
  if (points.length === 0) return [];
  const out: [number, number][] = [[points[0][0], points[0][1]]];
  for (let i = 1; i < points.length; i++) {
    let ra = points[i][0];
    const prevRa = out[i - 1][0];
    while (ra - prevRa > 180) ra -= 360;
    while (ra - prevRa < -180) ra += 360;
    out.push([ra, points[i][1]]);
  }
  return out;
}

/**
 * Multiplies a vector by an astronomy-engine RotationMatrix.
 * Note: astronomy-engine RotationMatrix.rot stores columns in the outer index
 * (verified against Astronomy.RotateVector).
 */
export function applyRotationMatrix(rot: number[][], v: Vec3): Vec3 {
  return {
    x: rot[0][0] * v.x + rot[1][0] * v.y + rot[2][0] * v.z,
    y: rot[0][1] * v.x + rot[1][1] * v.y + rot[2][1] * v.z,
    z: rot[0][2] * v.x + rot[1][2] * v.y + rot[2][2] * v.z,
  };
}

/**
 * Maps astronomy-engine Horizontal coordinates (x=North, y=West, z=Zenith)
 * into Three.js right-handed Y-up coordinates:
 * (x, y, z) = (-h.y, h.z, -h.x) -> North = -Z, East = +X, Zenith = +Y.
 */
export function horizontalToThree(h: Vec3): Vec3 {
  return {
    x: -h.y,
    y: h.z,
    z: -h.x,
  };
}

/**
 * Inverse mapping from Three.js coordinates back to Horizontal (x=N, y=W, z=Zenith).
 */
export function threeToHorizontal(t: Vec3): Vec3 {
  return {
    x: -t.z,
    y: -t.x,
    z: t.y,
  };
}

export function eqjToThree(eqj: Vec3, rotEqjHor: number[][]): Vec3 {
  return horizontalToThree(applyRotationMatrix(rotEqjHor, eqj));
}

/**
 * Returns row-major 4x4 matrix elements for THREE.Matrix4.set(...)
 * transforming J2000 EQJ vectors directly into Three.js horizontal space
 * (North = -Z, East = +X, Zenith = +Y).
 */
export function eqjToThreeMatrixElements(
  rot: number[][]
): [
  number, number, number, number,
  number, number, number, number,
  number, number, number, number,
  number, number, number, number
] {
  return [
    -rot[0][1], -rot[1][1], -rot[2][1], 0,
    rot[0][2], rot[1][2], rot[2][2], 0,
    -rot[0][0], -rot[1][0], -rot[2][0], 0,
    0, 0, 0, 1,
  ];
}

/**
 * Computes geometric (unrefracted) altitude [-90, 90] and azimuth [0, 360)
 * (0=N, 90=E, 180=S, 270=W) from a horizontal vector (x=N, y=W, z=Zenith).
 */
export function horizontalToAltAz(h: Vec3): {
  altitudeDeg: number;
  azimuthDeg: number;
} {
  const norm = Math.hypot(h.x, h.y, h.z) || 1;
  const sinAlt = Math.max(-1, Math.min(1, h.z / norm));
  const altitudeDeg = Math.asin(sinAlt) * RAD2DEG;
  // East = -h.y, North = h.x -> clockwise azimuth from North
  const azRaw = Math.atan2(-h.y, h.x) * RAD2DEG;
  const azimuthDeg = ((azRaw % 360) + 360) % 360;
  return { altitudeDeg, azimuthDeg };
}

/**
 * J2000 North Celestial Pole (EQJ 0,0,1) mapped to Three.js coordinates.
 */
export function getJ2000PoleThree(rotEqjHor: number[][]): Vec3 {
  return eqjToThree({ x: 0, y: 0, z: 1 }, rotEqjHor);
}

/**
 * Maps an EQJ unit vector to NASA SVS Deep Star Maps 2020 celestial UV coordinates
 * (plate carrée centered at 0h RA, RA increasing to the left, Dec +90 at top v=1).
 */
export function eqjToNasaSvMapUv(eqj: Vec3): { u: number; v: number } {
  const norm = Math.hypot(eqj.x, eqj.y, eqj.z) || 1;
  const raRad = Math.atan2(eqj.y, eqj.x); // [-PI, PI]
  const decRad = Math.asin(Math.max(-1, Math.min(1, eqj.z / norm))); // [-PI/2, PI/2]
  return {
    u: 0.5 - raRad / (2 * Math.PI),
    v: 0.5 + decRad / Math.PI,
  };
}

/**
 * Kasten-Young (1989) atmospheric airmass formula as a function of altitude in degrees.
 * Returns ~1.0 at zenith (90 deg) and ~37.9 at the horizon (0 deg).
 */
export function kastenYoungAirmass(altitudeDeg: number): number {
  const h = Math.max(0, Math.min(90, altitudeDeg));
  const sinH = Math.sin(h * DEG2RAD);
  return 1 / (sinH + 0.50572 * Math.pow(h + 6.07995, -1.6364));
}

/**
 * True North Celestial Pole of date (EQD 0,0,1) mapped to Three.js coordinates.
 * Used as the spin axis for the time-travel animation.
 */
export function getPoleOfDateThree(
  astroTime: Astronomy.AstroTime,
  observer: Astronomy.Observer
): Vec3 {
  const rotEqdHor = Astronomy.Rotation_EQD_HOR(astroTime, observer);
  return eqjToThree({ x: 0, y: 0, z: 1 }, rotEqdHor.rot);
}
