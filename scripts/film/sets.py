"""The two sets the visitor plays in: the bar with the machine, and the turning board."""

import math

import bpy
import drinks
import machine
import numpy as np
import parts
from kit import add, box, fillet, lathe, light, room, tube
from mathutils import Vector

BOARD = Vector((34, 2, 0))
# A double shot with its crema, and a cup full of milk, in cm above the table.
EMPTY, SHOT, FULL = 1.0, 3.1, 5.75


# Volume of the cup up to each height: a steady pour rises fast at the narrow foot, then slows.
HEIGHTS = np.linspace(EMPTY, FULL, 120)
VOLUME = np.cumsum([parts.cup_wall(z, True) ** 2 for z in HEIGHTS])


def level(a, b, share):
    va, vb = np.interp((a, b), HEIGHTS, VOLUME)
    return float(np.interp(va + (vb - va) * share, VOLUME, HEIGHTS))


class Live:
    """What changes from frame to frame. Old meshes go, or memory climbs."""

    def __init__(self):
        self.objects = []

    def keep(self, o):
        self.objects.append(o)
        return o

    def clear(self):
        for o in self.objects:
            me, mats = (
                o.data,
                [m for m in o.data.materials if m and m.name.startswith("crema")],
            )
            bpy.data.objects.remove(o)
            bpy.data.meshes.remove(me)
            for m in mats:
                bpy.data.materials.remove(m)
        self.objects = []


def fall(name, at, radius, m, wobble):
    """A falling stream, from t = 0 at the spout to t = 1 in the cup."""
    ts = [k / 20 for k in range(21)]
    pts = [at(t) for t in ts]
    rad = [radius(t) * (1 + 0.07 * math.sin(9 * t + wobble) * math.sin(4 * t - wobble)) for t in ts]
    return tube(name, pts, rad, m, seg=20, steps=90)


def coffee(live, g, z):
    hits = [(-1.75, 0), (1.75, 0)]
    o = live.keep(parts.crema(z, hits, rings=60, seg=160))
    noises = [n for n in o.data.materials[0].node_tree.nodes if n.type == "TEX_NOISE"]
    for n in noises:
        n.noise_dimensions = "4D"
        n.inputs["W"].default_value = g * 0.012


class Bar:
    def __init__(self, alone=False):
        """alone: without the counter and the room behind, to be cut out."""
        machine.machine()
        if not alone:
            box("top", (190, 78, 5), (0, 14, -17.6), parts.concrete(), 0.5)
            box("front", (188, 3, 70), (0, -24, -55.2), parts.timber(), 0.3)
        for i in range(12):
            x, y = -38 + 9.4 * (i % 6) + 1.5 * (i // 6), 3 + 11 * (i // 6)
            turn = math.radians((20, 155, 40, 170, 10, 130)[i % 6])
            parts.cup((x, y, machine.TOP), turn, math.radians(-90 + 13 * (i % 3)))
            if i in (0, 4, 7, 9):
                parts.cup((x + 0.2, y, machine.TOP + 3.2), turn + 0.5, math.radians(-80))
        parts.cup()
        if not alone:
            parts.backdrop("room-los-banos-1600.webp", (-262, 330, 8), 640, 36, 1.0)
        room("room-los-banos-1600.webp", 0.6, 60)
        light("window", (-130, -70, 90), (-5, 0, 15), (110, 90), 420000, "e4ecf2")
        light("lamp", (70, -50, 95), (0, 0, 10), (26, 26), 110000, "ffd9b0")
        light("street", (-70, -230, 60), (-14, 0, 8), (260, 130), 420000, "e6edf2")
        light("rim", (-20, 90, 95), (0, 0, 40), (120, 20), 90000, "ffd9a8")
        self.coffee = parts.espresso()
        self.map = next(n for n in self.coffee.node_tree.nodes if n.type == "MAPPING")

    def frame(self, live, g, falling):
        """g: 0 for an empty cup to 1 for a whole shot. falling: with the streams or without."""
        z = level(EMPTY, SHOT, g)
        coffee(live, 37 + 39 * g, z)
        # The streaks in the coffee travel down with it.
        self.map.inputs["Location"].default_value[2] = (37 + 39 * g) * 0.32
        for s in (-1, 1) if falling else ():
            live.keep(
                fall(
                    "espresso",
                    lambda t, s=s: Vector((s * (2.2 - 0.45 * t**0.6), 0, 10.8 + (z - 10.8) * t)),
                    lambda t: 0.1 + 0.1 / (1 + 9 * t) ** 0.8,
                    self.coffee,
                    (37 + 39 * g) * 0.35 + s,
                )
            )


def board():
    """The three iced drinks on their turning wooden board."""
    turn = bpy.data.objects.new("board", None)
    bpy.context.collection.objects.link(turn)
    turn.location = BOARD
    wood = parts.timber((3, 40), 0.8, 0.34)
    rim = [(0, 0), (13.6, 0, 0.3), (14, 0.5, 0.4), (14, 1.3, 0.35), (13.5, 1.6, 0.2), (0, 1.6)]
    lathe("board", rim, wood, seg=200).parent = turn
    for i, kind in enumerate(("common latte", "orange espresso", "matcha")):
        a = math.radians(-90 + 120 * i)
        o = drinks.iced(kind, (8.2 * math.cos(a), 8.2 * math.sin(a), 1.6), a, i + 2)
        o.parent = turn
    return turn


def wall_of_jug():
    inner = fillet(drinks.JUG)
    top = max(range(len(inner)), key=lambda i: inner[i][1])
    return np.array(sorted((z, r) for r, z in inner[top + 1 :] if r > 0.1)).T


def milk_in_jug(turn, loc, inside, wall, milk):
    """Milk stays level while the jug leans, and runs up into the lip."""
    back = turn.transposed()
    heart = loc + turn @ Vector((0, 0, inside))
    ring = []
    for k in range(96):
        a = 2 * math.pi * k / 96
        d = Vector((math.cos(a), math.sin(a), 0))
        lo, hi = 0.0, 12.0
        for _ in range(16):
            mid = (lo + hi) / 2
            p = back @ (heart + d * mid - loc)
            up = max(0, min(1, (p.z - 6.4) / 3.8)) ** 1.7
            lip = 1.5 * math.exp(-((math.atan2(p.y, p.x) / 0.34) ** 2)) * up
            wall = np.interp(p.z, *wall) + lip
            ok = 0.62 < p.z < 10.75 and math.hypot(p.x, p.y) < wall
            lo, hi = (mid, hi) if ok else (lo, mid)
        ring.append(heart + d * lo)
    me = bpy.data.meshes.new("pool")
    me.from_pydata(ring, [], [tuple(range(96))])
    return add("pool", me, milk, smooth=False)
