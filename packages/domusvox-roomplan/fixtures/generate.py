#!/usr/bin/env python3
"""Generate fictional RoomPlan-like USDZ scans for the tests.

The rooms are invented. They mimic the layout that Apple RoomPlan exports
(Room/Parametric_grp/Arch_grp/Wall_<n>_grp/Wall<n>, doors, windows and
openings next to their wall, furniture under Object_grp, Y up, metres).
Never put a real scan here: it shows the inside of a home.

Requires Pixar's USD Python package: pip install usd-core
Run from the repository root: python3 packages/domusvox-roomplan/fixtures/generate.py
"""

from __future__ import annotations

import math
import shutil
import tempfile
from pathlib import Path

from pxr import Gf, Sdf, Usd, UsdGeom, UsdUtils

HERE = Path(__file__).resolve().parent
HEIGHT = 2.5

# Unit box faces for an 8-point box mesh.
FACE_INDICES = [0, 1, 3, 2, 4, 6, 7, 5, 0, 4, 5, 1, 2, 3, 7, 6, 0, 2, 6, 4, 1, 5, 7, 3]


def box_points(width: float, height: float, depth: float) -> list[Gf.Vec3f]:
    return [
        Gf.Vec3f(sx * width / 2, sy * height / 2, sz * depth / 2)
        for sx in (-1, 1)
        for sy in (-1, 1)
        for sz in (-1, 1)
    ]


def define_box(stage: Usd.Stage, path: str, size: tuple[float, float, float]) -> None:
    mesh = UsdGeom.Mesh.Define(stage, path)
    mesh.CreatePointsAttr(box_points(*size))
    mesh.CreateFaceVertexCountsAttr([4] * 6)
    mesh.CreateFaceVertexIndicesAttr(FACE_INDICES)


def new_stage(path: Path, root: str) -> Usd.Stage:
    stage = Usd.Stage.CreateNew(str(path))
    UsdGeom.SetStageUpAxis(stage, UsdGeom.Tokens.y)
    UsdGeom.SetStageMetersPerUnit(stage, 1.0)
    prim = UsdGeom.Xform.Define(stage, f"/{root}").GetPrim()
    stage.SetDefaultPrim(prim)
    return stage


def placement(x: float, y: float, z: float, yaw_degrees: float) -> Gf.Matrix4d:
    rotate = Gf.Matrix4d().SetRotate(Gf.Rotation(Gf.Vec3d(0, 1, 0), yaw_degrees))
    return rotate * Gf.Matrix4d().SetTranslate(Gf.Vec3d(x, y, z))


def build_room(
    out_dir: Path,
    corners: list[tuple[float, float]],
    elements: list[dict],
    objects: list[dict],
    turn_degrees: float,
    references: bool,
) -> Path:
    """Write a room as Room.usda (+ referenced asset layers) and return the root layer.

    corners: floor plan polygon in metres (x right, y down = world z).
    elements: doors, windows and openings, each on a wall given by index.
    turn_degrees: turns the whole scan around Y, as a scan frame never matches the walls.
    """
    stage = new_stage(out_dir / "Room.usda", "Room")
    arch = "/Room/Parametric_grp/Arch_grp"
    UsdGeom.Xform.Define(stage, "/Room/Parametric_grp")
    UsdGeom.Xform.Define(stage, arch)
    UsdGeom.Xform.Define(stage, "/Room/Parametric_grp/Object_grp")
    turn = Gf.Matrix4d().SetRotate(Gf.Rotation(Gf.Vec3d(0, 1, 0), turn_degrees))

    def place(path: str, name: str, size: tuple[float, float, float], matrix: Gf.Matrix4d) -> None:
        xform = UsdGeom.Xform.Define(stage, path)
        if references:
            asset = Path("assets/Parametric") / path.split("/")[-2] / f"{name}.usda"
            (out_dir / asset).parent.mkdir(parents=True, exist_ok=True)
            layer = new_stage(out_dir / asset, name)
            define_box(layer, f"/{name}/{name}", size)
            layer.Save()
            xform.GetPrim().GetReferences().AddReference(f"./{asset.as_posix()}")
        else:
            define_box(stage, f"{path}/{name}", size)
        xform.AddTransformOp().Set(matrix * turn)

    for index, (start, end) in enumerate(zip(corners, corners[1:] + corners[:1])):
        dx, dz = end[0] - start[0], end[1] - start[1]
        length = math.hypot(dx, dz)
        yaw = math.degrees(math.atan2(-dz, dx))
        group = f"{arch}/Wall_{index}_grp"
        UsdGeom.Xform.Define(stage, group)
        mid = ((start[0] + end[0]) / 2, (start[1] + end[1]) / 2)
        place(
            f"{group}/Wall{index}",
            f"Wall{index}",
            (length, HEIGHT, 0.0),
            placement(mid[0], 0, mid[1], yaw),
        )
        # RoomPlan numbers doors, windows and openings per wall, so names repeat.
        counters = {"Door": 0, "Window": 0, "Opening": 0}
        for element in (e for e in elements if e["wall"] == index):
            kind = element["kind"]
            name = f"{kind}{counters[kind]}"
            counters[kind] += 1
            along = element["offset"] + element["width"] / 2
            cx, cz = start[0] + dx / length * along, start[1] + dz / length * along
            cy = -HEIGHT / 2 + element.get("sill", 0.0) + element["height"] / 2
            place(
                f"{group}/{name}",
                name,
                (element["width"], element["height"], 0.0),
                placement(cx, cy, cz, yaw),
            )

    for index, obj in enumerate(objects):
        name = f"{obj['category']}{index}"
        w, h, d = obj["size"]
        x, z = obj["at"]
        place(
            f"/Room/Parametric_grp/Object_grp/{name}",
            name,
            (w, h, d),
            placement(x, -HEIGHT / 2 + h / 2, z, 0),
        )

    stage.Save()
    return out_dir / "Room.usda"


