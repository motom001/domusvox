import type { LocalizedName, RegionPackage } from "@domusvox/core";

/**
 * What the New Orleans package is, without its code (#301): offered after an
 * address in Orleans Parish was found, loaded on a yes.
 */
export const NOLA_NAME: LocalizedName = {
  en: "New Orleans (City GIS)",
  de: "New Orleans (Stadt-GIS)",
};

export const NOLA_SENDS: LocalizedName = {
  en: "The rough position of the address goes to the map server of the City of New Orleans (maps.nola.gov) to fetch the official building footprints around the house.",
  de: "Die ungefähre Position der Adresse geht an den Kartenserver der Stadt New Orleans (maps.nola.gov), um die amtlichen Gebäudeumrisse um das Haus zu holen.",
};

export const newOrleansPackage: RegionPackage = {
  id: "new-orleans",
  name: NOLA_NAME,
  regions: ["US-LA"],
  // Orleans Parish, a little generously.
  bounds: { south: 29.86, west: -90.14, north: 30.2, east: -89.62 },
  adds: {
    en: "official building footprints of the city",
    de: "amtliche Gebäudeumrisse der Stadt",
  },
  sends: NOLA_SENDS,
  licence: {
    en: "Public domain, U.S. government works (City of New Orleans, eGIS Team)",
    de: "Gemeinfrei, Werke US-amerikanischer Behörden (City of New Orleans, eGIS Team)",
  },
  load: () => import("./new-orleans.ts").then((m) => m.createNewOrleansSource()),
};
