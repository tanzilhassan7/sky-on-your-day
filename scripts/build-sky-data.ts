import fs from "node:fs";
import path from "node:path";

const CACHE_DIR = path.resolve(process.cwd(), ".cache/raw-data");
const OUT_DIR = path.resolve(process.cwd(), "src/data");

const SOURCES = {
  hygCsv:
    "https://raw.githubusercontent.com/astronexus/HYG-Database/master/hyg/CURRENT/hygdata_v41.csv",
  constellationsLines:
    "https://raw.githubusercontent.com/ofrohn/d3-celestial/master/data/constellations.lines.json",
  constellationsMeta:
    "https://raw.githubusercontent.com/ofrohn/d3-celestial/master/data/constellations.json",
  milkyWay:
    "https://raw.githubusercontent.com/ofrohn/d3-celestial/master/data/mw.json",
};

export interface RawStarRecord {
  ra: number; // hours [0, 24)
  dec: number; // degrees [-90, 90]
  mag: number; // apparent visual magnitude <= 6.5
  ci: number | null; // B-V color index
  proper: string | null;
  hip: number | null;
}

export interface ConstellationDataRecord {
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

interface HygCatalogStar extends RawStarRecord {
  con: string;
  bayer: string;
  bf: string;
}

const BAYER_NAMES: Record<string, string> = {
  Alp: "Alpha",
  Bet: "Beta",
  Gam: "Gamma",
  Del: "Delta",
  Eps: "Epsilon",
  Zet: "Zeta",
  Eta: "Eta",
  The: "Theta",
  Iot: "Iota",
  Kap: "Kappa",
  Lam: "Lambda",
  Mu: "Mu",
  Nu: "Nu",
  Xi: "Xi",
  Omi: "Omicron",
  Pi: "Pi",
  Rho: "Rho",
  Sig: "Sigma",
  Tau: "Tau",
  Ups: "Upsilon",
  Phi: "Phi",
  Chi: "Chi",
  Psi: "Psi",
  Ome: "Omega",
};

function formatHygStarName(star: HygCatalogStar): string {
  if (star.proper) return star.proper;
  if (star.bayer) {
    const cleanBayer = star.bayer.replace(/-\d+$/, "");
    const greek = BAYER_NAMES[cleanBayer] ?? cleanBayer;
    return `${greek} ${star.con}`.trim();
  }
  if (star.bf) return star.bf.replace(/\s+/g, " ").trim();
  if (star.hip) return `HIP ${star.hip}`;
  return `${star.con} Star`;
}

export interface MilkyWayLayerRecord {
  id: string;
  polygons: [number, number][][][]; // MultiPolygon rings of [raDeg in [0,360), decDeg]
}

/**
 * Converts d3-celestial longitudes (-180..180) to [0, 360) by adding 360 to negative values.
 */
export function toPositiveRaDeg(lonDeg: number): number {
  const shifted = lonDeg < 0 ? lonDeg + 360 : lonDeg;
  const wrapped = ((shifted % 360) + 360) % 360;
  return Number(wrapped.toFixed(6));
}

/**
 * Splits a [raDeg, decDeg] polyline whenever a segment crosses the 0/360 RA seam
 * (|deltaRA| > 180) by linearly interpolating declination at the 0/360 crossing.
 * Spherical 3D conversion does not need splitting, but 2D RA/Dec consumers benefit from
 * clean seam-free polylines while preserving exact endpoints.
 */
export function splitPolylineAtRaSeam(
  polyline: [number, number][]
): [number, number][][] {
  if (polyline.length < 2) return [];
  const result: [number, number][][] = [];
  let current: [number, number][] = [polyline[0]];

  for (let i = 0; i < polyline.length - 1; i++) {
    const [ra1, dec1] = polyline[i];
    const [ra2, dec2] = polyline[i + 1];
    const diff = ra2 - ra1;

    if (Math.abs(diff) <= 180) {
      current.push([ra2, dec2]);
      continue;
    }

    // Segment crosses the 0/360 boundary via shortest arc
    if (diff > 180) {
      // Wrapped backward across 0 -> 360 (e.g., ra1=5 -> ra2=355, true delta = -10)
      const ra2Unwrapped = ra2 - 360;
      const t = (0 - ra1) / (ra2Unwrapped - ra1);
      const decAtSeam = Number((dec1 + t * (dec2 - dec1)).toFixed(6));
      current.push([0, decAtSeam]);
      result.push(current);
      current = [
        [360, decAtSeam],
        [ra2, dec2],
      ];
    } else {
      // Wrapped forward across 360 -> 0 (e.g., ra1=355 -> ra2=5, true delta = +10)
      const ra2Unwrapped = ra2 + 360;
      const t = (360 - ra1) / (ra2Unwrapped - ra1);
      const decAtSeam = Number((dec1 + t * (dec2 - dec1)).toFixed(6));
      current.push([360, decAtSeam]);
      result.push(current);
      current = [
        [0, decAtSeam],
        [ra2, dec2],
      ];
    }
  }

  if (current.length >= 2) {
    result.push(current);
  }
  return result;
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      fields.push(current);
      current = "";
    } else {
      current += ch;
    }
  }
  fields.push(current);
  return fields;
}

