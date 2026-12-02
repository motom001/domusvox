/**
 * A Bosch laser meter over Web Bluetooth (#270), tested with the Universal
 * Distance 50C. It speaks Bosch's "MT" protocol, as the laser button in the
 * openPlan3D fork does (motom001/openPlan3D#69): no pairing in the system
 * settings, the browser asks for the device once. Chrome and Edge only.
 */

const SERVICES = [
  0xfde8,
  "00005301-0000-0041-5253-534f46540000", // pii-check: ignore (Bluetooth UUID)
  "02a6c0d0-0451-4000-b000-fb3210111989", // pii-check: ignore (Bluetooth UUID)
] as const;
const CHARACTERISTIC: Readonly<Record<string, string>> = {
  [String(0xfde8)]: "02a6c0d2-0451-4000-b000-fb3210111989", // pii-check: ignore (Bluetooth UUID)
  "00005301-0000-0041-5253-534f46540000": "00004301-0000-0041-5253-534f46540000", // pii-check: ignore (Bluetooth UUID)
  "02a6c0d0-0451-4000-b000-fb3210111989": "02a6c0d1-0451-4000-b000-fb3210111989", // pii-check: ignore (Bluetooth UUID)
};
/** Asks the meter to send every measurement taken on it. */
const AUTOSYNC = [0xc0, 0x55, 0x02, 0x01, 0x00, 0x1a];
/** Asks the meter to take one measurement. */
const MEASURE = [0xc0, 0x40, 0x01, 0x00, 0xfa];

/** The few parts of Web Bluetooth used here (not in TypeScript's DOM types). */
interface Characteristic extends EventTarget {
  readonly value?: DataView;
  readonly properties: { readonly writeWithoutResponse: boolean };
  startNotifications(): Promise<unknown>;
  writeValue(data: Uint8Array): Promise<void>;
  writeValueWithoutResponse(data: Uint8Array): Promise<void>;
}
interface Device extends EventTarget {
  readonly name?: string;
  readonly gatt?: {
    connect(): Promise<{
      getPrimaryService(id: number | string): Promise<{
        getCharacteristic(id: string): Promise<Characteristic>;
      }>;
      disconnect(): void;
    }>;
  };
}
interface Bluetooth {
  requestDevice(options: unknown): Promise<Device>;
}

const bluetooth = (): Bluetooth | undefined =>
  (globalThis.navigator as { bluetooth?: Bluetooth } | undefined)?.bluetooth;

/** Whether this browser can talk to a laser meter. */
export function laserAvailable(): boolean {
  return bluetooth() !== undefined;
}

/**
 * A message from the meter: a distance in metres, "error" for a failed
 * measurement, or undefined for anything else (acknowledgements, angles).
 */
export function decodeLaser(view: DataView): number | "error" | undefined {
  const n = view.byteLength;
  if (
    n >= 11 &&
    view.getUint8(0) === 0xc0 &&
    view.getUint8(1) === 0x55 &&
    view.getUint8(2) === 0x10
  ) {
    const mode = (view.getUint8(3) >> 2) & 0x3f;
    if (mode === 63) return "error";
    // Single distance and continuous measuring; areas, volumes and angles are not lengths.
    if (mode !== 1 && mode !== 2) return undefined;
    const metres = view.getFloat32(7, true);
    return Number.isFinite(metres) && metres > 0 ? Math.round(metres * 10_000) / 10_000 : "error";
  }
  // Older meters (GLM 50 C and the like).
  if (n >= 6 && (view.getUint8(0) & 0xc0) === 0 && view.getUint8(1) === 0x04) {
    const raw = view.getUint32(2, true);
    return raw ? Math.round(raw * 0.5) / 10_000 : "error";
  }
  return undefined;
}

export interface Laser {
  /** The meter's name, e.g. "UD 50C". */
  readonly name: string;
  /** Takes a measurement from here, as the button on the meter does. */
  measure(): Promise<void>;
  disconnect(): void;
}

/**
 * Asks for a laser meter and connects to it. Each measurement taken on it
 * arrives at `onValue`; `onGone` is called when it goes away.
 */
export async function connectLaser(handlers: {
  readonly onValue: (value: number | "error") => void;
  readonly onGone: () => void;
}): Promise<Laser> {
  const bt = bluetooth();
  if (!bt) throw new Error("No Web Bluetooth here.");
  const device = await bt.requestDevice({
    filters: [
      { namePrefix: "UD" },
      { namePrefix: "Bosch" },
      { namePrefix: "GLM" },
      { namePrefix: "PLR" },
      { services: [0xfde8] },
    ],
    optionalServices: SERVICES,
  });
  if (!device.gatt) throw new Error("The meter has no Bluetooth service.");
  const server = await device.gatt.connect();
  let found: Characteristic | undefined;
  for (const id of SERVICES) {
    try {
      const service = await server.getPrimaryService(id);
      found = await service.getCharacteristic(CHARACTERISTIC[String(id)] ?? "");
      break;
    } catch {
      // Not this one; try the next.
    }
  }
  if (!found) {
    server.disconnect();
    throw new Error("No known laser service.");
  }
  const characteristic = found;
  characteristic.addEventListener("characteristicvaluechanged", () => {
    const value = characteristic.value && decodeLaser(characteristic.value);
    if (value !== undefined) handlers.onValue(value);
  });
  device.addEventListener("gattserverdisconnected", handlers.onGone);
  await characteristic.startNotifications();
  const send = (bytes: readonly number[]) => {
    const data = new Uint8Array(bytes);
    return characteristic.properties.writeWithoutResponse
      ? characteristic.writeValueWithoutResponse(data)
      : characteristic.writeValue(data);
  };
  await send(AUTOSYNC);
  return {
    name: device.name ?? "Laser",
    measure: () => send(MEASURE),
    disconnect: () => {
      device.removeEventListener("gattserverdisconnected", handlers.onGone);
      server.disconnect();
    },
  };
}
