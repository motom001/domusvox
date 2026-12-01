import { pipe } from "./link.ts";

/** Largest file taken out of a ZIP, so that a broken or hostile archive cannot fill the memory. */
const ZIP_ENTRY_LIMIT = 32 * 1024 * 1024;

/** Why a ZIP could not be read. */
export class ZipError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ZipError";
  }
}

const isZip = (bytes: Uint8Array) =>
  bytes.length >= 4 &&
  bytes[0] === 0x50 &&
  bytes[1] === 0x4b &&
  bytes[2] === 0x03 &&
  bytes[3] === 0x04;

/**
 * The files in a ZIP archive whose names are in `wanted` (stored or
 * DEFLATE-compressed, as openPlan3D writes them), read in the browser.
 */
export async function readZip(
  bytes: Uint8Array,
  wanted: readonly string[],
): Promise<Map<string, Uint8Array>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // The end record sits in the last 64 KiB + 22 bytes (it may carry a comment).
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new ZipError("Not a ZIP archive.");
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const found = new Map<string, Uint8Array>();
  for (let n = 0; n < count; n++) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== 0x02014b50)
      throw new ZipError("The ZIP archive is broken.");
    const method = view.getUint16(at + 10, true);
    const packed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const extra = view.getUint16(at + 30, true);
    const comment = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extra + comment;
    const base = name.slice(name.lastIndexOf("/") + 1);
    if (!wanted.includes(base) || found.has(base)) continue;
    if (size > ZIP_ENTRY_LIMIT || packed > ZIP_ENTRY_LIMIT)
      throw new ZipError(`${base} is too big.`);
    if (local + 30 > bytes.length || view.getUint32(local, true) !== 0x04034b50)
      throw new ZipError("The ZIP archive is broken.");
    const from = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.subarray(from, from + packed);
    if (method === 0) found.set(base, data);
    else if (method === 8) {
      if (typeof DecompressionStream === "undefined")
        throw new ZipError("This browser cannot unpack ZIP archives.");
      const out = await pipe(
        data,
        new DecompressionStream("deflate-raw") as unknown as TransformStream<
          Uint8Array,
          Uint8Array
        >,
      );
      if (out.length > ZIP_ENTRY_LIMIT) throw new ZipError(`${base} is too big.`);
      found.set(base, out);
    } else throw new ZipError(`${base} is packed in a way this reader does not know.`);
  }
  return found;
}

/**
 * What a file saved in openPlan3D holds: a plan as JSON (handoff format or
 * openPlan3D's project), or the project ZIP openPlan3D exports, from which the
 * web project (with passages) or else the plan is taken.
 */
export async function readOpenPlanFile(bytes: Uint8Array): Promise<unknown> {
  if (isZip(bytes)) {
    const files = await readZip(bytes, ["web.json", "plan.json"]);
    const file = files.get("web.json") ?? files.get("plan.json");
    if (!file) throw new ZipError("The ZIP archive holds no openPlan3D plan.");
    bytes = file;
  }
  return JSON.parse(new TextDecoder().decode(bytes)) as unknown;
}
