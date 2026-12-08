"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { eqjToThreeMatrixElements } from "@/lib/astronomy";
import { computeSkyTwilightParams } from "./twilight";
import type { SkyTransitionState } from "./transitionTypes";

const MW_RADIUS = 216;
const NASA_MW_TEXTURE_URL = "/textures/milkyway-2020-4k.webp";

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
  uniform float uReady;
  varying vec3 vLocalDir;
  varying float vWorldY;

  const float PI = 3.141592653589793;

  void main() {
    if (vWorldY < -0.02 || uOpacity <= 0.001 || uReady < 0.5) discard;

    vec3 d = normalize(vLocalDir);
    // NASA SVS Deep Star Maps 2020 (celestial J2000 equatorial):
    // centered at 0h RA (u = 0.5), RA increases to the left (-raRad), Dec +90 at top (v = 1)
    float raRad = atan(d.y, d.x);
    float decRad = asin(clamp(d.z, -1.0, 1.0));
    vec2 uv = vec2(0.5 - raRad / (2.0 * PI), 0.5 + decRad / PI);

    vec3 tex = texture2D(uTexture, uv).rgb;
    float lum = dot(tex, vec3(0.2126, 0.7152, 0.0722));

    // Subtract dark sky floor from NASA map so off-band sky stays deep ink, and keep band faint
    float mask = smoothstep(0.014, 0.085, lum);
    vec3 scotopicTint = mix(vec3(lum), tex, 0.72);
    vec3 finalColor = scotopicTint * mask * 0.24;

    // Fade gently into horizon haze
    float horizonFade = smoothstep(0.02, 0.26, vWorldY);
    gl_FragColor = vec4(finalColor * horizonFade * uOpacity, 1.0);
  }
`;

interface MilkyWayLayerProps {
  rotEqjHor: number[][];
  sunAltitudeDeg: number;
  forceShowStars: boolean;
  transitionRef: React.RefObject<SkyTransitionState>;
}

export default function MilkyWayLayer({
  rotEqjHor,
  sunAltitudeDeg,
  forceShowStars,
  transitionRef,
}: MilkyWayLayerProps) {
  const meshRef = useRef<THREE.Mesh>(null);
  const materialRef = useRef<THREE.ShaderMaterial>(null);
  const baseMatrix = useRef(new THREE.Matrix4());
  const spinQuat = useRef(new THREE.Quaternion());
  const spinMatrix = useRef(new THREE.Matrix4());

  const uniforms = useMemo(
    () => ({
      uTexture: { value: null as THREE.Texture | null },
      uOpacity: { value: 1 },
      uReady: { value: 0 },
    }),
    []
  );

  useEffect(() => {
    let disposed = false;
    const loader = new THREE.TextureLoader();
    let loadedTex: THREE.Texture | null = null;

    loader.load(NASA_MW_TEXTURE_URL, (tex) => {
      if (disposed) {
        tex.dispose();
        return;
      }
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      // Disable mipmaps to avoid 1px seam across the atan(-PI/+PI) 12h boundary
      tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.needsUpdate = true;
      loadedTex = tex;

      const mat = materialRef.current;
      if (mat) {
        mat.uniforms.uTexture.value = tex;
        mat.uniforms.uReady.value = 1;
      }
    });

    return () => {
      disposed = true;
      if (loadedTex) {
        loadedTex.dispose();
      }
    };
  }, []);

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    baseMatrix.current.set(...eqjToThreeMatrixElements(rotEqjHor));
    mesh.matrixAutoUpdate = false;
    mesh.matrix.copy(baseMatrix.current);
    mesh.updateMatrixWorld(true);
  }, [rotEqjHor]);

  useFrame(() => {
    const mesh = meshRef.current;
    const mat = materialRef.current;
    const tr = transitionRef.current;
    if (!mesh || !tr) return;

    const isAnim = Boolean(tr.active && tr.prevSky && tr.targetSky);
    const activeSunAlt =
      isAnim && tr.prevSky && tr.targetSky
        ? tr.prevSky.sun.altitudeDeg +
          (tr.targetSky.sun.altitudeDeg - tr.prevSky.sun.altitudeDeg) *
            tr.progress
        : sunAltitudeDeg;
    const tw = computeSkyTwilightParams(activeSunAlt, forceShowStars);
    if (mat) {
      mat.uniforms.uOpacity.value = tw.milkyWayOpacity;
    }

    if (tr.active) {
      const activeRot = tr.targetSky ? tr.targetSky.rotEqjHor : rotEqjHor;
      baseMatrix.current.set(...eqjToThreeMatrixElements(activeRot));
      spinQuat.current.setFromAxisAngle(tr.poleAxis, tr.spinAngle);
      spinMatrix.current.makeRotationFromQuaternion(spinQuat.current);
      spinMatrix.current.multiply(baseMatrix.current);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.copy(spinMatrix.current);
      mesh.updateMatrixWorld(true);
    } else {
      mesh.matrix.copy(baseMatrix.current);
      mesh.updateMatrixWorld(true);
    }
  });

  return (
    <mesh ref={meshRef} frustumCulled={false} renderOrder={-5}>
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