def package(root_layer: Path, target: Path, flatten_to_usdc: bool) -> None:
    if flatten_to_usdc:
        flat = root_layer.with_name("Room.usdc")
        Usd.Stage.Open(str(root_layer)).Export(str(flat))
        root_layer = flat
    target.unlink(missing_ok=True)
    if not UsdUtils.CreateNewUsdzPackage(Sdf.AssetPath(str(root_layer)), str(target)):
        raise SystemExit(f"could not write {target}")
    print(f"wrote {target.relative_to(HERE.parents[2])}")


# A fictional L-shaped living room with a door, two windows and an opening.
L_ROOM = [(0, 0), (5, 0), (5, 3), (3, 3), (3, 4.5), (0, 4.5)]
L_ELEMENTS = [
    {"kind": "Window", "wall": 0, "offset": 1.0, "width": 1.2, "height": 1.3, "sill": 0.9},
    {"kind": "Window", "wall": 1, "offset": 0.8, "width": 1.0, "height": 1.3, "sill": 0.9},
    {"kind": "Door", "wall": 4, "offset": 0.5, "width": 0.9, "height": 2.0},
    {"kind": "Opening", "wall": 5, "offset": 1.5, "width": 1.0, "height": 2.1},
]
L_OBJECTS = [
    {"category": "Sofa", "size": (2.0, 0.8, 0.9), "at": (1.5, 1.0)},
    {"category": "Table", "size": (1.2, 0.75, 0.8), "at": (1.5, 3.0)},
]


