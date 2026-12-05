import { create } from "zustand";
import type { ObserverLocation } from "@/lib/astronomy";

export type CardinalDirection = "N" | "E" | "S" | "W";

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
  facing: CardinalDirection;
  showTempLabels: boolean;
  setDate: (date: string) => void;
  setTime: (time: string) => void;
  setPlace: (place: ObserverLocation) => void;
  setCaption: (caption: string) => void;
  setShowStarsInDaytime: (show: boolean) => void;
  setFacing: (facing: CardinalDirection) => void;
  setShowTempLabels: (show: boolean) => void;
}

export const useSkyStore = create<SkyStoreState>((set) => ({
  date: "2026-12-05",
  time: "21:00",
  place: DEFAULT_OBSERVER_PLACE,
  caption: "",
  showStarsInDaytime: false,
  facing: "N",
  showTempLabels: true,
  setDate: (date) => set({ date }),
  setTime: (time) => set({ time }),
  setPlace: (place) => set({ place }),
  setCaption: (caption) => set({ caption }),
  setShowStarsInDaytime: (showStarsInDaytime) => set({ showStarsInDaytime }),
  setFacing: (facing) => set({ facing }),
  setShowTempLabels: (showTempLabels) => set({ showTempLabels }),
}));
