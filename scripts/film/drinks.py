"""Latte art and iced drinks."""

import math
import random

import bpy
import numpy as np
from kit import add, bsdf, grain, lathe, link, mat, node, srgb, tube
from parts import cup_wall, label, marker, wall
from tulip import blur, tulip

COFFEE = ("6b4222", "a3713f", "d9a668", "fbf2e0")
GREEN = ("4c5f2b", "6d8240", "a9b57c", "f4f0dd")
BLACK = ("1c0a04", "3a190a", "6e3a17", "a5662c")


def art_surface(z, art=None, tones=COFFEE, drizzle=None, **k):
    """tones: the drink from dark to light, milk just mixed in, milk. drizzle: where caramel is."""
    art = tulip(**k) if art is None else art
    n = art.shape[0]
    rng = np.random.default_rng(4)
    # Foam edges bleed a little into the crema; the wide blur is the milk just under the surface.
    milk = 0.86 * blur(art, n / 700) + 0.14 * blur(art, n / 110)
    f = sum(blur(rng.normal(0, 1, art.shape), n / w) * n / w for w in (30, 90, 260))
    f = np.clip(0.5 + 0.2 * f + rng.normal(0, 0.02, art.shape), 0, 1)[..., None]

    def lin(h):
        return np.array(srgb(h)[:3])

    brown = lin(tones[0]) * (1 - f) + lin(tones[1]) * f
    # tiny bubbles gather in the crema and round the wall
    X, Y = np.meshgrid(np.linspace(-1.02, 1.02, n), np.linspace(-1.02, 1.02, n))
    dots = np.zeros_like(milk)
    for _ in range(1100):
        edge = rng.random() < 0.6
        q, t, s = (
            (1 - abs(rng.normal(0, 0.035)) if edge else rng.random() ** 0.5),
            rng.uniform(0, 6.28),
            rng.uniform(0.004, 0.011),
        )
        i, j, k = (
            int((c + 1.02) / 2.04 * (n - 1))
            for c in (q * math.sin(t), q * math.cos(t), s * 2 - 1.02)
        )
        a, b = slice(max(0, i - k), i + k + 1), slice(max(0, j - k), j + k + 1)
        d = np.hypot(X[a, b] - q * math.cos(t), Y[a, b] - q * math.sin(t)) / s
        dots[a, b] = np.maximum(dots[a, b], np.clip(1.4 - np.abs(d - 0.75) * 4, 0, 1))
    brown = brown * (1 + 0.55 * (dots * (1 - milk))[..., None])
    # Thin milk over crema goes through caramel before it is white.
    m = milk[..., None]
    white = lin(tones[3]) * (1 - 0.1 * f)
    rgb = brown * (1 - m) + (lin(tones[2]) * (1 - m) + white * m) * m
    if drizzle is not None:
        thick = np.clip(blur(drizzle, n / 500), 0, 1)[..., None]
        rgb = rgb * (1 - thick) + lin("8a4306") * thick
    img = bpy.data.images.new("art", n, n, float_buffer=True)
    img.colorspace_settings.name = "Linear Rec.709"
    img.pixels.foreach_set(np.dstack([rgb, np.ones((n, n))]).astype(np.float32).ravel())
    R, rings, seg = cup_wall(z, True) + 0.02, 40, 200
    vs, uv = [(0, 0, z)], [(0.5, 0.5)]
    for i in range(1, rings + 1):
        r = R * i / rings
        for j in range(seg):
            a = 2 * math.pi * j / seg
            vs.append(
                (r * math.cos(a), r * math.sin(a), z + 0.1 * max(0, (r - R + 0.35) / 0.35) ** 2)
            )
            uv.append((0.5 + math.cos(a) * i / rings / 2.04, 0.5 + math.sin(a) * i / rings / 2.04))
    fs = [(0, 1 + j, 1 + (j + 1) % seg) for j in range(seg)]
    fs += [
        (
            1 + (i - 1) * seg + j,
            1 + i * seg + j,
            1 + i * seg + (j + 1) % seg,
            1 + (i - 1) * seg + (j + 1) % seg,
        )
        for i in range(1, rings)
        for j in range(seg)
    ]
    me = bpy.data.meshes.new("art")
    me.from_pydata(vs, [], fs)
    layer = me.uv_layers.new()
    for loop in me.loops:
        layer.data[loop.index].uv = uv[loop.vertex_index]
    m = mat(
        "art",
        rough=0.16,
        Subsurface_Weight=0.35,
        Subsurface_Radius=(0.2, 0.1, 0.05),
        Coat_Weight=0.4,
        Coat_Roughness=0.1,
    )
    t, b, nz, tc = (
        node(m, "ShaderNodeTexImage"),
        node(m, "ShaderNodeBump"),
        node(m, "ShaderNodeTexNoise"),
        node(m, "ShaderNodeTexCoord"),
    )
    t.image, t.interpolation = img, "Cubic"
    link(m, t.outputs[0], bsdf(m).inputs["Base Color"])
    nz.inputs["Scale"].default_value = 30
    b.inputs["Strength"].default_value, b.inputs["Distance"].default_value = 0.12, 0.01
    link(m, tc.outputs["Object"], nz.inputs["Vector"])
    link(m, nz.outputs[0], b.inputs["Height"])
    link(m, b.outputs[0], bsdf(m).inputs["Normal"])
    return add("art", me, m)


