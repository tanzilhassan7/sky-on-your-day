"use client";

import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import starsData from "@/data/stars.json";
import {
  applyRotationMatrix,
  eqjFromRaDec,
  horizontalToAltAz,
  horizontalToThree,
  type SkyState,
  type StarRecord,
} from "@/lib/astronomy";

const STARS = starsData as StarRecord[];
const HORIZON_RADIUS = 195;
const LABEL_RADIUS = 200;

export interface ProjectedLabelItem {
  key: string;
  text: string;
  kind: "cardinal" | "intercardinal" | "star" | "body";
  pos: THREE.Vector3;
}

const COMPASS_BEARINGS: Array<{
  label: string;
  azDeg: number;
  kind: "cardinal" | "intercardinal";
}> = [
  { label: "N", azDeg: 0, kind: "cardinal" },
  { label: "NE", azDeg: 45, kind: "intercardinal" },
  { label: "E", azDeg: 90, kind: "cardinal" },
  { label: "SE", azDeg: 135, kind: "intercardinal" },
  { label: "S", azDeg: 180, kind: "cardinal" },
  { label: "SW", azDeg: 225, kind: "intercardinal" },
  { label: "W", azDeg: 270, kind: "cardinal" },
  { label: "NW", azDeg: 315, kind: "intercardinal" },
];

export function useSkyOverlayLabels(
  sky: SkyState | null,
  showStarLabels: boolean,
  showStars: boolean
): ProjectedLabelItem[] {
  return useMemo(() => {
    const items: ProjectedLabelItem[] = [];

    for (const c of COMPASS_BEARINGS) {
      const rad = (c.azDeg * Math.PI) / 180;
      items.push({
        key: `compass-${c.label}`,
        text: c.label,
        kind: c.kind,
        pos: new THREE.Vector3(
          Math.sin(rad) * HORIZON_RADIUS,
          3.2,
          -Math.cos(rad) * HORIZON_RADIUS
        ),
      });
    }

    if (!sky || !showStarLabels) return items;

    if (showStars) {
      for (const s of STARS) {
        if (!s.proper) continue;
        if (s.mag > 2.1 && s.hip !== 11767 && s.hip !== 72607) continue;

        const eqj = eqjFromRaDec(s.ra, s.dec);
        const hor = applyRotationMatrix(sky.rotEqjHor, eqj);
        const { altitudeDeg } = horizontalToAltAz(hor);
        if (altitudeDeg < 2) continue;

        const t = horizontalToThree(hor);
        items.push({
          key: `star-${s.hip ?? s.proper}`,
          text: `${s.proper} (${s.mag.toFixed(1)})`,
          kind: "star",
          pos: new THREE.Vector3(
            t.x * LABEL_RADIUS,
            t.y * LABEL_RADIUS,
            t.z * LABEL_RADIUS
          ),
        });
      }

      for (const p of sky.planets) {
        if (p.altitudeDeg < 1) continue;
        items.push({
          key: `body-${p.name}`,
          text: p.name,
          kind: "body",
          pos: new THREE.Vector3(
            p.three.x * 185,
            p.three.y * 185,
            p.three.z * 185
          ),
        });
      }
    }

    if (sky.moon.altitudeDeg > 0) {
      const pct = Math.round(sky.moon.illuminatedFraction * 100);
      items.push({
        key: "body-Moon",
        text: `Moon (${sky.moon.phaseName} · ${pct}%)`,
        kind: "body",
        pos: new THREE.Vector3(
          sky.moon.three.x * 175,
          sky.moon.three.y * 175,
          sky.moon.three.z * 175
        ),
      });
    }

    return items;
  }, [sky, showStarLabels, showStars]);
}

interface LabelProjectorProps {
  items: ProjectedLabelItem[];
  containerRef: React.RefObject<HTMLDivElement | null>;
}

/**
 * Projects 3D world labels onto a sibling 2D DOM overlay inside useFrame
 * without using drei <Html> portals, avoiding React 19 createRoot warnings.
 */
export function LabelProjector({ items, containerRef }: LabelProjectorProps) {
  const { camera, size } = useThree();
  const camDir = useRef(new THREE.Vector3());
  const projected = useRef(new THREE.Vector3());
  const itemDir = useRef(new THREE.Vector3());

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    container.replaceChildren();
    for (const item of items) {
      const el = document.createElement("span");
      el.dataset.labelKey = item.key;
      el.textContent = item.text;
      el.style.position = "absolute";
      el.style.left = "0px";
      el.style.top = "0px";
      el.style.fontFamily = "ui-monospace, SFMono-Regular, Menlo, monospace";
      el.style.whiteSpace = "nowrap";
      el.style.pointerEvents = "none";
      el.style.userSelect = "none";

      if (item.kind === "cardinal") {
        el.style.fontSize = "12px";
        el.style.letterSpacing = "0.14em";
        el.style.color = "#B89B5E";
        el.style.background = "rgba(7, 8, 12, 0.88)";
        el.style.border = "1px solid rgba(184, 155, 94, 0.55)";
        el.style.padding = "2px 6px";
      } else if (item.kind === "intercardinal") {
        el.style.fontSize = "10px";
        el.style.letterSpacing = "0.12em";
        el.style.color = "rgba(184, 155, 94, 0.82)";
        el.style.background = "rgba(7, 8, 12, 0.72)";
        el.style.border = "1px solid rgba(184, 155, 94, 0.3)";
        el.style.padding = "1px 4px";
      } else if (item.kind === "body") {
        el.style.fontSize = "10px";
        el.style.color = "#B89B5E";
        el.style.background = "rgba(7, 8, 12, 0.82)";
        el.style.border = "1px solid rgba(184, 155, 94, 0.55)";
        el.style.padding = "1px 4px";
      } else {
        el.style.fontSize = "10px";
        el.style.color = "#EDE6D6";
        el.style.background = "rgba(7, 8, 12, 0.72)";
        el.style.borderLeft = "1px solid rgba(184, 155, 94, 0.65)";
        el.style.padding = "1px 4px";
      }

      container.appendChild(el);
    }
  }, [items, containerRef]);

  useFrame(() => {
    const container = containerRef.current;
    if (!container) return;
    camera.updateMatrixWorld();
    camera.getWorldDirection(camDir.current);

    const children = container.children;
    for (let i = 0; i < items.length && i < children.length; i++) {
      const item = items[i];
      const el = children[i] as HTMLElement;

      itemDir.current.copy(item.pos).normalize();
      if (itemDir.current.dot(camDir.current) <= 0.05) {
        el.style.display = "none";
        continue;
      }

      projected.current.copy(item.pos).project(camera);
      const sx = (projected.current.x * 0.5 + 0.5) * size.width;
      const sy = (-projected.current.y * 0.5 + 0.5) * size.height;

      if (
        sx < -80 ||
        sx > size.width + 80 ||
        sy < -40 ||
        sy > size.height + 40
      ) {
        el.style.display = "none";
        continue;
      }

      el.style.display = "inline-block";
      if (item.kind === "cardinal" || item.kind === "intercardinal") {
        el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
      } else {
        el.style.transform = `translate3d(${(sx + 8).toFixed(1)}px, ${(sy - 14).toFixed(1)}px, 0)`;
      }
    }
  });

  return null;
}
