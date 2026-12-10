export type TwilightRegime =
  | "daylight"
  | "civil"
  | "nautical"
  | "astronomical"
  | "dark";

export interface TwilightStateInfo {
  regime: TwilightRegime;
  label: string;
}

export interface SkyTwilightRenderParams {
  regime: TwilightRegime;
  label: string;
  /** Effective solar altitude used for visibility (shifts to dark if user forces stars in daylight) */
  effectiveSunAltDeg: number;
  /** 0 = night, 1 = full daylight */
  daylightMix: number;
  /** 0..1 overall star visibility scale */
  starOpacity: number;
  /** Post-extinction magnitude limit where stars begin fading out */
  starMagLimit: number;
  /** 0..1 Milky Way visibility (fades in only past about -15 deg) */
  milkyWayOpacity: number;
  /** Whether stars should be rendered */
  showStars: boolean;
  /** Whether planets should be rendered */
  showPlanets: boolean;
  /** Zenith sky color [r, g, b] linear-ish sRGB [0..1] */
  zenithColor: [number, number, number];
  /** Mid-sky color [r, g, b] */
  midSkyColor: [number, number, number];
  /** Horizon sky color [r, g, b] */
  horizonColor: [number, number, number];
  /** Solar azimuth twilight/daylight scatter color [r, g, b] */
  solarGlowColor: [number, number, number];
  /** Strength of solar-azimuth glow */
  solarGlowStrength: number;
  /** Far/mid/near ridge crest & base tint blend toward daytime haze [0..1] */
  ridgeDayTint: number;
}

interface ColorStop {
  sunAlt: number;
  zenith: [number, number, number];
  mid: [number, number, number];
  horizon: [number, number, number];
  solarGlow: [number, number, number];
  solarStrength: number;
  dayTint: number;
}

function srgbChannelToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function hexRgb(hex: string): [number, number, number] {
  const clean = hex.replace("#", "");
  const n = parseInt(clean, 16);
  return [
    srgbChannelToLinear(((n >> 16) & 0xff) / 255),
    srgbChannelToLinear(((n >> 8) & 0xff) / 255),
    srgbChannelToLinear((n & 0xff) / 255),
  ];
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpRgb(
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

const COLOR_STOPS: ColorStop[] = [
  {
    // Full dark (< -18 deg): preserves approved Phase 3 night sky palette
    sunAlt: -18,
    zenith: hexRgb("#040509"),
    mid: hexRgb("#070B14"),
    horizon: hexRgb("#111A2D"),
    solarGlow: hexRgb("#4A3022"),
    solarStrength: 0.0,
    dayTint: 0.0,
  },
  {
    // Mid-astronomical (-15 deg): Milky Way begins emerging, faint horizon indigo
    sunAlt: -15,
    zenith: hexRgb("#05070E"),
    mid: hexRgb("#09101E"),
    horizon: hexRgb("#16233B"),
    solarGlow: hexRgb("#5E3D2F"),
    solarStrength: 0.12,
    dayTint: 0.05,
  },
  {
    // Nautical / astronomical boundary (-12 deg)
    sunAlt: -12,
    zenith: hexRgb("#070D1D"),
    mid: hexRgb("#101D38"),
    horizon: hexRgb("#23385C"),
    solarGlow: hexRgb("#804E3B"),
    solarStrength: 0.28,
    dayTint: 0.14,
  },
  {
    // Civil / nautical boundary (-6 deg)
    sunAlt: -6,
    zenith: hexRgb("#0E1D3B"),
    mid: hexRgb("#1E3866"),
    horizon: hexRgb("#3F5F8E"),
    solarGlow: hexRgb("#B86B44"),
    solarStrength: 0.62,
    dayTint: 0.36,
  },
  {
    // Horizon / bright dusk (0 deg)
    sunAlt: 0,
    zenith: hexRgb("#1A3564"),
    mid: hexRgb("#325A94"),
    horizon: hexRgb("#6388B5"),
    solarGlow: hexRgb("#DE8952"),
    solarStrength: 0.92,
    dayTint: 0.68,
  },
  {
    // Clear daylight (> +12 deg)
    sunAlt: 15,
    zenith: hexRgb("#204B85"),
    mid: hexRgb("#3D73AE"),
    horizon: hexRgb("#7CA9D4"),
    solarGlow: hexRgb("#F2DFB6"),
    solarStrength: 0.95,
    dayTint: 1.0,
  },
];

export function getTwilightStateInfo(sunAltitudeDeg: number): TwilightStateInfo {
  if (sunAltitudeDeg > 0) {
    return { regime: "daylight", label: "Daylight" };
  }
  if (sunAltitudeDeg >= -6) {
    return { regime: "civil", label: "Civil Twilight" };
  }
  if (sunAltitudeDeg >= -12) {
    return { regime: "nautical", label: "Nautical Twilight" };
  }
  if (sunAltitudeDeg >= -18) {
    return { regime: "astronomical", label: "Astronomical Twilight" };
  }
  return { regime: "dark", label: "Full Dark" };
}

function sampleSkyPalette(sunAltDeg: number) {
  if (sunAltDeg <= COLOR_STOPS[0].sunAlt) {
    return COLOR_STOPS[0];
  }
  const last = COLOR_STOPS[COLOR_STOPS.length - 1];
  if (sunAltDeg >= last.sunAlt) {
    return last;
  }

  for (let i = 0; i < COLOR_STOPS.length - 1; i++) {
    const a = COLOR_STOPS[i];
    const b = COLOR_STOPS[i + 1];
    if (sunAltDeg >= a.sunAlt && sunAltDeg <= b.sunAlt) {
      const t = (sunAltDeg - a.sunAlt) / (b.sunAlt - a.sunAlt);
      return {
        sunAlt: sunAltDeg,
        zenith: lerpRgb(a.zenith, b.zenith, t),
        mid: lerpRgb(a.mid, b.mid, t),
        horizon: lerpRgb(a.horizon, b.horizon, t),
        solarGlow: lerpRgb(a.solarGlow, b.solarGlow, t),
        solarStrength: lerp(a.solarStrength, b.solarStrength, t),
        dayTint: lerp(a.dayTint, b.dayTint, t),
      };
    }
  }

  return COLOR_STOPS[0];
}

export function computeSkyTwilightParams(
  sunAltitudeDeg: number,
  forceShowStars = false
): SkyTwilightRenderParams {
  const { regime, label } = getTwilightStateInfo(sunAltitudeDeg);
  const isDay = sunAltitudeDeg > 0;
  const effectiveSunAltDeg = isDay && forceShowStars ? -20 : sunAltitudeDeg;

  const showStars = !isDay || forceShowStars;
  const showPlanets = !isDay || forceShowStars;

  let starOpacity = 0;
  let starMagLimit = -2.0;

  if (showStars) {
    if (effectiveSunAltDeg >= -6) {
      // Bright dusk (0 to -6): brightest stars emerge cleanly
      const t = smoothstep(0.0, -6.0, effectiveSunAltDeg);
      starOpacity = lerp(0.45, 0.78, t);
      starMagLimit = lerp(1.15, 3.4, t);
    } else if (effectiveSunAltDeg >= -12) {
      // Nautical twilight (-6 to -12): fainter stars fade in
      const t = smoothstep(-6.0, -12.0, effectiveSunAltDeg);
      starOpacity = lerp(0.78, 0.94, t);
      starMagLimit = lerp(3.4, 5.8, t);
    } else if (effectiveSunAltDeg >= -18) {
      // Astronomical twilight (-12 to -18): nearly dark
      const t = smoothstep(-12.0, -18.0, effectiveSunAltDeg);
      starOpacity = lerp(0.94, 1.0, t);
      starMagLimit = lerp(5.8, 8.2, t);
    } else {
      starOpacity = 1.0;
      starMagLimit = 8.2;
    }
  }

  // Milky Way fades in only past about -15 deg
  const milkyWayOpacity = showStars
    ? smoothstep(-14.5, -18.5, effectiveSunAltDeg)
    : 0.0;

  const palette = sampleSkyPalette(effectiveSunAltDeg);
  const daylightMix =
    effectiveSunAltDeg > 0 ? smoothstep(0, 12, effectiveSunAltDeg) : 0;

  return {
    regime,
    label,
    effectiveSunAltDeg,
    daylightMix,
    starOpacity,
    starMagLimit,
    milkyWayOpacity,
    showStars,
    showPlanets,
    zenithColor: palette.zenith,
    midSkyColor: palette.mid,
    horizonColor: palette.horizon,
    solarGlowColor: palette.solarGlow,
    solarGlowStrength: palette.solarStrength,
    ridgeDayTint: palette.dayTint,
  };
}

/**
 * Constellation hover/tap is hidden in daytime and bright (civil) twilight (>= -6 deg),
 * unless the user enabled "Show the stars anyway".
 */
export function areConstellationsInteractive(
  sunAltitudeDeg: number,
  forceShowStars = false
): boolean {
  return forceShowStars || sunAltitudeDeg < -6;
}
