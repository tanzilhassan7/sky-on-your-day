"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import milkyWayData from "@/data/milky-way.json";
import {
  eqjToThreeMatrixElements,
  unwrapRaDegPolyline,
  type MilkyWayLayer,
} from "@/lib/astronomy";

const MILKY_WAY_LAYERS = milkyWayData as MilkyWayLayer[];
const MW_RADIUS = 216;

// Reduced intensities (~35% of initial) with soft inner contour progression
const LAYER_OPACITIES: Record<string, number> = {
  ol1: 0.032,
  ol2: 0.035,
  ol3: 0.04,
  ol4: 0.045,
  ol5: 0.05,
};

function buildMilkyWayTexture(): THREE.CanvasTexture {
  const width = 1024;
  const height = 512;

  const rawCanvas = document.createElement("canvas");
  rawCanvas.width = width;
  rawCanvas.height = height;
  const rawCtx = rawCanvas.getContext("2d");

  // 3x tiled intermediate canvas so Gaussian blur wraps seamlessly across RA 0/360
  const tiledCanvas = document.createElement("canvas");
  tiledCanvas.width = width * 3;
  tiledCanvas.height = height;
  const tiledCtx = tiledCanvas.getContext("2d");

  const blurredTiled = document.createElement("canvas");
  blurredTiled.width = width * 3;
  blurredTiled.height = height;
  const blurredTiledCtx = blurredTiled.getContext("2d");

  const finalCanvas = document.createElement("canvas");
  finalCanvas.width = width;
  finalCanvas.height = height;
  const finalCtx = finalCanvas.getContext("2d");

  if (rawCtx && tiledCtx && blurredTiledCtx && finalCtx) {
    rawCtx.clearRect(0, 0, width, height);

    for (const layer of MILKY_WAY_LAYERS) {
      const alpha = LAYER_OPACITIES[layer.id] ?? 0.035;
      rawCtx.fillStyle = `rgba(176, 188, 210, ${alpha})`;

      for (const polygon of layer.polygons) {
        if (polygon.length === 0) continue;

        for (const raShift of [-360, 0, 360]) {
          rawCtx.beginPath();
          for (const ring of polygon) {
            const unwrapped = unwrapRaDegPolyline(ring);
            for (let i = 0; i < unwrapped.length; i++) {
              const x = ((unwrapped[i][0] + raShift) / 360) * width;
              const y = ((90 - unwrapped[i][1]) / 180) * height;
              if (i === 0) rawCtx.moveTo(x, y);
              else rawCtx.lineTo(x, y);
            }
            rawCtx.closePath();
          }
          rawCtx.fill("evenodd");
        }
      }
    }

    // Tile 3x horizontally before blurring so edges have zero seam or clipping
    tiledCtx.clearRect(0, 0, width * 3, height);
    tiledCtx.drawImage(rawCanvas, 0, 0);
    tiledCtx.drawImage(rawCanvas, width, 0);
    tiledCtx.drawImage(rawCanvas, width * 2, 0);

    // Wide multi-radius blur dissolves every polygon vertex/corner into a soft cloud wash
    blurredTiledCtx.clearRect(0, 0, width * 3, height);
    blurredTiledCtx.filter = "blur(26px)";
    blurredTiledCtx.drawImage(tiledCanvas, 0, 0);
    blurredTiledCtx.filter = "blur(12px)";
    blurredTiledCtx.globalAlpha = 0.45;
    blurredTiledCtx.drawImage(tiledCanvas, 0, 0);
    blurredTiledCtx.globalAlpha = 1.0;
    blurredTiledCtx.filter = "none";

    // Extract middle tile
    finalCtx.clearRect(0, 0, width, height);
    finalCtx.drawImage(
      blurredTiled,
      width,
      0,
      width,
      height,
      0,
      0,
      width,
      height
    );
  }

  const texture = new THREE.CanvasTexture(finalCanvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const MW_VERTEX_SHADER = /* glsl */ `
  varying vec3 vLocalDir;
  varying float vWorldY;

  void main() {
    vLocalDir = normalize(position);
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldY = worldPos.y / ${MW_RADIUS.toFixed(1)};
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const MW_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uTexture;
  uniform float uOpacity;
  varying vec3 vLocalDir;
  varying float vWorldY;

  const float PI = 3.141592653589793;

  void main() {
    if (vWorldY < -0.02 || uOpacity <= 0.001) discard;
    vec3 d = normalize(vLocalDir);
    float raRad = atan(d.y, d.x);
    if (raRad < 0.0) raRad += 2.0 * PI;
    float decRad = asin(clamp(d.z, -1.0, 1.0));

    vec2 uv = vec2(raRad / (2.0 * PI), 0.5 + decRad / PI);
    vec4 tex = texture2D(uTexture, uv);

    // Soft falloff and suppression near brighter horizon haze so Milky Way emerges only in darker sky
    float darkSkyFactor = smoothstep(0.06, 0.36, vWorldY);
    float softAlpha = smoothstep(0.015, 0.35, tex.a) * tex.a;
    gl_FragColor = vec4(tex.rgb, softAlpha * darkSkyFactor * uOpacity * 0.48);
  }
`;

interface MilkyWayLayerProps {
  rotEqjHor: number[][];
  visible: boolean;
}

export default function MilkyWayLayer({
  rotEqjHor,
  visible,
}: MilkyWayLayerProps) {
  const meshRef = useRef<THREE.Mesh>(null);
  const materialRef = useRef<THREE.ShaderMaterial>(null);

  const texture = useMemo(() => buildMilkyWayTexture(), []);

  useEffect(() => {
    return () => {
      texture.dispose();
    };
  }, [texture]);

  const uniforms = useMemo(
    () => ({
      uTexture: { value: texture },
      uOpacity: { value: 1 },
    }),
    [texture]
  );

  useLayoutEffect(() => {
    const mat = materialRef.current;
    if (!mat) return;
    mat.uniforms.uOpacity.value = visible ? 1.0 : 0.0;
  }, [visible]);

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    mesh.matrixAutoUpdate = false;
    mesh.matrix.set(...eqjToThreeMatrixElements(rotEqjHor));
    mesh.updateMatrixWorld(true);
  }, [rotEqjHor]);

  return (
    <mesh ref={meshRef} frustumCulled={false}>
      <sphereGeometry args={[MW_RADIUS, 48, 32]} />
      <shaderMaterial
        ref={materialRef}
        vertexShader={MW_VERTEX_SHADER}
        fragmentShader={MW_FRAGMENT_SHADER}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        side={THREE.BackSide}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  );
}
