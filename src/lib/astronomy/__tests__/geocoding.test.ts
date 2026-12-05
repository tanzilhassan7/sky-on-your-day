import { afterEach, describe, expect, it, vi } from "vitest";
import { GeocodingError, searchPlaces } from "../geocoding";

describe("Open-Meteo geocoding client", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("skips queries shorter than 2 characters", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const results = await searchPlaces("a");
    expect(results).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps valid Open-Meteo results and filters entries missing timezone", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          results: [
            {
              id: 2643743,
              name: "London",
              latitude: 51.50853,
              longitude: -0.12574,
              elevation: 25,
              timezone: "Europe/London",
              country: "United Kingdom",
              country_code: "GB",
              admin1: "England",
            },
            {
              id: 9999999,
              name: "Invalid",
              latitude: 0,
              longitude: 0,
            },
          ],
        }),
      })
    );

    const results = await searchPlaces("London");
    expect(results).toHaveLength(1);
    expect(results[0]).toEqual({
      id: 2643743,
      name: "London",
      latitude: 51.50853,
      longitude: -0.12574,
      elevation: 25,
      timezone: "Europe/London",
      country: "United Kingdom",
      countryCode: "GB",
      admin1: "England",
      displayName: "London, England, United Kingdom",
    });
  });

  it("throws GeocodingError on non-OK HTTP responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        statusText: "Service Unavailable",
      })
    );

    await expect(searchPlaces("Tokyo")).rejects.toThrow(GeocodingError);
  });
});
