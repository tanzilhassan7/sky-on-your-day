"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import starsData from "@/data/stars.json";
import constellationsData from "@/data/constellations.json";
import milkyWayData from "@/data/milky-way.json";
import {
  applyRotationMatrix,
  computeSkyState,
  eqjFromRaDec,
  horizontalToAltAz,
  searchPlaces,
  type GeocodingResult,
  type ObserverLocation,
  type StarRecord,
} from "@/lib/astronomy";

const STARS = starsData as StarRecord[];

const DEFAULT_PLACE: ObserverLocation = {
  name: "London, England, United Kingdom",
  latitude: 51.5074,
  longitude: -0.1278,
  timezone: "Europe/London",
};

const emptySubscribe = () => () => {};

export default function DiagnosticView() {
  const [date, setDate] = useState("2024-06-21");
  const [time, setTime] = useState("21:00");
  const [place, setPlace] = useState<ObserverLocation>(DEFAULT_PLACE);
  const [query, setQuery] = useState("");
  const [searchResults, setSearchResults] = useState<GeocodingResult[]>([]);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);

  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  const skyComputation = useMemo(() => {
    if (!mounted) {
      return { sky: null, visibleStars: [], error: null as string | null };
    }
    try {
      const sky = computeSkyState({ date, time, place });

      // Compute brightest stars currently above the horizon
      const visibleStars: Array<{
        name: string;
        mag: number;
        alt: number;
        az: number;
      }> = [];
      for (const star of STARS) {
        const eqj = eqjFromRaDec(star.ra, star.dec);
        const hor = applyRotationMatrix(sky.rotEqjHor, eqj);
        const { altitudeDeg, azimuthDeg } = horizontalToAltAz(hor);
        if (altitudeDeg > 0 && visibleStars.length < 8) {
          visibleStars.push({
            name: star.proper ?? (star.hip ? `HIP ${star.hip}` : "Unnamed"),
            mag: star.mag,
            alt: altitudeDeg,
            az: azimuthDeg,
          });
        }
      }

      return { sky, visibleStars, error: null as string | null };
    } catch (err) {
      return {
        sky: null,
        visibleStars: [],
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }, [mounted, date, time, place]);

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault();
    setSearching(true);
    setSearchError(null);
    try {
      const results = await searchPlaces(query);
      setSearchResults(results);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : String(err));
    } finally {
      setSearching(false);
    }
  }

  const { sky, visibleStars, error } = skyComputation;

  return (
    <main style={{ padding: "16px", fontFamily: "monospace", fontSize: "13px" }}>
      <h1>The Sky on Your Day — Phase 1 Diagnostic</h1>
      <p>
        Datasets loaded: {STARS.length} stars (mag &lt;= 6.5),{" "}
        {constellationsData.length} constellation entries, {milkyWayData.length}{" "}
        Milky Way layers.
      </p>

      <section style={{ marginTop: "12px", marginBottom: "12px" }}>
        <label>
          Date:{" "}
          <input
            type="date"
            min="1900-01-01"
            max="2100-12-31"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>{" "}
        <label>
          Time:{" "}
          <input
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
          />
        </label>
        <form onSubmit={handleSearch} style={{ marginTop: "8px" }}>
          <label>
            Place search (Open-Meteo):{" "}
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="e.g. Tokyo"
            />
          </label>{" "}
          <button type="submit" disabled={searching}>
            {searching ? "Searching..." : "Search"}
          </button>
        </form>
        {searchError && <p>Search error: {searchError}</p>}
        {searchResults.length > 0 && (
          <ul>
            {searchResults.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => {
                    setPlace({
                      name: r.displayName,
                      latitude: r.latitude,
                      longitude: r.longitude,
                      timezone: r.timezone,
                      elevationMeters: r.elevation,
                    });
                    setSearchResults([]);
                  }}
                >
                  {r.displayName} ({r.latitude.toFixed(4)},{" "}
                  {r.longitude.toFixed(4)}, {r.timezone})
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {error && <p>Computation error: {error}</p>}

      {sky && (
        <div>
          <h2>Time &amp; Observer</h2>
          <pre>
            {JSON.stringify(
              {
                place: sky.observer.name,
                latitude: sky.observer.latitude,
                longitude: sky.observer.longitude,
                timezone: sky.time.timezone,
                localDate: sky.time.localDate,
                localTime: sky.time.localTime,
                utcIso: sky.time.utcIso,
                dstStatus: sky.time.dstStatus,
                dstNote: sky.time.dstNote,
                localSiderealTimeHours: Number(
                  sky.localSiderealTimeHours.toFixed(6)
                ),
                isDaytime: sky.isDaytime,
                polarisAltitudeDeg: Number(sky.polaris.altitudeDeg.toFixed(4)),
                polarisAzimuthDeg: Number(sky.polaris.azimuthDeg.toFixed(4)),
                polarisMinusLatDeg: Number(
                  (sky.polaris.altitudeDeg - sky.observer.latitude).toFixed(4)
                ),
                j2000PoleThree: sky.j2000PoleThree,
                poleOfDateThree: sky.poleOfDateThree,
              },
              null,
              2
            )}
          </pre>

          <h2>Sun &amp; Moon</h2>
          <pre>
            {JSON.stringify(
              {
                sun: {
                  altDeg: Number(sky.sun.altitudeDeg.toFixed(4)),
                  azDeg: Number(sky.sun.azimuthDeg.toFixed(4)),
                  raHours: Number(sky.sun.raHours.toFixed(4)),
                  decDeg: Number(sky.sun.decDeg.toFixed(4)),
                },
                moon: {
                  altDeg: Number(sky.moon.altitudeDeg.toFixed(4)),
                  azDeg: Number(sky.moon.azimuthDeg.toFixed(4)),
                  phaseName: sky.moon.phaseName,
                  phaseDeg: Number(sky.moon.phaseDeg.toFixed(2)),
                  illuminatedPct: Number(
                    (sky.moon.illuminatedFraction * 100).toFixed(1)
                  ),
                },
              },
              null,
              2
            )}
          </pre>

          <h2>Planets (Unrefracted)</h2>
          <table border={1} cellPadding={4}>
            <thead>
              <tr>
                <th>Body</th>
                <th>Alt (°)</th>
                <th>Az (°)</th>
                <th>RA (h)</th>
                <th>Dec (°)</th>
                <th>Mag</th>
                <th>Above Horizon</th>
              </tr>
            </thead>
            <tbody>
              {sky.planets.map((p) => (
                <tr key={p.name}>
                  <td>{p.name}</td>
                  <td>{p.altitudeDeg.toFixed(3)}</td>
                  <td>{p.azimuthDeg.toFixed(3)}</td>
                  <td>{p.raHours.toFixed(4)}</td>
                  <td>{p.decDeg.toFixed(4)}</td>
                  <td>{p.magnitude.toFixed(2)}</td>
                  <td>{String(p.aboveHorizon)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <h2>Brightest Stars Above Horizon</h2>
          <table border={1} cellPadding={4}>
            <thead>
              <tr>
                <th>Name</th>
                <th>Mag</th>
                <th>Alt (°)</th>
                <th>Az (°)</th>
              </tr>
            </thead>
            <tbody>
              {visibleStars.map((s) => (
                <tr key={s.name + s.mag}>
                  <td>{s.name}</td>
                  <td>{s.mag.toFixed(2)}</td>
                  <td>{s.alt.toFixed(3)}</td>
                  <td>{s.az.toFixed(3)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
