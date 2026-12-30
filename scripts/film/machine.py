"""The cafe's own machine: a Conti CC100, two groups, jet black and satin steel.

Sizes follow Conti's sheet: 704 wide, 512 deep, 508 high, in mm. The right group is over x=0, y=0
and the cup grate is z=0, so cups and coffee sit at the origin.
"""

import math

import bpy
from kit import add, box, grain, lathe, mat, tube
from parts import chrome, steel

MID = -14.7
LEFT = -21.6
TOP = 31.9
FRONT = -8.3  # face of the upper body
LOWER = -12.3  # face of the lower body


def knob(x, z, black, bright):
    """Ribbed steam knob on a short chrome neck."""
    turn = (math.radians(90), 0, 0)
    lathe("neck", [(0, 0), (1.5, 0), (1.5, 1.6), (0, 1.6)], bright, loc=(x, FRONT, z), rot=turn)
    o = lathe(
        "knob",
        [(0, 1.2), (2.3, 1.2, 0.3), (2.6, 2.6, 0.4), (2.6, 6.0, 0.3), (2.25, 6.6, 0.3), (0, 6.7)],
        black,
        seg=240,
        loc=(x, FRONT, z),
        rot=turn,
    )
    for v in o.data.vertices:
        if 2.0 < v.co.z < 6.2:
            r = math.hypot(v.co.x, v.co.y)
            k = 1 - 0.055 * max(0, math.cos(18 * math.atan2(v.co.y, v.co.x))) ** 2 * (r > 2.3)
            v.co.x, v.co.y = v.co.x * k, v.co.y * k


def buttons(x, z, black, bright):
    """The strip of five drinks: lit cup signs over five flat keys."""
    glow = mat("sign", "e9eef0", 0.4, Emission_Strength=0.35)
    box("strip", (11.6, 0.6, 3.6), (x, FRONT - 0.1, z), black, 0.25)
    key = mat("key", "1a1a1b", 0.28)
    for k in range(5):
        cx, y = x + (k - 2) * 2.15, FRONT - 0.42
        box("sign", (1.55, 0.06, 1.55), (cx, y, z + 0.55), glow, 0.02)
        box("hole", (1.31, 0.08, 1.31), (cx, y - 0.01, z + 0.55), black, 0.02)
        n = 2 if k in (1, 3) else 1
        for j in range(n):
            s = 0.62 if n == 1 else 0.42
            dx, dz = ((j - 0.5) * 0.5, (0.5 - j) * 0.4) if n == 2 else (0, 0)
            box("cup", (s, 0.1, s * 0.7), (cx + dx, y - 0.02, z + 0.5 + dz), glow, 0.03)
        box("key", (1.95, 0.5, 0.75), (cx, FRONT - 0.45, z - 1.15), key, 0.12)


def gauge(x, z, bright):
    turn = (math.radians(90), 0, 0)
    at = {"loc": (x, LOWER, z), "rot": turn}
    lathe(
        "bezel",
        [(0, 0), (2.9, 0), (2.9, 1.0, 0.4), (2.3, 1.2, 0.1), (2.2, 0.7), (0, 0.7)],
        bright,
        **at,
    )
    lathe("dial", [(0, 0.75), (2.2, 0.75)], mat("dial", "e9e9e4", 0.5), **at)
    ink = mat("mark", "1b1b1b", 0.5)
    y = LOWER - 0.8
    for k in range(13):
        a = math.radians(225 - 22.5 * k)
        r0 = 1.55 if k % 3 == 0 else 1.75
        ends = [(x + math.cos(a) * r, y, z + math.sin(a) * r) for r in (r0, 1.98)]
        tube("tick", ends, [0.045, 0.045], ink, seg=6, steps=1)
    a = math.radians(130)
    ends = [(x + math.cos(a) * r, y - 0.08, z + math.sin(a) * r) for r in (-0.5, 1.6)]
    tube("needle", ends, [0.09, 0.03], mat("needle", "b3121d", 0.4), seg=8, steps=2)
    lathe("hub", [(0, 0.75), (0.25, 0.75), (0.25, 1.0, 0.1), (0, 1.02)], ink, **at)
    glass = mat("glass", "ffffff", 0.02, Transmission_Weight=1.0, IOR=1.1)
    lathe("glass", [(0, 1.08), (2.25, 1.0)], glass, **at)


def group(gx, bright, black, rubber):
    lathe(
        "group",
        [
            (0, 22),
            (5.2, 22),
            (5.2, 20.9, 0.4),
            (4.6, 20.1, 0.5),
            (4.6, 17.9, 0.35),
            (3.9, 17.2, 0.2),
            (0, 17.2),
        ],
        bright,
        loc=(gx, 0, 0),
    )
    lathe("gasket", [(0, 17.3), (3.8, 17.3), (3.8, 16.9), (0, 16.9)], rubber, loc=(gx, 0, 0))
    handle(gx, bright, black)


