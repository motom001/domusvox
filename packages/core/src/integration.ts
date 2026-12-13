/**
 * The interface between the core and smart home systems (feature F9).
 *
 * The core contains no smart home platform. Home Assistant, Homey and the
 * demo house are packages that implement this interface.
 */

/**
 * A device's battery (#735), if it runs on one and the system says: how full
 * it is, and whether the system itself calls it low (its own threshold).
 */
export interface Battery {
  /** 0 to 100 percent. */
  readonly percent?: number;
  /** The system says the battery is low ("battery low"); wins over the percentage. */
  readonly low?: boolean;
}

/** What a device does now, by kind, and its battery if it has one (#735). */
export type DeviceState = KindState & { readonly battery?: Battery };

type KindState =
  | { readonly kind: "light"; readonly on: boolean }
  | {
      readonly kind: "contact";
      /** Anything but fully closed; a tilted window is open too. */
      readonly open: boolean;
      /** Windows: open only at the top (tilt and turn), e.g. from a window handle sensor. */
      readonly tilted?: boolean;
      /** Gates and garage doors: how far open, 0 (closed) to 100 (fully open), if the sensor knows. */
      readonly position?: number;
    }
  | {
      readonly kind: "cover";
      /** 0 is fully closed (shutter down), 100 is fully open (shutter up). */
      readonly position: number;
      /** Set while the shutter is moving, so the view can show it at once. */
      readonly moving?: "opening" | "closing";
    }
  | { readonly kind: "temperature"; readonly celsius: number }
  | {
      readonly kind: "fan";
      readonly on: boolean;
      /** How fast, 0 to 100 percent of full speed, if the fan says. */
      readonly percent?: number;
    }
  | {
      readonly kind: "humidity";
      /** Relative humidity in percent, 0 to 100. */
      readonly percent: number;
    }
  | {
      readonly kind: "thermostat";
      /** What it measures in the room, if it says. */
      readonly celsius?: number;
      /** The set temperature. */
      readonly target?: number;
      /** How much it asks for heat, 0 to 100 percent (Matter PIHeatingDemand), if it says. */
      readonly demand?: number;
    }
  | {
      readonly kind: "soil";
      /** Soil moisture in percent, 0 (dry) to 100 (wet) (#491). */
      readonly percent: number;
    }
  | {
      readonly kind: "alarm";
      /** The alarm sounds (#244). */
      readonly alarm: boolean;
      /** What it warns of, if the system says. */
      readonly what?: AlarmKind;
      /** The battery should be changed soon. */
      readonly lowBattery?: boolean;
    }
  | {
      readonly kind: "motion";
      /** Someone moves in front of the sensor, or is there (presence) (#194). */
      readonly detected: boolean;
    }
  | {
      readonly kind: "plug";
      /** Power goes to what is plugged in (#230). */
      readonly on: boolean;
      /** What it draws now, in watts, if the plug measures it (#226). */
      readonly watts?: number;
    }
  | {
      readonly kind: "speaker";
      /** Music or speech is playing now (#240). */
      readonly playing: boolean;
      /** What plays, as the system names it (title, and artist if known). */
      readonly title?: string;
      /** How loud, 0 to 100 percent, if the system says. */
      readonly volume?: number;
    }
  | {
      readonly kind: "lock";
      /** The bolt is thrown (#236). */
      readonly locked: boolean;
      /** The lock could not finish locking or unlocking. */
      readonly jammed?: boolean;
    }
  | {
      readonly kind: "valve";
      /** Open: water runs, to the garden (#491) or through a heating loop (#479). */
      readonly open: boolean;
      /** How far open, 0 to 100, if the actuator says. */
      readonly percent?: number;
      /** Seconds until it closes by itself, if the valve says. */
      readonly remaining?: number;
      /** Water that went through, in litres, if a watering controller counts it (#242). */
      readonly litres?: number;
    }
  | {
      readonly kind: "doorbell";
      /** Someone rang a moment ago; clears by itself after a minute (#264). */
      readonly ringing: boolean;
      /** Someone is talking on the intercom right now (#585). */
      readonly talking?: boolean;
      /** When it last rang, as an ISO time, if the system says. */
      readonly since?: string;
    }
  | {
      readonly kind: "power";
      /**
       * Active power in watts as the device counts it (#658): a grid meter
       * positive when drawing, a solar inverter positive when producing, a
       * battery positive when discharging. The fuse box's power sources say
       * when a device counts the other way round.
       */
      readonly watts: number;
      /** A battery: how full it is, 0 to 100 percent, if it says. */
      readonly percent?: number;
    }
  | {
      readonly kind: "other";
      /** On or off, if the system says; a device of an unknown kind only shows it (#194). */
      readonly on?: boolean;
    }
  | {
      readonly kind: "unavailable";
      /**
       * Set when the whole smart home system cannot be reached (its name, e.g. "Homey"),
       * not just this one device, so the view can say why (D53).
       */
      readonly offline?: string;
    };

/** What an alarm warns of (#244). */
export const ALARM_KINDS = ["smoke", "co", "gas", "heat", "water"] as const;
export type AlarmKind = (typeof ALARM_KINDS)[number];

/** How long a doorbell counts as ringing after a ring (#264). */
export const RING_MS = 60_000;

export type DeviceStates = ReadonlyMap<string, DeviceState>;

export type Command =
  | { readonly deviceId: string; readonly action: "turn_on" }
  | { readonly deviceId: string; readonly action: "turn_off" }
  | {
      readonly deviceId: string;
      readonly action: "set_position";
      /** Target position from 0 (closed) to 100 (open). */
      readonly position: number;
    }
  | {
      readonly deviceId: string;
      readonly action: "set_temperature";
      /** Set temperature in °C. */
      readonly celsius: number;
    };

/** Addresses of a camera's picture on the DomusVox server (#438). */
export interface CameraPicture {
  readonly still: string;
  /** MJPEG, for an <img>; missing if the system has no live picture. */
  readonly live?: string;
}

export type StatesListener = (states: DeviceStates) => void;

export interface Integration {
  /** Stable identifier, e.g. "demo" or "homeassistant". */
  readonly id: string;
  /** Current state of every known device, keyed by DomusVox device id. */
  states(): DeviceStates;
  /** Called with the full state map whenever something changes. Returns an unsubscribe function. */
  subscribe(listener: StatesListener): () => void;
  /**
   * Asks the smart home system to do something. Resolves when the command was
   * accepted, not when it is done: the result shows in the states (D53).
   */
  execute(command: Command): Promise<void>;
  /** The name of the system a device comes from ("Homey"), for messages like "Homey did not respond". */
  sourceName?(deviceId: string): string | undefined;
  /**
   * Where a camera's picture can be seen through the DomusVox server (#438):
   * a still picture, and a live one if the system has it. Undefined if none.
   */
  picture?(deviceId: string): CameraPicture | undefined;
  /** Doorbells: the camera the system knows to belong to it (a video doorbell, #264). */
  cameraOf?(deviceId: string): string | undefined;
  /** Called when the system refused or could not carry out an accepted command. */
  onCommandFailed?(listener: (failed: { readonly deviceId: string }) => void): () => void;
}

/** How open a window, door or gate is, in the three steps people use. */
export type Openness = "closed" | "tilted" | "open";

/** Closed, tilted or open; sensors that only know open or closed give "open" or "closed". */
export function openness(state: Extract<DeviceState, { kind: "contact" }>): Openness {
  if (!state.open) return "closed";
  return state.tilted ? "tilted" : "open";
}
