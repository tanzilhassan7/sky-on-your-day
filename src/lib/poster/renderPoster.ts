import constellationsData from "@/data/constellations.json";
import starsData from "@/data/stars.json";
import {
  applyRotationMatrix,
  bvToRgb,
  clipSegmentAboveHorizon,
  computeTrimmedPolylinePoints,
  DEG2RAD,
  eqjFromRaDec,
  extractEquatorialSegments,
  horizontalToThree,
  RAD2DEG,
  sampleGreatCircleArc,
  type ConstellationRecord,
  type SkyState,
  type StarRecord,
  type Vec3,
} from "@/lib/astronomy";
import { getTwilightStateInfo } from "@/components/scene/twilight";
import { formatDisplayDate } from "@/components/ui/SkyInputForm";
import {
  projectAltAzToStereographic,
  projectHorizontalToStereographic,
  stereographicToCanvasPx,
} from "./projection";

export const POSTER_WIDTH = 3508; // A3 width at 300 dpi
export const POSTER_HEIGHT = 4961; // A3 height at 300 dpi
export const FALLBACK_POSTER_WIDTH = 2480; // A4/300dpi-scale fallback for canvas limits
export const FALLBACK_POSTER_HEIGHT = 3508;

export type PosterTheme = "ink" | "ivory";

export interface RenderPosterOptions {
  canvas: HTMLCanvasElement;
  sky: SkyState;
  caption?: string;
  theme: PosterTheme;
  showStars?: boolean;
  /** Target pixel width (defaults to full A3 3508px; live preview uses smaller width for speed) */
  width?: number;
  height?: number;
}

const STARS = starsData as StarRecord[];
const CONSTELLATIONS = constellationsData as ConstellationRecord[];

interface ThemePalette {
  bg: string;
  discInner: string;
  discOuter: string;
  rimStroke: string;
  hairlineBrass: string;
  gridStroke: string;
  primaryText: string;
  mutedText: string;
  accentText: string;
  constellationCore: string;
  constellationGlow: string;
  constellationNode: string;
  planetColor: string;
  moonSunlit: string;
  moonDark: string;
}

export function sanitizePosterFilenameStem(raw: string): string {
  const cleaned = raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9 -]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return cleaned || "sky-on-your-day";
}

export function buildPosterFilename(
  placeName: string,
  localDate: string,
  theme: PosterTheme
): string {
  const stem = sanitizePosterFilenameStem(
    `sky-on-your-day ${placeName} ${localDate} ${theme}`
  );
  return `${stem}.png`;
}

function getThemePalette(theme: PosterTheme): ThemePalette {
  if (theme === "ivory") {
    return {
      bg: "#EDE6D6",
      discInner: "#E9E1CF",
      discOuter: "#E3DAC6",
      rimStroke: "#07080C",
      hairlineBrass: "rgba(138, 108, 53, 0.55)",
      gridStroke: "rgba(7, 8, 12, 0.14)",
      primaryText: "#07080C",
      mutedText: "rgba(7, 8, 12, 0.72)",
      accentText: "#7C602B",
      constellationCore: "rgba(7, 8, 12, 0.40)",
      constellationGlow: "rgba(14, 20, 36, 0.08)",
      constellationNode: "rgba(7, 8, 12, 0.52)",
      planetColor: "#07080C",
      moonSunlit: "#07080C",
      moonDark: "rgba(7, 8, 12, 0.16)",
    };
  }

  return {
    bg: "#07080C",
    discInner: "#0E1424",
    discOuter: "#07080C",
    rimStroke: "rgba(184, 155, 94, 0.72)",
    hairlineBrass: "rgba(184, 155, 94, 0.42)",
    gridStroke: "rgba(184, 155, 94, 0.16)",
    primaryText: "#EDE6D6",
    mutedText: "rgba(237, 230, 214, 0.72)",
    accentText: "#B89B5E",
    constellationCore: "rgba(237, 230, 214, 0.45)",
    constellationGlow: "rgba(184, 206, 232, 0.10)",
    constellationNode: "rgba(237, 230, 214, 0.58)",
    planetColor: "#EDE6D6",
    moonSunlit: "#EDE6D6",
    moonDark: "rgba(237, 230, 214, 0.14)",
  };
}

