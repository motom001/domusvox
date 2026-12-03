import type { LocalizedName, RegionPackage } from "@domusvox/core";

/**
 * What the Saxony package is, without its code (#299): enough to offer it
 * after an address in Saxony was found. The code is loaded on a yes.
 */
export const SACHSEN_NAME: LocalizedName = { en: "Saxony (GeoSN)", de: "Sachsen (GeoSN)" };

export const SACHSEN_SENDS: LocalizedName = {
  en: "The rough position of the address goes to the land survey office of Saxony (GeoSN) to fetch the official building outlines, the road areas, the parcels and an aerial photo of the area around the house.",
  de: "Die ungefähre Position der Adresse geht an die Landesvermessung Sachsen (GeoSN), um die amtlichen Gebäudeumrisse, die Straßenflächen, die Flurstücke und ein Luftbild der Umgebung des Hauses zu holen.",
};

export const sachsenPackage: RegionPackage = {
  id: "sachsen",
  name: SACHSEN_NAME,
  regions: ["DE-SN"],
  adds: {
    en: "official building outlines, parcels with their numbers from the land register, and an aerial photo",
    de: "amtliche Gebäudeumrisse, Flurstücke mit ihren Nummern aus dem Liegenschaftskataster und ein Luftbild",
  },
  sends: SACHSEN_SENDS,
  licence: {
    en: "Data licence Germany, attribution, version 2.0 (dl-de/by-2.0)",
    de: "Datenlizenz Deutschland – Namensnennung – Version 2.0 (dl-de/by-2.0)",
  },
  load: () => import("./sachsen.ts").then((m) => m.createSachsenSource()),
};