def handle(gx, bright, black, full=True):
    """What the barista holds: collar, spouts and grip. Open at the top when out of the machine."""
    collar = [
        (0, 17.05),
        (4.05, 17.05, 0.08),
        (4.05, 16.3, 0.12),
        (3.7, 16.1, 0.12),
        (3.65, 14.6, 0.6),
        (2.6, 13.7, 0.5),
        (0, 13.4),
    ]
    if not full:
        collar[0] = (3.55, 17.05)
    lathe("collar", collar, bright, loc=(gx, 0, 0))
    for s in (-1, 1):
        box("lug", (1.3, 1.6, 0.5), (gx + s * 4.2, 0, 16.65), bright, 0.12)
    # The double spout is one crescent of cast metal, open towards the cup.
    horn = tube(
        "horn",
        [
            (gx + x, 0, z)
            for x, z in (
                (-2.2, 10.7),
                (-2.3, 11.7),
                (-1.5, 12.9),
                (0, 13.4),
                (1.5, 12.9),
                (2.3, 11.7),
                (2.2, 10.7),
            )
        ],
        [0.3, 0.42, 0.62, 0.78, 0.62, 0.42, 0.3],
        bright,
        steps=90,
    )
    for v in horn.data.vertices:
        v.co.y *= 1.55
    tube(
        "neck", [(gx, -3.4, 15.5), (gx, -5.2, 15.35), (gx, -7.4, 15.15)], [0.8, 0.65, 0.65], bright
    )
    turn = (math.radians(96), 0, 0)
    lathe(
        "ferrule",
        [(0, 0), (1.3, 0, 0.1), (1.3, 1.1, 0.15), (0, 1.1)],
        bright,
        loc=(gx, -7.0, 15.2),
        rot=turn,
    )
    lathe(
        "grip",
        [
            (0, 0),
            (1.25, 0, 0.1),
            (1.3, 1.5, 0.8),
            (1.6, 5, 2),
            (1.75, 9.6, 1),
            (1.7, 10.4, 0.2),
            (0, 10.4),
        ],
        black,
        loc=(gx, -8.1, 15.1),
        rot=turn,
    )
    lathe(
        "cap",
        [(0, 0), (1.68, 0), (1.68, 0.5, 0.2), (1.35, 1.35, 0.6), (0, 1.6)],
        bright,
        loc=(gx, -8.1 - 10.4 * math.cos(math.radians(6)), 15.1 - 10.4 * math.sin(math.radians(6))),
        rot=turn,
    )


def hoop(a, b, bright):
    """One bent wire rail between two feet on the cup tray."""
    (x0, y0), (x1, y1) = a, b
    n = math.hypot(x1 - x0, y1 - y0)
    ux, uy = (x1 - x0) / n * 0.9, (y1 - y0) / n * 0.9
    z = TOP + 3.6
    pts = [
        (x0, y0, TOP - 0.2),
        (x0, y0, z - 1.2),
        (x0 + ux * 0.3, y0 + uy * 0.3, z - 0.3),
        (x0 + ux * 1.3, y0 + uy * 1.3, z),
    ]
    pts += [((x0 + x1) / 2, (y0 + y1) / 2, z)]
    pts += [
        (x1 - ux * 1.3, y1 - uy * 1.3, z),
        (x1 - ux * 0.3, y1 - uy * 0.3, z - 0.3),
        (x1, y1, z - 1.2),
        (x1, y1, TOP - 0.2),
    ]
    tube("rail", pts, [0.32] * len(pts), bright, seg=20, steps=120)


def name_plate(satin):
    """The maker's name, raised on the lower panel as on the real one."""
    c = bpy.data.curves.new("name", "FONT")
    c.body = "Conti"
    c.font = bpy.data.fonts.load("C:/Windows/Fonts/BRUSHSCI.TTF")
    c.size, c.extrude, c.bevel_depth, c.offset = 6.0, 0.12, 0.05, 0.05
    o = bpy.data.objects.new("name", c)
    bpy.context.collection.objects.link(o)
    o.location, o.rotation_euler = (MID - 26.5, LOWER - 0.12, -6.7), (math.radians(90), 0, 0)
    o.scale = (1.2, 1, 1)
    c.materials.append(satin)