JUG = [
    (0, 0),
    (3.9, 0, 0.5),
    (4.2, 1.2, 0.6),
    (4.15, 4.5, 2),
    (3.3, 8.2, 1.5),
    (3.35, 10.2),
    (3.27, 10.25, 0.03),
    (3.2, 10.2),
    (3.15, 8.2, 1.5),
    (4.0, 4.5, 2),
    (4.0, 1, 0.5),
    (0, 0.6),
]


def pitcher(loc=(0, 0, 0), turn=0.0, tilt=0.0):
    st = grain(mat("jug", "c9cac6", 0.2, 1.0), (0.05, 0.05, 14), 0.03, (0.14, 0.24), 0.003)
    o = lathe(
        "jug",
        JUG,
        st,
        seg=192,
    )
    for v in o.data.vertices:  # draw the lip out into a spout
        a = math.atan2(v.co.y, v.co.x)
        k = max(0, min(1, (v.co.z - 6.4) / 3.8)) ** 1.7
        g = math.exp(-((a / 0.34) ** 2)) * k
        v.co.x += 1.5 * g
        v.co.z += 0.55 * g
    h = tube(
        "ear",
        [
            (-3.2, 0, 9.4),
            (-4.6, 0, 9.7),
            (-6.0, 0, 8.6),
            (-6.2, 0, 5.8),
            (-5.4, 0, 3.2),
            (-4.1, 0, 2.2),
        ],
        [0.34, 0.32, 0.32, 0.32, 0.32, 0.36],
        st,
        steps=80,
    )
    h.parent = o
    o.location, o.rotation_euler = loc, (0, tilt, turn)
    return o


