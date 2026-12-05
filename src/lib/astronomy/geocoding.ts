import type { GeocodingResult } from "./types";

const OPEN_METEO_GEOCODING_URL =
  "https://geocoding-api.open-meteo.com/v1/search";

interface OpenMeteoPlace {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  elevation?: number;
  timezone?: string;
  country?: string;
  country_code?: string;
  admin1?: string;
}

interface OpenMeteoResponse {
  results?: OpenMeteoPlace[];
}

export class GeocodingError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GeocodingError";
  }
}

export function formatPlaceDisplayName(place: {
  name: string;
  admin1?: string;
  country?: string;
}): string {
  const parts = [place.name];
  if (place.admin1 && place.admin1 !== place.name) {
    parts.push(place.admin1);
  }
  if (place.country) {
    parts.push(place.country);
  }
  return parts.join(", ");
}

export async function searchPlaces(
  query: string,
  options?: { count?: number; signal?: AbortSignal }
): Promise<GeocodingResult[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    return [];
  }

  const url = new URL(OPEN_METEO_GEOCODING_URL);
  url.searchParams.set("name", trimmed);
  url.searchParams.set("count", String(options?.count ?? 8));
  url.searchParams.set("language", "en");
  url.searchParams.set("format", "json");

  const response = await fetch(url.toString(), {
    signal: options?.signal,
    headers: { Accept: "application/json" },
  });

  if (!response.ok) {
    throw new GeocodingError(
      `Place search failed (${response.status} ${response.statusText}).`
    );
  }

  const data = (await response.json()) as OpenMeteoResponse;
  if (!Array.isArray(data.results)) {
    return [];
  }

  return data.results
    .filter(
      (item): item is OpenMeteoPlace & { timezone: string } =>
        typeof item.latitude === "number" &&
        typeof item.longitude === "number" &&
        typeof item.timezone === "string" &&
        item.timezone.length > 0
    )
    .map((item) => ({
      id: item.id,
      name: item.name,
      latitude: item.latitude,
      longitude: item.longitude,
      elevation: typeof item.elevation === "number" ? item.elevation : 0,
      timezone: item.timezone,
      country: item.country ?? "",
      countryCode: item.country_code ?? "",
      admin1: item.admin1,
      displayName: formatPlaceDisplayName({
        name: item.name,
        admin1: item.admin1,
        country: item.country,
      }),
    }));
}
