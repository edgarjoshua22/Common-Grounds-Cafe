"""Things that turn in the visitor's hand, each one cut out with its own shadow.

blender -b -P scripts/film/turns.py -- <scene> <folder> <w> <h> <samples> <steps>
        [first last [every]]
scene: solo.<product>[.hot|.iced], and depth.<the same> for how far away it all is (solo.py);
      pastry, cup, branches, spin (whole turns; spin is one bean); grind; served;
      machine (55 degrees each way);
       near (the camera goes from the whole machine to the cup); shot (the cup fills, cropped)
"""

import json
import math
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).parent))
import drinks
import machine as conti
import parts
from bpy_extras.object_utils import world_to_camera_view
from kit import args, box, camera, lathe, light, mat, prepare, reset, room, shoot
from sets import EMPTY, Bar, Live


def spot(cam, p):
    """Where a point lands in the picture, 0 to 1 from the top left."""
    v = world_to_camera_view(bpy.context.scene, cam, Vector(p))
    return [round(v.x, 5), round(1 - v.y, 5)]


def clear_ground(z=0.0):
    ground = box("ground", (4000, 4000, 2), (0, 0, z - 1), mat("ground", "808080", 0.8), 0)
    ground.is_shadow_catcher = True
    return ground


def cut_out():
    s = bpy.context.scene
    s.render.film_transparent = True
    s.render.image_settings.color_mode = "RGBA"


def pivot():
    turn = bpy.data.objects.new("turn", None)
    bpy.context.collection.objects.link(turn)
    return turn


def pastry():
    import pastry as made

    turn = pivot()
    rim = [(0, 0), (15.6, 0, 0.3), (16, 0.5, 0.4), (16, 1.3, 0.35), (15.5, 1.6, 0.2), (0, 1.6)]
    lathe("board", rim, parts.timber((3, 40), 0.8, 0.34), seg=200).parent = turn
    made.three(turn, 1.6)
    clear_ground()
    room("room-los-banos-1600.webp", 0.6, 60)
    light("window", (-90, 20, 60), (0, 0, 4), (70, 60), 300000, "f6f1e6")
    light("back", (50, 75, 45), (0, 0, 4), (50, 30), 90000, "ffd8a6")
    light("front", (30, -90, 60), (0, 0, 4), (60, 60), 80000, "fff1e0")
    camera((0, -86, 44), (0, 0, 3.4), 92, 8, (0, -9, 5))
    return lambda k, n: setattr(turn.rotation_euler, "z", -2 * math.pi * k / n)


def cup():
    """The same view as the pour in plates.py, so the milk picture from there still fits."""
    z = 5.75
    turn = pivot()
    room("room-los-banos-1600.webp", 0.6, 60)
    light("window", (-75, 55, 60), (0, 0, 4), (60, 50), 230000, "fbf6ec", 120)
    light("fill", (60, -60, 60), (0, 0, 4), (60, 60), 40000, "ffe9d0")
    light("over", (30, -55, 90), (0, 6, 8), (30, 30), 90000, "fff3e2")
    camera((0, -30, 42), (0, 0.6, 4.2), 88, 11, (0, -1, z))
    clear_ground()
    parts.cup((0, 0, 0), math.radians(24), math.radians(-90)).parent = turn
    drinks.art_surface(z, art=np.zeros((1000, 1000), np.float32)).parent = turn
    return lambda k, n: setattr(turn.rotation_euler, "z", 2 * math.pi * k / n)


def branches():
    import branches as made

    board = made.Board()
    clear_ground(-1.4)
    camera((0, -128, 54), (0, -1, 3.6), 70, 11, (0, -20, 4))
    return board.frame


