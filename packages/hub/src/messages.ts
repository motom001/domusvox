/**
 * What the DomusVox core in the home network and the views say to each other
 * (D53). Integration-neutral: a view never learns how Homey or another system
 * is reached, only the devices, their states and whether each system answers.
 */
import type { DeviceKind, DeviceState } from "@domusvox/core";

/** Why a smart home system cannot be reached right now. */
export type SourceProblem = "unauthorized" | "unreachable" | "error";

/** One device as an integration offers it to the core. */
export interface SourceDevice {
  /** DomusVox device id, e.g. "homey-…"; lowercase letters, digits and dashes. */
  readonly id: string;
  readonly name: string;
  readonly kind: DeviceKind;
  /** Where the system keeps it, innermost first ("Kitchen", "Ground floor"). */
  readonly zones: readonly string[];
  readonly state: DeviceState;
  /**
   * Cameras: the core can show their picture (#438). "still" for a single
   * picture, "live" when the system can also send a moving one.
   */
  readonly picture?: PictureKind;
  /**
   * Doorbells: a camera of the same device in the system (a video doorbell),
   * so a ring can show who is there (#264).
   */
  readonly camera?: string;
  /**
   * The device itself, the same in every system that reports it, e.g.
   * "zigbee:0x00158d0001a2b3c4" (#48). One device has one source (D53): when
   * two systems report the same hardware as the same kind, the core shows it
   * once, from the system closest to the device.
   */
  readonly hardware?: string;
}

/** What picture a camera offers through the core: a single one, or also a live one. */
export type PictureKind = "still" | "live";

/**
 * A place the system knows, such as a floor or a room (Homey zones, Home
 * Assistant floors and areas), so a house can start from it (#366).
 */
export interface SourcePlace {
  /** The system's own id, unique within the system. */
  readonly id: string;
  readonly name: string;
  /** The place it lies in; none for the top. */
  readonly parent?: string;
}

/**
 * Where a system says the house is (#366): its own location setting, as
 * latitude and longitude. Only the Workbench sees it (GET /api/sources), to
 * suggest the address; the views' status never carries it.
 */
export interface SourceLocation {
  readonly lat: number;
  readonly lon: number;
}

/** One device as the core hands it to the views: with the system it comes from. */
export interface HubDevice extends SourceDevice {
  /** Id of the integration, e.g. "homey". */
  readonly source: string;
  /**
   * Ids the same device has in other systems, which the core does not show
   * again (#48). A house that linked one of them finds the device by it.
   */
  readonly aliases?: readonly string[];
}

/** A connected smart home system and how it is doing. */
export interface SourceInfo {
  readonly id: string;
  /** Shown to people: "Homey". */
  readonly name: string;
  readonly connected: boolean;
  readonly problem?: SourceProblem;
}

/** GET /api/devices, and the "status" event on /api/devices/events. */
export interface HubStatus {
  readonly sources: readonly SourceInfo[];
  readonly devices: readonly HubDevice[];
  /** The places of every connected system, with the system they come from (#366). */
  readonly places?: readonly (SourcePlace & { readonly source: string })[];
}

/** The answer to POST /api/devices/command: accepted, the result follows as states. */
export interface CommandAccepted {
  readonly id: string;
}

/** The "command" event: a command the system refused or could not carry out. */
export interface CommandFailed {
  readonly id: string;
  readonly deviceId: string;
  /** Name of the system, for "Homey did not carry out …". */
  readonly source: string;
}
