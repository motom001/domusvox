import { BATTERY_LOW_RANGE } from "./battery.ts";
import { wallLayerProblems } from "./wall-buildup.ts";
import {
  DEVICE_KINDS,
  DOOR_LEAVES,
  FLOOR_KINDS,
  HOUSE_SCHEMA,
  OPENING_KINDS,
  ROOM_USES,
  SLAB_MATERIALS,
  SOLAR_MOUNTINGS,
  STAIR_SHAPES,
  WALL_MATERIALS,
  type House,
} from "./model.ts";
import { extentProblems } from "./extent.ts";
import {
  DOCUMENT_KINDS,
  MEMORY_ENTRY_KINDS,
  WHOLE_HOUSE,
  isDay,
  isDocumentUrl,
  isPhotoId,
} from "./memory.ts";
import { siteProblems } from "./site.ts";
import { CONTACT_KINDS, isContactRole } from "./contacts.ts";
import { electricalProblems } from "./electrical.ts";
import { networkProblems } from "./network.ts";
import { zoneProblems } from "./zones.ts";
import { PIPE_TRADES, pipeProblems } from "./pipes.ts";
import { routeProblems } from "./routes.ts";
import { riserProblems } from "./risers.ts";
import { heatingProblems } from "./heating.ts";
import { isElementRef } from "./package.ts";
import { MEASURE_ORIGINS, isMeasureOrigin } from "./measure-origin.ts";

