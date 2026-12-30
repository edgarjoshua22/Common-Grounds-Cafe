"""The cafe's things: machine, cup, coffee. Sizes measured from the cafe's own clips."""

import math
from functools import cache
from itertools import pairwise
from pathlib import Path

import bpy
import numpy as np
from kit import add, bsdf, fillet, grain, lathe, link, mat, node, srgb, tube
from mathutils import Vector, noise

WOOD = Path("D:/DevCache/blender/assets/oak_veneer_01")  # from fetch.mjs


def steel(name="steel", scale=(0.4, 40, 40), rough=(0.2, 0.34), bump=0.06):
    return grain(mat(name, "c9cac6", 0.25, 1.0, Anisotropic=0.5), scale, bump, rough, 0.004)


@cache
def chrome():
    return grain(mat("chrome", "d9dad8", 0.06, 1.0), (1.2, 1.2, 1.2), 0.02, (0.04, 0.12), 0.004)


@cache
def ceramic():
    return grain(
        mat(
            "ceramic", "e9e8e1", 0.12, Coat_Weight=0.6, Coat_Roughness=0.04, Subsurface_Weight=0.06
        ),
        (0.7, 0.7, 0.7),
        0.03,
        (0.1, 0.2),
        0.02,
        detail=3,
    )


@cache
def marker(word, colour="1f5a34"):
    """Hand lettering from the cafe's cups, printed under the glaze."""
    m = mat(f"ink-{word}", colour, 0.3)
    i = node(m, "ShaderNodeTexImage")
    i.image, i.extension = bpy.data.images.load(str(Path(__file__).parent / f"{word}.png")), "CLIP"
    link(m, i.outputs["Alpha"], bsdf(m).inputs["Alpha"])
    return m


def label(word, at, width, height, z, facing, m, seg=48):
    """A patch that follows a round wall. at(z) is the wall's radius at that height."""
    vs, uv, fs = [], [], []
    middle = at(z)
    for r in range(41):
        h = z - height / 2 + height * r / 40
        out = at(h) + 0.012
        for k in range(seg + 1):
            a = facing + (k / seg - 0.5) * width / middle
            vs.append((out * math.cos(a), out * math.sin(a), h))
            uv.append((k / seg, r / 40))
    w = seg + 1
    fs = [
        (r * w + k, r * w + k + 1, (r + 1) * w + k + 1, (r + 1) * w + k)
        for r in range(40)
        for k in range(seg)
    ]
    me = bpy.data.meshes.new(word)
    me.from_pydata(vs, [], fs)
    layer = me.uv_layers.new()
    for loop in me.loops:
        layer.data[loop.index].uv = uv[loop.vertex_index]
    return add(word, me, m)


CUP = [
    (0, 0.45),
    (2.3, 0.45, 0.2),
    (2.45, 0.0, 0.15),
    (2.95, 0.0, 0.2),
    (3.05, 0.5, 0.3),
    (4.1, 2.2, 1.2),
    (4.55, 4.2, 1.5),
    (4.72, 6.3),
    (4.66, 6.42, 0.05),
    (4.5, 6.42, 0.05),
    (4.42, 6.25, 0.1),
    (4.25, 4.2, 1.5),
    (3.75, 2.3, 1.2),
    (2.4, 0.95, 0.8),
    (0, 0.85),
]


def wall(profile, z, inside=False, floor=0.0):
    """Radius of a lathed wall at a height."""
    pts = fillet(profile)
    top = max(range(len(pts)), key=lambda i: pts[i][1])
    side = sorted((h, r) for r, h in (pts[top + 1 :] if inside else pts[:top]) if r > floor)
    for (h0, r0), (h1, r1) in pairwise(side):
        if h0 <= z <= h1 and h1 > h0:
            return r0 + (r1 - r0) * (z - h0) / (h1 - h0)
    return min(side, key=lambda p: abs(p[0] - z))[1]


def cup_wall(z, inside=False):
    return wall(CUP, z, inside, 2.4)


def cup(loc=(0, 0, 0), handle=0.611, facing=-0.838):
    root = bpy.data.objects.new("cup", None)
    bpy.context.collection.objects.link(root)
    c = ceramic()
    parts = [lathe("cup", CUP, c, seg=192)]
    d = Vector((math.cos(handle), math.sin(handle), 0))

    def at(r, z):
        return tuple(d * r + Vector((0, 0, z)))

    parts.append(
        tube(
            "ear",
            [at(4.45, 5.2), at(5.6, 5.45), at(6.9, 4.9), at(7.0, 3.7), at(5.9, 2.6), at(4.1, 2.35)],
            [0.42, 0.36, 0.36, 0.36, 0.38, 0.5],
            c,
            steps=90,
        )
    )
    ink = "1f5a34"
    parts.append(label("ink-common", cup_wall, 4.3, 1.1, 4.75, facing, marker("ink-common", ink)))
    parts.append(label("ink-grounds", cup_wall, 4.3, 0.98, 3.6, facing, marker("ink-grounds", ink)))
    for p in parts:
        p.parent = root
    root.location = loc
    return root


