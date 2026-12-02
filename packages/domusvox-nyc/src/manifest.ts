import type { LocalizedName, RegionPackage } from "@domusvox/core";

/**
 * What the New York City package is, without its code (#300): offered after
 * an address in one of the five boroughs was found, loaded on a yes.
 */
export const NYC_NAME: LocalizedName = {
  en: "New York City (NYC Open Data)",
  de: "New York City (NYC Open Data)",
};

export const NYC_SENDS: LocalizedName = {
  en: "The rough position of the address goes to the building map of New York City (NYC Open Data, hosted by Esri) to fetch the building footprints with their roof heights, and to New York State (NYS ITS) for an aerial photo of the area around the house.",
  de: "Die ungefähre Position der Adresse geht an die Gebäudekarte von New York City (NYC Open Data, bei Esri) für die Gebäudeumrisse mit Dachhöhe und an den Staat New York (NYS ITS) für ein Luftbild der Umgebung des Hauses.",
};

export const nycPackage: RegionPackage = {
  id: "nyc",
  name: NYC_NAME,
  regions: ["US-NY"],
  // The five boroughs, a little generously.
  bounds: { south: 40.49, west: -74.26, north: 40.92, east: -73.69 },
  adds: {
    en: "official building footprints with roof height and year of construction, and an aerial photo",
    de: "amtliche Gebäudeumrisse mit Dachhöhe und Baujahr und ein Luftbild",
  },
  sends: NYC_SENDS,
  licence: {
    en: "NYC Open Data terms of use (free to use, provided as is); aerial photos: NYS ITS Geospatial Services",
    de: "Nutzungsbedingungen von NYC Open Data (frei nutzbar, ohne Gewähr); Luftbilder: NYS ITS Geospatial Services",
  },
  load: () => import("./nyc.ts").then((m) => m.createNycSource()),
};