function resolveCanvasFontFamilies(): { serif: string; mono: string } {
  if (typeof window === "undefined") {
    return {
      serif: "Georgia, serif",
      mono: "ui-monospace, SFMono-Regular, Menlo, monospace",
    };
  }
  const styles = getComputedStyle(document.documentElement);
  const serif = styles.getPropertyValue("--font-serif").trim();
  const mono = styles.getPropertyValue("--font-mono").trim();
  return {
    serif: serif ? `${serif}, Georgia, serif` : "Georgia, serif",
    mono: mono
      ? `${mono}, ui-monospace, SFMono-Regular, Menlo, monospace`
      : "ui-monospace, SFMono-Regular, Menlo, monospace",
  };
}

function formatSiderealHours(hours: number): string {
  const totalMinutes = Math.round(hours * 60) % (24 * 60);
  const hh = Math.floor(totalMinutes / 60);
  const mm = totalMinutes % 60;
  return `${String(hh).padStart(2, "0")}h ${String(mm).padStart(2, "0")}m`;
}

function drawTrimmedSegment(
  ctx: CanvasRenderingContext2D,
  pts: Array<{ x: number; y: number }>,
  trimPx: number
) {
  const trimmed = computeTrimmedPolylinePoints(pts, trimPx);
  if (trimmed.length < 2) return;

  ctx.beginPath();
  ctx.moveTo(trimmed[0].x, trimmed[0].y);
  for (let i = 1; i < trimmed.length; i++) {
    ctx.lineTo(trimmed[i].x, trimmed[i].y);
  }
  ctx.stroke();
}

function drawMoonIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
  phaseDeg: number,
  illumFraction: number,
  sunlitAngleRad: number,
  palette: ThemePalette
) {
  ctx.save();
  ctx.translate(x, y);
  // Rotate so local +X points directly toward the Sun in chart projection space
  ctx.rotate(sunlitAngleRad);

  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = palette.moonDark;
  ctx.fill();

  const lit = Math.max(0, Math.min(1, illumFraction));
  if (lit > 0.01) {
    const k = Math.cos(lit * Math.PI);
    const rx = Math.abs(k) * radius;
    ctx.beginPath();
    ctx.arc(0, 0, radius, -Math.PI / 2, Math.PI / 2, false);
    if (lit < 0.5) {
      ctx.ellipse(0, 0, rx, radius, 0, Math.PI / 2, -Math.PI / 2, true);
    } else {
      ctx.ellipse(0, 0, rx, radius, 0, Math.PI / 2, -Math.PI / 2, false);
    }
    ctx.closePath();
    ctx.fillStyle = palette.moonSunlit;
    ctx.fill();
  }

  void phaseDeg;
  ctx.restore();
}