def crema(z, hits=(), name="crema", rings=90, seg=220):
    """Fresh crema: hazel foam, darker flecks, small bubbles at the wall, a dimple where
    each stream lands."""
    R = cup_wall(z, True) + 0.02
    vs, fs = [(0, 0, z)], []
    for i in range(1, rings + 1):
        r = R * i / rings
        for k in range(seg):
            a = 2 * math.pi * k / seg
            x, y = r * math.cos(a), r * math.sin(a)
            h = 0.09 * max(0, (r - R + 0.35) / 0.35) ** 2 + 0.012 * noise.noise(
                (x * 1.5, y * 1.5, 0)
            )
            for hx, hy in hits:
                q = math.hypot(x - hx, y - hy)
                h += -0.16 * math.exp(-((q / 0.2) ** 2)) + 0.05 * math.exp(
                    -(((q - 0.42) / 0.16) ** 2)
                )
            vs.append((x, y, z + h))
    fs = [(0, 1 + k, 1 + (k + 1) % seg) for k in range(seg)]
    fs += [
        (
            1 + (i - 1) * seg + k,
            1 + i * seg + k,
            1 + i * seg + (k + 1) % seg,
            1 + (i - 1) * seg + (k + 1) % seg,
        )
        for i in range(1, rings)
        for k in range(seg)
    ]
    me = bpy.data.meshes.new(name)
    me.from_pydata(vs, [], fs)
    m = mat(
        name,
        "8a4a1c",
        0.22,
        Subsurface_Weight=0.35,
        Subsurface_Radius=(0.3, 0.12, 0.04),
        Coat_Weight=0.35,
        Coat_Roughness=0.12,
    )
    tc, warp, n1, ramp = (
        node(m, "ShaderNodeTexCoord"),
        node(m, "ShaderNodeTexNoise"),
        node(m, "ShaderNodeTexNoise"),
        node(m, "ShaderNodeValToRGB"),
    )
    warp.inputs["Scale"].default_value = 0.5
    (
        n1.inputs["Scale"].default_value,
        n1.inputs["Detail"].default_value,
        n1.inputs["Distortion"].default_value,
    ) = 1.1, 9, 1.6
    link(m, tc.outputs["Object"], warp.inputs["Vector"])
    link(m, tc.outputs["Object"], n1.inputs["Vector"])
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = 0.32, srgb("55280f")
    e[1].position, e[1].color = 0.72, srgb("b26c2e")
    mid = e.new(0.5)
    mid.color = srgb("8f4d1c")
    link(m, n1.outputs[0], ramp.inputs[0])
    link(m, ramp.outputs[0], bsdf(m).inputs["Base Color"])
    v, b = node(m, "ShaderNodeTexVoronoi"), node(m, "ShaderNodeBump")
    v.inputs["Scale"].default_value = 14
    b.inputs["Strength"].default_value, b.inputs["Distance"].default_value = 0.25, 0.02
    link(m, tc.outputs["Object"], v.inputs["Vector"])
    link(m, v.outputs["Distance"], b.inputs["Height"])
    link(m, b.outputs[0], bsdf(m).inputs["Normal"])
    return add(name, me, m)


def espresso():
    m = mat(
        "espresso",
        "6b2f0c",
        0.08,
        Transmission_Weight=0.25,
        IOR=1.35,
        Subsurface_Weight=0.4,
        Subsurface_Radius=(0.5, 0.18, 0.05),
        Coat_Weight=0.5,
        Coat_Roughness=0.03,
    )
    tc, mp, n, r = (
        node(m, "ShaderNodeTexCoord"),
        node(m, "ShaderNodeMapping"),
        node(m, "ShaderNodeTexNoise"),
        node(m, "ShaderNodeValToRGB"),
    )
    mp.inputs["Scale"].default_value = (9, 9, 0.5)
    link(m, tc.outputs["Object"], mp.inputs[0])
    link(m, mp.outputs[0], n.inputs["Vector"])
    r.color_ramp.elements[0].position, r.color_ramp.elements[0].color = 0.38, srgb("5a240a")
    r.color_ramp.elements[1].position, r.color_ramp.elements[1].color = 0.62, srgb("c98440")
    link(m, n.outputs[0], r.inputs[0])
    link(m, r.outputs[0], bsdf(m).inputs["Base Color"])
    return m


def stream(top, bottom, m, r=(0.2, 0.1), seed=0.0, name="stream"):
    """Falls under gravity, so it thins as it speeds up (r ~ v^-1/2), with a slow sway."""
    top, bottom = Vector(top), Vector(bottom)
    pts, rad = [], []
    for k in range(25):
        t = k / 24
        p = top.lerp(bottom, t)
        p.x = top.x + (bottom.x - top.x) * t**0.6
        p.x += 0.05 * t * noise.noise((seed, t * 3, 0))
        p.y += 0.05 * t * noise.noise((seed + 9, t * 3, 0))
        pts.append(p)
        rad.append(
            (r[1] + (r[0] - r[1]) / (1 + 9 * t) ** 0.8) * (1 + 0.06 * noise.noise((seed, t * 9, 4)))
        )
    return tube(name, pts, rad, m, seg=24, steps=160)


