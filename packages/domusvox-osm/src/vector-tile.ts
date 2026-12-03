import type { GeoPoint } from "@domusvox/core";

/**
 * A small reader for Mapbox Vector Tiles (protobuf), just enough to take the
 * building outlines out of an OpenMapTiles tile (#324). No dependency: the
 * format is a handful of fields.
 */

export interface TileFeature {
  readonly id?: number;
  /** 1 point, 2 line, 3 polygon. */
  readonly type: number;
  readonly properties: Readonly<Record<string, string | number | boolean>>;
  /** Rings in tile coordinates (0 … extent), each ring not closed. */
  readonly rings: readonly (readonly (readonly [number, number])[])[];
}

export interface TileLayer {
  readonly name: string;
  readonly extent: number;
  readonly features: readonly TileFeature[];
}

/** The tile (x, y) at zoom z that holds a position (Web Mercator, as all web maps). */
export function tileAt(location: GeoPoint, z: number): { x: number; y: number } {
  const n = 2 ** z;
  const lat = (location.lat * Math.PI) / 180;
  const x = Math.floor(((location.lon + 180) / 360) * n);
  const y = Math.floor(((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * n);
  return { x: Math.min(n - 1, Math.max(0, x)), y: Math.min(n - 1, Math.max(0, y)) };
}

/** A point in a tile, in tile coordinates, as a position. */
export function tilePoint(
  tile: { z: number; x: number; y: number },
  extent: number,
  point: readonly [number, number],
): GeoPoint {
  const n = 2 ** tile.z;
  const worldX = (tile.x + point[0] / extent) / n;
  const worldY = (tile.y + point[1] / extent) / n;
  const lon = worldX * 360 - 180;
  const lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * worldY))) * 180) / Math.PI;
  return { lat, lon };
}

/** Reads the layers of a vector tile. Throws on bytes that are not one. */
export function readVectorTile(bytes: Uint8Array): TileLayer[] {
  const layers: TileLayer[] = [];
  const tile = new Reader(bytes);
  while (tile.more()) {
    const [field, wire] = tile.tag();
    if (field === 3 && wire === 2) layers.push(readLayer(tile.sub()));
    else tile.skip(wire);
  }
  return layers;
}

function readLayer(reader: Reader): TileLayer {
  let name = "";
  let extent = 4096;
  const keys: string[] = [];
  const values: (string | number | boolean)[] = [];
  const raw: Reader[] = [];
  while (reader.more()) {
    const [field, wire] = reader.tag();
    if (field === 1 && wire === 2) name = reader.string();
    else if (field === 2 && wire === 2) raw.push(reader.sub());
    else if (field === 3 && wire === 2) keys.push(reader.string());
    else if (field === 4 && wire === 2) values.push(readValue(reader.sub()));
    else if (field === 5 && wire === 0) extent = reader.varint();
    else reader.skip(wire);
  }
  return { name, extent, features: raw.map((feature) => readFeature(feature, keys, values)) };
}

function readValue(reader: Reader): string | number | boolean {
  let value: string | number | boolean = "";
  while (reader.more()) {
    const [field, wire] = reader.tag();
    if (field === 1 && wire === 2) value = reader.string();
    else if (field === 2 && wire === 5) value = reader.float();
    else if (field === 3 && wire === 1) value = reader.double();
    else if ((field === 4 || field === 5) && wire === 0) value = reader.varint();
    else if (field === 6 && wire === 0) value = zigzag(reader.varint());
    else if (field === 7 && wire === 0) value = reader.varint() !== 0;
    else reader.skip(wire);
  }
  return value;
}