TUB = [
    (0, 0.35),
    (2.75, 0.35, 0.2),
    (2.9, 0, 0.1),
    (3.2, 0, 0.15),
    (3.32, 0.4, 0.15),
    (3.42, 1.3, 0.1),
    (3.55, 1.45, 0.1),
    (4.42, 9.6),
    (4.5, 9.75, 0.1),
    (4.62, 11.3),
    (4.98, 11.35, 0.08),
    (4.98, 11.55, 0.08),
    (4.56, 11.5, 0.05),
    (4.44, 9.8, 0.1),
    (4.36, 9.6),
    (3.49, 1.5, 0.1),
    (3.36, 1.3, 0.1),
    (3.2, 0.5, 0.2),
    (0, 0.42),
]
DRINKS = {  # height share: colour, from the bottom up
    "common latte": [
        (0, "f3e9d6"),
        (0.36, "efe0c6"),
        (0.47, "d9ad80"),
        (0.58, "b27443"),
        (0.8, "8a4a22"),
        (1, "5e2a10"),
    ],
    "orange espresso": [
        (0, "f7a11c"),
        (0.42, "f2920f"),
        (0.62, "e07a10"),
        (0.74, "a34a0c"),
        (0.86, "5a220a"),
        (1, "3a1507"),
    ],
    "matcha": [(0, "f0ead6"), (0.3, "e9e6c6"), (0.45, "c3cb96"), (0.6, "8f9f58"), (1, "68793a")],
    "americano": [(0, "4a1e0a"), (0.5, "38150a"), (0.86, "2a0f05"), (1, "4a230f")],
    "spanish latte": [
        (0, "fbf3e2"),
        (0.3, "f3e4c8"),
        (0.5, "e2bd92"),
        (0.72, "bd8553"),
        (1, "8a4f28"),
    ],
    "caramel macchiato": [
        (0, "b06a1c"),
        (0.09, "cf9548"),
        (0.18, "f1e3cc"),
        (0.5, "efdcbc"),
        (0.62, "b9773f"),
        (0.76, "6e3513"),
        (1, "4a200c"),
    ],
    "ichigo latte": [
        (0, "b3142a"),
        (0.2, "cf2c45"),
        (0.33, "ea8b9a"),
        (0.46, "f8e4e0"),
        (1, "fbf4ee"),
    ],
}


