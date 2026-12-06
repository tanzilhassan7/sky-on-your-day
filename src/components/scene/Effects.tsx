"use client";

import { EffectComposer, Bloom, Noise } from "@react-three/postprocessing";
import { BlendFunction } from "postprocessing";

export default function Effects() {
  return (
    <EffectComposer multisampling={0}>
      <Bloom
        intensity={0.58}
        luminanceThreshold={0.98}
        luminanceSmoothing={0.25}
        mipmapBlur
        radius={0.62}
      />
      <Noise opacity={0.028} blendFunction={BlendFunction.SOFT_LIGHT} />
    </EffectComposer>
  );
}
