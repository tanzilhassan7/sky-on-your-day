export type DeepStarTuple = [number, number, number, number | null];

const STARS_DEEP_BIN_URL = "/data/stars-deep.bin";
const STRIDE_BYTES = 12;
const NULL_CI_SENTINEL = 32767;

/**
 * Decodes the packed 12-byte/star binary catalog produced by scripts/build-sky-data.ts:
 * Int32 LE (ra * 1e5), Int32 LE (dec * 1e5), Int16 LE (mag * 100), Int16 LE (ci * 100 | 32767).
 */
export function decodeDeepStarsBinary(buffer: ArrayBuffer): DeepStarTuple[] {
  const count = Math.floor(buffer.byteLength / STRIDE_BYTES);
  const view = new DataView(buffer);
  const stars: DeepStarTuple[] = new Array(count);

  for (let i = 0; i < count; i++) {
    const off = i * STRIDE_BYTES;
    const ra = view.getInt32(off, true) / 100_000;
    const dec = view.getInt32(off + 4, true) / 100_000;
    const mag = view.getInt16(off + 8, true) / 100;
    const ciRaw = view.getInt16(off + 10, true);
    const ci = ciRaw === NULL_CI_SENTINEL ? null : ciRaw / 100;
    stars[i] = [ra, dec, mag, ci];
  }

  return stars;
}

let cachedStars: DeepStarTuple[] | null = null;
let inflightPromise: Promise<DeepStarTuple[]> | null = null;

/**
 * Fetches and caches the mag <= 8.0 deep star binary catalog across all scene layers.
 */
export function loadDeepStars(): Promise<DeepStarTuple[]> {
  if (cachedStars) {
    return Promise.resolve(cachedStars);
  }
  if (!inflightPromise) {
    inflightPromise = fetch(STARS_DEEP_BIN_URL, { cache: "force-cache" })
      .then((res) => {
        if (!res.ok) {
          throw new Error(`Failed to fetch star catalog: ${res.status}`);
        }
        return res.arrayBuffer();
      })
      .then((buf) => {
        const decoded = decodeDeepStarsBinary(buf);
        cachedStars = decoded;
        return decoded;
      })
      .catch((err) => {
        inflightPromise = null;
        throw err;
      });
  }
  return inflightPromise;
}
