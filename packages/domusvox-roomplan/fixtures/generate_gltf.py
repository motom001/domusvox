#!/usr/bin/env python3
"""Generate fictional glTF room scans for the tests (no dependencies).

Apps such as Polycam export room scans as glTF. This writes fictional rooms
as glTF in Polycam's layout (Polycam/Floor_0/Walls, Openings/Doors, Floors with
one "Floor_<Room>" per room, Objects/Furniture), and the L-shaped room of
generate.py with loose names ("wall_0", "Door 1") as a zipped .gltf + .bin.
The vertices are in the room's frame, the room is turned on the root node.
Never put a real scan here: it shows the inside of a home.

Run from the repository root: python3 packages/domusvox-roomplan/fixtures/generate_gltf.py
"""

from __future__ import annotations

import json
import math
import struct
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
HEIGHT = 2.5
CORNERS = [(0, 0), (5, 0), (5, 3), (3, 3), (3, 4.5), (0, 4.5)]
ELEMENTS = [
    {"kind": "window", "wall": 0, "offset": 1.0, "width": 1.2, "height": 1.3, "sill": 0.9},
    {"kind": "window", "wall": 1, "offset": 0.8, "width": 1.0, "height": 1.3, "sill": 0.9},
    {"kind": "door", "wall": 4, "offset": 0.5, "width": 0.9, "height": 2.0},
    {"kind": "opening", "wall": 5, "offset": 1.5, "width": 1.0, "height": 2.1},
]
# Box corners and faces (12 triangles).
BOX = [(sx, sy, sz) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
BOX_TRIANGLES = [
    0,
    1,
    3,
    0,
    3,
    2,
    4,
    6,
    7,
    4,
    7,
    5,
    0,
    4,
    5,
    0,
    5,
    1,
    2,
    3,
    7,
    2,
    7,
    6,
    0,
    2,
    6,
    0,
    6,
    4,
    1,
    5,
    7,
    1,
    7,
    3,
]


def box(cx: float, cy: float, cz: float, length: float, height: float, depth: float, yaw: float):
    """A box along direction yaw (radians, in the x/z plane), centred at (cx, cy, cz)."""
    ux, uz = math.cos(yaw), math.sin(yaw)
    points = []
    for sx, sy, sz in BOX:
        a, b = sx * length / 2, sz * depth / 2
        points.append((cx + a * ux - b * uz, cy + sy * height / 2, cz + a * uz + b * ux))
    return points, BOX_TRIANGLES


def wall_parts(corners, elements, names):
    """Walls along a closed ring of corners, with doors, windows and openings on them."""
    out = []
    for i, (start, end) in enumerate(zip(corners, corners[1:] + corners[:1])):
        dx, dz = end[0] - start[0], end[1] - start[1]
        length = math.hypot(dx, dz)
        yaw = math.atan2(dz, dx)
        mid = ((start[0] + end[0]) / 2, (start[1] + end[1]) / 2)
        out.append(
            ("walls", names["wall"](i), box(mid[0], HEIGHT / 2, mid[1], length, HEIGHT, 0.1, yaw))
        )
        for n, e in enumerate(x for x in elements if x["wall"] == i):
            along = e["offset"] + e["width"] / 2
            cx, cz = start[0] + dx / length * along, start[1] + dz / length * along
            cy = e.get("sill", 0.0) + e["height"] / 2
            name = names[e["kind"]](i, n)
            out.append((e["kind"] + "s", name, box(cx, cy, cz, e["width"], e["height"], 0.12, yaw)))
    return out


def floor(name, corners):
    points = [(x, 0.0, z) for x, z in corners]
    fan = [k for t in range(1, len(corners) - 1) for k in (0, t, t + 1)]
    return ("floors", name, (points, fan))


def furniture(name, at, size):
    w, h, d = size
    return ("furniture", name, box(at[0], h / 2, at[1], w, h, d, 0.0))


# Polycam's layout: Polycam/Floor_0/{Walls, Openings/{Doors, Windows}, Floors, Objects/Furniture}.
POLYCAM_NAMES = {
    "wall": lambda i: f"Wall_{i}",
    "window": lambda i, n: f"Window_{i}{n}",
    "door": lambda i, n: f"Door_{i}{n}",
    "opening": lambda i, n: f"Opening_{i}{n}",
}
# Other apps: flat lists with names such as "wall_0" or "Door 1".
LOOSE_NAMES = {
    "wall": lambda i: f"wall_{i}",
    "window": lambda i, n: f"Window {i}{n}",
    "door": lambda i, n: f"door-{i}{n}",
    "opening": lambda i, n: f"Opening {i}{n}",
}


def l_room(polycam: bool):
    names = POLYCAM_NAMES if polycam else LOOSE_NAMES
    parts = wall_parts(CORNERS, ELEMENTS, names)
    parts.append(floor("Floor_Living_Room" if polycam else "floor_0", CORNERS))
    parts.append(furniture("sofa_rect_0", (1.5, 1.0), (2.0, 0.8, 0.9)))
    parts.append(furniture("table_dining_rect_0", (1.5, 3.0), (1.2, 0.75, 0.8)))
    return parts


# A fictional open-plan flat, 8 m x 4 m: living room and kitchen with no wall
# between them, told apart only by the floors Polycam drew.
OPEN_CORNERS = [(0, 0), (8, 0), (8, 4), (0, 4)]
OPEN_ELEMENTS = [
    {"kind": "window", "wall": 0, "offset": 1.0, "width": 1.5, "height": 1.3, "sill": 0.9},
    {"kind": "window", "wall": 0, "offset": 6.0, "width": 1.0, "height": 1.0, "sill": 1.1},
    {"kind": "door", "wall": 2, "offset": 1.0, "width": 0.9, "height": 2.0},
]


def open_plan():
    parts = wall_parts(OPEN_CORNERS, OPEN_ELEMENTS, POLYCAM_NAMES)
    parts.append(floor("Floor_Living_Room", [(0, 0), (5, 0), (5, 4), (0, 4)]))
    parts.append(floor("Floor_Kitchen", [(5, 0), (8, 0), (8, 4), (5, 4)]))
    parts.append(furniture("sofa_rect_0", (2.0, 2.0), (2.0, 0.8, 0.9)))
    parts.append(furniture("refrigerator_0", (7.5, 3.5), (0.6, 1.8, 0.6)))
    return parts


def two_rooms():
    """The same 8 m x 4 m flat, with a wall between living room and bedroom and a door in it.

    As in Polycam's export, the wall is cut at the door: two pieces beside it and a
    short piece above it.
    """
    parts = wall_parts(OPEN_CORNERS, OPEN_ELEMENTS, POLYCAM_NAMES)
    yaw = math.pi / 2
    parts.append(("walls", "Wall_4", box(5, HEIGHT / 2, 0.75, 1.5, HEIGHT, 0.1, yaw)))
    parts.append(("walls", "Wall_5", box(5, 2.25, 1.95, 0.9, 0.5, 0.1, yaw)))
    parts.append(("walls", "Wall_6", box(5, HEIGHT / 2, 3.2, 1.6, HEIGHT, 0.1, yaw)))
    parts.append(("doors", "Door_50", box(5, 1.0, 1.95, 0.9, 2.0, 0.12, yaw)))
    parts.append(floor("Floor_Living_Room", [(0, 0), (5, 0), (5, 4), (0, 4)]))
    parts.append(floor("Floor_Bedroom", [(5, 0), (8, 0), (8, 4), (5, 4)]))
    return parts


# Models built by hand or with tools such as trimesh, with German names: "Wand_01",
# "Fenster_01", "Tür_01", "Boden_01", and a lintel ("Türsturz") above a doorway.
GERMAN_NAMES = {
    "wall": lambda i: f"Wand_{i + 1:02d}",
    "window": lambda i, n: f"Fenster_{i + 1}{n}",
    "door": lambda i, n: f"Tür_{i + 1}{n}",
    "opening": lambda i, n: f"Durchgang_{i + 1}{n}",
}


def german_flat():
    """The two rooms again, named in German; the inner doorway is only a gap under a lintel."""
    parts = wall_parts(OPEN_CORNERS, OPEN_ELEMENTS, GERMAN_NAMES)
    yaw = math.pi / 2
    parts.append(("walls", "Wand_05", box(5, HEIGHT / 2, 0.75, 1.5, HEIGHT, 0.1, yaw)))
    parts.append(("walls", "Wand_06", box(5, HEIGHT / 2, 3.2, 1.6, HEIGHT, 0.1, yaw)))
    parts.append(("doors", "Türsturz_01", box(5, 2.25, 1.95, 0.9, 0.5, 0.1, yaw)))
    parts.append(floor("Boden_01", [(0, 0), (5, 0), (5, 4), (0, 4)]))
    parts.append(floor("Boden_02", [(5, 0), (8, 0), (8, 4), (5, 4)]))
    parts.append(furniture("Möbel_01", (2.0, 2.0), (2.0, 0.8, 0.9)))
    return parts


def build(parts, polycam: bool, binary_uri: str | None):
    blob = bytearray()
    accessors, views, meshes, nodes = [], [], [], []

    def add_view(data: bytes, target: int) -> int:
        while len(blob) % 4:
            blob.append(0)
        views.append(
            {"buffer": 0, "byteOffset": len(blob), "byteLength": len(data), "target": target}
        )
        blob.extend(data)
        return len(views) - 1

    def add_node(node: dict) -> int:
        nodes.append(node)
        return len(nodes) - 1

    groups: dict[str, list[int]] = {}
    for group, name, (points, triangles) in parts:
        flat = [c for p in points for c in p]
        position = add_view(struct.pack(f"<{len(flat)}f", *flat), 34962)
        index = add_view(struct.pack(f"<{len(triangles)}H", *triangles), 34963)
        accessors.append(
            {
                "bufferView": position,
                "componentType": 5126,
                "count": len(points),
                "type": "VEC3",
                "min": [min(p[k] for p in points) for k in range(3)],
                "max": [max(p[k] for p in points) for k in range(3)],
            }
        )
        accessors.append(
            {"bufferView": index, "componentType": 5123, "count": len(triangles), "type": "SCALAR"}
        )
        meshes.append(
            {
                "primitives": [
                    {"attributes": {"POSITION": len(accessors) - 2}, "indices": len(accessors) - 1}
                ]
            }
        )
        groups.setdefault(group, []).append(add_node({"name": name, "mesh": len(meshes) - 1}))

    # The scan frame never matches the walls: turn the whole room by 30 degrees.
    half = math.radians(30) / 2
    turn = {"rotation": [0, math.sin(half), 0, math.cos(half)], "translation": [2.0, 0.0, -1.0]}

    def group(name: str, children: list[int]) -> int:
        return add_node({"name": name, "children": children})

    if polycam:
        openings = group(
            "Openings",
            [
                group(name.capitalize(), groups.get(name, []))
                for name in ("doors", "windows", "openings")
                if name in groups
            ],
        )
        storey = group(
            "Floor_0",
            [
                group("Walls", groups["walls"]),
                openings,
                group("Floors", groups["floors"]),
                group("Objects", [group("Furniture", groups.get("furniture", []))]),
            ],
        )
        root = add_node({"name": "Polycam", "children": [storey], **turn})
    else:
        root = add_node(
            {"name": "room", "children": [i for g in groups.values() for i in g], **turn}
        )
    while len(blob) % 4:
        blob.append(0)
    buffer = {"byteLength": len(blob)}
    if binary_uri:
        buffer["uri"] = binary_uri
    document = {
        "asset": {"version": "2.0", "generator": "DomusVox test fixture"},
        "scene": 0,
        "scenes": [{"nodes": [root]}],
        "nodes": nodes,
        "meshes": meshes,
        "accessors": accessors,
        "bufferViews": views,
        "buffers": [buffer],
    }
    return document, bytes(blob)


def write_glb(target: Path, parts, polycam: bool) -> None:
    document, blob = build(parts, polycam, None)
    text = json.dumps(document, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    total = 12 + 8 + len(text) + 8 + len(blob)
    data = struct.pack("<III", 0x46546C67, 2, total)
    data += struct.pack("<II", len(text), 0x4E4F534A) + text
    data += struct.pack("<II", len(blob), 0x004E4942) + blob
    target.write_bytes(data)
    print(f"wrote {target.relative_to(HERE.parents[2])}")


def write_zip(target: Path, parts, polycam: bool) -> None:
    document, blob = build(parts, polycam, "scene.bin")
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr("room/scene.gltf", json.dumps(document, indent=1))
        archive.writestr("room/scene.bin", blob)
    print(f"wrote {target.relative_to(HERE.parents[2])}")


if __name__ == "__main__":
    write_glb(HERE / "l-room.glb", l_room(True), True)
    write_zip(HERE / "l-room-gltf.zip", l_room(False), False)
    write_glb(HERE / "open-plan.glb", open_plan(), True)
    write_glb(HERE / "two-rooms.glb", two_rooms(), True)
    write_glb(HERE / "german-names.glb", german_flat(), False)
