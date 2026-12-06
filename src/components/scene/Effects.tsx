"use client";

import { EffectComposer, Bloom, Noise } from "@react-three/postprocessing";
import { BlendFunction } from "postprocessing";

export default function Effects() {
  return (
    <EffectComposer multisampling={0}>
      <Bloom
        intensity={0.42}
        luminanceThreshold={1.05}
        luminanceSmoothing={0.22}
        mipmapBlur
        radius={0.55}
      />
      <Noise opacity={0.032} blendFunction={BlendFunction.SOFT_LIGHT} />
    </EffectComposer>
  );
}
