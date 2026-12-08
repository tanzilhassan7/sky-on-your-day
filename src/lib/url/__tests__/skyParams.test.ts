import { describe, expect, it } from "vitest";
import { encodeSkySearchParams, parseSkySearchParams } from "../skyParams";

describe("Shareable sky URL parameter serialization", () => {
  it("round-trips date, time, place, lat/lon, timezone, and caption", () => {
    const query = encodeSkySearchParams({
      date: "1969-07-20",
      time: "21:15",
      place: {
        name: "London, England, United Kingdom",
        latitude: 51.50853,
        longitude: -0.12574,
        timezone: "Europe/London",
      },
      caption: "Apollo 11 night",
    });

    const parsed = parseSkySearchParams(`?${query}`);
    expect(parsed.date).toBe("1969-07-20");
    expect(parsed.time).toBe("21:15");
    expect(parsed.place).toEqual({
      name: "London, England, United Kingdom",
      latitude: 51.50853,
      longitude: -0.12574,
      timezone: "Europe/London",
    });
    expect(parsed.caption).toBe("Apollo 11 night");
  });

  it("ignores out-of-range coordinates or years", () => {
    const parsed = parseSkySearchParams(
      "?date=1850-01-01&time=21:00&lat=120&lon=0&tz=UTC&place=Nowhere"
    );
    expect(parsed.date).toBeUndefined();
    expect(parsed.place).toBeUndefined();
  });

  it("clamps downward alt URL parameter to -8 degrees", () => {
    const parsed = parseSkySearchParams("?facing=E&alt=-25");
    expect(parsed.facing).toBe("E");
    expect(parsed.azDeg).toBe(90);
    expect(parsed.altDeg).toBe(-8);
  });
});
