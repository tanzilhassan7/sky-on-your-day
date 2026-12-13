const DEG2RAD = Math.PI / 180;

export const MIN_PITCH_RAD = -8 * DEG2RAD;
export const MAX_PITCH_RAD = Math.PI / 2 - 0.03;
export const DEFAULT_ALT_RAD = 30 * DEG2RAD;

/** Gentle observatory sky drift (~0.16 deg/sec eastward = ~9.6 deg/min) */
export const IDLE_DRIFT_RAD_PER_SEC = 0.16 * DEG2RAD;
export const IDLE_DRIFT_DELAY_SEC = 2.0;
export const IDLE_DRIFT_RAMP_SEC = 1.6;
export const INERTIA_DAMPING_RATE = 4.6;
export const MAX_INERTIA_SPEED_RAD_S = 2.6;

export function clampPitchRad(pitchRad: number): number {
  return Math.max(MIN_PITCH_RAD, Math.min(MAX_PITCH_RAD, pitchRad));
}

export function clampSigned(value: number, limit: number): number {
  return Math.max(-limit, Math.min(limit, value));
}

export interface CameraTargetStepInput {
  dt: number;
  targetYawRad: number;
  targetPitchRad: number;
  velYawRad: number;
  velPitchRad: number;
  reducedMotion: boolean;
  isDragging: boolean;
  idlePaused: boolean;
  secondsSinceInteraction: number;
}

export interface CameraTargetStepOutput {
  targetYawRad: number;
  targetPitchRad: number;
  velYawRad: number;
  velPitchRad: number;
}

/**
 * Advances drag inertia coasting and slow idle azimuth drift while strictly
 * respecting prefers-reduced-motion.
 */
export function stepCameraTargets(
  input: CameraTargetStepInput
): CameraTargetStepOutput {
  if (input.reducedMotion) {
    return {
      targetYawRad: input.targetYawRad,
      targetPitchRad: clampPitchRad(input.targetPitchRad),
      velYawRad: 0,
      velPitchRad: 0,
    };
  }

  let yaw = input.targetYawRad;
  let pitch = clampPitchRad(input.targetPitchRad);
  let vy = input.velYawRad;
  let vp = input.velPitchRad;

  if (input.isDragging) {
    return {
      targetYawRad: yaw,
      targetPitchRad: pitch,
      velYawRad: 0,
      velPitchRad: 0,
    };
  }

  const hasInertia = Math.abs(vy) > 0.002 || Math.abs(vp) > 0.002;
  if (hasInertia) {
    yaw += vy * input.dt;
    const nextPitch = pitch + vp * input.dt;
    pitch = clampPitchRad(nextPitch);
    if (nextPitch <= MIN_PITCH_RAD || nextPitch >= MAX_PITCH_RAD) {
      vp = 0;
    }

    const decay = Math.exp(-INERTIA_DAMPING_RATE * input.dt);
    vy *= decay;
    vp *= decay;
    if (Math.abs(vy) <= 0.002) vy = 0;
    if (Math.abs(vp) <= 0.002) vp = 0;

    return {
      targetYawRad: yaw,
      targetPitchRad: pitch,
      velYawRad: vy,
      velPitchRad: vp,
    };
  }

  if (!input.idlePaused && input.secondsSinceInteraction >= IDLE_DRIFT_DELAY_SEC) {
    const t = Math.min(
      1,
      (input.secondsSinceInteraction - IDLE_DRIFT_DELAY_SEC) /
        IDLE_DRIFT_RAMP_SEC
    );
    const ramp = t * t * (3 - 2 * t);
    yaw += IDLE_DRIFT_RAD_PER_SEC * ramp * input.dt;
  }

  return {
    targetYawRad: yaw,
    targetPitchRad: pitch,
    velYawRad: 0,
    velPitchRad: 0,
  };
}

export interface LayerParallaxInput {
  yawRad: number;
  pitchRad: number;
  parallaxX: number;
  parallaxY: number;
  velYawRad: number;
  parallaxScale: number;
  reducedMotion: boolean;
}

/**
 * Computes world-space differential translation for a horizon ridge/haze layer
 * while leaving the celestial camera centered at the origin.
 */
export function computeLayerParallaxOffset(input: LayerParallaxInput): {
  x: number;
  y: number;
  z: number;
} {
  if (input.reducedMotion || input.parallaxScale <= 0) {
    return { x: 0, y: 0, z: 0 };
  }

  // Right vector perpendicular to look yaw in XZ horizon plane
  const rightX = Math.cos(input.yawRad);
  const rightZ = -Math.sin(input.yawRad);

  const lateralDrive =
    -input.parallaxX * 2.35 + clampSigned(-input.velYawRad * 0.9, 1.35);
  const lateralShift = lateralDrive * input.parallaxScale;

  const pitchDelta = input.pitchRad - DEFAULT_ALT_RAD;
  const verticalShift = clampSigned(
    (-input.parallaxY * 0.34 - pitchDelta * 0.55) * input.parallaxScale,
    0.48
  );

  return {
    x: rightX * lateralShift,
    y: verticalShift,
    z: rightZ * lateralShift,
  };
}