async function ensureCachedFile(filename: string, url: string): Promise<string> {
  const filePath = path.join(CACHE_DIR, filename);
  if (fs.existsSync(filePath)) {
    return fs.readFileSync(filePath, "utf8");
  }
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  console.log(`Downloading ${filename} from ${url}...`);
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${url}: ${res.status} ${res.statusText}`);
  }
  const text = await res.text();
  fs.writeFileSync(filePath, text, "utf8");
  return text;
}

function parseHygStars(csvText: string, maxMag: number): HygCatalogStar[] {
  const lines = csvText.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) throw new Error("HYG CSV is empty");

  const header = parseCsvLine(lines[0]).map((h) => h.trim());
  const idxId = header.indexOf("id");
  const idxHip = header.indexOf("hip");
  const idxProper = header.indexOf("proper");
  const idxRa = header.indexOf("ra");
  const idxDec = header.indexOf("dec");
  const idxMag = header.indexOf("mag");
  const idxCi = header.indexOf("ci");
  const idxCon = header.indexOf("con");
  const idxBayer = header.indexOf("bayer");
  const idxBf = header.indexOf("bf");

  if (
    idxId === -1 ||
    idxHip === -1 ||
    idxProper === -1 ||
    idxRa === -1 ||
    idxDec === -1 ||
    idxMag === -1 ||
    idxCi === -1 ||
    idxCon === -1
  ) {
    throw new Error("Missing expected HYG columns");
  }

  const stars: HygCatalogStar[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    const id = Number(cols[idxId]);
    // Drop the Sun (id 0)
    if (id === 0 || Number.isNaN(id)) continue;

    const mag = Number(cols[idxMag]);
    if (Number.isNaN(mag) || mag > maxMag) continue;

    const ra = Number(cols[idxRa]);
    const dec = Number(cols[idxDec]);
    if (Number.isNaN(ra) || Number.isNaN(dec)) continue;

    const ciRaw = cols[idxCi]?.trim();
    const ci = ciRaw && !Number.isNaN(Number(ciRaw)) ? Number(Number(ciRaw).toFixed(3)) : null;

    const properRaw = cols[idxProper]?.trim();
    const proper = properRaw && properRaw.length > 0 ? properRaw : null;

    const hipRaw = cols[idxHip]?.trim();
    const hip =
      hipRaw && !Number.isNaN(Number(hipRaw)) && Number(hipRaw) > 0
        ? Math.trunc(Number(hipRaw))
        : null;

    stars.push({
      ra: Number(ra.toFixed(6)),
      dec: Number(dec.toFixed(6)),
      mag: Number(mag.toFixed(3)),
      ci,
      proper,
      hip,
      con: (cols[idxCon] ?? "").trim(),
      bayer: idxBayer >= 0 ? (cols[idxBayer] ?? "").trim() : "",
      bf: idxBf >= 0 ? (cols[idxBf] ?? "").trim() : "",
    });
  }

  // Sort brightest first for deterministic output and fast brightest-star lookup
  stars.sort((a, b) => a.mag - b.mag);
  return stars;
}

function buildStars(csvText: string, maxMag: number): RawStarRecord[] {
  return parseHygStars(csvText, maxMag).map(({ ra, dec, mag, ci, proper, hip }) => ({
    ra,
    dec,
    mag,
    ci,
    proper,
    hip,
  }));
}

interface CelestialLinesFeature {
  id: string;
  properties: { rank?: string | number };
  geometry: {
    type: "MultiLineString";
    coordinates: [number, number][][];
  };
}

interface CelestialMetaFeature {
  id: string;
  properties: {
    name?: string;
    en?: string;
    desig?: string;
    rank?: string | number;
  };
  geometry: {
    type: "Point";
    coordinates: [number, number];
  };
}

interface MilkyWayFeature {
  id: string;
  geometry: {
    type: "MultiPolygon";
    coordinates: [number, number][][][];
  };
}

function meanLonLat(coords: [number, number][][]): [number, number] {
  let sumRa = 0;
  let sumDec = 0;
  let count = 0;
  for (const poly of coords) {
    for (const [lon, lat] of poly) {
      sumRa += toPositiveRaDeg(lon);
      sumDec += lat;
      count++;
    }
  }
  return count > 0 ? [sumRa / count, sumDec / count] : [0, 0];
}

function sphericalDotRad(
  ra1Deg: number,
  dec1Deg: number,
  ra2Deg: number,
  dec2Deg: number
): number {
  const toRad = Math.PI / 180;
  const r1 = ra1Deg * toRad;
  const d1 = dec1Deg * toRad;
  const r2 = ra2Deg * toRad;
  const d2 = dec2Deg * toRad;
  return (
    Math.cos(d1) * Math.cos(r1) * Math.cos(d2) * Math.cos(r2) +
    Math.cos(d1) * Math.sin(r1) * Math.cos(d2) * Math.sin(r2) +
    Math.sin(d1) * Math.sin(d2)
  );
}

function buildConstellations(
  linesJson: string,
  metaJson: string,
  hygStars: HygCatalogStar[]
): ConstellationDataRecord[] {
  const linesFc = JSON.parse(linesJson) as { features: CelestialLinesFeature[] };
  const metaFc = JSON.parse(metaJson) as { features: CelestialMetaFeature[] };

  // Group metadata features by id (Ser appears twice: Caput & Cauda)
  const metaById = new Map<string, CelestialMetaFeature[]>();
  for (const feat of metaFc.features) {
    const arr = metaById.get(feat.id) ?? [];
    arr.push(feat);
    metaById.set(feat.id, arr);
  }

  const starsByCon = new Map<string, HygCatalogStar[]>();
  for (const s of hygStars) {
    if (!s.con) continue;
    const key = s.con.toLowerCase();
    const list = starsByCon.get(key) ?? [];
    list.push(s);
    starsByCon.set(key, list);
  }

  const seenIds = new Map<string, number>();
  const output: ConstellationDataRecord[] = [];

  for (const feat of linesFc.features) {
    const count = (seenIds.get(feat.id) ?? 0) + 1;
    seenIds.set(feat.id, count);

    const metaCandidates = metaById.get(feat.id) ?? [];
    let matchedMeta = metaCandidates[0];
    if (metaCandidates.length > 1) {
      // Match Serpens Caput vs Cauda by closest center to polyline mean
      const [mRa, mDec] = meanLonLat(feat.geometry.coordinates);
      let bestDist = Infinity;
      for (const candidate of metaCandidates) {
        const cRa = toPositiveRaDeg(candidate.geometry.coordinates[0]);
        const cDec = candidate.geometry.coordinates[1];
        const dRa = Math.min(Math.abs(cRa - mRa), 360 - Math.abs(cRa - mRa));
        const d2 = dRa * dRa + (cDec - mDec) * (cDec - mDec);
        if (d2 < bestDist) {
          bestDist = d2;
          matchedMeta = candidate;
        }
      }
    }

    const uniqueId =
      metaCandidates.length > 1 ? `${feat.id}-${count}` : feat.id;
    const name =
      matchedMeta?.properties.name ||
      matchedMeta?.properties.en ||
      feat.id;
    const desig = matchedMeta?.properties.desig || feat.id;
    const rank = Number(
      matchedMeta?.properties.rank ?? feat.properties?.rank ?? 3
    );

    const center: [number, number] = matchedMeta
      ? [
          toPositiveRaDeg(matchedMeta.geometry.coordinates[0]),
          Number(matchedMeta.geometry.coordinates[1].toFixed(4)),
        ]
      : [0, 0];

    const convertedPolylines: [number, number][][] = [];
    for (const polyline of feat.geometry.coordinates) {
      const positivePoly: [number, number][] = polyline.map(([lon, lat]) => [
        toPositiveRaDeg(lon),
        Number(lat.toFixed(6)),
      ]);
      // Preserve clean segments across the 0/360 seam
      const split = splitPolylineAtRaSeam(positivePoly);
      convertedPolylines.push(...split);
    }

    // Determine brightest star from HYG catalog for this constellation (disambiguating split constellations like Serpens)
    const candidates = starsByCon.get(desig.toLowerCase()) ?? [];
    let bestStar: HygCatalogStar | undefined;
    if (metaCandidates.length > 1 && candidates.length > 0) {
      const siblingCenters = metaCandidates.map((c) => [
        toPositiveRaDeg(c.geometry.coordinates[0]),
        c.geometry.coordinates[1],
      ]);
      bestStar = candidates.find((s) => {
        const sRaDeg = s.ra * 15;
        let bestIdx = 0;
        let bestDot = -2;
        for (let idx = 0; idx < siblingCenters.length; idx++) {
          const d = sphericalDotRad(
            sRaDeg,
            s.dec,
            siblingCenters[idx][0],
            siblingCenters[idx][1]
          );
          if (d > bestDot) {
            bestDot = d;
            bestIdx = idx;
          }
        }
        return metaCandidates[bestIdx] === matchedMeta;
      });
    } else {
      bestStar = candidates[0];
    }

    output.push({
      id: uniqueId,
      desig,
      name,
      rank,
      center,
      lines: convertedPolylines,
      brightestStar: bestStar
        ? {
            name: formatHygStarName(bestStar),
            mag: Number(bestStar.mag.toFixed(2)),
          }
        : null,
    });
  }

  return output;
}

function buildMilkyWay(mwJson: string): MilkyWayLayerRecord[] {
  const mwFc = JSON.parse(mwJson) as { features: MilkyWayFeature[] };
  return mwFc.features.map((feat) => ({
    id: feat.id,
    polygons: feat.geometry.coordinates.map((polygon) =>
      polygon.map((ring) =>
        ring.map(([lon, lat]) => [
          toPositiveRaDeg(lon),
          Number(lat.toFixed(4)),
        ])
      )
    ),
  }));
}

async function main() {
  const [hygCsv, linesJson, metaJson, mwJson] = await Promise.all([
    ensureCachedFile("hygdata_v41.csv", SOURCES.hygCsv),
    ensureCachedFile("constellations.lines.json", SOURCES.constellationsLines),
    ensureCachedFile("constellations.json", SOURCES.constellationsMeta),
    ensureCachedFile("mw.json", SOURCES.milkyWay),
  ]);

  const stars = buildStars(hygCsv, 6.5);
  const deepStarsRaw = buildStars(hygCsv, 8.0);
  const deepStarsTuples: [number, number, number, number | null][] =
    deepStarsRaw.map((s) => [
      Number(s.ra.toFixed(5)),
      Number(s.dec.toFixed(5)),
      Number(s.mag.toFixed(2)),
      s.ci !== null ? Number(s.ci.toFixed(2)) : null,
    ]);

  // Minimal bright-star set (mag <= 2.3 + Polaris/Kochab) for zero-wait frame-0 trails & labels
  const brightSubset = stars.filter(
    (s) => s.mag <= 2.3 || s.hip === 11767 || s.hip === 72607
  );

  // Pack mag <= 8.0 catalog into 12-byte/star little-endian binary (0.00001h / 0.00001° precision)
  const binBuf = Buffer.allocUnsafe(deepStarsTuples.length * 12);
  for (let i = 0; i < deepStarsTuples.length; i++) {
    const [ra, dec, mag, ci] = deepStarsTuples[i];
    const off = i * 12;
    binBuf.writeInt32LE(Math.round(ra * 100_000), off);
    binBuf.writeInt32LE(Math.round(dec * 100_000), off + 4);
    binBuf.writeInt16LE(Math.round(mag * 100), off + 8);
    binBuf.writeInt16LE(ci !== null ? Math.round(ci * 100) : 32767, off + 10);
  }

  const hygStars = parseHygStars(hygCsv, 6.5);
  const constellations = buildConstellations(linesJson, metaJson, hygStars);
  const milkyWay = buildMilkyWay(mwJson);

  const publicDataDir = path.resolve(process.cwd(), "public/data");
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(publicDataDir, { recursive: true });
  fs.writeFileSync(
    path.join(OUT_DIR, "stars.json"),
    JSON.stringify(stars),
    "utf8"
  );
  fs.writeFileSync(
    path.join(OUT_DIR, "bright-stars.json"),
    JSON.stringify(brightSubset),
    "utf8"
  );
  fs.writeFileSync(
    path.join(OUT_DIR, "stars-deep.json"),
    JSON.stringify(deepStarsTuples),
    "utf8"
  );
  fs.writeFileSync(path.join(publicDataDir, "stars-deep.bin"), binBuf);
  fs.writeFileSync(
    path.join(OUT_DIR, "constellations.json"),
    JSON.stringify(constellations),
    "utf8"
  );
  fs.writeFileSync(
    path.join(OUT_DIR, "milky-way.json"),
    JSON.stringify(milkyWay),
    "utf8"
  );

  console.log(
    `Exported ${stars.length} bright stars (mag<=6.5), ${brightSubset.length} frame-0 bright stars, ${deepStarsTuples.length} deep stars (mag<=8.0 JSON + ${binBuf.length}B .bin), ${constellations.length} constellation entries, and ${milkyWay.length} Milky Way layers.`
  );
}

const isDirectRun =
  typeof process !== "undefined" &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(import.meta.filename);

if (isDirectRun) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
