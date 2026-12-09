import type { ModuleKind } from "@domusvox/core";
import rcdPhoto from "./photos/rcd.jpg";
import mcbPhoto from "./photos/mcb.jpg";
import mainSwitchPhoto from "./photos/main-switch.jpg";
import afddPhoto from "./photos/afdd.jpg";
import surgePhoto from "./photos/surge.jpg";
import fusePhoto from "./photos/fuse.jpg";
import contactorPhoto from "./photos/contactor.jpg";
import meterPhoto from "./photos/meter.jpg";
import voltageMonitorPhoto from "./photos/voltage-monitor.jpg";
import timeSwitchPhoto from "./photos/time-switch.jpg";
import dinSocketPhoto from "./photos/din-socket.jpg";
import terminalsPhoto from "./photos/terminals.jpg";
import blankPhoto from "./photos/blank.jpg";

/**
 * Example photos of real parts, so people find the print on their own ones:
 * where the rating, the curve or the residual current is written. Only photos
 * from Wikimedia Commons under CC0 or CC BY, cropped and scaled down; nothing
 * that shows a person or a home. Sources and licences also in photos/SOURCES.md.
 */
export interface PartPhoto {
  readonly src: string;
  readonly width: number;
  readonly height: number;
  /** Where the print sits, in percent of the photo: left, top, width, height. */
  readonly mark?: readonly [number, number, number, number];
  /** The file name on Wikimedia Commons. */
  readonly file: string;
  readonly license: "CC0 1.0" | "CC BY 3.0";
  /** Named only where the licence asks for it (CC BY). */
  readonly author?: string;
}

export const PART_PHOTOS: Partial<Record<ModuleKind, PartPhoto>> = {
  rcd: {
    src: rcdPhoto,
    width: 640,
    height: 423,
    mark: [3.8, 11.9, 25.6, 32.1],
    file: "One row of ABB 230V 16A fuses in fuse box in German shop, 2024 (max crop).jpg",
    license: "CC0 1.0",
  },
  mcb: {
    src: mcbPhoto,
    width: 272,
    height: 640,
    mark: [45.3, 10.7, 47.2, 20.2],
    file: "ABB installation contactor (German - Installationsschütz) 240V 24A installed in fuse box in Germany.jpg",
    license: "CC0 1.0",
  },
  main_switch: {
    src: mainSwitchPhoto,
    width: 640,
    height: 527,
    mark: [5.4, 59.7, 28.4, 20.8],
    file: "Tarifschalter 1x(Eaton Z-TS50-3) 000.jpg",
    license: "CC0 1.0",
  },
  afdd: {
    src: afddPhoto,
    width: 512,
    height: 640,
    mark: [9.1, 23.6, 56.8, 21.8],
    file: "УЗДП с функцией реле контроля напряжения УЗМ-50МД.jpg",
    license: "CC0 1.0",
  },
  surge: {
    src: surgePhoto,
    width: 624,
    height: 640,
    mark: [53.7, 23.1, 31.3, 21.8],
    file: "SwitchboardSurgeProtector-40kA-DinRail.jpg",
    license: "CC0 1.0",
  },
  fuse: {
    src: fusePhoto,
    width: 640,
    height: 263,
    mark: [47.8, 29.4, 11.8, 37.3],
    file: "DIAZED fuses.jpg",
    license: "CC BY 3.0",
    author: "Cherubino",
  },
  contactor: {
    src: contactorPhoto,
    width: 544,
    height: 640,
    mark: [20.8, 16.7, 58.5, 45.2],
    file: "ABB installation contactor (German - Installationsschütz) 240V 24A installed in fuse box in Germany.jpg",
    license: "CC0 1.0",
  },
  meter: {
    src: meterPhoto,
    width: 474,
    height: 640,
    mark: [10.0, 20.6, 84.0, 9.4],
    file: "Drehstromzaehler-Obernjesa.jpg",
    license: "CC0 1.0",
  },
  voltage_monitor: {
    src: voltageMonitorPhoto,
    width: 346,
    height: 518,
    mark: [8.3, 33.3, 83.3, 37.5],
    file: "Модульные блоки защиты российских брендов.jpg",
    license: "CC0 1.0",
  },
  time_switch: {
    src: timeSwitchPhoto,
    width: 384,
    height: 321,
    mark: [2.5, 69.6, 37.5, 28.3],
    file: "Fuse box with installation contactor and time switching clock for outdoor illumination in German shop, 2024 (cropped).jpg",
    license: "CC0 1.0",
  },
  din_socket: {
    src: dinSocketPhoto,
    width: 413,
    height: 518,
    file: "Модульные блоки защиты российских брендов.jpg",
    license: "CC0 1.0",
  },
  terminals: {
    src: terminalsPhoto,
    width: 577,
    height: 640,
    file: "Klemmleiste.jpg",
    license: "CC0 1.0",
  },
  blank: {
    src: blankPhoto,
    width: 326,
    height: 335,
    file: "Fuse box with installation contactor and time switching clock for outdoor illumination in German shop, 2024 (cropped).jpg",
    license: "CC0 1.0",
  },
};

/** The page of the photo on Wikimedia Commons. */
export function photoSource(photo: PartPhoto): string {
  return `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(photo.file.replaceAll(" ", "_"))}`;
}

export const LICENSE_URL: Record<PartPhoto["license"], string> = {
  "CC0 1.0": "https://creativecommons.org/publicdomain/zero/1.0/",
  "CC BY 3.0": "https://creativecommons.org/licenses/by/3.0/",
};