def iced(kind, loc=(0, 0, 0), facing=-math.pi / 2, seed=1, full=9.5):
    rnd = random.Random(seed)  # noqa: S311 - places ice, guards nothing
    root = bpy.data.objects.new(kind, None)
    bpy.context.collection.objects.link(root)
    pet = mat("pet", "ffffff", 0.03, Transmission_Weight=1.0, IOR=1.46)

    def inner(z):
        return wall(TUB, z, True, 2.5)

    parts = [lathe("tub", TUB, pet, seg=160)]
    # the drink itself, just touching the wall so no false air gap shows
    prof = (
        [(0, 0.44)]
        + [
            (inner(0.6 + (full - 0.6) * k / 60) + 0.012, 0.6 + (full - 0.6) * k / 60)
            for k in range(61)
        ]
        + [(inner(full) - 0.12, full - 0.07), (0, full - 0.08)]
    )
    m = mat(
        kind,
        rough=0.18,
        Subsurface_Weight=0.6,
        Subsurface_Radius=(0.8, 0.45, 0.2),
        Subsurface_Scale=0.6,
        IOR=1.34,
    )
    tc, sep, n, add1, r = (
        node(m, "ShaderNodeTexCoord"),
        node(m, "ShaderNodeSeparateXYZ"),
        node(m, "ShaderNodeTexNoise"),
        node(m, "ShaderNodeMath", operation="MULTIPLY_ADD"),
        node(m, "ShaderNodeValToRGB"),
    )
    scale, mp = node(m, "ShaderNodeMath", operation="DIVIDE"), node(m, "ShaderNodeMapping")
    scale.inputs[1].default_value = full
    mp.inputs["Scale"].default_value = (0.3, 0.3, 0.16)
    mp.inputs["Location"].default_value = (seed * 3.1, 0, 0)
    (
        n.inputs["Scale"].default_value,
        n.inputs["Detail"].default_value,
        n.inputs["Distortion"].default_value,
    ) = 1.5, 7, 2.2
    link(m, tc.outputs["Object"], sep.inputs[0])
    link(m, sep.outputs[2], scale.inputs[0])
    link(m, tc.outputs["Object"], mp.inputs[0])
    link(m, mp.outputs[0], n.inputs["Vector"])
    add1.inputs[1].default_value = 0.42
    off = node(m, "ShaderNodeMath", operation="SUBTRACT")
    off.inputs[1].default_value = 0.5
    link(m, n.outputs[0], off.inputs[0])
    link(m, off.outputs[0], add1.inputs[0])
    link(m, scale.outputs[0], add1.inputs[2])
    e = r.color_ramp.elements
    stops = DRINKS[kind]
    e[0].position, e[0].color = stops[0][0], srgb(stops[0][1])
    e[1].position, e[1].color = stops[-1][0], srgb(stops[-1][1])
    for p, c in stops[1:-1]:
        e.new(p).color = srgb(c)
    link(m, add1.outputs[0], r.inputs[0])
    link(m, r.outputs[0], bsdf(m).inputs["Base Color"])
    parts.append(lathe("drink", prof, m, seg=160))
    ice = mat("ice", "f4f8fa", 0.05, Transmission_Weight=1.0, IOR=1.31)
    tci, nzi, bi = (
        node(ice, "ShaderNodeTexCoord"),
        node(ice, "ShaderNodeTexNoise"),
        node(ice, "ShaderNodeBump"),
    )
    nzi.inputs["Scale"].default_value = 1.1
    bi.inputs["Strength"].default_value, bi.inputs["Distance"].default_value = 0.5, 0.12
    link(ice, tci.outputs["Object"], nzi.inputs["Vector"])
    link(ice, nzi.outputs[0], bi.inputs["Height"])
    link(ice, bi.outputs[0], bsdf(ice).inputs["Normal"])
    from kit import box

    for i in range(7):
        a = i * 2.4 + seed
        q = 0.3 if i == 6 else rnd.uniform(1.9, 2.5)
        o = box(
            "ice",
            (rnd.uniform(1.8, 2.3), rnd.uniform(1.7, 2.2), rnd.uniform(1.6, 2.1)),
            (q * math.cos(a), q * math.sin(a), full + rnd.uniform(-0.45, 0.2)),
            ice,
            0.35,
            6,
        )
        o.rotation_euler = [rnd.uniform(-0.5, 0.5), rnd.uniform(-0.5, 0.5), rnd.uniform(0, 3)]
        parts.append(o)

    def outer(z):
        return wall(TUB, z, False, 2.5)

    for w, z, h in (("ink-common", 7.0, 1.5), ("ink-grounds", 5.6, 1.21)):
        parts.append(
            label(
                w,
                outer,
                5.2,
                h,
                z,
                facing,
                marker(w, "efe6d2" if kind == "americano" else "0d0d0d"),
            )
        )
    vs, fs = [], []  # condensation, thicker where the drink is coldest
    for _ in range(900):
        z, a, s = (
            rnd.uniform(1.7, 9.3),
            rnd.uniform(0, 2 * math.pi),
            rnd.choice((0.03, 0.04, 0.05, 0.07, 0.1)) * rnd.uniform(0.8, 1.2),
        )
        R, b = outer(z), len(vs)
        t = (-math.sin(a), math.cos(a))
        for rr, hh in ((1, 0), (0.85, 0.35), (0.5, 0.6), (0, 0.7)):
            for k in range(10):
                c = 2 * math.pi * k / 10
                p, q, d = s * rr * math.cos(c), s * rr * math.sin(c) * 1.15, R + s * hh - 0.004
                vs.append((d * math.cos(a) + t[0] * p, d * math.sin(a) + t[1] * p, z + q))
        fs += [
            (
                b + i * 10 + k,
                b + i * 10 + (k + 1) % 10,
                b + (i + 1) * 10 + (k + 1) % 10,
                b + (i + 1) * 10 + k,
            )
            for i in range(3)
            for k in range(10)
        ]
    me = bpy.data.meshes.new("dew")
    me.from_pydata(vs, [], fs)
    parts.append(add("dew", me, mat("dew", "ffffff", 0.02, Transmission_Weight=1.0, IOR=1.33)))
    for p in parts:
        p.parent = root
    root.location = loc
    return root
