"use client";

import { useEffect, useId, useRef, useState } from "react";
import { DateTime } from "luxon";
import {
  DEFAULT_LOCAL_TIME,
  MAX_YEAR,
  MIN_YEAR,
  searchPlaces,
  type GeocodingResult,
  type ObserverLocation,
} from "@/lib/astronomy";

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

export interface SkyFormSubmitPayload {
  date: string;
  time: string;
  place: ObserverLocation;
  caption: string;
}

interface SkyInputFormProps {
  initialDate: string;
  initialTime: string;
  initialPlace: ObserverLocation;
  initialCaption: string;
  isExpanded: boolean;
  onToggleExpand: (expanded: boolean) => void;
  onSubmit: (payload: SkyFormSubmitPayload) => void;
}

function splitIsoDate(isoDate: string): {
  day: string;
  month: number;
  year: string;
} {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate);
  if (!match) {
    return { day: "05", month: 12, year: "2026" };
  }
  const monthNum = Math.max(1, Math.min(12, Number(match[2])));
  return {
    day: String(Number(match[3])).padStart(2, "0"),
    month: monthNum,
    year: match[1],
  };
}

export function formatDisplayDate(isoDate: string): string {
  const dt = DateTime.fromISO(isoDate);
  return dt.isValid ? dt.toFormat("dd LLL yyyy") : isoDate;
}

