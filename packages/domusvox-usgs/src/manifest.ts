import type { LocalizedName, RegionPackage } from "@domusvox/core";

/**
 * What the USGS package is, without its code (#302): offered after an
 * address in the United States was found, loaded on a yes.
 */
export const USGS_NAME: LocalizedName = {
  en: "Ground heights USA (USGS)",
  de: "Bodenhöhen USA (USGS)",
};

export const USGS_SENDS: LocalizedName = {
  en: "Five points at and around the house (the middle and 15 m to each side) go one by one to the elevation service of the U.S. Geological Survey, to learn how high the ground lies there.",
  de: "Fünf Punkte am und um das Haus (die Mitte und je 15 m daneben) gehen einzeln an den Höhendienst des U.S. Geological Survey, um zu erfahren, wie hoch der Boden dort liegt.",
};

export const usgsPackage: RegionPackage = {
  id: "usgs",
  name: USGS_NAME,
  regions: ["US"],
  adds: {
    en: "the height of the ground at your house and which way it slopes",
    de: "die Höhe des Bodens an deinem Haus und in welche Richtung er abfällt",
  },
  sends: USGS_SENDS,
  licence: {
    en: "Public domain, U.S. Geological Survey, 3D Elevation Program",
    de: "Gemeinfrei, U.S. Geological Survey, 3D Elevation Program",
  },
  load: () => import("./usgs.ts").then((m) => m.createUsgsSource()),
};
