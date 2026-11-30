/**
 * The interface between the core and smart home systems (feature F9).
 *
 * The core contains no smart home platform. Home Assistant, Homey and the
 * demo house are packages that implement this interface.
 */

export type DeviceState =
  | { readonly kind: "light"; readonly on: boolean }
  | { readonly kind: "contact"; readonly open: boolean }
  | {
      readonly kind: "cover";
      /** 0 is fully closed (shutter down), 100 is fully open (shutter up). */
      readonly position: number;
      /** Set while the shutter is moving, so the view can show it at once. */
      readonly moving?: "opening" | "closing";
    }
  | { readonly kind: "temperature"; readonly celsius: number }
  | { readonly kind: "unavailable" };

export type DeviceStates = ReadonlyMap<string, DeviceState>;

export type Command =
  | { readonly deviceId: string; readonly action: "turn_on" }
  | { readonly deviceId: string; readonly action: "turn_off" }
  | {
      readonly deviceId: string;
      readonly action: "set_position";
      /** Target position from 0 (closed) to 100 (open). */
      readonly position: number;
    };

export type StatesListener = (states: DeviceStates) => void;

export interface Integration {
  /** Stable identifier, e.g. "demo" or "homeassistant". */
  readonly id: string;
  /** Current state of every known device, keyed by DomusVox device id. */
  states(): DeviceStates;
  /** Called with the full state map whenever something changes. Returns an unsubscribe function. */
  subscribe(listener: StatesListener): () => void;
  /** Asks the smart home system to do something. Resolves when the system accepted it. */
  execute(command: Command): Promise<void>;
}
