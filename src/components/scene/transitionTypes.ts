import type * as THREE from "three";
import type { SkyState } from "@/lib/astronomy";

export interface SkyTransitionState {
  active: boolean;
  /** Spin angle around poleAxis in radians (sweeps e.g. -4*PI -> 0) */
  spinAngle: number;
  /** Curved star-trail arc length in radians (peaks mid-spin, 0 at rest) */
  trailAngle: number;
  /** Trail opacity multiplier [0, 1] that fades cleanly during deceleration */
  trailStrength: number;
  /** Normalized progress [0, 1] for Moon & planets moving into target positions */
  progress: number;
  /** True celestial pole of date in Three.js horizontal coordinates */
  poleAxis: THREE.Vector3;
  prevSky: SkyState | null;
  targetSky: SkyState | null;
}

export interface CameraMotionState {
  yawRad: number;
  pitchRad: number;
  /** Damped normalized pointer offset [-1, 1] */
  parallaxX: number;
  parallaxY: number;
  /** Active drag/inertia angular velocity (rad/s) */
  velYawRad: number;
  velPitchRad: number;
  reducedMotion: boolean;
}
