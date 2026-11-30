/**
 * The interface between the core and smart home systems (feature F9).
 *
 * The core contains no smart home platform. Home Assistant, Homey and the
 * demo house are packages that implement this interface.
 */

export type DeviceState =
  | { readonly kind: "light"; readonly on: boolean }
  | { readonly kind: "contact"; readonly open: boolean }
  | { readonly kind: "temperature"; readonly celsius: number }
  | { readonly kind: "unavailable" };

export type DeviceStates = ReadonlyMap<string, DeviceState>;

export type Command =
  | { readonly deviceId: string; readonly action: "turn_on" }
  | { readonly deviceId: string; readonly action: "turn_off" };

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