def timber(at=(0, 0), saturation=0.62, value=0.62):
    """Oak like the cafe's own table: a scanned tile, 183 cm wide, with its grain along x.

    `at` slides it, in cm."""
    m = mat("oak", "8d7a68", 0.4, Coat_Weight=0.15, Coat_Roughness=0.25)
    tc, mp = node(m, "ShaderNodeTexCoord"), node(m, "ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1 / 183,) * 3
    mp.inputs["Rotation"].default_value = (0, 0, math.radians(90))
    mp.inputs["Location"].default_value = (at[0] / 183, at[1] / 183, 0)
    link(m, tc.outputs["Object"], mp.inputs[0])

    def scan(name, data=True):
        t = node(m, "ShaderNodeTexImage", projection="BOX", projection_blend=0.1)
        t.image = bpy.data.images.load(str(WOOD / f"{name}.jpg"), check_existing=True)
        if data:
            t.image.colorspace_settings.name = "Non-Color"
        link(m, mp.outputs[0], t.inputs[0])
        return t

    hsv, nm = node(m, "ShaderNodeHueSaturation"), node(m, "ShaderNodeNormalMap")
    hsv.inputs["Saturation"].default_value, hsv.inputs["Value"].default_value = saturation, value
    nm.inputs["Strength"].default_value = 0.5
    link(m, scan("Diffuse-8k", False).outputs[0], hsv.inputs["Color"])
    link(m, hsv.outputs[0], bsdf(m).inputs["Base Color"])
    link(m, scan("Rough-2k").outputs[0], bsdf(m).inputs["Roughness"])
    link(m, scan("nor_gl-4k").outputs[0], nm.inputs["Color"])
    link(m, nm.outputs[0], bsdf(m).inputs["Normal"])
    return m


def concrete():
    m = grain(
        mat("concrete", "8f8f89", 0.6), (0.12, 0.12, 0.12), 0.25, (0.38, 0.62), 0.15, detail=12
    )
    tc, n, r = (
        node(m, "ShaderNodeTexCoord"),
        node(m, "ShaderNodeTexNoise"),
        node(m, "ShaderNodeValToRGB"),
    )
    n.inputs["Scale"].default_value, n.inputs["Detail"].default_value = 0.05, 12
    r.color_ramp.elements[0].position, r.color_ramp.elements[0].color = 0.35, srgb("6e6e69")
    r.color_ramp.elements[1].position, r.color_ramp.elements[1].color = 0.68, srgb("a5a59e")
    link(m, tc.outputs["Object"], n.inputs["Vector"])
    link(m, n.outputs[0], r.inputs[0])
    link(m, r.outputs[0], bsdf(m).inputs["Base Color"])
    return m


def backdrop(picture, loc, width, turn=0.0, glow=1.0, soft=0.004):
    """The room picture, far behind and out of focus."""
    from kit import IMG

    img = bpy.data.images.load(str(IMG / picture))
    w, tall = img.size
    px = np.empty(w * tall * 4, np.float32)
    img.pixels.foreach_get(px)
    fy, fx = np.meshgrid(np.fft.fftfreq(tall), np.fft.rfftfreq(w), indexing="ij")
    keep = np.exp(-2 * (math.pi * soft * w) ** 2 * (fx**2 + fy**2))
    px = np.dstack(
        [
            np.fft.irfft2(np.fft.rfft2(c) * keep, (tall, w))
            for c in np.moveaxis(px.reshape(tall, w, 4), 2, 0)
        ]
    )
    img.pixels.foreach_set(px.astype(np.float32).ravel())
    h = width * tall / w
    me = bpy.data.meshes.new("view")
    me.from_pydata(
        [
            (-width / 2, 0, -h / 2),
            (width / 2, 0, -h / 2),
            (width / 2, 0, h / 2),
            (-width / 2, 0, h / 2),
        ],
        [],
        [(0, 1, 2, 3)],
    )
    uv = me.uv_layers.new()
    for corner, c in zip(uv.data, ((0, 0), (1, 0), (1, 1), (0, 1)), strict=True):
        corner.uv = c
    m = bpy.data.materials.new("view")
    m.use_nodes = True
    t, e = node(m, "ShaderNodeTexImage"), node(m, "ShaderNodeEmission")
    t.image = img
    e.inputs[1].default_value = glow
    link(m, t.outputs[0], e.inputs[0])
    link(m, e.outputs[0], m.node_tree.nodes["Material Output"].inputs[0])
    o = add("view", me, m, smooth=False, loc=loc)
    o.rotation_euler = (0, 0, math.radians(turn))
    return o
