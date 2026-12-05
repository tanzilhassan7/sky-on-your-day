/**
 * Converts a Johnson B-V color index (ci) to an sRGB [r, g, b] triplet in [0, 1]
 * using Ballesteros' effective-temperature approximation and blackbody RGB mapping.
 */
export function bvToRgb(ci: number | null): [number, number, number] {
  const bv = ci === null || Number.isNaN(ci) ? 0.65 : Math.max(-0.4, Math.min(2.0, ci));

  // Ballesteros (2012) T_eff in Kelvin
  const t = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62));
  const temp = t / 100;

  let r: number;
  let g: number;
  let b: number;

  if (temp <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(temp) - 161.1195681661;
    b =
      temp <= 19
        ? 0
        : 138.5177312231 * Math.log(temp - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(temp - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(temp - 60, -0.0755148492);
    b = 255;
  }

  const clamp01 = (v: number) => Math.max(0, Math.min(255, v)) / 255;
  // Blend slightly toward neutral ivory so stars feel subtle & atlas-like, never neon
  const rawR = clamp01(r);
  const rawG = clamp01(g);
  const rawB = clamp01(b);
  const mix = 0.72;
  return [
    rawR * mix + (1 - mix) * 0.96,
    rawG * mix + (1 - mix) * 0.94,
    rawB * mix + (1 - mix) * 0.9,
  ];
}