function wrapLinesHardBreak(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = "";

  const pushToken = (token: string) => {
    if (ctx.measureText(token).width <= maxWidth) {
      lines.push(token);
      return;
    }
    // Character-level wrap for ultra-long continuous tokens so text never overflows
    let chunk = "";
    for (const ch of token) {
      const next = chunk + ch;
      if (ctx.measureText(next).width <= maxWidth || !chunk) {
        chunk = next;
      } else {
        lines.push(chunk);
        chunk = ch;
      }
    }
    if (chunk) lines.push(chunk);
  };

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        current = "";
      }
      if (ctx.measureText(word).width <= maxWidth) {
        current = word;
      } else {
        pushToken(word);
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

function fitWrappedTextBlock(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxHeight: number,
  fontSizes: number[],
  fontFamily: string,
  fontStyle = "normal"
): { fontSize: number; lines: string[]; lineHeight: number } {
  for (const size of fontSizes) {
    ctx.font = `${fontStyle} 400 ${Math.round(size)}px ${fontFamily}`;
    const lines = wrapLinesHardBreak(ctx, text, maxWidth);
    const lineHeight = size * 1.18;
    const totalHeight = lines.length * lineHeight;
    const widest = lines.reduce(
      (max, l) => Math.max(max, ctx.measureText(l).width),
      0
    );
    if (totalHeight <= maxHeight && widest <= maxWidth) {
      return { fontSize: size, lines, lineHeight };
    }
  }

  const smallest = fontSizes[fontSizes.length - 1];
  ctx.font = `${fontStyle} 400 ${Math.round(smallest)}px ${fontFamily}`;
  const lines = wrapLinesHardBreak(ctx, text, maxWidth);
  return { fontSize: smallest, lines, lineHeight: smallest * 1.15 };
}

export async function renderPosterToCanvas({
  canvas,
  sky,
  caption = "",
  theme,
  showStars = true,
  width = POSTER_WIDTH,
  height = POSTER_HEIGHT,
}: RenderPosterOptions): Promise<void> {
  if (typeof document !== "undefined" && document.fonts?.ready) {
    await document.fonts.ready;
  }

  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not acquire 2D canvas context for poster");
  }

  canvas.width = width;
  canvas.height = height;

  const s = width / POSTER_WIDTH;
  const palette = getThemePalette(theme);
  const fonts = resolveCanvasFontFamilies();

  // 1. Background & outer plate frames
  ctx.fillStyle = palette.bg;
  ctx.fillRect(0, 0, width, height);

  const frameInset = 140 * s;
  ctx.strokeStyle = palette.hairlineBrass;
  ctx.lineWidth = Math.max(1, 2 * s);
  ctx.strokeRect(
    frameInset,
    frameInset,
    width - frameInset * 2,
    height - frameInset * 2
  );

  const innerInset = 164 * s;
  ctx.strokeStyle = palette.gridStroke;
  ctx.lineWidth = Math.max(0.75, 1.25 * s);
  ctx.strokeRect(
    innerInset,
    innerInset,
    width - innerInset * 2,
    height - innerInset * 2
  );

  // 2. Chart geometry (leaving generous bottom plaque for inscription + metadata)
  const cx = width * 0.5;
  const cy = 1940 * s;
  const radius = 1280 * s;

  // 3. Top editorial header above chart
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = palette.accentText;
  ctx.font = `500 ${Math.round(30 * s)}px ${fonts.mono}`;
  ctx.fillText(
    "THE SKY ON YOUR DAY  ·  CELESTIAL PLANISPHERE",
    cx,
    258 * s
  );

  ctx.strokeStyle = palette.hairlineBrass;
  ctx.lineWidth = Math.max(0.8, 1.5 * s);
  ctx.beginPath();
  ctx.moveTo(cx - 420 * s, 304 * s);
  ctx.lineTo(cx + 420 * s, 304 * s);
  ctx.stroke();

  ctx.fillStyle = palette.primaryText;
  ctx.font = `400 ${Math.round(82 * s)}px ${fonts.serif}`;
  ctx.fillText("Observatory Sky Atlas", cx, 376 * s);

  // 4. Stereographic Sky Disc Interior (North top, East LEFT, South bottom, West right)
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.clip();

  const discGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, radius);
  discGrad.addColorStop(0, palette.discInner);
  discGrad.addColorStop(1, palette.discOuter);
  ctx.fillStyle = discGrad;
  ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);

  // Subtle altitude reference circles (30 deg & 60 deg) and cardinal axes
  ctx.strokeStyle = palette.gridStroke;
  ctx.lineWidth = Math.max(0.6, 1.2 * s);
  for (const altDeg of [30, 60]) {
    const proj = projectAltAzToStereographic(0, altDeg);
    if (proj) {
      ctx.beginPath();
      ctx.arc(cx, cy, proj.r * radius, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  ctx.save();
  ctx.setLineDash([8 * s, 14 * s]);
  ctx.beginPath();
  ctx.moveTo(cx - radius, cy);
  ctx.lineTo(cx + radius, cy);
  ctx.moveTo(cx, cy - radius);
  ctx.lineTo(cx, cy + radius);
  ctx.stroke();
  ctx.restore();

  const zCross = 16 * s;
  ctx.strokeStyle = palette.hairlineBrass;
  ctx.lineWidth = Math.max(0.8, 1.5 * s);
  ctx.beginPath();
  ctx.moveTo(cx - zCross, cy);
  ctx.lineTo(cx + zCross, cy);
  ctx.moveTo(cx, cy - zCross);
  ctx.lineTo(cx, cy + zCross);
  ctx.stroke();

  if (showStars) {
    // 5. Constellation lines in thin translucent style scaled cleanly to target DPI
    const trimPx = 11 * s;
    const lineCoreWidth = Math.max(0.85, 1.55 * s);
    const lineGlowWidth = Math.max(2.0, 4.8 * s);
    const nodeDotRadius = Math.max(1.2, 2.2 * s);
    const nodeSeen: Vec3[] = [];

    const projPolylines: Array<Array<{ x: number; y: number }>> = [];
    for (const c of CONSTELLATIONS) {
      const eqjSegs = extractEquatorialSegments(c.lines);
      for (const seg of eqjSegs) {
        const aHor = horizontalToThree(applyRotationMatrix(sky.rotEqjHor, seg.a));
        const bHor = horizontalToThree(applyRotationMatrix(sky.rotEqjHor, seg.b));
        const clipped = clipSegmentAboveHorizon(aHor, bHor);
        if (!clipped) continue;

        if (clipped[0].y > 0.004) nodeSeen.push(clipped[0]);
        if (clipped[1].y > 0.004) nodeSeen.push(clipped[1]);

        const samples = sampleGreatCircleArc(clipped[0], clipped[1], 1, 3.0);
        const pxPts: Array<{ x: number; y: number }> = [];
        for (const u of samples) {
          const st = projectHorizontalToStereographic(u, -0.01);
          if (st) {
            pxPts.push(stereographicToCanvasPx(st, cx, cy, radius));
          }
        }
        if (pxPts.length >= 2) {
          projPolylines.push(pxPts);
        }
      }
    }

    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    ctx.strokeStyle = palette.constellationGlow;
    ctx.lineWidth = lineGlowWidth;
    for (const poly of projPolylines) {
      drawTrimmedSegment(ctx, poly, trimPx);
    }

    ctx.strokeStyle = palette.constellationCore;
    ctx.lineWidth = lineCoreWidth;
    for (const poly of projPolylines) {
      drawTrimmedSegment(ctx, poly, trimPx);
    }

    ctx.fillStyle = palette.constellationNode;
    for (const u of nodeSeen) {
      const st = projectHorizontalToStereographic(u);
      if (!st) continue;
      const px = stereographicToCanvasPx(st, cx, cy, radius);
      ctx.beginPath();
      ctx.arc(px.x, px.y, nodeDotRadius, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. Stars (HYG mag <= 6.5) sized by magnitude with B-V tint on both themes
    for (let i = 0; i < STARS.length; i++) {
      const star = STARS[i];
      const eqj = eqjFromRaDec(star.ra, star.dec);
      const horThree = horizontalToThree(applyRotationMatrix(sky.rotEqjHor, eqj));
      const st = projectHorizontalToStereographic(horThree);
      if (!st || st.r > 1.0) continue;

      const px = stereographicToCanvasPx(st, cx, cy, radius);
      const starR = Math.max(
        0.75 * s,
        Math.min(7.8 * s, 5.2 * Math.pow(10, -0.175 * (star.mag + 0.35)) * s)
      );
      const [cr, cg, cb] = bvToRgb(star.ci);

      if (theme === "ink") {
        const mixIvory = (ch: number, iv: number) =>
          Math.round((ch * 0.48 + iv * 0.52) * 255);
        const rCol = mixIvory(cr, 0.93);
        const gCol = mixIvory(cg, 0.9);
        const bCol = mixIvory(cb, 0.84);
        const alpha = Math.max(
          0.32,
          Math.min(1, 0.95 * Math.pow(10, -0.11 * Math.max(0, star.mag)))
        );

        if (star.mag < 1.35) {
          const haloR = starR * 3.1;
          const halo = ctx.createRadialGradient(
            px.x,
            px.y,
            starR * 0.3,
            px.x,
            px.y,
            haloR
          );
          halo.addColorStop(
            0,
            `rgba(${rCol}, ${gCol}, ${bCol}, ${(alpha * 0.42).toFixed(3)})`
          );
          halo.addColorStop(1, `rgba(${rCol}, ${gCol}, ${bCol}, 0)`);
          ctx.fillStyle = halo;
          ctx.beginPath();
          ctx.arc(px.x, px.y, haloR, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = `rgba(${rCol}, ${gCol}, ${bCol}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px.x, px.y, starR, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Engraved deep-ink B-V tint (cool slate-navy for hot stars, warm sepia for cool stars)
        const mixDarkInk = (ch: number) =>
          Math.round((ch * 0.24 + 0.03) * 255);
        const rCol = mixDarkInk(cr);
        const gCol = mixDarkInk(cg);
        const bCol = mixDarkInk(cb);
        const alpha = Math.max(
          0.4,
          Math.min(0.96, 0.92 * Math.pow(10, -0.105 * Math.max(0, star.mag)))
        );
        ctx.fillStyle = `rgba(${rCol}, ${gCol}, ${bCol}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(px.x, px.y, starR, 0, Math.PI * 2);
        ctx.fill();

        if (star.mag < 1.1) {
          ctx.strokeStyle = "rgba(124, 96, 43, 0.55)";
          ctx.lineWidth = Math.max(0.7, 1.2 * s);
          ctx.beginPath();
          ctx.arc(px.x, px.y, starR + 3.2 * s, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
  }

  // 7. Planets above horizon
  const bodyLabelFont = `500 ${Math.round(22 * s)}px ${fonts.mono}`;
  for (const planet of sky.planets) {
    if (!planet.aboveHorizon) continue;
    if (!showStars || planet.magnitude > 5.5) continue;

    const st = projectHorizontalToStereographic(planet.three);
    if (!st || st.r > 0.995) continue;
    const px = stereographicToCanvasPx(st, cx, cy, radius);

    const pRadius = Math.max(
      3.4 * s,
      (7.6 - Math.min(4.5, planet.magnitude)) * 1.15 * s
    );
    ctx.strokeStyle = palette.accentText;
    ctx.lineWidth = Math.max(0.8, 1.6 * s);
    ctx.beginPath();
    ctx.arc(px.x, px.y, pRadius + 4.5 * s, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = palette.planetColor;
    ctx.beginPath();
    ctx.arc(px.x, px.y, pRadius, 0, Math.PI * 2);
    ctx.fill();

    ctx.font = bodyLabelFont;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillStyle = palette.accentText;
    ctx.fillText(planet.name.toUpperCase(), px.x + pRadius + 10 * s, px.y);
  }

  // 8. Moon (true illuminated orientation toward Sun)
  let moonCanvasPos: { x: number; y: number } | null = null;
  if (sky.moon.aboveHorizon) {
    const st = projectHorizontalToStereographic(sky.moon.three);
    if (st && st.r <= 0.995) {
      const px = stereographicToCanvasPx(st, cx, cy, radius);
      moonCanvasPos = px;

      const mx = sky.moon.three.x;
      const my = sky.moon.three.y;
      const mz = sky.moon.three.z;
      const dotMS =
        mx * sky.sun.three.x + my * sky.sun.three.y + mz * sky.sun.three.z;
      let tx = sky.sun.three.x - dotMS * mx;
      let ty = sky.sun.three.y - dotMS * my;
      let tz = sky.sun.three.z - dotMS * mz;
      const tLen = Math.hypot(tx, ty, tz);
      if (tLen > 1e-5) {
        tx /= tLen;
        ty /= tLen;
        tz /= tLen;
      } else {
        tx = 1;
        ty = 0;
        tz = 0;
      }
      const step = 0.02;
      const nx3 = mx + tx * step;
      const ny3 = my + ty * step;
      const nz3 = mz + tz * step;
      const nLen = Math.hypot(nx3, ny3, nz3);
      const sunUnit = projectHorizontalToStereographic(
        { x: nx3 / nLen, y: ny3 / nLen, z: nz3 / nLen },
        -0.98
      );
      const sunPx = sunUnit
        ? stereographicToCanvasPx(sunUnit, cx, cy, radius)
        : { x: px.x + 1, y: px.y };
      const sunlitAngle = Math.atan2(sunPx.y - px.y, sunPx.x - px.x);

      const moonR = 22 * s;
      drawMoonIcon(
        ctx,
        px.x,
        px.y,
        moonR,
        sky.moon.phaseDeg,
        sky.moon.illuminatedFraction,
        sunlitAngle,
        palette
      );

      ctx.font = bodyLabelFont;
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillStyle = palette.primaryText;
      ctx.fillText(
        `MOON · ${Math.round(sky.moon.illuminatedFraction * 100)}%`,
        px.x,
        px.y + moonR + 10 * s
      );
    }
  }

  // Sun marker if above horizon (daytime charts)
  if (sky.sun.aboveHorizon) {
    const st = projectHorizontalToStereographic(sky.sun.three);
    if (st && st.r <= 0.995) {
      const px = stereographicToCanvasPx(st, cx, cy, radius);
      const avoidMoon =
        moonCanvasPos &&
        Math.hypot(px.x - moonCanvasPos.x, px.y - moonCanvasPos.y) < 35 * s;
      const sunR = 14 * s;
      ctx.strokeStyle = palette.accentText;
      ctx.lineWidth = Math.max(1, 2 * s);
      ctx.beginPath();
      ctx.arc(px.x, px.y, sunR, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(px.x, px.y, 4 * s, 0, Math.PI * 2);
      ctx.fillStyle = palette.accentText;
      ctx.fill();
      if (!avoidMoon) {
        ctx.font = bodyLabelFont;
        ctx.textAlign = "left";
        ctx.textBaseline = "middle";
        ctx.fillText("SUN", px.x + sunR + 10 * s, px.y);
      }
    }
  }

  ctx.restore(); // End clipped sky disc

  // 9. Horizon rim & outer brass compass ring with degree ticks and N/E/S/W
  ctx.strokeStyle = palette.rimStroke;
  ctx.lineWidth = Math.max(1, 2.8 * s);
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();

  const outerRingR = radius + 68 * s;
  ctx.strokeStyle = palette.hairlineBrass;
  ctx.lineWidth = Math.max(0.8, 1.6 * s);
  ctx.beginPath();
  ctx.arc(cx, cy, outerRingR, 0, Math.PI * 2);
  ctx.stroke();

  // Ticks along looking-up rim: 0 deg = top (N), 90 deg = LEFT (E), 180 deg = bottom (S), 270 deg = right (W)
  for (let deg = 0; deg < 360; deg += 5) {
    const azRad = deg * DEG2RAD;
    const ux = -Math.sin(azRad);
    const uy = -Math.cos(azRad);
    const isMajor = deg % 90 === 0;
    const isInter = deg % 45 === 0;
    const isMed = deg % 15 === 0;

    const tickLen = isMajor
      ? 28 * s
      : isInter
        ? 20 * s
        : isMed
          ? 14 * s
          : 8 * s;

    ctx.strokeStyle =
      isMajor || isInter ? palette.accentText : palette.hairlineBrass;
    ctx.lineWidth = isMajor ? Math.max(1, 2.4 * s) : Math.max(0.6, 1.2 * s);
    ctx.beginPath();
    ctx.moveTo(cx + ux * radius, cy + uy * radius);
    ctx.lineTo(cx + ux * (radius + tickLen), cy + uy * (radius + tickLen));
    ctx.stroke();
  }

  const bearings: Array<{ label: string; deg: number; major: boolean }> = [
    { label: "N", deg: 0, major: true },
    { label: "NE", deg: 45, major: false },
    { label: "E", deg: 90, major: true },
    { label: "SE", deg: 135, major: false },
    { label: "S", deg: 180, major: true },
    { label: "SW", deg: 225, major: false },
    { label: "W", deg: 270, major: true },
    { label: "NW", deg: 315, major: false },
  ];

  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const b of bearings) {
    const azRad = b.deg * DEG2RAD;
    const ux = -Math.sin(azRad);
    const uy = -Math.cos(azRad);
    const labelR = b.major ? radius + 110 * s : radius + 98 * s;
    ctx.fillStyle = b.major ? palette.primaryText : palette.accentText;
    ctx.font = b.major
      ? `500 ${Math.round(44 * s)}px ${fonts.mono}`
      : `400 ${Math.round(26 * s)}px ${fonts.mono}`;
    ctx.fillText(b.label, cx + ux * labelR, cy + uy * labelR);
  }

  // 10. Below the chart: Inscription (wrapped/shrunk so it never overflows), Place, Date & Time, Coordinates
  const plaqueLeft = 310 * s;
  const plaqueRight = width - 310 * s;
  const plaqueWidth = plaqueRight - plaqueLeft;
  const trimmedCaption = caption.trim();

  let cursorY = 3510 * s;

  if (trimmedCaption) {
    const fittedCaption = fitWrappedTextBlock(
      ctx,
      `“${trimmedCaption}”`,
      plaqueWidth,
      460 * s,
      [96 * s, 80 * s, 66 * s, 54 * s, 44 * s, 36 * s, 28 * s],
      fonts.serif,
      "italic"
    );

    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    ctx.fillStyle = palette.primaryText;
    ctx.font = `italic 400 ${Math.round(fittedCaption.fontSize)}px ${fonts.serif}`;
    fittedCaption.lines.forEach((line, idx) => {
      ctx.fillText(line, cx, cursorY + idx * fittedCaption.lineHeight);
    });
    cursorY += fittedCaption.lines.length * fittedCaption.lineHeight + 56 * s;
  } else {
    cursorY = 3650 * s;
  }

  // Thin horizontal dividing rule above Place / Date / Time / Coordinates block
  ctx.strokeStyle = palette.hairlineBrass;
  ctx.lineWidth = Math.max(0.8, 1.8 * s);
  ctx.beginPath();
  ctx.moveTo(plaqueLeft, cursorY);
  ctx.lineTo(plaqueRight, cursorY);
  ctx.stroke();

  const metaTop = cursorY + 54 * s;
  const leftColMaxW = plaqueWidth * 0.56;

  // Left block: Place (auto-wrapped/shrunk cleanly), Local Date & Time, Coordinates, LST/UTC
  const fittedPlace = fitWrappedTextBlock(
    ctx,
    sky.observer.name,
    leftColMaxW,
    185 * s,
    [76 * s, 64 * s, 54 * s, 44 * s],
    fonts.serif,
    "normal"
  );
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = palette.primaryText;
  ctx.font = `400 ${Math.round(fittedPlace.fontSize)}px ${fonts.serif}`;
  fittedPlace.lines.forEach((line, idx) => {
    ctx.fillText(line, plaqueLeft, metaTop + idx * fittedPlace.lineHeight);
  });

  const afterPlaceY =
    metaTop + fittedPlace.lines.length * fittedPlace.lineHeight + 28 * s;

  const formattedDate = formatDisplayDate(sky.time.localDate).toUpperCase();
  ctx.fillStyle = palette.accentText;
  ctx.font = `500 ${Math.round(34 * s)}px ${fonts.mono}`;
  ctx.fillText(
    `${formattedDate}  ·  ${sky.time.localTime} (${sky.observer.timezone})`,
    plaqueLeft,
    afterPlaceY
  );

  const latStr = `${Math.abs(sky.observer.latitude).toFixed(3)}° ${
    sky.observer.latitude >= 0 ? "N" : "S"
  }`;
  const lonStr = `${Math.abs(sky.observer.longitude).toFixed(3)}° ${
    sky.observer.longitude >= 0 ? "E" : "W"
  }`;
  ctx.fillStyle = palette.mutedText;
  ctx.font = `400 ${Math.round(28 * s)}px ${fonts.mono}`;
  ctx.fillText(
    `${latStr}  ·  ${lonStr}  ·  LST ${formatSiderealHours(
      sky.localSiderealTimeHours
    ).toUpperCase()}`,
    plaqueLeft,
    afterPlaceY + 60 * s
  );
  ctx.fillText(
    `${sky.time.utcIso.slice(0, 16).replace("T", " ")} UTC`,
    plaqueLeft,
    afterPlaceY + 108 * s
  );

  // Right block: Moon phase, Sun altitude & Twilight/Daylight regime, Projection note
  const twilight = getTwilightStateInfo(sky.sun.altitudeDeg);
  const moonPct = Math.round(sky.moon.illuminatedFraction * 100);
  const sunSign = sky.sun.altitudeDeg >= 0 ? "+" : "";

  ctx.textAlign = "right";
  ctx.fillStyle = palette.primaryText;
  ctx.font = `400 ${Math.round(28 * s)}px ${fonts.mono}`;
  ctx.fillText(
    `MOON · ${sky.moon.phaseName.toUpperCase()} ${moonPct}%`,
    plaqueRight,
    afterPlaceY
  );

  ctx.fillStyle = palette.accentText;
  ctx.fillText(
    `SUN ${sunSign}${sky.sun.altitudeDeg.toFixed(1)}° · ${twilight.label.toUpperCase()}`,
    plaqueRight,
    afterPlaceY + 56 * s
  );

  ctx.fillStyle = palette.mutedText;
  ctx.font = `400 ${Math.round(23 * s)}px ${fonts.mono}`;
  ctx.fillText(
    "STEREOGRAPHIC · ZENITH CENTERED",
    plaqueRight,
    afterPlaceY + 108 * s
  );

  // Bottom closing hairline & archival footer
  const footerY = height - 235 * s;
  ctx.strokeStyle = palette.gridStroke;
  ctx.lineWidth = Math.max(0.8, 1.2 * s);
  ctx.beginPath();
  ctx.moveTo(plaqueLeft, footerY - 34 * s);
  ctx.lineTo(plaqueRight, footerY - 34 * s);
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.fillStyle = palette.mutedText;
  ctx.font = `400 ${Math.round(21 * s)}px ${fonts.mono}`;
  ctx.fillText(
    "N TOP · E LEFT · S BOTTOM · W RIGHT (LOOKING UP)",
    plaqueLeft,
    footerY
  );

  ctx.textAlign = "right";
  ctx.fillText(
    "CATALOGS: HYG V4.1 & D3-CELESTIAL · UNREFRACTED J2000",
    plaqueRight,
    footerY
  );

  void RAD2DEG;
}

export interface PosterEncodeResult<T> {
  result: T;
  width: number;
  height: number;
  usedFallback: boolean;
}

/**
 * Attempts poster encoding at full A3 resolution (3508 x 4961) and automatically
 * falls back to 2480 x 3508 when a browser rejects or clamps the larger canvas.
 */
export async function encodePosterWithFallback<T>(
  tryEncodeAtSize: (width: number, height: number) => Promise<T | null>
): Promise<PosterEncodeResult<T> | null> {
  const primary = await tryEncodeAtSize(POSTER_WIDTH, POSTER_HEIGHT);
  if (primary) {
    return {
      result: primary,
      width: POSTER_WIDTH,
      height: POSTER_HEIGHT,
      usedFallback: false,
    };
  }

  const fallback = await tryEncodeAtSize(
    FALLBACK_POSTER_WIDTH,
    FALLBACK_POSTER_HEIGHT
  );
  if (fallback) {
    return {
      result: fallback,
      width: FALLBACK_POSTER_WIDTH,
      height: FALLBACK_POSTER_HEIGHT,
      usedFallback: true,
    };
  }

  return null;
}
