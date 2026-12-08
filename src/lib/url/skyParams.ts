import type { ObserverLocation } from "@/lib/astronomy";
import {
  CARDINAL_AZIMUTH,
  clampFov,
  DEFAULT_VIEW_ALT_DEG,
  type CardinalDirection,
} from "@/store/useSkyStore";

export interface EncodableSkyQuery {
  date: string;
  time: string;
  place: ObserverLocation;
  caption: string;
}

export interface ParsedSkyQuery {
  date?: string;
  time?: string;
  place?: ObserverLocation;
  caption?: string;
  azDeg?: number;
  altDeg?: number;
  fovDeg?: number;
  facing?: CardinalDirection;
  labels?: boolean;
}

export function encodeSkySearchParams(input: EncodableSkyQuery): string {
  const params = new URLSearchParams();
  params.set("date", input.date);
  params.set("time", input.time);
  params.set("lat", input.place.latitude.toFixed(5));
  params.set("lon", input.place.longitude.toFixed(5));
  params.set("tz", input.place.timezone);
  params.set("place", input.place.name);
  if (input.caption.trim().length > 0) {
    params.set("caption", input.caption.trim());
  }
  return params.toString();
}

export function buildShareableSkyUrl(
  origin: string,
  pathname: string,
  input: EncodableSkyQuery
): string {
  const query = encodeSkySearchParams(input);
  return `${origin}${pathname}?${query}`;
}

export function parseSkySearchParams(search: string): ParsedSkyQuery {
  const params = new URLSearchParams(search);
  const out: ParsedSkyQuery = {};

  const d = params.get("date");
  if (d && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
    const year = Number(d.slice(0, 4));
    if (year >= 1900 && year <= 2100) {
      out.date = d;
    }
  }

  const t = params.get("time");
  if (t && /^\d{2}:\d{2}$/.test(t)) {
    out.time = t;
  }

  const latStr = params.get("lat");
  const lonStr = params.get("lon");
  const tz = params.get("tz");
  const placeName = params.get("place");
  if (latStr !== null && lonStr !== null && tz && placeName) {
    const lat = Number(latStr);
    const lon = Number(lonStr);
    if (
      !Number.isNaN(lat) &&
      !Number.isNaN(lon) &&
      lat >= -90 &&
      lat <= 90 &&
      lon >= -180 &&
      lon <= 180
    ) {
      out.place = {
        name: placeName,
        latitude: lat,
        longitude: lon,
        timezone: tz,
      };
    }
  }

  const caption = params.get("caption");
  if (caption !== null) {
    out.caption = caption;
  }

  const f = params.get("facing")?.toUpperCase();
  const azParam = params.get("az");
  const altParam = params.get("alt");
  const fovParam = params.get("fov");

  if (altParam !== null && !Number.isNaN(Number(altParam))) {
    out.altDeg = Math.max(-8, Math.min(85, Number(altParam)));
  }
  if (fovParam !== null && !Number.isNaN(Number(fovParam))) {
    out.fovDeg = clampFov(Number(fovParam));
  }
  if (azParam !== null && !Number.isNaN(Number(azParam))) {
    out.azDeg = Number(azParam);
    if (out.altDeg === undefined) out.altDeg = DEFAULT_VIEW_ALT_DEG;
  } else if (f === "N" || f === "E" || f === "S" || f === "W") {
    out.facing = f;
    out.azDeg = CARDINAL_AZIMUTH[f];
    if (out.altDeg === undefined) out.altDeg = DEFAULT_VIEW_ALT_DEG;
  }

  if (params.get("labels") === "1") {
    out.labels = true;
  }

  return out;
}
