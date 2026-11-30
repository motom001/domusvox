/**
 * Looks for the 3D view (issue #112): the same house in five styles. A look is
 * only colours and a shading mode, so switching costs nothing to download and
 * nothing extra on the hallway tablet. Lights, open windows and rooms stay
 * recognisable in every look, and the text below the view says the same.
 */

import type { MarkerState } from "./scene.ts";

export const LOOKS = ["natural", "comic", "blueprint", "pastel", "contrast"] as const;
export type LookId = (typeof LOOKS)[number];

/**
 * soft: shaded by the light (natural); toon: two flat tones (comic);
 * flat: no shading, see-through walls (blueprint).
 */
export type Shading = "soft" | "toon" | "flat";

export interface Palette {
  readonly background: string;
  readonly room: string;
  readonly roomLit: string;
  readonly slab: string;
  readonly wall: string;
  readonly shell: string;
  readonly window: string;
  readonly door: string;
  readonly ground: string;
  readonly markers: Readonly<Record<MarkerState, string>>;
}

export interface Look {
  readonly id: LookId;
  readonly palette: Palette;
  readonly shading: Shading;
  /** Colour of the outlines along walls and floors, or none. */
  readonly outline?: string;
  /** How solid inner walls are, from 0 (invisible) to 1. */
  readonly wallOpacity: number;
}

const MARKERS: Palette["markers"] = {
  on: "#ffc928",
  off: "#8a8a92",
  open: "#d62828",
  closed: "#2a9d4b",
  down: "#3a56d4",
  up: "#8a8a92",
  unknown: "#8a8a92",
};

/** The look as data. "natural" follows light and dark mode, the others keep their colours. */
export function lookOf(id: LookId, dark = false): Look {
  switch (id) {
    case "natural":
      return {
        id,
        shading: "soft",
        wallOpacity: 1,
        palette: {
          background: dark ? "#1d2127" : "#e9edf1",
          room: "#d6b088",
          roomLit: "#f6d47a",
          slab: "#ece6dc",
          wall: "#f7f4ee",
          shell: "#b9b2a6",
          window: "#8cc4e8",
          door: "#8a5a3b",
          ground: "#7d8f5a",
          markers: MARKERS,
        },
      };
    case "comic":
      return {
        id,
        shading: "toon",
        outline: "#1b1b1b",
        wallOpacity: 1,
        palette: {
          background: "#fdf6e3",
          room: "#ffe0a3",
          roomLit: "#ffd23f",
          slab: "#ffffff",
          wall: "#6ec1e4",
          shell: "#3b6ea5",
          window: "#9be7ff",
          door: "#e4572e",
          ground: "#8fd16a",
          markers: { ...MARKERS, on: "#ffd23f" },
        },
      };
    case "blueprint":
      return {
        id,
        shading: "flat",
        outline: "#e8f1ff",
        wallOpacity: 0.2,
        palette: {
          background: "#123a6b",
          room: "#1d4f8c",
          roomLit: "#c9a73a",
          slab: "#184579",
          wall: "#5d8fd0",
          shell: "#9fc3ec",
          window: "#cfe6ff",
          door: "#cfe6ff",
          ground: "#0e2f57",
          markers: { ...MARKERS, off: "#9fc3ec", up: "#9fc3ec", unknown: "#9fc3ec" },
        },
      };
    case "pastel":
      return {
        id,
        shading: "soft",
        wallOpacity: 1,
        palette: {
          background: "#f7f3fb",
          room: "#fdf1e7",
          roomLit: "#ffe9a8",
          slab: "#ffffff",
          wall: "#cdd9f2",
          shell: "#b8c4dd",
          window: "#bfe6f2",
          door: "#e8c4d4",
          ground: "#d6ead2",
          markers: { ...MARKERS, open: "#e06d6d", closed: "#6dbf8b", down: "#7d8fe0" },
        },
      };
    case "contrast":
      return {
        id,
        shading: "flat",
        outline: "#000000",
        wallOpacity: 1,
        palette: {
          background: "#000000",
          room: "#000000",
          roomLit: "#ffff00",
          slab: "#000000",
          wall: "#ffffff",
          shell: "#ffffff",
          window: "#00ffff",
          door: "#ffffff",
          ground: "#333333",
          markers: {
            on: "#ffff00",
            off: "#9a9a9a",
            open: "#ff4040",
            closed: "#00ff66",
            down: "#00ffff",
            up: "#9a9a9a",
            unknown: "#9a9a9a",
          },
        },
      };
  }
}

export function isLook(value: unknown): value is LookId {
  return typeof value === "string" && (LOOKS as readonly string[]).includes(value);
}

const KEY = "domusvox.house3d.look";

/** The look chosen on this device; high contrast when the person asked for it, otherwise natural. */
export function loadLook(highContrast: boolean): LookId {
  try {
    const stored = localStorage.getItem(KEY);
    if (isLook(stored)) return stored;
  } catch {
    // Storage blocked: fall back below.
  }
  return highContrast ? "contrast" : "natural";
}

export function saveLook(id: LookId): void {
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // Storage blocked: the look then lasts for this visit only.
  }
}
