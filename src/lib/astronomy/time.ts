import { DateTime } from "luxon";
import type { DstPreference, TimeResolution } from "./types";

export const MIN_YEAR = 1900;
export const MAX_YEAR = 2100;
export const DEFAULT_LOCAL_TIME = "21:00";

export class SkyTimeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SkyTimeError";
  }
}

interface ParsedDate {
  year: number;
  month: number;
  day: number;
}

interface ParsedTime {
  hour: number;
  minute: number;
  second: number;
}

function parseDateString(dateStr: string): ParsedDate {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) {
    throw new SkyTimeError(
      `Invalid date format "${dateStr}". Expected YYYY-MM-DD.`
    );
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (year < MIN_YEAR || year > MAX_YEAR) {
    throw new SkyTimeError(
      `Year ${year} is out of range. Supported years are ${MIN_YEAR}–${MAX_YEAR}.`
    );
  }

  const probe = DateTime.utc(year, month, day);
  if (!probe.isValid) {
    throw new SkyTimeError(`Invalid calendar date "${dateStr}".`);
  }

  return { year, month, day };
}

function parseTimeString(timeStr: string): ParsedTime {
  const match = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(timeStr.trim());
  if (!match) {
    throw new SkyTimeError(
      `Invalid time format "${timeStr}". Expected HH:mm or HH:mm:ss.`
    );
  }
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  const second = match[3] ? Number(match[3]) : 0;

  if (hour < 0 || hour > 23 || minute < 0 || minute > 59 || second < 0 || second > 59) {
    throw new SkyTimeError(`Invalid clock time "${timeStr}".`);
  }

  return { hour, minute, second };
}

function matchesWallClock(
  dt: DateTime,
  d: ParsedDate,
  t: ParsedTime
): boolean {
  return (
    dt.year === d.year &&
    dt.month === d.month &&
    dt.day === d.day &&
    dt.hour === t.hour &&
    dt.minute === t.minute &&
    dt.second === t.second
  );
}

export interface ResolveTimeInput {
  date: string; // YYYY-MM-DD
  time?: string; // HH:mm, defaults to 21:00
  timezone: string; // IANA zone, e.g. "America/New_York"
  dstPreference?: DstPreference;
}

/**
 * Converts a local date + time + IANA timezone into UTC using Luxon.
 * Enforces 1900–2100 and explicitly detects & resolves DST spring-forward gaps
 * (nonexistent local times) and fall-back overlaps (repeated local times).
 */
export function resolveLocalTimeToUtc(input: ResolveTimeInput): TimeResolution {
  const localTimeStr = input.time?.trim() || DEFAULT_LOCAL_TIME;
  const parsedDate = parseDateString(input.date);
  const parsedTime = parseTimeString(localTimeStr);
  const dstPreference: DstPreference = input.dstPreference ?? "earlier";

  const zoneProbe = DateTime.utc(2000, 1, 1).setZone(input.timezone);
  if (!zoneProbe.isValid) {
    throw new SkyTimeError(`Invalid IANA timezone "${input.timezone}".`);
  }

  const dt = DateTime.fromObject(
    {
      year: parsedDate.year,
      month: parsedDate.month,
      day: parsedDate.day,
      hour: parsedTime.hour,
      minute: parsedTime.minute,
      second: parsedTime.second,
      millisecond: 0,
    },
    { zone: input.timezone }
  );

  if (!dt.isValid) {
    throw new SkyTimeError(
      `Could not resolve local time "${input.date} ${localTimeStr}" in zone "${input.timezone}".`
    );
  }

  // 1. Check for spring-forward gap (nonexistent wall-clock time)
  if (!matchesWallClock(dt, parsedDate, parsedTime)) {
    const resolvedIso = dt.toISO() ?? dt.toUTC().toISO() ?? "";
    const utcDate = dt.toJSDate();
    return {
      utcDate,
      utcIso: utcDate.toISOString(),
      localDate: input.date,
      localTime: localTimeStr,
      resolvedLocalIso: resolvedIso,
      timezone: input.timezone,
      offsetMinutes: dt.offset,
      dstStatus: "nonexistent",
      dstNote: `Local time ${input.date} ${localTimeStr} does not exist in ${input.timezone} due to a spring-forward DST gap; resolved forward to ${dt.toFormat("HH:mm ZZZZ")}.`,
    };
  }

  // 2. Check for fall-back overlap (repeated wall-clock time)
  // Probe +-3 hours around dt to detect any DST fall-back shift (handles 30/60/120 min shifts).
  const offsetBefore = DateTime.fromMillis(dt.toMillis() - 3 * 3600_000, {
    zone: input.timezone,
  }).offset;
  const offsetAfter = DateTime.fromMillis(dt.toMillis() + 3 * 3600_000, {
    zone: input.timezone,
  }).offset;

  if (offsetAfter < offsetBefore) {
    const shiftMinutes = offsetBefore - offsetAfter;
    const candidateEarlier = DateTime.fromMillis(
      dt.toMillis() - shiftMinutes * 60_000,
      { zone: input.timezone }
    );
    const candidateLater = DateTime.fromMillis(
      dt.toMillis() + shiftMinutes * 60_000,
      { zone: input.timezone }
    );

    let earlierDt: DateTime | null = null;
    let laterDt: DateTime | null = null;

    if (matchesWallClock(candidateEarlier, parsedDate, parsedTime)) {
      earlierDt = candidateEarlier;
      laterDt = dt;
    } else if (matchesWallClock(candidateLater, parsedDate, parsedTime)) {
      earlierDt = dt;
      laterDt = candidateLater;
    }

    if (earlierDt && laterDt) {
      const chosen = dstPreference === "later" ? laterDt : earlierDt;
      const utcDate = chosen.toJSDate();
      return {
        utcDate,
        utcIso: utcDate.toISOString(),
        localDate: input.date,
        localTime: localTimeStr,
        resolvedLocalIso: chosen.toISO() ?? utcDate.toISOString(),
        timezone: input.timezone,
        offsetMinutes: chosen.offset,
        dstStatus: "repeated",
        dstNote: `Local time ${input.date} ${localTimeStr} occurs twice in ${input.timezone} (${earlierDt.toFormat("ZZZZ")} and ${laterDt.toFormat("ZZZZ")}); selected the ${dstPreference} occurrence (${chosen.toFormat("ZZZZ")}).`,
      };
    }
  }

  // 3. Normal unambiguous local time
  const utcDate = dt.toJSDate();
  return {
    utcDate,
    utcIso: utcDate.toISOString(),
    localDate: input.date,
    localTime: localTimeStr,
    resolvedLocalIso: dt.toISO() ?? utcDate.toISOString(),
    timezone: input.timezone,
    offsetMinutes: dt.offset,
    dstStatus: "normal",
    dstNote: null,
  };
}
