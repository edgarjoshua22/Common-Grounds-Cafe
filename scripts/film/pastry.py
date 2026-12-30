"""The pastries: photo scans from Poly Haven (CC0, see fetch-models.mjs) on small plates."""

import math
from pathlib import Path

import bpy
from kit import lathe
from mathutils import Vector
from parts import ceramic

SCANS = Path("D:/DevCache/blender/assets")
PLATE = [
    (0, 0.25),
    (3.2, 0.25, 0.2),
    (3.4, 0, 0.1),
    (3.8, 0, 0.1),
    (4.1, 0.45, 0.3),
    (6.3, 1.15, 0.6),
    (6.45, 1.28, 0.08),
    (6.3, 1.38, 0.08),
    (4.2, 0.75, 0.5),
    (3.4, 0.6, 0.4),
    (0, 0.55),
]


def scan(name, width, turn=0.0):
    """A scan, stood on the origin and scaled so its longest side is width cm."""
    old = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(SCANS / name / f"{name}.gltf"))
    new = [o for o in bpy.data.objects if o not in old]
    root = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(root)
    bpy.context.view_layer.update()
    pts = [o.matrix_world @ Vector(c) for o in new if o.type == "MESH" for c in o.bound_box]
    lo = Vector(map(min, zip(*pts, strict=True)))
    hi = Vector(map(max, zip(*pts, strict=True)))
    size = max(hi.x - lo.x, hi.y - lo.y)
    print("SCAN", name, len(new), [round(v, 3) for v in hi - lo])
    for o in new:
        if o.parent is None:
            o.parent = root
            o.location -= Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
    root.scale = [width / size] * 3
    root.rotation_euler.z = turn
    return root


def plated(name, width, turn, loc, facing):
    base = lathe("plate", PLATE, ceramic(), seg=180)
    base.location, base.rotation_euler.z = loc, facing
    food = scan(name, width, turn)
    food.location.z = 0.62
    food.parent = base
    return base


def three(turn, top):
    """Croissant, carrot cake and strawberry chocolate cake, a third of a turn apart."""
    for i, (name, width, spin) in enumerate(
        (
            ("croissant", 13, 0.3),
            ("carrot_cake", 10.2, 0.6),
            ("strawberry_chocolate_cake", 10.6, 0.6),
        )
    ):
        a = math.radians(-90 + 120 * i)
        at = (7.9 * math.cos(a), 7.9 * math.sin(a), top)
        plated(name, width, spin, at, a + math.pi / 2).parent = turn
