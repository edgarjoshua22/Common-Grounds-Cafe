"""Pictures the visitor plays with.

blender -b -P scripts/film/plates.py -- pour <folder> <size> <samples>
blender -b -P scripts/film/plates.py -- shot <folder> <w> <h> <samples> <steps>
blender -b -P scripts/film/plates.py -- spin <folder> <size> <samples> <steps>

pour: the same cup twice, once all crema and once all milk. The page mixes the two by its live milk
pattern, so light, gloss and reflections stay the rendered ones. Then the jug, from upright to
pouring. pour.json says where the coffee's surface and the jug's lip are in the pictures.
"""

import json
import math
import sys
from pathlib import Path

import bpy
import numpy as np

sys.path.insert(0, str(Path(__file__).parent))
import drinks
import parts
from bpy_extras.object_utils import world_to_camera_view
from kit import args, box, camera, light, mat, prepare, reset, room, shoot
from mathutils import Euler, Vector
from sets import BOARD, EMPTY, Bar, Live, board, milk_in_jug, wall_of_jug

Z = 5.75


def stage():
    room("room-los-banos-1600.webp", 0.6, 60)
    light("window", (-75, 55, 60), (0, 0, 4), (60, 50), 230000, "fbf6ec", 120)
    light("fill", (60, -60, 60), (0, 0, 4), (60, 60), 40000, "ffe9d0")
    light("over", (30, -55, 90), (0, 6, 8), (30, 30), 90000, "fff3e2")


def spot(cam, p):
    """Where a point lands in the picture, 0 to 1 from the top left."""
    v = world_to_camera_view(bpy.context.scene, cam, Vector(p))
    return [round(v.x, 5), round(1 - v.y, 5)]


def pour(folder, size, spp):
    stage()
    cam = camera((0, -30, 42), (0, 0.6, 4.2), 88, 11, (0, -1, Z))
    prepare((size, size), spp)
    s = bpy.context.scene
    s.render.film_transparent = True
    s.render.image_settings.color_mode = "RGBA"
    bpy.context.view_layer.update()
    ground = box("ground", (400, 400, 2), (0, 0, -1), mat("ground", "808080", 0.8), 0)
    ground.is_shadow_catcher = True
    cup = parts.cup((0, 0, 0), math.radians(24), math.radians(-90))
    for name, share in (("crema", 0.0), ("milk", 1.0)):
        o = drinks.art_surface(Z, art=np.full((1000, 1000), share, np.float32))
        shoot(folder / f"cup-{name}.png")
        bpy.data.objects.remove(o)
    r = parts.cup_wall(Z, True) + 0.02
    out = {"surface": [spot(cam, (x * r, y * r, Z)) for x, y in ((-1, 0), (0, 1), (1, 0), (0, -1))]}
    for o in [cup, *cup.children, ground]:
        o.hide_render = True
    # The jug alone, its lip held over the middle of the cup while it leans.
    jug = drinks.pitcher()
    v = np.empty(len(jug.data.vertices) * 3)
    jug.data.vertices.foreach_get("co", v)
    v = v.reshape(-1, 3)
    lip = Vector(v[np.argmax(v[:, 0] + 0.3 * v[:, 2])])
    milk, wall = mat("milk", "fbf3e4", 0.3), wall_of_jug()
    over = Vector((0, 0.8, Z + 3.2))
    cam.data.shift_y = 0.3  # room for the jug above its lip, without changing the view of it
    light("card", (-20, -90, 20), (0, 6, 12), (120, 60), 160000, "f4f1ea")
    bpy.context.view_layer.update()
    out["lip"] = spot(cam, over)
    pool = []
    for k in range(6):
        lean = math.radians(18 + 36 * k / 5)
        turn = Euler((0, lean, math.radians(-90 - 24))).to_matrix()
        loc = over - turn @ lip
        jug.location, jug.rotation_euler = loc, turn.to_euler()
        while pool:
            bpy.data.objects.remove(pool.pop())
        pool.append(milk_in_jug(turn, loc, min(5.4, lip.z - lip.x * math.tan(lean)), wall, milk))
        shoot(folder / f"jug-{k}.png")
    (folder / "pour.json").write_text(json.dumps(out))


def shot(folder, w, h, spp, steps):
    """The machine once, then only the part round the cup as it fills, with and without streams.

    The page shows the one with streams down to where the coffee has got to.
    """
    wide = w > h
    bar = Bar()
    if wide:
        cam = camera((36, -46, 43), (-7.5, 0, 6.4), 62, 4, (0, -2, 6))
    else:
        cam = camera((36, -46, 43), (0.4, 0, 6.2), 66, 4, (0, -2, 6))
    prepare((w, h), spp)
    s = bpy.context.scene
    s.render.film_transparent = False
    bpy.context.view_layer.update()
    side = 5.4
    ends = (-side, side)
    pts = [spot(cam, (x, y, z)) for x in ends for y in ends for z in (0.6, 11.4)]
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    live = Live()
    out = {
        "crop": [min(xs), min(ys), max(xs), max(ys)],
        "spout": spot(cam, (0, 0, 10.8))[1],
        "cup": spot(cam, (0, 0, EMPTY))[1],
        "steps": steps,
    }
    r = s.render
    for k in range(steps):
        g = k / (steps - 1)
        for name, falling in (("still", False), ("flow", True)):
            f = folder / f"{name}-{k:03d}.png"
            if f.exists():
                continue
            live.clear()
            bar.frame(live, g, falling)
            r.use_border = r.use_crop_to_border = not (k == 0 and name == "still")
            r.border_min_x, r.border_max_x = out["crop"][0], out["crop"][2]
            r.border_min_y, r.border_max_y = 1 - out["crop"][3], 1 - out["crop"][1]
            shoot(f)
    (folder / "shot.json").write_text(json.dumps(out))


def spin(folder, size, spp, steps):
    """The three iced drinks on their turning board, one whole turn, cut out with their shadow."""
    x = BOARD.x
    room("room-los-banos-1600.webp", 0.6, 60)
    light("window", (x - 90, 20, 60), (x, 0, 6), (70, 60), 330000, "eef2f2")
    light("back", (x + 50, 75, 45), (x, 0, 7), (50, 30), 80000, "ffd8a6")
    light("front", (x + 30, -90, 60), (x, 0, 6), (60, 60), 90000, "fff1e0")
    camera((x + 3, -92, 30), (x, 0, 6.6), 104, 7, (x, -9, 8))
    prepare((size, size), spp)
    s = bpy.context.scene
    s.render.film_transparent = True
    s.render.image_settings.color_mode = "RGBA"
    ground = box("ground", (400, 400, 2), (x, 0, -1), mat("ground", "808080", 0.8), 0)
    ground.is_shadow_catcher = True
    turn = board()
    for k in range(steps):
        f = folder / f"spin-{k:03d}.png"
        if f.exists():
            continue
        turn.rotation_euler.z = -2 * math.pi * k / steps
        shoot(f)


scene, where, *numbers = args()
where = Path(where)
where.mkdir(parents=True, exist_ok=True)
reset()
{"pour": pour, "shot": shot, "spin": spin}[scene](where, *map(int, numbers))