function readFeature(
  reader: Reader,
  keys: readonly string[],
  values: readonly (string | number | boolean)[],
): TileFeature {
  let id: number | undefined;
  let type = 0;
  let tags: number[] = [];
  let geometry: number[] = [];
  while (reader.more()) {
    const [field, wire] = reader.tag();
    if (field === 1 && wire === 0) id = reader.varint();
    else if (field === 2 && wire === 2) tags = reader.packed();
    else if (field === 3 && wire === 0) type = reader.varint();
    else if (field === 4 && wire === 2) geometry = reader.packed();
    else reader.skip(wire);
  }
  const properties: Record<string, string | number | boolean> = {};
  for (let i = 0; i + 1 < tags.length; i += 2) {
    const key = keys[tags[i] ?? -1];
    const value = values[tags[i + 1] ?? -1];
    if (key !== undefined && value !== undefined) properties[key] = value;
  }
  return { ...(id !== undefined ? { id } : {}), type, properties, rings: rings(geometry) };
}

/** Decodes the drawing commands of a feature into rings (or lines). */
function rings(commands: readonly number[]): [number, number][][] {
  const result: [number, number][][] = [];
  let current: [number, number][] = [];
  let x = 0;
  let y = 0;
  let i = 0;
  while (i < commands.length) {
    const command = commands[i++] ?? 0;
    const id = command & 7;
    const count = command >>> 3;
    if (id === 7) {
      if (current.length) result.push(current);
      current = [];
      continue;
    }
    for (let n = 0; n < count && i + 1 < commands.length; n++) {
      x += zigzag(commands[i++] ?? 0);
      y += zigzag(commands[i++] ?? 0);
      if (id === 1) {
        if (current.length) result.push(current);
        current = [];
      }
      current.push([x, y]);
    }
  }
  if (current.length) result.push(current);
  return result;
}

/**
 * Twice the signed area of a ring in tile coordinates. In vector tiles the
 * y axis points down, so outer rings come out positive and holes negative.
 */
export function ringArea(ring: readonly (readonly [number, number])[]): number {
  let sum = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i] ?? [0, 0];
    const [x2, y2] = ring[(i + 1) % ring.length] ?? [0, 0];
    sum += x1 * y2 - x2 * y1;
  }
  return sum;
}

function zigzag(n: number): number {
  return n % 2 === 0 ? n / 2 : -(n + 1) / 2;
}

const bad = () => new Error("not a vector tile");

class Reader {
  private pos: number;
  constructor(
    private readonly bytes: Uint8Array,
    start = 0,
    private readonly end = bytes.length,
  ) {
    this.pos = start;
  }
  more(): boolean {
    return this.pos < this.end;
  }
  tag(): [number, number] {
    const tag = this.varint();
    return [Math.floor(tag / 8), tag & 7];
  }
  varint(): number {
    let result = 0;
    let shift = 1;
    for (let i = 0; i < 10; i++) {
      if (this.pos >= this.end) throw bad();
      const byte = this.bytes[this.pos++] ?? 0;
      result += (byte & 0x7f) * shift;
      if (byte < 0x80) return result;
      shift *= 128;
    }
    throw bad();
  }
  private length(): number {
    const length = this.varint();
    if (this.pos + length > this.end) throw bad();
    return length;
  }
  sub(): Reader {
    const length = this.length();
    const reader = new Reader(this.bytes, this.pos, this.pos + length);
    this.pos += length;
    return reader;
  }
  string(): string {
    const length = this.length();
    const text = new TextDecoder().decode(this.bytes.subarray(this.pos, this.pos + length));
    this.pos += length;
    return text;
  }
  packed(): number[] {
    const reader = this.sub();
    const values: number[] = [];
    while (reader.more()) values.push(reader.varint());
    return values;
  }
  float(): number {
    if (this.pos + 4 > this.end) throw bad();
    const view = new DataView(this.bytes.buffer, this.bytes.byteOffset + this.pos, 4);
    this.pos += 4;
    return view.getFloat32(0, true);
  }
  double(): number {
    if (this.pos + 8 > this.end) throw bad();
    const view = new DataView(this.bytes.buffer, this.bytes.byteOffset + this.pos, 8);
    this.pos += 8;
    return view.getFloat64(0, true);
  }
  skip(wire: number): void {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) this.pos += this.length();
    else if (wire === 5) this.pos += 4;
    else throw bad();
    if (this.pos > this.end) throw bad();
  }
}
