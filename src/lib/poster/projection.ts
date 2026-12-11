import { DEG2RAD, type Vec3 } from "@/lib/astronomy";

export interface StereographicPoint {
  /** Normalized horizontal coordinate in [-1, 1]: East is LEFT (-1), West is RIGHT (+1) */
  nx: number;
  /** Normalized vertical coordinate in [-1, 1]: North is TOP (-1), South is BOTTOM (+1) */
  ny: number;
  /** Normalized radial distance from zenith [0, 1] */
  r: number;
}

/**
 * Projects a Three.js horizontal-space unit vector (East=+X, Zenith=+Y, South=+Z)
 * onto a circular stereographic chart viewed looking up from the ground:
 *   Zenith (y = +1) -> center (0, 0)
 *   Horizon (y = 0) -> rim (r = 1)
 *   North (z = -1)  -> top (ny = -1)
 *   East  (x = +1)  -> LEFT (nx = -1)
 *   South (z = +1)  -> bottom (ny = +1)
 *   West  (x = -1)  -> right (nx = +1)
 *
 * Returns null when the direction lies below the horizon (y < 0).
 */
export function projectHorizontalToStereographic(
  three: Vec3,
  minAltitudeSin = -0.002
): StereographicPoint | null {
  const len = Math.hypot(three.x, three.y, three.z);
  if (len < 1e-12) return null;
  const x = three.x / len;
  const y = three.y / len;
  const z = three.z / len;

  if (y < minAltitudeSin) {
    return null;
  }

  const denom = 1 + Math.max(0, y);
  const nx = -x / denom;
  const ny = z / denom;
  const r = Math.hypot(nx, ny);

  return { nx, ny, r };
}

/**
 * Projects astronomical (azimuthDeg, altitudeDeg) directly onto the looking-up
 * stereographic disc:
 *   r = tan((90 - alt) / 2), nx = -r * sin(az), ny = -r * cos(az).
 * Returns null if below the horizon (altitudeDeg < 0).
 */
export function projectAltAzToStereographic(
  azimuthDeg: number,
  altitudeDeg: number
): StereographicPoint | null {
  if (altitudeDeg < 0) return null;
  const zenithDistRad = (90 - altitudeDeg) * DEG2RAD;
  const azRad = azimuthDeg * DEG2RAD;
  const r = Math.tan(zenithDistRad * 0.5);
  return {
    nx: -r * Math.sin(azRad),
    ny: -r * Math.cos(azRad),
    r,
  };
}

/**
 * Converts normalized stereographic coords (nx, ny) to 2D canvas pixels centered
 * at (cx, cy) with horizon radius `radiusPx`.
 */
export function stereographicToCanvasPx(
  pt: StereographicPoint,
  cx: number,
  cy: number,
  radiusPx: number
): { x: number; y: number } {
  return {
    x: cx + pt.nx * radiusPx,
    y: cy + pt.ny * radiusPx,
  };
}
