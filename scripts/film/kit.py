"""Shared parts for the espresso film. Units are centimetres.

Run through Blender, never plain python."""

import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
IMG = ROOT / "public/img"


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def srgb(h):
    c = [int(h[i : i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1,)


def mat(name, color="808080", rough=0.4, metal=0.0, **more):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = srgb(color)
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal
    for k, v in more.items():
        p.inputs[k.replace("_", " ")].default_value = v
    return m


def node(m, kind, **props):
    n = m.node_tree.nodes.new(kind)
    for k, v in props.items():
        setattr(n, k, v)
    return n


def link(m, a, b):
    m.node_tree.links.new(a, b)


def bsdf(m):
    return m.node_tree.nodes["Principled BSDF"]


def grain(m, scale, bump=0.05, rough=(0.2, 0.4), distance=0.02, coords="Object", detail=6):
    """Stretched noise into roughness and bump: brushed steel, glaze, wear."""
    tc, mp, nz = (
        node(m, "ShaderNodeTexCoord"),
        node(m, "ShaderNodeMapping"),
        node(m, "ShaderNodeTexNoise"),
    )
    mp.inputs["Scale"].default_value = scale
    nz.inputs["Scale"].default_value = 1
    nz.inputs["Detail"].default_value = detail
    link(m, tc.outputs[coords], mp.inputs[0])
    link(m, mp.outputs[0], nz.inputs["Vector"])
    r = node(m, "ShaderNodeMapRange")
    r.inputs["From Min"].default_value, r.inputs["From Max"].default_value = 0.3, 0.7
    r.inputs["To Min"].default_value, r.inputs["To Max"].default_value = rough
    link(m, nz.outputs[0], r.inputs["Value"])
    link(m, r.outputs[0], bsdf(m).inputs["Roughness"])
    b = node(m, "ShaderNodeBump")
    b.inputs["Strength"].default_value, b.inputs["Distance"].default_value = bump, distance
    link(m, nz.outputs[0], b.inputs["Height"])
    link(m, b.outputs[0], bsdf(m).inputs["Normal"])
    return m


def add(name, me, m=None, smooth=True, loc=(0, 0, 0)):
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    o.location = loc
    if m:
        me.materials.append(m)
    if smooth:
        me.shade_smooth()
    return o


def fillet(pts, n=6):
    """Rounds a profile: each point is (r, z) or (r, z, corner radius)."""
    out = []
    for i, p in enumerate(pts):
        a = Vector(p[:2])
        if len(p) < 3 or i in (0, len(pts) - 1):
            out.append(tuple(a))
            continue
        u, v = Vector(pts[i - 1][:2]) - a, Vector(pts[i + 1][:2]) - a
        d = min(p[2], u.length * 0.49, v.length * 0.49)
        s, e = a + u.normalized() * d, a + v.normalized() * d
        for k in range(n + 1):
            t = k / n
            out.append(tuple(s * (1 - t) ** 2 + a * 2 * t * (1 - t) + e * t * t))
    return out


def lathe(name, pts, m=None, seg=128, loc=(0, 0, 0), rot=(0, 0, 0), sharp=40):
    pts = fillet(pts)
    vs = [
        (r * math.cos(2 * math.pi * k / seg), r * math.sin(2 * math.pi * k / seg), z)
        for r, z in pts
        for k in range(seg)
    ]
    fs = [
        (i * seg + k, i * seg + (k + 1) % seg, (i + 1) * seg + (k + 1) % seg, (i + 1) * seg + k)
        for i in range(len(pts) - 1)
        for k in range(seg)
    ]
    me = bpy.data.meshes.new(name)
    me.from_pydata(vs, [], fs)
    me.validate()
    o = add(name, me, m, loc=loc)
    o.rotation_euler = rot
    w = o.modifiers.new("weld", "WELD")
    w.merge_threshold = 0.0005
    me.set_sharp_from_angle(angle=math.radians(sharp))
    return o


def box(name, size, loc, m=None, bevel=0.3, seg=5):
    x, y, z = (s / 2 for s in size)
    vs = [(a, b, c) for a in (-x, x) for b in (-y, y) for c in (-z, z)]
    me = bpy.data.meshes.new(name)
    me.from_pydata(
        vs, [], [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    )
    o = add(name, me, m, loc=loc)
    if bevel:
        b = o.modifiers.new("bevel", "BEVEL")
        b.width, b.segments = bevel, seg
        b.harden_normals = True
    return o


def tube(name, pts, radii, m=None, seg=32, steps=60, caps=True):
    """A swept tube through points (Catmull-Rom) with a radius at each one."""
    P = [Vector(p) for p in pts]
    P = [P[0] * 2 - P[1], *P, P[-1] * 2 - P[-2]]
    n = len(pts) - 1
    line, rad = [], []
    for k in range(steps + 1):
        t = min(k / steps * n, n - 1e-6)
        i, f = int(t), t - int(t)
        a, b, c, d = P[i : i + 4]
        line.append(
            0.5
            * (
                2 * b
                + (c - a) * f
                + (2 * a - 5 * b + 4 * c - d) * f * f
                + (3 * b - a - 3 * c + d) * f**3
            )
        )
        rad.append(radii[i] * (1 - f) + radii[i + 1] * f)
    vs, side = [], None
    for k, p in enumerate(line):
        t = (line[min(k + 1, steps)] - line[max(k - 1, 0)]).normalized()
        side = (side - t * side.dot(t)).normalized() if side else t.orthogonal().normalized()
        up = t.cross(side)
        vs += [
            p
            + (side * math.cos(2 * math.pi * j / seg) + up * math.sin(2 * math.pi * j / seg))
            * rad[k]
            for j in range(seg)
        ]
    fs = [
        (i * seg + j, i * seg + (j + 1) % seg, (i + 1) * seg + (j + 1) % seg, (i + 1) * seg + j)
        for i in range(steps)
        for j in range(seg)
    ]
    if caps:
        fs += [tuple(reversed(range(seg))), tuple(steps * seg + j for j in range(seg))]
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in vs], [], fs)
    return add(name, me, m)


def light(name, loc, target, size, power, color="ffffff", spread=180):
    d = bpy.data.lights.new(name, "AREA")
    d.shape, d.size, d.size_y = "RECTANGLE", *size
    d.energy, d.color, d.spread = power, srgb(color)[:3], math.radians(spread)
    o = bpy.data.objects.new(name, d)
    bpy.context.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return o


def room(picture, strength, turn=0.0):
    """The cafe's own room picture as surroundings, so metal and glass reflect that room."""
    w = bpy.data.worlds.new("room")
    bpy.context.scene.world = w
    w.use_nodes = True
    t = w.node_tree
    e = t.nodes.new("ShaderNodeTexEnvironment")
    e.image = bpy.data.images.load(str(IMG / picture))
    tc, mp = t.nodes.new("ShaderNodeTexCoord"), t.nodes.new("ShaderNodeMapping")
    mp.inputs["Rotation"].default_value = (0, 0, math.radians(turn))
    t.links.new(tc.outputs["Generated"], mp.inputs[0])
    t.links.new(mp.outputs[0], e.inputs[0])
    bg = t.nodes["Background"]
    t.links.new(e.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = strength


def camera(loc, target, lens=85, fstop=4.0, focus=None):
    c = bpy.data.cameras.new("cam")
    c.lens, c.clip_start, c.clip_end = lens, 0.5, 5000
    c.dof.use_dof = True
    c.dof.aperture_fstop = fstop
    c.dof.focus_distance = (Vector(focus or target) - Vector(loc)).length
    o = bpy.data.objects.new("cam", c)
    bpy.context.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = o
    return o


def prepare(size, spp=96, exposure=0.0, look="AgX - Medium High Contrast"):
    s = bpy.context.scene
    s.unit_settings.scale_length = 0.01
    s.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            for d in prefs.devices:
                d.use = d.type == kind
            if any(d.use for d in prefs.devices):
                break
        except TypeError:
            continue
    s.cycles.device = "GPU"
    s.render.use_persistent_data = True  # keep the unchanged room on the card between pictures
    s.cycles.samples, s.cycles.adaptive_threshold = spp, 0.015
    s.cycles.use_denoising, s.cycles.denoiser = True, "OPENIMAGEDENOISE"
    s.cycles.denoising_use_gpu = True
    s.cycles.max_bounces, s.cycles.transmission_bounces, s.cycles.transparent_max_bounces = (
        12,
        12,
        16,
    )
    s.cycles.sample_clamp_indirect = 6
    s.render.resolution_x, s.render.resolution_y = size
    s.view_settings.view_transform, s.view_settings.look, s.view_settings.exposure = (
        "AgX",
        look,
        exposure,
    )
    s.render.image_settings.file_format = "PNG"


def shoot(out):
    bpy.context.scene.render.filepath = str(out)
    bpy.ops.render.render(write_still=True)


def args():
    return sys.argv[sys.argv.index("--") + 1 :]
