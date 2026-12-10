export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface StarRecord {
  ra: number; // J2000 Right Ascension in sidereal hours [0, 24)
  dec: number; // J2000 Declination in degrees [-90, 90]
  mag: number; // Apparent visual magnitude <= 6.5
  ci: number | null; // B-V color index
  proper: string | null;
  hip: number | null;
}

export interface ConstellationRecord {
  id: string;
  desig: string;
  name: string;
  rank: number;
  center: [number, number]; // [raDeg in [0,360), decDeg]
  lines: [number, number][][]; // polylines of [raDeg in [0,360), decDeg]
  brightestStar: {
    name: string;
    mag: number;
  } | null;
}

export interface MilkyWayLayer {
  id: string;
  polygons: [number, number][][][];
}

export interface ObserverLocation {
  name: string;
  latitude: number;
  longitude: number;
  timezone: string;
  elevationMeters?: number;
  country?: string;
  admin1?: string;
}

export type DstPreference = "earlier" | "later";
export type DstStatus = "normal" | "nonexistent" | "repeated";

export interface TimeResolution {
  utcDate: Date;
  utcIso: string;
  localDate: string; // YYYY-MM-DD
  localTime: string; // HH:mm
  resolvedLocalIso: string;
  timezone: string;
  offsetMinutes: number;
  dstStatus: DstStatus;
  dstNote: string | null;
}

export type SolarSystemBodyName =
  | "Sun"
  | "Moon"
  | "Mercury"
  | "Venus"
  | "Mars"
  | "Jupiter"
  | "Saturn"
  | "Uranus"
  | "Neptune";

export interface CelestialBodyState {
  name: SolarSystemBodyName;
  raHours: number;
  decDeg: number;
  altitudeDeg: number;
  azimuthDeg: number;
  magnitude: number;
  distanceAu: number;
  eqj: Vec3;
  horizontal: Vec3;
  three: Vec3;
  aboveHorizon: boolean;
}

export interface MoonState extends CelestialBodyState {
  name: "Moon";
  /** Ecliptic longitude difference Sun->Moon in [0, 360): 0=New, 90=1st Q, 180=Full, 270=3rd Q */
  phaseDeg: number;
  /** Illuminated fraction of disk in [0, 1] */
  illuminatedFraction: number;
  /** Sun-Moon-Earth phase angle in degrees [0, 180] */
  phaseAngleDeg: number;
  phaseName: string;
}

export interface PolarisTelemetry {
  raHours: number;
  decDeg: number;
  altitudeDeg: number;
  azimuthDeg: number;
  three: Vec3;
}

export interface SkyState {
  time: TimeResolution;
  observer: ObserverLocation;
  localSiderealTimeHours: number;
  /** 3x3 rotation matrix from J2000 Equatorial (EQJ) to Horizontal (HOR) */
  rotEqjHor: number[][];
  /** J2000 North Celestial Pole in Three.js space */
  j2000PoleThree: Vec3;
  /** True Celestial Pole of date in Three.js space (for time-travel spin axis) */
  poleOfDateThree: Vec3;
  sun: CelestialBodyState;
  moon: MoonState;
  planets: CelestialBodyState[];
  isDaytime: boolean;
  polaris: PolarisTelemetry;
}

export interface GeocodingResult {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  elevation: number;
  timezone: string;
  country: string;
  countryCode: string;
  admin1?: string;
  displayName: string;
}
