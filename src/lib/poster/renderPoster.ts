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

  // Subtle dark unlit outline
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fillStyle = palette.moonDark;
  ctx.fill();

  // Sunlit limb faces +X (-PI/2 .. +PI/2); terminator curves with cos(phase)
  const lit = Math.max(0, Math.min(1, illumFraction));
  if (lit > 0.01) {
    const k = Math.cos(lit * Math.PI); // +1 near new, 0 at quarter, -1 near full
    const rx = Math.abs(k) * radius;
    ctx.beginPath();
    ctx.arc(0, 0, radius, -Math.PI / 2, Math.PI / 2, false);
    if (lit < 0.5) {
      // Crescent: terminator curves inside the sunlit hemisphere
      ctx.ellipse(0, 0, rx, radius, 0, Math.PI / 2, -Math.PI / 2, true);
    } else {
      // Gibbous: terminator bulges into the dark hemisphere
      ctx.ellipse(0, 0, rx, radius, 0, Math.PI / 2, -Math.PI / 2, false);
    }
    ctx.closePath();
    ctx.fillStyle = palette.moonSunlit;
    ctx.fill();
  }

  void phaseDeg;
  ctx.restore();
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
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

  // 1. Background & outer plate frame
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

  // Inner corner registration ticks
  const innerInset = 164 * s;
  ctx.strokeStyle = palette.gridStroke;
  ctx.lineWidth = Math.max(0.75, 1.25 * s);
  ctx.strokeRect(
    innerInset,
    innerInset,
    width - innerInset * 2,
    height - innerInset * 2
  );

  // 2. Chart geometry constants (center slightly above vertical midpoint)
  const cx = width * 0.5;
  const cy = 2070 * s;
  const radius = 1270 * s;

  // 3. Top editorial header (Inscription / Headline)
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = palette.accentText;
  ctx.font = `500 ${Math.round(30 * s)}px ${fonts.mono}`;
  ctx.fillText(
    "THE SKY ON YOUR DAY  ·  OBSERVATORY CHART",
    cx,
    275 * s
  );

  ctx.strokeStyle = palette.hairlineBrass;
  ctx.lineWidth = Math.max(0.8, 1.5 * s);
  ctx.beginPath();
  ctx.moveTo(cx - 420 * s, 322 * s);
  ctx.lineTo(cx + 420 * s, 322 * s);
  ctx.stroke();

  const headerTitle = caption.trim()
    ? `“${caption.trim()}”`
    : sky.observer.name;
  ctx.fillStyle = palette.primaryText;
  const headerFontSize = caption.trim().length > 42 ? 84 * s : 108 * s;
  ctx.font = `${caption.trim() ? "italic " : ""}400 ${Math.round(
    headerFontSize
  )}px ${fonts.serif}`;
  const titleLines = wrapLines(ctx, headerTitle, 2700 * s).slice(0, 2);
  const lineGap = headerFontSize * 1.08;
  const titleStartY = titleLines.length > 1 ? 415 * s : 445 * s;
  titleLines.forEach((line, idx) => {
    ctx.fillText(line, cx, titleStartY + idx * lineGap);
  });

  // 4. Stereographic Sky Disc Interior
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

  // Zenith crosshair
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
    // 5. Constellation lines (same luminous atlas style scaled cleanly for 300 dpi A3)
    const trimPx = 11 * s;
    const lineCoreWidth = Math.max(0.85, 1.6 * s);
    const lineGlowWidth = Math.max(2.0, 5.0 * s);
    const nodeDotRadius = Math.max(1.2, 2.3 * s);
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

    // Faint wider glow pass
    ctx.strokeStyle = palette.constellationGlow;
    ctx.lineWidth = lineGlowWidth;
    for (const poly of projPolylines) {
      drawTrimmedSegment(ctx, poly, trimPx);
    }

    // Crisp core pass (ivory ~45% on Ink, ink ~40% on Ivory)
    ctx.strokeStyle = palette.constellationCore;
    ctx.lineWidth = lineCoreWidth;
    for (const poly of projPolylines) {
      drawTrimmedSegment(ctx, poly, trimPx);
    }

    // Tiny soft dots at constellation star nodes
    ctx.fillStyle = palette.constellationNode;
    for (const u of nodeSeen) {
      const st = projectHorizontalToStereographic(u);
      if (!st) continue;
      const px = stereographicToCanvasPx(st, cx, cy, radius);
      ctx.beginPath();
      ctx.arc(px.x, px.y, nodeDotRadius, 0, Math.PI * 2);
      ctx.fill();
    }

    // 6. Stars (HYG mag <= 6.5)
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

      if (theme === "ink") {
        const [cr, cg, cb] = bvToRgb(star.ci);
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
        const alpha = Math.max(
          0.38,
          Math.min(0.96, 0.92 * Math.pow(10, -0.105 * Math.max(0, star.mag)))
        );
        ctx.fillStyle = `rgba(7, 8, 12, ${alpha.toFixed(3)})`;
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
    // Skip Uranus/Neptune if not showing stars or faint in twilight
    if (!showStars || planet.magnitude > 5.5) continue;

    const st = projectHorizontalToStereographic(planet.three);
    if (!st || st.r > 0.995) continue;
    const px = stereographicToCanvasPx(st, cx, cy, radius);

    const pRadius = Math.max(3.4 * s, (7.6 - Math.min(4.5, planet.magnitude)) * 1.15 * s);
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

  // 8. Moon (true illuminated orientation toward Sun projection)
  let moonCanvasPos: { x: number; y: number } | null = null;
  if (sky.moon.aboveHorizon) {
    const st = projectHorizontalToStereographic(sky.moon.three);
    if (st && st.r <= 0.995) {
      const px = stereographicToCanvasPx(st, cx, cy, radius);
      moonCanvasPos = px;

      // Great-circle tangent at Moon pointing toward Sun -> conformal sunlit angle on chart
      const mx = sky.moon.three.x;
      const my = sky.moon.three.y;
      const mz = sky.moon.three.z;
      const dotMS = mx * sky.sun.three.x + my * sky.sun.three.y + mz * sky.sun.three.z;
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

  // Sun marker if above horizon (e.g. daytime forced view)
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

    ctx.strokeStyle = isMajor || isInter ? palette.accentText : palette.hairlineBrass;
    ctx.lineWidth = isMajor ? Math.max(1, 2.4 * s) : Math.max(0.6, 1.2 * s);
    ctx.beginPath();
    ctx.moveTo(cx + ux * radius, cy + uy * radius);
    ctx.lineTo(cx + ux * (radius + tickLen), cy + uy * (radius + tickLen));
    ctx.stroke();
  }

  // Cardinal and intercardinal bearings (N top, E LEFT, S bottom, W right)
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

  // 10. Bottom editorial metadata plaque
  const plaqueTop = 3650 * s;
  const plaqueLeft = 310 * s;
  const plaqueRight = width - 310 * s;

  ctx.strokeStyle = palette.hairlineBrass;
  ctx.lineWidth = Math.max(0.8, 1.8 * s);
  ctx.beginPath();
  ctx.moveTo(plaqueLeft, plaqueTop);
  ctx.lineTo(plaqueRight, plaqueTop);
  ctx.stroke();

  // Left block: Place, Date, Time, Coordinates, LST/UTC
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillStyle = palette.primaryText;
  const placeFontSize = sky.observer.name.length > 34 ? 66 * s : 80 * s;
  ctx.font = `400 ${Math.round(placeFontSize)}px ${fonts.serif}`;
  ctx.fillText(sky.observer.name, plaqueLeft, plaqueTop + 62 * s);

  const formattedDate = formatDisplayDate(sky.time.localDate).toUpperCase();
  ctx.fillStyle = palette.accentText;
  ctx.font = `500 ${Math.round(36 * s)}px ${fonts.mono}`;
  ctx.fillText(
    `${formattedDate}  ·  ${sky.time.localTime} (${sky.observer.timezone})`,
    plaqueLeft,
    plaqueTop + 178 * s
  );

  const latStr = `${Math.abs(sky.observer.latitude).toFixed(3)}° ${
    sky.observer.latitude >= 0 ? "N" : "S"
  }`;
  const lonStr = `${Math.abs(sky.observer.longitude).toFixed(3)}° ${
    sky.observer.longitude >= 0 ? "E" : "W"
  }`;
  ctx.fillStyle = palette.mutedText;
  ctx.font = `400 ${Math.round(30 * s)}px ${fonts.mono}`;
  ctx.fillText(
    `${latStr}  ·  ${lonStr}  ·  LST ${formatSiderealHours(
      sky.localSiderealTimeHours
    ).toUpperCase()}`,
    plaqueLeft,
    plaqueTop + 246 * s
  );
  ctx.fillText(
    `${sky.time.utcIso.slice(0, 16).replace("T", " ")} UTC`,
    plaqueLeft,
    plaqueTop + 298 * s
  );

  // Right block: Moon phase, Sun regime, and atlas projection note
  const twilight = getTwilightStateInfo(sky.sun.altitudeDeg);
  const moonPct = Math.round(sky.moon.illuminatedFraction * 100);
  const sunSign = sky.sun.altitudeDeg >= 0 ? "+" : "";

  ctx.textAlign = "right";
  ctx.fillStyle = palette.primaryText;
  ctx.font = `400 ${Math.round(30 * s)}px ${fonts.mono}`;
  ctx.fillText(
    `MOON · ${sky.moon.phaseName.toUpperCase()} ${moonPct}%`,
    plaqueRight,
    plaqueTop + 178 * s
  );

  ctx.fillStyle = palette.accentText;
  ctx.fillText(
    `SUN ${sunSign}${sky.sun.altitudeDeg.toFixed(1)}° · ${twilight.label.toUpperCase()}`,
    plaqueRight,
    plaqueTop + 234 * s
  );

  ctx.fillStyle = palette.mutedText;
  ctx.font = `400 ${Math.round(24 * s)}px ${fonts.mono}`;
  ctx.fillText(
    "STEREOGRAPHIC PROJECTION · ZENITH CENTERED",
    plaqueRight,
    plaqueTop + 298 * s
  );

  // Bottom closing hairline & subtle archival footer
  const footerY = height - 245 * s;
  ctx.strokeStyle = palette.gridStroke;
  ctx.lineWidth = Math.max(0.8, 1.2 * s);
  ctx.beginPath();
  ctx.moveTo(plaqueLeft, footerY - 36 * s);
  ctx.lineTo(plaqueRight, footerY - 36 * s);
  ctx.stroke();

  ctx.textAlign = "left";
  ctx.fillStyle = palette.mutedText;
  ctx.font = `400 ${Math.round(22 * s)}px ${fonts.mono}`;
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