def build_mesh_export(out_dir: Path, turn_degrees: float) -> Path:
    """A fictional kitchen in the layout of a RoomPlan mesh export.

    Mimics what a real export showed (structure only, no real measurements):
    Project/Section_grp/kitchen0/kitchen0_centerTop, Mesh_grp/Arch_grp with
    Wall_<n>_grp that is either one mesh in world coordinates or a group with
    Wall<n> and Door0, Floor_grp as one mesh, Object_grp with Storage_grp
    (Storage0, Storage1) and single meshes such as Dishwasher_grp.
    """
    stage = new_stage(out_dir / "Kitchen.usda", "Project0")
    turn = Gf.Matrix4d().SetRotate(Gf.Rotation(Gf.Vec3d(0, 1, 0), turn_degrees))

    def baked(path: str, size: tuple[float, float, float], matrix: Gf.Matrix4d) -> None:
        mesh = UsdGeom.Mesh.Define(stage, path)
        full = matrix * turn
        mesh.CreatePointsAttr([Gf.Vec3f(full.Transform(Gf.Vec3d(p))) for p in box_points(*size)])
        mesh.CreateFaceVertexCountsAttr([4] * 6)
        mesh.CreateFaceVertexIndicesAttr(FACE_INDICES)

    def placed(path: str, name: str, size: tuple[float, float, float], matrix: Gf.Matrix4d):
        xform = UsdGeom.Xform.Define(stage, f"{path}/{name}")
        xform.AddTransformOp().Set(matrix * turn)
        define_box(stage, f"{path}/{name}/{name}", size)

    UsdGeom.Xform.Define(stage, "/Project0/Section_grp/kitchen0")
    centre = UsdGeom.Xform.Define(stage, "/Project0/Section_grp/kitchen0/kitchen0_centerTop")
    centre.AddTransformOp().Set(placement(1.6, HEIGHT / 2, 1.3, 0) * turn)
    arch = "/Project0/Mesh_grp/Arch_grp"
    corners = [(0, 0), (3.2, 0), (3.2, 2.6), (0, 2.6)]
    for index, (start, end) in enumerate(zip(corners, corners[1:] + corners[:1])):
        dx, dz = end[0] - start[0], end[1] - start[1]
        length = math.hypot(dx, dz)
        yaw = math.degrees(math.atan2(-dz, dx))
        matrix = placement((start[0] + end[0]) / 2, 0, (start[1] + end[1]) / 2, yaw)
        group = f"{arch}/Wall_{index}_grp"
        if index == 1:
            UsdGeom.Xform.Define(stage, group)
            placed(group, "Wall1", (length, HEIGHT, 0.1), matrix)
            door = placement(3.2, -HEIGHT / 2 + 1.0, 1.0, yaw)
            placed(group, "Door0", (0.8, 2.0, 0.1), door)
        else:
            baked(group, (length, HEIGHT, 0.1), matrix)
    baked("/Project0/Mesh_grp/Floor_grp", (3.2, 0.0, 2.6), placement(1.6, -HEIGHT / 2, 1.3, 0))
    objects = "/Project0/Mesh_grp/Object_grp"
    UsdGeom.Xform.Define(stage, f"{objects}/Storage_grp")
    for i in range(2):
        placed(
            f"{objects}/Storage_grp",
            f"Storage{i}",
            (0.6, 0.9, 0.6),
            placement(0.4 + i * 0.6, -HEIGHT / 2 + 0.45, 0.35, 0),
        )
    baked(
        f"{objects}/Dishwasher_grp", (0.6, 0.85, 0.6), placement(1.6, -HEIGHT / 2 + 0.425, 0.35, 0)
    )
    stage.Save()
    return out_dir / "Kitchen.usda"


# A fictional flat for the multi-room export: walls as (start, end), openings per wall.
FLAT_WALLS = [
    ((0, 0), (8, 0)),
    ((8, 0), (8, 6)),
    ((8, 6), (0, 6)),
    ((0, 6), (0, 0)),
    ((3, 0), (3, 6)),
    ((0, 3.5), (3, 3.5)),
    ((3, 3.5), (8, 3.5)),
    # Between hallway and kitchen: the scan missed the last 0.8 m of this wall.
    ((5, 3.5), (5, 5.2)),
]
FLAT_OPENINGS = [
    ("Window", 0, 1.0, 1.2, 1.3, 0.9),
    ("Window", 0, 5.0, 1.5, 1.3, 0.9),
    ("Window", 1, 4.0, 1.2, 1.3, 0.9),
    ("Door", 4, 1.0, 0.9, 2.0, 0.0),
    ("Door", 4, 4.0, 0.8, 2.0, 0.0),
    ("Door", 6, 0.5, 0.9, 2.0, 0.0),
]
FLAT_SECTIONS = [
    ("bedroom0", (1.5, 1.7)),
    ("bathroom0", (1.5, 4.8)),
    ("livingRoom0", (5.5, 1.7)),
    ("kitchen0", (6.5, 4.8)),
    ("unidentified0", (4.0, 4.8)),
]
FLAT_OBJECTS = [
    ("Bed", (1.6, 0.5, 2.0), (1.5, 1.8)),
    ("Toilet", (0.4, 0.4, 0.6), (0.5, 5.5)),
    ("Sofa", (2.2, 0.8, 0.9), (5.5, 2.8)),
    ("Sink", (0.6, 0.9, 0.5), (7.6, 5.0)),
]