def machine():
    satin, bright = steel(), chrome()
    black = grain(mat("black", "0b0b0c", 0.3), (3, 3, 3), 0.015, (0.24, 0.34), 0.004)
    shell = grain(mat("shell", "0d0e10", 0.42), (14, 14, 14), 0.12, (0.36, 0.5), 0.006)
    rubber = mat("dark", "0b0b0a", 0.7)
    back = 38.9
    for s in (-1, 1):
        x = MID + s * (35.2 - 2.4)
        box("cap", (4.8, back - FRONT + 0.6, 10.7), (x, (back + FRONT) / 2, 26.7), shell, 1.9, 10)
        box("cap", (4.8, back - LOWER + 0.6, 10.9), (x, (back + LOWER) / 2, -5.05), shell, 1.9, 10)
        # steel cheeks lean back from the grate to the head
        me = bpy.data.meshes.new("cheek")
        side = [(2.5, 21.6), (8.5, 0), (back - 2, 0), (back - 2, 21.6)]
        me.from_pydata(
            [(x + d, y, z) for d in (-0.6, 0.6) for y, z in side],
            [],
            [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)],
        )
        add("cheek", me, satin, smooth=False)
        for z in (5, 17):
            y = 8.5 - 6 * z / 21.6 + 1.8
            lathe(
                "screw",
                [(0, 0), (0.42, 0, 0.05), (0.36, 0.25, 0.1), (0, 0.32)],
                bright,
                loc=(x - s * 0.6, y, z),
                rot=(0, math.radians(-90 * s), 0),
            )
    wide = 60.9
    box("head", (wide, back - FRONT, 10.2), (MID, (back + FRONT) / 2, 26.7), satin, 0.7, 6)
    box("belly", (wide, 34, 0.8), (MID, 13, 21.4), rubber, 0.1)
    box("splash", (wide, 0.8, 23), (MID, 9.4, 10.6), satin, 0.1)
    box("base", (wide, back - LOWER - 3, 9.2), (MID, (back + LOWER) / 2 + 1, -5.7), black, 0.3)
    box("face", (wide, 2.2, 10.4), (MID, LOWER + 1.1, -5.0), satin, 0.7, 6)
    for k in range(27):
        y = LOWER + 2.9 + k * 0.72
        ends = [(MID - 30, y, -0.17), (MID, y, -0.17), (MID + 30, y, -0.17)]
        tube("rod", ends, [0.17] * 3, bright, seg=18, steps=2)
    for x in (-40, -27, -8, 11):
        box("bar", (0.4, 19.5, 0.3), (x, -0.1, -0.5), bright, 0.08)
    for gx in (0, LEFT):
        group(gx, bright, black, rubber)
        buttons(gx + 0.2, 27.3, black, bright)
    for x in (MID - 27, MID - 19.2, MID + 28):
        knob(x, 26.9, black, bright)
    for x in (MID + 17.8, MID + 24.6):
        gauge(x, -4.9, bright)
    screen = mat("screen", "05080d", 0.08, Coat_Weight=1.0)
    box("panel", (8.6, 0.5, 4.4), (MID + 3.5, LOWER - 0.05, -4.9), black, 0.3)
    box("screen", (6.6, 0.2, 2.6), (MID + 3.5, LOWER - 0.28, -4.9), screen, 0.05)
    name_plate(satin)
    for s, x in ((-1, MID - 29), (1, MID + 28.5)):
        path = [
            (x, -4.5, 22),
            (x, -4.5, 18.5),
            (x + s * 0.3, -6.5, 16.6),
            (x + s * 0.6, -9.2, 15.6),
            (x + s * 0.7, -10, 13.6),
            (x + s * 0.6, -9.6, 8),
            (x + s * 0.3, -8.8, 2.4),
        ]
        tube("wand", path, [0.42] * 7, bright, steps=120)
        tube("sleeve", path[3:6], [0.72, 0.74, 0.66], rubber, steps=40)
        lathe(
            "nut",
            [(0, 0), (1.0, 0, 0.1), (1.0, 1.4, 0.1), (0, 1.4)],
            bright,
            seg=6,
            loc=(x, -4.5, 20.2),
        )
        lathe(
            "tip",
            [(0, 0), (0.4, 0, 0.2), (0.6, 0.7, 0.2), (0.46, 1.7)],
            bright,
            loc=(x + s * 0.28, -8.7, 1.2),
        )
    x = MID - 19.2
    lathe(
        "water",
        [
            (0, 15.4),
            (0.75, 15.4, 0.1),
            (1.0, 16.6, 0.2),
            (0.95, 18.2, 0.2),
            (0.45, 18.9, 0.2),
            (0.45, 22),
        ],
        bright,
        loc=(x, -4.5, 0),
    )
    slot = mat("slot", "050505", 0.8)
    for row in range(3):
        for k in range(22):
            box("slot", (0.5, 10.5, 0.1), (MID - 25.2 + k * 2.4, 1 + row * 13, TOP - 0.09), slot, 0)
    for a, b in ((-28, -11), (-8.5, 8.5), (11, 28)):
        hoop((MID + a, FRONT + 2), (MID + b, FRONT + 2), bright)
        hoop((MID + a, back - 2), (MID + b, back - 2), bright)
    for s in (-1, 1):
        for a, b in ((0, 14), (17, 32)):
            hoop((MID + s * 31, a - 2), (MID + s * 31, b), bright)
        for y in (LOWER + 7.7, back - 6):
            at = (MID + s * 26.2, y, 0)
            lathe(
                "foot",
                [(0, -15.1), (2.1, -15.1), (2.2, -14.0, 0.2), (2.0, -13.6), (0, -13.6)],
                rubber,
                loc=at,
            )
            lathe("foot", [(0, -13.7), (1.9, -13.7, 0.1), (1.9, -10.2), (0, -10.2)], bright, loc=at)
