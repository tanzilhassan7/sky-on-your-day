import { describe, expect, it } from "vitest";
import { resolveLocalTimeToUtc, SkyTimeError } from "../time";

describe("Local time to UTC conversion & DST handling", () => {
  it("defaults time to 21:00 when omitted", () => {
    const res = resolveLocalTimeToUtc({
      date: "2024-06-21",
      timezone: "Europe/London",
    });
    expect(res.localTime).toBe("21:00");
    expect(res.dstStatus).toBe("normal");
    // London is UTC+1 (BST) in June
    expect(res.utcIso).toBe("2024-06-21T20:00:00.000Z");
  });

  it("enforces the 1900–2100 year range", () => {
    expect(() =>
      resolveLocalTimeToUtc({
        date: "1900-01-01",
        time: "21:00",
        timezone: "UTC",
      })
    ).not.toThrow();

    expect(() =>
      resolveLocalTimeToUtc({
        date: "2100-12-31",
        time: "21:00",
        timezone: "UTC",
      })
    ).not.toThrow();

    expect(() =>
      resolveLocalTimeToUtc({
        date: "1899-12-31",
        time: "21:00",
        timezone: "UTC",
      })
    ).toThrow(SkyTimeError);

    expect(() =>
      resolveLocalTimeToUtc({
        date: "2101-01-01",
        time: "21:00",
        timezone: "UTC",
      })
    ).toThrow(SkyTimeError);
  });

  it("detects and resolves spring-forward nonexistent local times explicitly", () => {
    // 2024-03-10 02:30 did not exist in America/New_York (clocks jumped 02:00 -> 03:00 EDT)
    const res = resolveLocalTimeToUtc({
      date: "2024-03-10",
      time: "02:30",
      timezone: "America/New_York",
    });
    expect(res.dstStatus).toBe("nonexistent");
    expect(res.dstNote).toContain("spring-forward");
    expect(res.utcIso).toBe("2024-03-10T07:30:00.000Z"); // 03:30-04:00
  });

  it("detects and disambiguates fall-back repeated local times explicitly", () => {
    // 2024-11-03 01:30 occurred twice in America/New_York (-04:00 EDT and -05:00 EST)
    const earlier = resolveLocalTimeToUtc({
      date: "2024-11-03",
      time: "01:30",
      timezone: "America/New_York",
      dstPreference: "earlier",
    });
    expect(earlier.dstStatus).toBe("repeated");
    expect(earlier.offsetMinutes).toBe(-240);
    expect(earlier.utcIso).toBe("2024-11-03T05:30:00.000Z");

    const later = resolveLocalTimeToUtc({
      date: "2024-11-03",
      time: "01:30",
      timezone: "America/New_York",
      dstPreference: "later",
    });
    expect(later.dstStatus).toBe("repeated");
    expect(later.offsetMinutes).toBe(-300);
    expect(later.utcIso).toBe("2024-11-03T06:30:00.000Z");
  });

  it("rejects invalid dates and invalid IANA timezones", () => {
    expect(() =>
      resolveLocalTimeToUtc({
        date: "2024-02-30",
        time: "21:00",
        timezone: "UTC",
      })
    ).toThrow(SkyTimeError);

    expect(() =>
      resolveLocalTimeToUtc({
        date: "2024-06-21",
        time: "21:00",
        timezone: "Mars/Olympus_Mons",
      })
    ).toThrow(SkyTimeError);
  });
});