def build_flat_export(out_dir: Path, turn_degrees: float) -> Path:
    """A fictional flat in the layout of a RoomPlan multi-room mesh export.

    Like a real CapturedStructure export (structure only): all walls in one frame
    as Wall_<n>_grp/Wall<n> meshes with a transform, doors and windows numbered
    across the flat, one Floor0 for everything and one Section_grp label per room.
    """
    stage = new_stage(out_dir / "Flat.usda", "Project0")
    turn = Gf.Matrix4d().SetRotate(Gf.Rotation(Gf.Vec3d(0, 1, 0), turn_degrees))

    def mesh(path: str, size: tuple[float, float, float], matrix: Gf.Matrix4d) -> None:
        define_box(stage, path, size)
        UsdGeom.Xformable(stage.GetPrimAtPath(path)).AddTransformOp().Set(matrix * turn)

    for name, (x, z) in FLAT_SECTIONS:
        UsdGeom.Xform.Define(stage, f"/Project0/Section_grp/{name}")
        marker = UsdGeom.Xform.Define(stage, f"/Project0/Section_grp/{name}/{name}_centerTop")
        marker.AddTransformOp().Set(placement(x, HEIGHT / 2, z, 0) * turn)
    arch = "/Project0/Mesh_grp/Arch_grp"
    counters = {"Door": 0, "Window": 0}
    for index, (start, end) in enumerate(FLAT_WALLS):
        dx, dz = end[0] - start[0], end[1] - start[1]
        length = math.hypot(dx, dz)
        yaw = math.degrees(math.atan2(-dz, dx))
        group = f"{arch}/Wall_{index}_grp"
        UsdGeom.Xform.Define(stage, group)
        mid = ((start[0] + end[0]) / 2, (start[1] + end[1]) / 2)
        mesh(f"{group}/Wall{index}", (length, HEIGHT, 0.12), placement(mid[0], 0, mid[1], yaw))
        for kind, wall, offset, width, height, sill in FLAT_OPENINGS:
            if wall != index:
                continue
            name = f"{kind}{counters[kind]}"
            counters[kind] += 1
            along = offset + width / 2
            cx, cz = start[0] + dx / length * along, start[1] + dz / length * along
            cy = -HEIGHT / 2 + sill + height / 2
            mesh(f"{group}/{name}", (width, height, 0.12), placement(cx, cy, cz, yaw))
    floor = UsdGeom.Mesh.Define(stage, "/Project0/Mesh_grp/Floor_grp/Floor0")
    corners = [(0, 0), (8, 0), (8, 6), (0, 6)]
    floor.CreatePointsAttr(
        [Gf.Vec3f(turn.Transform(Gf.Vec3d(x, -HEIGHT / 2, z))) for x, z in corners]
    )
    floor.CreateFaceVertexCountsAttr([3, 3])
    floor.CreateFaceVertexIndicesAttr([0, 1, 2, 0, 2, 3])
    objects = "/Project0/Mesh_grp/Object_grp"
    for i, (category, size, (x, z)) in enumerate(FLAT_OBJECTS):
        UsdGeom.Xform.Define(stage, f"{objects}/{category}_grp")
        mesh(
            f"{objects}/{category}_grp/{category}{i}",
            size,
            placement(x, -HEIGHT / 2 + size[1] / 2, z, 0),
        )
    stage.Save()
    return out_dir / "Flat.usda"


def main() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        for name, refs, usdc in (
            ("l-room-usda.usdz", True, False),
            ("l-room-usdc.usdz", False, True),
        ):
            folder = work / name
            folder.mkdir()
            root = build_room(folder, L_ROOM, L_ELEMENTS, L_OBJECTS, 30.0, refs)
            package(root, HERE / name, usdc)

        folder = work / "kitchen"
        folder.mkdir()
        package(build_mesh_export(folder, -20.0), HERE / "kitchen-mesh-export.usdz", True)
        folder = work / "flat"
        folder.mkdir()
        package(build_flat_export(folder, 15.0), HERE / "flat-multi-room.usdz", True)

        # Not a room scan: a single cube, to test the error message.
        folder = work / "cube"
        folder.mkdir()
        stage = new_stage(folder / "Cube.usda", "Cube")
        define_box(stage, "/Cube/Box", (1, 1, 1))
        stage.Save()
        package(folder / "Cube.usda", HERE / "not-a-room.usdz", False)
        shutil.rmtree(folder)


if __name__ == "__main__":
    main()