export class HouseValidationError extends Error {
  constructor(readonly problems: readonly string[]) {
    super(`Invalid house model:\n- ${problems.join("\n- ")}`);
    this.name = "HouseValidationError";
  }
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isName = (value: unknown): boolean =>
  (typeof value === "string" && value.trim() !== "") ||
  (isObject(value) &&
    Object.keys(value).length > 0 &&
    Object.values(value).every((v) => typeof v === "string" && v.trim() !== ""));

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const isPoint = (value: unknown): boolean =>
  isObject(value) && isFiniteNumber(value.x) && isFiniteNumber(value.y);

/**
 * Devices that can sit on a part of the house: contact sensors on windows and
 * doors, lamps in their fittings, shutters on windows, cameras (#289). Only a
 * loose thermometer or humidity sensor cannot, as in the Workbench → Smart home.
 * Fans sit on their wall fan or ventilation unit (#483). A soil sensor sits
 * loose in its bed; a watering valve on its tap or valve box (#491).
 */
const ATTACHABLE: ReadonlySet<unknown> = new Set(
  DEVICE_KINDS.filter((kind) => kind !== "temperature" && kind !== "humidity" && kind !== "soil"),
);

/** A camera's live picture: an http, https or rtsp address with a host. */
const isStreamAddress = (value: unknown): boolean =>
  typeof value === "string" && /^(?:https?|rtsps?):\/\/[^\s/?#]/i.test(value) && !/\s/.test(value);

/**
 * Checks untrusted input (e.g. a JSON file) and returns it as a House.
 * Collects all problems instead of stopping at the first one, so a person
 * fixing a file sees everything at once.
 */
export function parseHouse(input: unknown): House {
  const problems: string[] = [];
  const problem = (message: string) => problems.push(message);

  if (!isObject(input)) throw new HouseValidationError(["the house must be an object"]);
  if (input.schema !== HOUSE_SCHEMA) problem(`schema must be "${HOUSE_SCHEMA}"`);

  const building = isObject(input.building) ? input.building : undefined;
  const apartment = isObject(input.apartment) ? input.apartment : undefined;
  const household = isObject(input.household) ? input.household : undefined;
  if (!building) problem("building is missing");
  if (!apartment) problem("apartment is missing");
  if (!household) problem("household is missing");
  if (!building || !apartment || !household) throw new HouseValidationError(problems);

  if (!isName(building.name)) problem("building.name is missing");
  const built = building.built;
  if (
    built !== undefined &&
    !(Number.isInteger(built) && (built as number) >= 1000 && (built as number) <= 2200)
  ) {
    problem("building.built must be a year such as 1965");
  }
  if (building.site !== undefined) siteProblems(building.site).forEach(problem);
  if (building.outsideWallLayers !== undefined)
    wallLayerProblems(building.outsideWallLayers, "building.outsideWallLayers").forEach(problem);
  const roofFrom = isObject(building.site) ? building.site.roofProvenance : undefined;
  if (roofFrom !== undefined && !(isObject(roofFrom) && isMeasureOrigin(roofFrom.origin))) {
    problem(`building.site.roofProvenance.origin must be one of ${MEASURE_ORIGINS.join(", ")}`);
  }

  const list = (owner: Json, key: string, path: string): Json[] => {
    const value = owner[key];
    if (!Array.isArray(value)) {
      problem(`${path} must be a list`);
      return [];
    }
    return value.filter((item: unknown, index): item is Json => {
      if (isObject(item)) return true;
      problem(`${path}[${index}] must be an object`);
      return false;
    });
  };

  const ids = new Set<string>();
  const checkId = (item: Json, path: string): string | undefined => {
    const id = item.id;
    if (typeof id !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(id)) {
      problem(`${path}.id must be lowercase letters, digits and dashes`);
      return undefined;
    }
    if (ids.has(id)) problem(`${path}.id "${id}" is used more than once`);
    ids.add(id);
    return id;
  };

  const floorIds = new Set<string>();
  list(building, "floors", "building.floors").forEach((floor, i) => {
    const path = `building.floors[${i}]`;
    const id = checkId(floor, path);
    if (id) floorIds.add(id);
    if (!isName(floor.name)) problem(`${path}.name is missing`);
    if (!Number.isInteger(floor.level)) problem(`${path}.level must be a whole number`);
    if (floor.kind !== undefined && !(FLOOR_KINDS as readonly unknown[]).includes(floor.kind)) {
      problem(`${path}.kind must be one of ${FLOOR_KINDS.join(", ")}`);
    }
    if (
      floor.slabMaterial !== undefined &&
      !(SLAB_MATERIALS as readonly unknown[]).includes(floor.slabMaterial)
    ) {
      problem(`${path}.slabMaterial must be one of ${SLAB_MATERIALS.join(", ")}`);
    }
    if (
      floor.elevation !== undefined &&
      (!isFiniteNumber(floor.elevation) || Math.abs(floor.elevation) > 300)
    ) {
      problem(`${path}.elevation must be metres above the ground, up to 300`);
    }
  });
  if (floorIds.size === 0) problem("building.floors needs at least one floor");
  if (building.stairs !== undefined) {
    list(building, "stairs", "building.stairs").forEach((stair, i) => {
      const path = `building.stairs[${i}]`;
      checkId(stair, path);
      if (typeof stair.floorId !== "string" || !floorIds.has(stair.floorId))
        problem(`${path}.floorId must be an existing floor`);
      if (
        typeof stair.toFloorId !== "string" ||
        !floorIds.has(stair.toFloorId) ||
        stair.toFloorId === stair.floorId
      )
        problem(`${path}.toFloorId must be another existing floor`);
      if (!isPoint(stair.foot)) problem(`${path}.foot must be a point`);
      if (!isPoint(stair.head)) problem(`${path}.head must be a point`);
      if (!isFiniteNumber(stair.run) || stair.run <= 0 || stair.run > 100)
        problem(`${path}.run must be a length up to 100 m`);
      if (stair.width !== undefined && (!isFiniteNumber(stair.width) || stair.width <= 0))
        problem(`${path}.width must be a positive length`);
      const layout: unknown = stair.layout;
      if (
        layout !== undefined &&
        (!isObject(layout) ||
          !(STAIR_SHAPES as readonly unknown[]).includes(layout.shape) ||
          !isPoint(layout.center) ||
          !isFiniteNumber(layout.rotation) ||
          !isFiniteNumber(layout.depth) ||
          layout.depth <= 0 ||
          (layout.flipped !== undefined && typeof layout.flipped !== "boolean"))
      )
        problem(`${path}.layout needs a shape, a centre point, a rotation and a positive depth`);
    });
  }

  const ownFloors = apartment.floorIds;
  if (
    ownFloors !== undefined &&
    (!Array.isArray(ownFloors) ||
      ownFloors.length === 0 ||
      !ownFloors.every((f: unknown) => typeof f === "string" && floorIds.has(f)))
  ) {
    problem("apartment.floorIds must list existing floors");
  }
  if (apartment.extent !== undefined) extentProblems(apartment.extent).forEach(problem);

  /** Where measurements come from (D59): optional, but well formed. */
  const provenance = (item: Json, path: string) => {
    const value = item.provenance;
    if (value === undefined) return;
    if (!isObject(value) || !isMeasureOrigin(value.origin)) {
      problem(`${path}.provenance.origin must be one of ${MEASURE_ORIGINS.join(", ")}`);
    } else if (
      value.accuracy !== undefined &&
      (!isFiniteNumber(value.accuracy) || value.accuracy < 0)
    ) {
      problem(`${path}.provenance.accuracy must be a number >= 0 in metres`);
    }
  };

  const roomIds = new Set<string>();
  list(apartment, "rooms", "apartment.rooms").forEach((room, i) => {
    const path = `apartment.rooms[${i}]`;
    const id = checkId(room, path);
    if (id) roomIds.add(id);
    if (!isName(room.name)) problem(`${path}.name is missing`);
    if (typeof room.floorId !== "string" || !floorIds.has(room.floorId)) {
      problem(`${path}.floorId must name an existing floor`);
    }
    const area = room.area;
    if (
      !isObject(area) ||
      !isFiniteNumber(area.x) ||
      !isFiniteNumber(area.y) ||
      !isFiniteNumber(area.width) ||
      !isFiniteNumber(area.depth) ||
      area.x < 0 ||
      area.y < 0 ||
      area.width <= 0 ||
      area.depth <= 0
    ) {
      problem(`${path}.area needs x, y >= 0 and width, depth > 0 in metres`);
    }
    if (room.use !== undefined && !(ROOM_USES as readonly unknown[]).includes(room.use)) {
      problem(`${path}.use must be one of ${ROOM_USES.join(", ")}`);
    }
    if (room.slope !== undefined) {
      const slope: unknown = room.slope;
      if (
        !isObject(slope) ||
        !isFiniteNumber(slope.rise) ||
        Math.abs(slope.rise) > 50 ||
        !isFiniteNumber(slope.towards) ||
        slope.towards < 0 ||
        slope.towards >= 360
      )
        problem(
          `${path}.slope needs a rise up to 50 m and a direction from 0 to under 360 degrees`,
        );
    }
    const outline = room.outline;
    if (
      outline !== undefined &&
      (!Array.isArray(outline) || outline.length < 3 || !outline.every(isPoint))
    ) {
      problem(`${path}.outline needs at least three points with x and y in metres`);
    }
    if (room.scanTurn !== undefined && !isFiniteNumber(room.scanTurn)) {
      problem(`${path}.scanTurn must be a number of degrees`);
    }
    if (room.overhang !== undefined && typeof room.overhang !== "boolean") {
      problem(`${path}.overhang must be true or false`);
    }
    provenance(room, path);
  });

  /** Walls and openings: optional lists of parts on a floor, tied to rooms. */
  const part = (item: Json, path: string) => {
    checkId(item, path);
    provenance(item, path);
    if (typeof item.floorId !== "string" || !floorIds.has(item.floorId)) {
      problem(`${path}.floorId must name an existing floor`);
    }
    const rooms = item.roomIds;
    if (
      !Array.isArray(rooms) ||
      !rooms.every((r: unknown) => typeof r === "string" && roomIds.has(r))
    ) {
      problem(`${path}.roomIds must list existing rooms`);
    }
    if (!isPoint(item.start) || !isPoint(item.end)) {
      problem(`${path} needs start and end with x and y in metres`);
    }
    for (const key of ["thickness", "height", "sillHeight"]) {
      const value = item[key];
      if (value !== undefined && (!isFiniteNumber(value) || value < 0)) {
        problem(`${path}.${key} must be a number >= 0 in metres`);
      }
    }
  };
  const wallIds = new Set<string>();
  if (apartment.walls !== undefined) {
    list(apartment, "walls", "apartment.walls").forEach((wall, i) => {
      part(wall, `apartment.walls[${i}]`);
      const u = wall.uValue;
      if (u !== undefined && (!isFiniteNumber(u) || u <= 0 || u > 10)) {
        problem(`apartment.walls[${i}].uValue must be a U-value in W/m²K above 0 and up to 10`);
      }
      if (wall.layers !== undefined)
        wallLayerProblems(wall.layers, `apartment.walls[${i}].layers`).forEach(problem);
      if (
        wall.material !== undefined &&
        !(WALL_MATERIALS as readonly unknown[]).includes(wall.material)
      ) {
        problem(`apartment.walls[${i}].material must be one of ${WALL_MATERIALS.join(", ")}`);
      }
      if (typeof wall.id === "string") wallIds.add(wall.id);
    });
  }
  if (apartment.openings !== undefined) {
    list(apartment, "openings", "apartment.openings").forEach((opening, i) => {
      const path = `apartment.openings[${i}]`;
      part(opening, path);
      if (!(OPENING_KINDS as readonly unknown[]).includes(opening.kind)) {
        problem(`${path}.kind must be one of ${OPENING_KINDS.join(", ")}`);
      }
      if (
        opening.wallId !== undefined &&
        (typeof opening.wallId !== "string" || !wallIds.has(opening.wallId))
      ) {
        problem(`${path}.wallId must name an existing wall`);
      }
      if (opening.hinge !== undefined && opening.hinge !== "start" && opening.hinge !== "end") {
        problem(`${path}.hinge must be "start" or "end"`);
      }
      if (
        opening.leaf !== undefined &&
        !(DOOR_LEAVES as readonly unknown[]).includes(opening.leaf)
      ) {
        problem(`${path}.leaf must be one of ${DOOR_LEAVES.join(", ")}`);
      }
      if (opening.swing !== undefined && opening.swing !== "left" && opening.swing !== "right") {
        problem(`${path}.swing must be "left" or "right"`);
      }
    });
  }

  if (apartment.furniture !== undefined) {
    list(apartment, "furniture", "apartment.furniture").forEach((item, i) => {
      const path = `apartment.furniture[${i}]`;
      checkId(item, path);
      if (typeof item.roomId !== "string" || !roomIds.has(item.roomId)) {
        problem(`${path}.roomId must name an existing room`);
      }
      if (typeof item.category !== "string" || !/^[a-z][A-Za-z0-9]*$/.test(item.category)) {
        problem(`${path}.category must be a word in lower camel case, e.g. "sofa"`);
      }
      const footprint = item.footprint;
      if (!Array.isArray(footprint) || footprint.length < 3 || !footprint.every(isPoint)) {
        problem(`${path}.footprint needs at least three points with x and y in metres`);
      }
      if (!isFiniteNumber(item.height) || item.height <= 0) {
        problem(`${path}.height must be a number > 0 in metres`);
      }
      if (
        item.catalogId !== undefined &&
        (typeof item.catalogId !== "string" || !/^[a-z][a-z0-9_]{0,59}$/.test(item.catalogId))
      ) {
        problem(`${path}.catalogId must be a catalogue id like "dining_chair"`);
      }
      if (item.element !== undefined && !isElementRef(item.element)) {
        problem(`${path}.element must name a package element as "package:key", e.g. "basis:sofa"`);
      }
      if (
        item.variant !== undefined &&
        (typeof item.variant !== "string" || !/^[a-z][a-z0-9_]{0,39}$/.test(item.variant))
      ) {
        problem(`${path}.variant must be a variant key, e.g. "mirror"`);
      }
      if (
        item.colours !== undefined &&
        !(
          item.colours !== null &&
          typeof item.colours === "object" &&
          !Array.isArray(item.colours) &&
          Object.entries(item.colours).every(
            ([slot, key]) =>
              /^[a-z][a-z0-9_]{0,19}$/.test(slot) &&
              typeof key === "string" &&
              /^[a-z][a-z0-9_]{0,39}$/.test(key),
          )
        )
      ) {
        problem(`${path}.colours must map colour slots to colour keys, e.g. { "front": "oak" }`);
      }
      if (
        item.parts !== undefined &&
        !(
          item.parts !== null &&
          typeof item.parts === "object" &&
          !Array.isArray(item.parts) &&
          Object.keys(item.parts).length <= 8 &&
          Object.entries(item.parts).every(
            ([node, on]) => /^[a-z][a-z0-9_]{0,39}$/.test(node) && typeof on === "boolean",
          )
        )
      ) {
        problem(`${path}.parts must map optional parts to on or off, e.g. { "backrest": false }`);
      }
      if (
        item.name !== undefined &&
        (typeof item.name !== "string" || item.name.length === 0 || item.name.length > 80)
      ) {
        problem(`${path}.name must be text of 1 to 80 characters`);
      }
      if (
        item.elevation !== undefined &&
        !(isFiniteNumber(item.elevation) && item.elevation >= 0 && item.elevation <= 20)
      ) {
        problem(`${path}.elevation must be metres above the floor, from 0 to 20`);
      }
      if (
        item.tilt !== undefined &&
        !(isFiniteNumber(item.tilt) && item.tilt >= 0 && item.tilt <= 90)
      ) {
        problem(`${path}.tilt must be a number of degrees from 0 to 90`);
      }
      if (item.solar !== undefined) {
        const solar: unknown = item.solar;
        if (solar === null || typeof solar !== "object" || Array.isArray(solar)) {
          problem(`${path}.solar must be an object with peakPower and mounting`);
        } else {
          const { peakPower, mounting } = solar as { peakPower?: unknown; mounting?: unknown };
          if (
            peakPower !== undefined &&
            !(isFiniteNumber(peakPower) && peakPower > 0 && peakPower <= 100000)
          ) {
            problem(`${path}.solar.peakPower must be watts peak above 0`);
          }
          if (
            mounting !== undefined &&
            !(SOLAR_MOUNTINGS as readonly unknown[]).includes(mounting)
          ) {
            problem(`${path}.solar.mounting must be one of ${SOLAR_MOUNTINGS.join(", ")}`);
          }
        }
      }
    });
  }

  // What a window, door or gate sensor can be attached to.
  const partIds = new Set<unknown>([
    ...(Array.isArray(apartment.openings) ? apartment.openings : []).map((o: unknown) =>
      isObject(o) ? o.id : undefined,
    ),
    ...(Array.isArray(apartment.furniture) ? apartment.furniture : []).map((f: unknown) =>
      isObject(f) ? f.id : undefined,
    ),
  ]);
  const siteOutdoor = isObject(building.site) ? building.site.outdoor : undefined;
  const outdoorIds = new Set<unknown>(
    Array.isArray(siteOutdoor)
      ? siteOutdoor.map((a: unknown) => (isObject(a) ? a.id : undefined))
      : [],
  );
  outdoorIds.delete(undefined);
  // The threshold for weak batteries (#735).
  if (
    household.batteryLowAt !== undefined &&
    (!isFiniteNumber(household.batteryLowAt) ||
      household.batteryLowAt < BATTERY_LOW_RANGE.min ||
      household.batteryLowAt > BATTERY_LOW_RANGE.max)
  ) {
    problem(
      `household.batteryLowAt must be a percentage from ${BATTERY_LOW_RANGE.min} to ${BATTERY_LOW_RANGE.max}`,
    );
  }
  list(household, "devices", "household.devices").forEach((device, i) => {
    const path = `household.devices[${i}]`;
    checkId(device, path);
    if (!isName(device.name)) problem(`${path}.name is missing`);
    if (!(DEVICE_KINDS as readonly unknown[]).includes(device.kind)) {
      problem(`${path}.kind must be one of ${DEVICE_KINDS.join(", ")}`);
    }
    // A device may also be outside, in a garden, on a terrace or balcony (#614).
    if (
      typeof device.roomId !== "string" ||
      !(roomIds.has(device.roomId) || outdoorIds.has(device.roomId))
    ) {
      problem(`${path}.roomId must name an existing room or outdoor area`);
    }
    const position = device.position;
    if (
      position !== undefined &&
      (!isObject(position) || !isFiniteNumber(position.x) || !isFiniteNumber(position.y))
    ) {
      problem(`${path}.position needs x and y in metres`);
    }
    if (device.attachedTo !== undefined) {
      if (!ATTACHABLE.has(device.kind)) {
        problem(`${path}.attachedTo is not for temperature sensors`);
      } else if (typeof device.attachedTo !== "string" || !partIds.has(device.attachedTo)) {
        problem(`${path}.attachedTo must name an existing opening or piece of furniture`);
      }
    }
    if (device.beforeLeaving !== undefined) {
      if (device.kind !== "door") problem(`${path}.beforeLeaving is only for doors`);
      else if (typeof device.beforeLeaving !== "boolean") {
        problem(`${path}.beforeLeaving must be true or false`);
      }
    }
    if (device.stream !== undefined) {
      if (device.kind !== "camera") problem(`${path}.stream is only for cameras`);
      else if (!isStreamAddress(device.stream)) {
        problem(`${path}.stream must be an http, https or rtsp address`);
      }
    }
  });

  const idsIn = (value: unknown): unknown[] =>
    Array.isArray(value)
      ? value.map((item: unknown) => (isObject(item) ? item.id : undefined))
      : [];
  const boardIds = isObject(input.electrical) ? idsIn(input.electrical.boards) : [];
  if (input.electrical !== undefined) {
    const parts = new Set<unknown>([
      ...idsIn(apartment.rooms),
      ...idsIn(apartment.furniture),
      ...idsIn(household.devices),
    ]);
    parts.delete(undefined);
    electricalProblems(input.electrical, parts).forEach(problem);
  }
  if (input.network !== undefined) {
    const e = isObject(input.electrical) ? input.electrical : {};
    const parts = new Set<unknown>([
      ...idsIn(apartment.rooms),
      ...idsIn(apartment.furniture),
      ...idsIn(household.devices),
      ...boardIds,
      ...idsIn(e.modules),
      ...idsIn(e.circuits),
    ]);
    parts.delete(undefined);
    networkProblems(input.network, parts).forEach(problem);
  }
  if (input.heating !== undefined) {
    const e = isObject(input.electrical) ? input.electrical : {};
    const n = isObject(input.network) ? input.network : {};
    const parts = new Set<unknown>([
      ...idsIn(apartment.rooms),
      ...idsIn(apartment.furniture),
      ...idsIn(household.devices),
      ...boardIds,
      ...idsIn(e.modules),
      ...idsIn(e.circuits),
      ...idsIn(n.devices),
      ...idsIn(n.links),
    ]);
    parts.delete(undefined);
    heatingProblems(input.heating, parts).forEach(problem);
  }

  if (PIPE_TRADES.some((trade) => input[trade] !== undefined)) {
    const e = isObject(input.electrical) ? input.electrical : {};
    const n = isObject(input.network) ? input.network : {};
    const parts = new Set<unknown>([
      ...idsIn(apartment.rooms),
      ...idsIn(apartment.furniture),
      ...idsIn(household.devices),
      ...boardIds,
      ...idsIn(e.modules),
      ...idsIn(e.circuits),
      ...idsIn(n.devices),
      ...idsIn(n.links),
    ]);
    parts.delete(undefined);
    const taken = new Set<unknown>();
    for (const trade of PIPE_TRADES) {
      if (input[trade] !== undefined)
        pipeProblems(trade, input[trade], parts, taken).forEach(problem);
    }
  }

  if (input.routes !== undefined) {
    routeProblems(input.routes, floorIds, ids).forEach(problem);
  }

  if (input.risers !== undefined) {
    riserProblems(input.risers, floorIds, ids).forEach(problem);
  }

  if (input.topics !== undefined) {
    if (
      !Array.isArray(input.topics) ||
      !input.topics.every((t) => typeof t === "string" && /^[a-z0-9-]{1,40}$/.test(t))
    ) {
      problem("topics must be a list of topic ids");
    }
  }

  if (input.acceptedFindings !== undefined) {
    if (
      !Array.isArray(input.acceptedFindings) ||
      !input.acceptedFindings.every(
        (a: unknown) =>
          isObject(a) &&
          typeof a.key === "string" &&
          a.key.length <= 300 &&
          typeof a.at === "string" &&
          a.at.length <= 40 &&
          (a.on === undefined || typeof a.on === "string"),
      )
    ) {
      problem("acceptedFindings must be a list of { key, at, on? }");
    }
  }

  if (input.contacts !== undefined) {
    if (!Array.isArray(input.contacts)) problem("contacts must be a list");
    else
      input.contacts.forEach((c: unknown, i) => {
        const path = `contacts[${i}]`;
        if (!isObject(c)) {
          problem(`${path} must be an object`);
          return;
        }
        if (typeof c.contactId !== "string" || !/^[a-z0-9-]{1,40}$/.test(c.contactId))
          problem(`${path}.contactId must be a contact id`);
        if (!isContactRole(c.role)) problem(`${path}.role is not a known role`);
        if (!(CONTACT_KINDS as readonly unknown[]).includes(c.kind))
          problem(`${path}.kind must be company or person`);
        if (typeof c.name !== "string" || c.name.trim() === "")
          problem(`${path}.name must be a text`);
        if (c.phone !== undefined && typeof c.phone !== "string")
          problem(`${path}.phone must be a text`);
        if (c.email !== undefined && typeof c.email !== "string")
          problem(`${path}.email must be a text`);
      });
  }

  if (input.memory !== undefined) {
    const known = new Set<unknown>([WHOLE_HOUSE, ...ids, ...boardIds]);
    list(input, "memory", "memory").forEach((entry, i) => {
      const path = `memory[${i}]`;
      checkId(entry, path);
      if (typeof entry.about !== "string" || !known.has(entry.about)) {
        problem(`${path}.about must name a part of the house or "${WHOLE_HOUSE}"`);
      }
      if (!isName(entry.title)) problem(`${path}.title is missing`);
      const target = (value: unknown, where: string) => {
        if (isObject(value) && "url" in value) {
          if (!isDocumentUrl(value.url)) problem(`${where}.url must be an http or https address`);
        } else if (isObject(value) && isObject(value.ablago)) {
          const { folderId, documentId } = value.ablago;
          if (typeof folderId !== "string" || folderId.trim() === "") {
            problem(`${where}.ablago.folderId is missing`);
          }
          if (documentId !== undefined && (typeof documentId !== "string" || documentId === "")) {
            problem(`${where}.ablago.documentId must be text`);
          }
        } else if (isObject(value) && "photo" in value) {
          if (!isPhotoId(value.photo)) problem(`${where}.photo must be the id of a kept photo`);
        } else problem(`${where} needs a url, an ablago folder or a photo`);
      };
      if (entry.kind === "maintenance") {
        const every = entry.everyMonths;
        if (!Number.isInteger(every) || (every as number) < 1 || (every as number) > 120) {
          problem(`${path}.everyMonths must be a whole number from 1 to 120`);
        }
        list(entry, "done", `${path}.done`).forEach((done, j) => {
          if (!isDay(done.date)) problem(`${path}.done[${j}].date must be a day as YYYY-MM-DD`);
          if (done.note !== undefined && typeof done.note !== "string") {
            problem(`${path}.done[${j}].note must be text`);
          }
          if (done.proof !== undefined) target(done.proof, `${path}.done[${j}].proof`);
        });
      } else if (entry.kind === "document") {
        if (!(DOCUMENT_KINDS as readonly unknown[]).includes(entry.documentKind)) {
          problem(`${path}.documentKind must be one of ${DOCUMENT_KINDS.join(", ")}`);
        }
        target(entry.target, `${path}.target`);
      } else if (entry.kind === "note") {
        if (!isName(entry.text)) problem(`${path}.text is missing`);
        if (!isDay(entry.date)) problem(`${path}.date must be a day as YYYY-MM-DD`);
      } else if (entry.kind === "facts") {
        for (const key of ["maker", "model"] as const) {
          const value = entry[key];
          if (value !== undefined && (typeof value !== "string" || value.length > 120)) {
            problem(`${path}.${key} must be text of at most 120 characters`);
          }
        }
        for (const key of ["installed", "warrantyUntil"] as const) {
          if (entry[key] !== undefined && !isDay(entry[key])) {
            problem(`${path}.${key} must be a day as YYYY-MM-DD`);
          }
        }
      } else {
        problem(`${path}.kind must be one of ${MEMORY_ENTRY_KINDS.join(", ")}`);
      }
    });
  }

  if (input.zones !== undefined) {
    const site = isObject(building.site) ? building.site : {};
    const rooms = new Set<unknown>(idsIn(apartment.rooms));
    rooms.delete(undefined);
    const outdoor = new Set<unknown>(idsIn(site.outdoor));
    outdoor.delete(undefined);
    zoneProblems(input.zones, rooms, outdoor, ids).forEach(problem);
  }

  if (problems.length > 0) throw new HouseValidationError(problems);
  return input as unknown as House;
}
