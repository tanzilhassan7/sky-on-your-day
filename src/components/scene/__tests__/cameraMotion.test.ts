import { describe, expect, it } from "vitest";
import {
  computeLayerParallaxOffset,
  IDLE_DRIFT_DELAY_SEC,
  IDLE_DRIFT_RAD_PER_SEC,
  IDLE_DRIFT_RAMP_SEC,
  MAX_PITCH_RAD,
  MIN_PITCH_RAD,
  stepCameraTargets,
} from "../cameraMotion";

describe("Stage A camera inertia, idle drift, and ridge parallax", () => {
  it("applies decaying drag inertia on release and respects pitch bounds", () => {
    const step1 = stepCameraTargets({
      dt: 0.05,
      targetYawRad: 0,
      targetPitchRad: 0.4,
      velYawRad: 1.2,
      velPitchRad: 0.4,
      reducedMotion: false,
      isDragging: false,
      idlePaused: false,
      secondsSinceInteraction: 0,
    });

    expect(step1.targetYawRad).toBeGreaterThan(0);
    expect(step1.targetPitchRad).toBeGreaterThan(0.4);
    expect(step1.velYawRad).toBeLessThan(1.2);
    expect(step1.velYawRad).toBeGreaterThan(0.8);

    const clampedLow = stepCameraTargets({
      dt: 0.2,
      targetYawRad: 0,
      targetPitchRad: MIN_PITCH_RAD,
      velYawRad: 0,
      velPitchRad: -1.0,
      reducedMotion: false,
      isDragging: false,
      idlePaused: false,
      secondsSinceInteraction: 0,
    });
    expect(clampedLow.targetPitchRad).toBe(MIN_PITCH_RAD);
    expect(clampedLow.velPitchRad).toBe(0);

    const clampedHigh = stepCameraTargets({
      dt: 0.2,
      targetYawRad: 0,
      targetPitchRad: MAX_PITCH_RAD,
      velYawRad: 0,
      velPitchRad: 1.0,
      reducedMotion: false,
      isDragging: false,
      idlePaused: false,
      secondsSinceInteraction: 0,
    });
    expect(clampedHigh.targetPitchRad).toBe(MAX_PITCH_RAD);
    expect(clampedHigh.velPitchRad).toBe(0);
  });

  it("begins slow idle azimuth drift only after settle delay and honors idlePaused", () => {
    const beforeDelay = stepCameraTargets({
      dt: 0.5,
      targetYawRad: 1.0,
      targetPitchRad: 0.5,
      velYawRad: 0,
      velPitchRad: 0,
      reducedMotion: false,
      isDragging: false,
      idlePaused: false,
      secondsSinceInteraction: IDLE_DRIFT_DELAY_SEC - 0.1,
    });
    expect(beforeDelay.targetYawRad).toBe(1.0);

    const afterRamp = stepCameraTargets({
      dt: 1.0,
      targetYawRad: 1.0,
      targetPitchRad: 0.5,
      velYawRad: 0,
      velPitchRad: 0,
      reducedMotion: false,
      isDragging: false,
      idlePaused: false,
      secondsSinceInteraction: IDLE_DRIFT_DELAY_SEC + IDLE_DRIFT_RAMP_SEC + 1,
    });
    expect(afterRamp.targetYawRad).toBeCloseTo(
      1.0 + IDLE_DRIFT_RAD_PER_SEC,
      8
    );

    const paused = stepCameraTargets({
      dt: 1.0,
      targetYawRad: 1.0,
      targetPitchRad: 0.5,
      velYawRad: 0,
      velPitchRad: 0,
      reducedMotion: false,
      isDragging: false,
      idlePaused: true,
      secondsSinceInteraction: 10,
    });
    expect(paused.targetYawRad).toBe(1.0);
  });

  it("disables inertia, idle drift, and ridge parallax when prefers-reduced-motion is active", () => {
    const stepped = stepCameraTargets({
      dt: 0.5,
      targetYawRad: 0.5,
      targetPitchRad: 0.3,
      velYawRad: 2.0,
      velPitchRad: 1.0,
      reducedMotion: true,
      isDragging: false,
      idlePaused: false,
      secondsSinceInteraction: 12,
    });
    expect(stepped.targetYawRad).toBe(0.5);
    expect(stepped.targetPitchRad).toBe(0.3);
    expect(stepped.velYawRad).toBe(0);
    expect(stepped.velPitchRad).toBe(0);

    const parallax = computeLayerParallaxOffset({
      yawRad: 0.5,
      pitchRad: 0.7,
      parallaxX: 0.8,
      parallaxY: -0.6,
      velYawRad: 1.5,
      parallaxScale: 1.25,
      reducedMotion: true,
    });
    expect(parallax).toEqual({ x: 0, y: 0, z: 0 });
  });

  it("produces strictly larger parallax displacement for near ridges than far ridges", () => {
    const far = computeLayerParallaxOffset({
      yawRad: 0,
      pitchRad: 0.52,
      parallaxX: 0.8,
      parallaxY: 0.3,
      velYawRad: -0.6,
      parallaxScale: 0.2,
      reducedMotion: false,
    });
    const mid = computeLayerParallaxOffset({
      yawRad: 0,
      pitchRad: 0.52,
      parallaxX: 0.8,
      parallaxY: 0.3,
      velYawRad: -0.6,
      parallaxScale: 0.68,
      reducedMotion: false,
    });
    const near = computeLayerParallaxOffset({
      yawRad: 0,
      pitchRad: 0.52,
      parallaxX: 0.8,
      parallaxY: 0.3,
      velYawRad: -0.6,
      parallaxScale: 1.25,
      reducedMotion: false,
    });

    expect(Math.hypot(near.x, near.z)).toBeGreaterThan(
      Math.hypot(mid.x, mid.z)
    );
    expect(Math.hypot(mid.x, mid.z)).toBeGreaterThan(
      Math.hypot(far.x, far.z)
    );
  });
});
