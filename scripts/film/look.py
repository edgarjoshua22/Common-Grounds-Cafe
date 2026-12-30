"""Look tests: one still per scene.

blender -b -P scripts/film/look.py -- <scene> <out.png> <w> <h> <samples>"""

import math
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import drinks
import machine
import parts
from kit import args, box, camera, light, prepare, reset, room, shoot


def extraction(tall):
    machine.machine()
    parts.cup()
    z = 4.7
    hits = [(-1.75, 0), (1.75, 0)]
    parts.crema(z, hits)
    m = parts.espresso()
    for i, (x, y) in enumerate(hits):
        parts.stream((2.2 if x > 0 else -2.2, 0, 10.8), (x, y, z - 0.1), m, seed=i * 3.7)
    room("room-los-banos-1600.webp", 0.55, 60)
    light("window", (-70, -50, 45), (0, 0, 8), (70, 55), 150000, "dfe9f2")
    light("lamp", (45, -25, 40), (0, 0, 8), (14, 14), 30000, "ffc98a")
    light("edge", (30, 9, 16), (0, 0, 6), (5, 14), 2600, "fff0dc")
    camera(
        (25, -50, 29) if not tall else (24, -46, 25),
        (-1.5, 0, 8.6) if not tall else (0, 0, 8.6),
        70 if not tall else 62,
        3.2,
        (1.2, -2.5, 6),
    )


def bar(tall):
    """The whole machine on its counter, cups warming on top, the room behind."""
    machine.machine()
    box("top", (190, 78, 5), (0, 14, -17.6), parts.concrete(), 0.5)
    box("front", (188, 3, 70), (0, -24, -55.2), parts.timber(), 0.3)
    for i in range(12):  # two rows of cups, handles turned away from the rail
        x, y = -38 + 9.4 * (i % 6) + 1.5 * (i // 6), 3 + 11 * (i // 6)
        turn = math.radians((20, 155, 40, 170, 10, 130)[i % 6])
        parts.cup((x, y, machine.TOP), turn, math.radians(-90 + 13 * (i % 3)))
        if i in (0, 4, 7, 9):
            parts.cup((x + 0.2, y, machine.TOP + 3.2), turn + 0.5, math.radians(-80))
    parts.cup()
    hits = [(-1.75, 0), (1.75, 0)]
    parts.crema(4.7, hits)
    m = parts.espresso()
    for i, (x, y) in enumerate(hits):
        parts.stream((2.2 if x > 0 else -2.2, 0, 10.8), (x, y, 4.6), m, seed=i * 3.7)
    parts.backdrop("room-los-banos-1600.webp", (-262, 330, 8), 640, 36, 1.0)
    room("room-los-banos-1600.webp", 0.6, 60)
    light("window", (-130, -70, 90), (-5, 0, 15), (110, 90), 420000, "e4ecf2")
    light("lamp", (70, -50, 95), (0, 0, 10), (26, 26), 110000, "ffd9b0")
    # The street window opposite the bar: a wide cool panel for the steel to mirror.
    light("street", (-70, -230, 60), (-14, 0, 8), (260, 130), 420000, "e6edf2")
    light("rim", (-20, 90, 95), (0, 0, 40), (120, 20), 90000, "ffd9a8")
    if tall:
        camera((48, -185, 38), (-9, 0, 9), 72, 1.3, (0, -8, 14))
    else:
        camera((62, -165, 40), (-22, 0, 9), 60, 1.3, (0, -8, 14))


def art(tall):
    box("top", (300, 200, 4), (0, 0, -2), parts.timber((20, 12)), 0.4)
    parts.cup((0, 0, 0), math.radians(28), math.radians(-90))
    a = drinks.art_surface(5.75)
    a.rotation_euler = (0, 0, math.radians(-20))
    drinks.pitcher((-10.5, 12.5, 0), math.radians(-50))
    room("room-tagaytay-1600.webp", 0.5, 200)
    light("window", (-75, 55, 50), (0, 0, 4), (60, 50), 210000, "f3efe4", 120)
    light("fill", (60, -60, 60), (0, 0, 4), (60, 60), 26000, "ffdcb4")
    light("sheen", (-34, 72, 92), (0, 0, 5), (26, 38), 60000, "eef3f5")
    if tall:
        camera((4, -30, 44), (-0.5, 1.2, 4), 70, 4.5, (0, -1, 5.7))
    else:
        camera((4, -30, 40), (-1.5, 1.2, 4), 78, 4.5, (0, -1, 5.7))


def iced(tall):
    box("top", (400, 100, 4), (0, 0, -2), parts.timber(), 0.4)
    parts.backdrop("room-los-banos-1600.webp", (-40, 260, 66), 420, 0, 2.2, 0.0035)
    side, back = (7.6, 15) if tall else (13.5, 7)
    kinds = [("common latte", 0), ("orange espresso", -side), ("matcha", side)]
    for i, (k, x) in enumerate(kinds):
        drinks.iced(k, (x, 0 if x == 0 else back, 0), math.radians(-90) - x * 0.012, i + 2)
    room("room-los-banos-1600.webp", 0.7, 60)
    light("window", (-90, 20, 60), (0, 0, 6), (70, 60), 330000, "eef2f2")
    light("back", (50, 75, 45), (0, 0, 7), (50, 30), 80000, "ffd8a6")
    light("front", (30, -90, 60), (0, 0, 6), (60, 60), 90000, "fff1e0")
    camera((0, -78, 22), (0, 2, 5.6), 74 if not tall else 66, 2.2, (0, -4.4, 6))


scene, out, w, h, spp = args()
reset()
globals()[scene](int(h) > int(w))
prepare((int(w), int(h)), int(spp))
shoot(out)