class Machine:
    """The Conti alone. It turns; the room, its light and its reflections stay where they are."""

    def __init__(self, wide):
        self.bar = Bar(alone=True)
        self.live = Live()
        self.turn = pivot()
        self.turn.location = (conti.MID, 12, 0)
        for o in list(bpy.context.scene.objects):
            if o is not self.turn and o.parent is None and o.type != "LIGHT":
                o.parent = self.turn
                o.matrix_parent_inverse = self.turn.matrix_world.inverted()
        bpy.context.view_layer.update()
        for o in self.turn.children:
            o.location -= self.turn.location
        clear_ground(-15.1)
        self.wide = wide
        # Where the camera is, what it looks at, its lens, and how far the picture is shifted.
        far = ((0, -232, 74), (conti.MID, 8, 9), 61 if wide else 62, 0.17 if wide else 0.0)
        far = ((conti.MID, *far[0][1:]), *far[1:])
        near = ((36, -46, 43), (-7.5 if wide else 0.4, 0, 6.4), 62 if wide else 66, 0.0)
        self.poses = far, near
        self.cam = camera(*far[:3], 9, (conti.MID, -10, 8))
        self.look(0)
        bpy.context.view_layer.update()
        # Where the right handle sits, for the one that flies in from beans.py.
        land = [spot(self.cam, (x, -4, 15.55)) for x in (0, -4, 4)]
        (where / "land.json").write_text(json.dumps(land))

    def look(self, t):
        t = t * t * (3 - 2 * t)
        (a, ta, la, sa), (b, tb, lb, sb) = self.poses
        # Closer and wider at an even pace: distances shrink by the same share at every step.
        ta, tb = Vector(ta), Vector(tb)
        away_a, away_b = Vector(a) - ta, Vector(b) - tb
        far = away_a.length ** (1 - t) * away_b.length**t
        way = away_a.normalized().slerp(away_b.normalized(), t)
        share = (away_a.length - far) / (away_a.length - away_b.length)
        target = ta.lerp(tb, share)
        c = self.cam
        c.location = target + way * far
        c.rotation_euler = (-way).to_track_quat("-Z", "Y").to_euler()
        c.data.lens = la + (lb - la) * t
        c.data.shift_x = -(sa + (sb - sa) * share)
        focus = Vector((conti.MID, -10, 8)).lerp(Vector((0, -2, 6)), share)
        c.data.dof.focus_distance = (focus - c.location).length
        c.data.dof.aperture_fstop = 9 ** (1 - t) * 4**t

    def machine(self, k, n):
        self.turn.rotation_euler.z = math.radians(-55 + 110 * k / (n - 1))

    def near(self, k, n):
        self.look(k / (n - 1))

    def shot(self, k, n):
        self.look(1)
        self.live.clear()
        self.bar.frame(self.live, (k // 2) / (n // 2 - 1), bool(k % 2))
        r, crop = bpy.context.scene.render, self.crop()
        r.use_border = r.use_crop_to_border = True
        r.border_min_x, r.border_max_x = crop[0], crop[2]
        r.border_min_y, r.border_max_y = 1 - crop[3], 1 - crop[1]

    def crop(self):
        bpy.context.view_layer.update()
        ends = (-5.4, 5.4)
        pts = [spot(self.cam, (x, y, z)) for x in ends for y in ends for z in (0.6, 11.4)]
        out = {
            "crop": [f(p[i] for p in pts) for f in (min, max) for i in (0, 1)],
            "spout": spot(self.cam, (0, 0, 10.8))[1],
            "cup": spot(self.cam, (0, 0, EMPTY))[1],
        }
        (where / "shot.json").write_text(json.dumps(out))
        return out["crop"]


scene, where, w, h, spp, steps, *some = args()
where = Path(where)
where.mkdir(parents=True, exist_ok=True)
reset()
if scene in ("machine", "near", "shot"):
    prepare((int(w), int(h)), int(spp))
    frame = getattr(Machine(int(w) > int(h)), scene)
elif scene in ("spin", "grind", "served"):
    prepare((int(w), int(h)), int(spp))
    import beans

    frame = getattr(beans.Served() if scene == "served" else beans.Grind(), scene)
elif scene.startswith(("solo.", "depth.")):
    prepare((int(w), int(h)), int(spp))
    import solo

    deep = scene.startswith("depth.")
    one = solo.Solo(scene.partition(".")[2])
    clear_ground()
    bpy.context.view_layer.update()
    one.write(where, spot)
    scene, frame = "depth" if deep else "turn", one.frame
else:
    frame = {"pastry": pastry, "cup": cup, "branches": branches}[scene]()
prepare((int(w), int(h)), int(spp))
cut_out()
if scene == "depth":
    one.depth()
first, last = map(int, some[:2]) if some else (0, int(steps) - 1)
every = int(some[2]) if len(some) > 2 else 1
for k in range(first, last + 1, every):
    f = where / f"{scene}-{k:03d}.png"
    if not f.exists():
        frame(k, int(steps))
        shoot(f)
