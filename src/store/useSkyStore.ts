import { create } from "zustand";
import type { ObserverLocation } from "@/lib/astronomy";

export type CardinalDirection = "N" | "E" | "S" | "W";

export const CARDINAL_AZIMUTH: Record<CardinalDirection, number> = {
  N: 0,
  E: 90,
  S: 180,
  W: 270,
};

export const MIN_FOV_DEG = 25;
export const MAX_FOV_DEG = 95;
export const DEFAULT_FOV_DEG = 74;
export const DEFAULT_VIEW_ALT_DEG = 30;

export const DEFAULT_OBSERVER_PLACE: ObserverLocation = {
  name: "Delhi, India",
  latitude: 28.65195,
  longitude: 77.23149,
  timezone: "Asia/Kolkata",
  elevationMeters: 227,
  country: "India",
  admin1: "Delhi",
};

export interface SkyStoreState {
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  place: ObserverLocation;
  caption: string;
  showStarsInDaytime: boolean;
  facing: CardinalDirection | null;
  viewAzDeg: number;
  viewAltDeg: number;
  fovDeg: number;
  viewVersion: number;
  showTempStarLabels: boolean;
  setDate: (date: string) => void;
  setTime: (time: string) => void;
  setPlace: (place: ObserverLocation) => void;
  setCaption: (caption: string) => void;
  setShowStarsInDaytime: (show: boolean) => void;
  setFacing: (facing: CardinalDirection, altDeg?: number) => void;
  setViewAngles: (azDeg: number, altDeg: number, fovDeg?: number) => void;
  setFovDeg: (fovDeg: number) => void;
  setShowTempStarLabels: (show: boolean) => void;
}

export function clampFov(fov: number): number {
  return Math.max(MIN_FOV_DEG, Math.min(MAX_FOV_DEG, fov));
}

export const useSkyStore = create<SkyStoreState>((set) => ({
  date: "2026-12-05",
  time: "21:00",
  place: DEFAULT_OBSERVER_PLACE,
  caption: "",
  showStarsInDaytime: false,
  facing: "N",
  viewAzDeg: 0,
  viewAltDeg: DEFAULT_VIEW_ALT_DEG,
  fovDeg: DEFAULT_FOV_DEG,
  viewVersion: 0,
  showTempStarLabels: false,
  setDate: (date) => set({ date }),
  setTime: (time) => set({ time }),
  setPlace: (place) => set({ place }),
  setCaption: (caption) => set({ caption }),
  setShowStarsInDaytime: (showStarsInDaytime) => set({ showStarsInDaytime }),
  setFacing: (facing, altDeg) =>
    set((state) => ({
      facing,
      viewAzDeg: CARDINAL_AZIMUTH[facing],
      viewAltDeg: altDeg ?? DEFAULT_VIEW_ALT_DEG,
      viewVersion: state.viewVersion + 1,
    })),
  setViewAngles: (viewAzDeg, viewAltDeg, fovDeg) =>
    set((state) => ({
      facing: null,
      viewAzDeg,
      viewAltDeg,
      fovDeg: fovDeg !== undefined ? clampFov(fovDeg) : state.fovDeg,
      viewVersion: state.viewVersion + 1,
    })),
  setFovDeg: (fovDeg) => set({ fovDeg: clampFov(fovDeg) }),
  setShowTempStarLabels: (showTempStarLabels) => set({ showTempStarLabels }),
}));