export default function SkyInputForm({
  initialDate,
  initialTime,
  initialPlace,
  initialCaption,
  isExpanded,
  onToggleExpand,
  onSubmit,
}: SkyInputFormProps) {
  const initialParts = splitIsoDate(initialDate);
  const [draftDay, setDraftDay] = useState(initialParts.day);
  const [draftMonth, setDraftMonth] = useState<number>(initialParts.month);
  const [draftYear, setDraftYear] = useState(initialParts.year);
  const [draftTime, setDraftTime] = useState(initialTime || DEFAULT_LOCAL_TIME);
  const [draftPlace, setDraftPlace] = useState<ObserverLocation>(initialPlace);
  const [draftCaption, setDraftCaption] = useState(initialCaption);

  const [placeQuery, setPlaceQuery] = useState(initialPlace.name);
  const [results, setResults] = useState<GeocodingResult[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);

  // Debounced Open-Meteo place search (only runs when user types >= 2 chars)
  useEffect(() => {
    const trimmed = placeQuery.trim();
    if (trimmed.length < 2 || trimmed === draftPlace.name) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      setDropdownOpen(true);
      try {
        const items = await searchPlaces(trimmed, {
          count: 7,
          signal: controller.signal,
        });
        if (!controller.signal.aborted) {
          setResults(items);
          setActiveIndex(items.length > 0 ? 0 : -1);
          setHasSearched(true);
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setSearchError(
            err instanceof Error
              ? err.message
              : "Location lookup failed. Try again."
          );
          setResults([]);
          setHasSearched(true);
        }
      } finally {
        if (!controller.signal.aborted) {
          setSearching(false);
        }
      }
    }, 280);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [placeQuery, draftPlace.name]);

  // Close suggestions when clicking outside
  useEffect(() => {
    const onDocPointerDown = (e: PointerEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDocPointerDown);
    return () => document.removeEventListener("pointerdown", onDocPointerDown);
  }, []);

  function selectPlace(item: GeocodingResult) {
    const chosen: ObserverLocation = {
      name: item.displayName,
      latitude: item.latitude,
      longitude: item.longitude,
      timezone: item.timezone,
      elevationMeters: item.elevation,
      country: item.country,
      admin1: item.admin1,
    };
    setDraftPlace(chosen);
    setPlaceQuery(item.displayName);
    setDropdownOpen(false);
    setActiveIndex(-1);
    setFormError(null);
  }

  function handlePlaceKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!dropdownOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      if (results.length > 0) {
        setDropdownOpen(true);
        setActiveIndex(0);
        e.preventDefault();
      }
      return;
    }

    if (!dropdownOpen) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) =>
        results.length === 0 ? -1 : (prev + 1) % results.length
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) =>
        results.length === 0
          ? -1
          : (prev - 1 + results.length) % results.length
      );
    } else if (e.key === "Enter" && activeIndex >= 0 && results[activeIndex]) {
      e.preventDefault();
      selectPlace(results[activeIndex]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setDropdownOpen(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    if (!/^\d{1,2}$/.test(draftDay.trim()) || !/^\d{4}$/.test(draftYear.trim())) {
      setFormError("Enter a valid day and 4-digit year (e.g. 20 Jul 1969).");
      return;
    }

    const dayNum = Number(draftDay.trim());
    const yearNum = Number(draftYear.trim());
    if (yearNum < MIN_YEAR || yearNum > MAX_YEAR) {
      setFormError(`Dates are supported between ${MIN_YEAR} and ${MAX_YEAR}.`);
      return;
    }

    const parsedDate = DateTime.fromObject({
      year: yearNum,
      month: draftMonth,
      day: dayNum,
    });
    const isoDate = parsedDate.toISODate();
    if (!parsedDate.isValid || !isoDate) {
      setFormError(
        `Enter a valid calendar date in ${MONTH_NAMES[draftMonth - 1]} ${yearNum}.`
      );
      return;
    }

    if (!/^\d{2}:\d{2}$/.test(draftTime)) {
      setFormError("Enter a valid local time (HH:MM).");
      return;
    }

    onSubmit({
      date: isoDate,
      time: draftTime,
      place: draftPlace,
      caption: draftCaption.trim(),
    });
  }

  const latLabel = `${Math.abs(draftPlace.latitude).toFixed(3)}° ${
    draftPlace.latitude >= 0 ? "N" : "S"
  }`;
  const lonLabel = `${Math.abs(draftPlace.longitude).toFixed(3)}° ${
    draftPlace.longitude >= 0 ? "E" : "W"
  }`;

  if (!isExpanded) {
    return (
      <div className="pointer-events-auto w-full border border-[#B89B5E]/35 bg-[#07080C]/92 px-4 py-3 sm:max-w-[340px]">
        <div className="flex items-baseline justify-between gap-4 border-b border-[#EDE6D6]/15 pb-2">
          <h1 className="font-serif text-[22px] leading-none tracking-tight text-[#EDE6D6]">
            What was <span className="whitespace-nowrap">above you?</span>
          </h1>
          <button
            type="button"
            onClick={() => onToggleExpand(true)}
            className="cursor-pointer font-mono text-[11px] uppercase tracking-[0.16em] text-[#B89B5E] hover:text-[#EDE6D6]"
          >
            Edit
          </button>
        </div>
        <div className="mt-2 font-mono text-[11px] leading-relaxed text-[#EDE6D6]/80">
          <div>{initialPlace.name}</div>
          <div className="text-[#B89B5E]">
            {formatDisplayDate(initialDate)} · {initialTime} ({initialPlace.timezone})
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="pointer-events-auto max-h-[calc(100dvh-84px)] w-full overflow-y-auto overscroll-contain border border-[#B89B5E]/40 bg-[#07080C]/94 p-4 text-[#EDE6D6] sm:max-h-[calc(100dvh-32px)] sm:w-[352px] sm:p-5"
    >
      <div className="flex items-start justify-between gap-3 border-b border-[#B89B5E]/30 pb-3">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-[#B89B5E]">
            Observatory Chart
          </div>
          <h1 className="mt-1 font-serif text-[32px] leading-[1.04] tracking-tight text-[#EDE6D6]">
            What was{" "}
            <span className="whitespace-nowrap">above you?</span>
          </h1>
        </div>
        <button
          type="button"
          onClick={() => onToggleExpand(false)}
          aria-label="Collapse observation form"
          className="cursor-pointer border border-[#EDE6D6]/20 px-2 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-[#EDE6D6]/75 hover:border-[#B89B5E] hover:text-[#B89B5E]"
        >
          Hide
        </button>
      </div>

      <form onSubmit={handleSubmit} className="mt-4 space-y-3.5" noValidate>
        <fieldset>
          <legend className="block font-mono text-[10px] uppercase tracking-[0.16em] text-[#EDE6D6]/70">
            Date ({MIN_YEAR}–{MAX_YEAR})
          </legend>
          <div className="mt-1 grid grid-cols-[62px_1fr_82px] gap-2">
            <div>
              <label htmlFor="sky-date-day" className="sr-only">
                Day
              </label>
              <input
                id="sky-date-day"
                type="text"
                inputMode="numeric"
                maxLength={2}
                placeholder="DD"
                aria-label="Day"
                value={draftDay}
                onChange={(e) => {
                  setDraftDay(e.target.value.replace(/[^\d]/g, ""));
                  setFormError(null);
                }}
                className="w-full border border-[#EDE6D6]/25 bg-[#0E1424] px-2.5 py-1.5 text-center font-mono text-base text-[#EDE6D6] focus:border-[#B89B5E] focus:outline-none sm:text-xs"
                required
              />
            </div>

            <div>
              <label htmlFor="sky-date-month" className="sr-only">
                Month
              </label>
              <select
                id="sky-date-month"
                aria-label="Month"
                value={draftMonth}
                onChange={(e) => {
                  setDraftMonth(Number(e.target.value));
                  setFormError(null);
                }}
                className="w-full border border-[#EDE6D6]/25 bg-[#0E1424] px-2.5 py-1.5 font-mono text-base text-[#EDE6D6] focus:border-[#B89B5E] focus:outline-none sm:text-xs"
              >
                {MONTH_NAMES.map((label, idx) => (
                  <option key={label} value={idx + 1}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="sky-date-year" className="sr-only">
                Year
              </label>
              <input
                id="sky-date-year"
                type="text"
                inputMode="numeric"
                maxLength={4}
                placeholder="YYYY"
                aria-label="Year"
                value={draftYear}
                onChange={(e) => {
                  setDraftYear(e.target.value.replace(/[^\d]/g, ""));
                  setFormError(null);
                }}
                className="w-full border border-[#EDE6D6]/25 bg-[#0E1424] px-2.5 py-1.5 text-center font-mono text-base text-[#EDE6D6] focus:border-[#B89B5E] focus:outline-none sm:text-xs"
                required
              />
            </div>
          </div>
        </fieldset>

        <div>
          <label
            htmlFor="sky-time"
            className="block font-mono text-[10px] uppercase tracking-[0.16em] text-[#EDE6D6]/70"
          >
            Local Time
          </label>
          <input
            id="sky-time"
            type="time"
            value={draftTime}
            onChange={(e) => {
              setDraftTime(e.target.value);
              setFormError(null);
            }}
            className="mt-1 w-full border border-[#EDE6D6]/25 bg-[#0E1424] px-2.5 py-1.5 font-mono text-base text-[#EDE6D6] focus:border-[#B89B5E] focus:outline-none sm:text-xs"
            required
          />
        </div>

        <div className="relative">
          <label
            htmlFor="sky-place"
            className="block font-mono text-[10px] uppercase tracking-[0.16em] text-[#EDE6D6]/70"
          >
            Place
          </label>
          <input
            id="sky-place"
            type="text"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={dropdownOpen}
            aria-controls={listboxId}
            aria-activedescendant={
              activeIndex >= 0 ? `${listboxId}-opt-${activeIndex}` : undefined
            }
            value={placeQuery}
            onChange={(e) => {
              const val = e.target.value;
              setPlaceQuery(val);
              setFormError(null);
              if (val.trim().length < 2) {
                setResults([]);
                setSearching(false);
                setSearchError(null);
                setHasSearched(false);
                setDropdownOpen(false);
              }
            }}
            onFocus={(e) => {
              e.currentTarget.scrollIntoView({ block: "nearest", behavior: "smooth" });
              if (results.length > 0 || searchError || searching) {
                setDropdownOpen(true);
              }
            }}
            onKeyDown={handlePlaceKeyDown}
            placeholder="Search city or town..."
            autoComplete="off"
            className="mt-1 w-full border border-[#EDE6D6]/25 bg-[#0E1424] px-2.5 py-1.5 font-mono text-base text-[#EDE6D6] placeholder:text-[#EDE6D6]/40 focus:border-[#B89B5E] focus:outline-none sm:text-xs"
          />

          {dropdownOpen && (
            <div
              id={listboxId}
              role="listbox"
              aria-label="Place suggestions"
              className="absolute left-0 right-0 top-full z-40 mt-1 max-h-48 overflow-y-auto border border-[#B89B5E]/50 bg-[#07080C]"
            >
              {searching && (
                <div className="px-3 py-2 font-mono text-[11px] text-[#B89B5E]">
                  Searching coordinates...
                </div>
              )}

              {!searching && searchError && (
                <div
                  role="alert"
                  className="px-3 py-2 font-mono text-[11px] text-[#EDE6D6]/85"
                >
                  {searchError}
                </div>
              )}

              {!searching && !searchError && hasSearched && results.length === 0 && (
                <div className="px-3 py-2 font-mono text-[11px] text-[#EDE6D6]/65">
                  No matching places found.
                </div>
              )}

              {!searching &&
                results.map((item, idx) => {
                  const active = idx === activeIndex;
                  return (
                    <button
                      key={item.id}
                      id={`${listboxId}-opt-${idx}`}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => selectPlace(item)}
                      className={`block w-full cursor-pointer border-b border-[#EDE6D6]/10 px-3 py-2 text-left font-mono text-[11px] last:border-b-0 ${
                        active
                          ? "bg-[#0E1424] text-[#B89B5E]"
                          : "bg-transparent text-[#EDE6D6]"
                      }`}
                    >
                      <div className="truncate">{item.displayName}</div>
                      <div className="mt-0.5 text-[10px] text-[#EDE6D6]/55">
                        {item.latitude.toFixed(2)}°, {item.longitude.toFixed(2)}° ·{" "}
                        {item.timezone}
                      </div>
                    </button>
                  );
                })}
            </div>
          )}

          <div className="mt-1.5 flex items-center justify-between gap-2 font-mono text-[10px] text-[#EDE6D6]/60">
            <span className="truncate">
              {latLabel}, {lonLabel}
            </span>
            <span className="shrink-0">{draftPlace.timezone}</span>
          </div>
        </div>

        <div>
          <label
            htmlFor="sky-caption"
            className="block font-mono text-[10px] uppercase tracking-[0.16em] text-[#EDE6D6]/70"
          >
            Inscription (Optional)
          </label>
          <input
            id="sky-caption"
            type="text"
            maxLength={240}
            value={draftCaption}
            onChange={(e) => setDraftCaption(e.target.value)}
            onFocus={(e) =>
              e.currentTarget.scrollIntoView({
                block: "nearest",
                behavior: "smooth",
              })
            }
            placeholder="e.g. A winter evening"
            className="mt-1 w-full border border-[#EDE6D6]/25 bg-[#0E1424] px-2.5 py-1.5 font-mono text-base text-[#EDE6D6] placeholder:text-[#EDE6D6]/35 focus:border-[#B89B5E] focus:outline-none sm:text-xs"
          />
        </div>

        {formError && (
          <div
            role="alert"
            className="border border-[#B89B5E]/70 bg-[#0E1424] px-2.5 py-2 font-mono text-[11px] text-[#EDE6D6]"
          >
            {formError}
          </div>
        )}

        <button
          type="submit"
          className="w-full cursor-pointer border border-[#B89B5E] bg-[#B89B5E]/15 px-3 py-2 font-mono text-xs uppercase tracking-[0.18em] text-[#EDE6D6] transition-colors hover:bg-[#B89B5E]/28"
        >
          Chart this sky
        </button>
      </form>
    </div>
  );
}
