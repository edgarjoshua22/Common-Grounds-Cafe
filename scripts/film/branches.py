"""The three concept branches as 1:100 models on one turning board. Turning it also turns the day:
afternoon in Maginhawa, night in BGC, sunrise in Tagaytay."""

import math
import random
from pathlib import Path

import bpy
from kit import add, bsdf, grain, lathe, light, link, mat, node, room, srgb, tube
from mathutils import Euler, Vector
from parts import timber

MODELS = Path("D:/DevCache/blender/assets/branches")
# Each with how far its middle is in front of its own origin.
NAMES = {"maginhawa": 1.0, "bgc": 0.0, "tagaytay": 3.4}
TOWERS = ((-7.6, 5, 3.6, 9.5), (-3.2, 6.2, 3.4, 7.4), (2.4, 6.2, 4, 12), (7.4, 5, 3.4, 8.6))


def leaves():
    m = mat("leaves", "4f6b35", 0.55, Transmission_Weight=0.0, Subsurface_Weight=0.2)
    info, ramp = node(m, "ShaderNodeObjectInfo"), node(m, "ShaderNodeValToRGB")
    geo = node(m, "ShaderNodeNewGeometry")
    e = ramp.color_ramp.elements
    e[0].color, e[1].color = srgb("3c5427"), srgb("8a9c4c")
    link(m, geo.outputs["Random Per Island"], ramp.inputs[0])
    link(m, ramp.outputs[0], bsdf(m).inputs["Base Color"])
    m.node_tree.nodes.remove(info)
    return m


def tree(h, leaf, bark, seed):
    """A trunk that forks, with a few thousand separate leaves round the ends of its branches."""
    rnd = random.Random(seed)  # noqa: S311 - places leaves, guards nothing
    root = bpy.data.objects.new("grown", None)
    bpy.context.collection.objects.link(root)
    fork = Vector((rnd.uniform(-0.1, 0.1) * h, rnd.uniform(-0.1, 0.1) * h, h * 0.42))
    r = h * 0.018
    mid = fork * 0.5 + Vector((rnd.uniform(-0.03, 0.03) * h, 0.02 * h, 0))
    trunk = [(0, 0, 0), tuple(mid), tuple(fork)]
    tube("trunk", trunk, [r * 1.5, r, r * 0.8], bark, 10, 12).parent = root
    ends = []
    for i in range(9):
        a = i * 2.4 + rnd.random()
        out = h * rnd.uniform(0.12, 0.3)
        end = (
            Vector((out * math.cos(a), out * math.sin(a), h * rnd.uniform(0.62, 0.95))) + fork * 0.3
        )
        half = fork.lerp(end, 0.5) + Vector((0, 0, 0.04 * h))
        branch = [tuple(fork), tuple(half), tuple(end)]
        tube("branch", branch, [r * 0.7, r * 0.4, r * 0.12], bark, 8, 10).parent = root
        ends += [end, half.lerp(end, 0.5)]
    vs, fs = [], []
    for _ in range(9000):
        c = rnd.choice(ends)
        at = c + Vector([rnd.gauss(0, 0.068 * h) for _ in range(3)])
        s = rnd.uniform(0.07, 0.13)
        turn = Euler([rnd.uniform(0, 6.3) for _ in range(3)]).to_matrix()
        b = len(vs)
        pts = ((-1, 0, 0), (0, -0.5, 0.12), (1, 0, 0), (0, 0.5, 0.12))
        vs += [at + turn @ Vector(p) * s for p in pts]
        fs.append((b, b + 1, b + 2, b + 3))
    me = bpy.data.meshes.new("leaves")
    me.from_pydata(vs, [], fs)
    add("leaves", me, leaf, smooth=False).parent = root
    return root


def figure():
    """One white scale figure, 1.7 m tall, standing at ease."""
    ball = bpy.data.metaballs.new("figure")
    ball.resolution = ball.render_resolution = 0.035
    limbs = [
        ((0, 0, 1.56), 0.15, None),
        ((0, 0, 1.36), 0.09, None),
        ((0, 0, 1.12), 0.24, (0.6, 0.35, 0.8)),
        ((0, 0, 0.88), 0.2, (0.6, 0.4, 0.5)),
    ]
    for s in (-1, 1):
        limbs += [
            ((s * 0.09, 0.02 * s, z), 0.12 - 0.02 * (z < 0.4), None)
            for z in (0.7, 0.55, 0.4, 0.25, 0.1)
        ]
        limbs += [
            ((s * (0.24 + 0.02 * k), -0.02 * k, 1.24 - 0.14 * k), 0.085, None) for k in range(5)
        ]
    for at, r, size in limbs:
        e = ball.elements.new()
        e.co, e.radius = at, r * 1.35
        if size:
            e.type = "ELLIPSOID"
            e.size_x, e.size_y, e.size_z = size
    o = bpy.data.objects.new("figure", ball)
    bpy.context.collection.objects.link(o)
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(o)
    me.materials.clear()
    me.materials.append(mat("card", "efece4", 0.7))
    me.shade_smooth()
    return me


def dress(m):
    """Real surfaces for the plain materials the buildings come with."""
    name = m.name.split(".")[0]
    p = bsdf(m)
    if name == "concrete":
        grain(m, (3, 3, 3), 0.25, (0.7, 0.95), 0.05)
    elif name == "glass":
        for k, v in {"Alpha": 0.22, "Roughness": 0.03, "Metallic": 0.0}.items():
            p.inputs[k].default_value = v
        p.inputs["Base Color"].default_value = srgb("a9c2bb")
    elif name == "water":
        p.inputs["Base Color"].default_value = srgb("3f6f78")
        grain(m, (1.4, 3.2, 1), 0.35, (0.03, 0.1), 0.06)
    elif name in ("lit", "warm"):
        p.inputs["Emission Color"].default_value = srgb("ffc27a")
    elif name == "pale":
        grain(m, (9, 9, 9), 0.05, (0.75, 0.95), 0.02)


def building(name, leaf, bark, body):
    old = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(MODELS / f"{name}.glb"))
    new = [o for o in bpy.data.objects if o not in old]
    root = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(root)
    bpy.context.view_layer.update()
    toys = [o for o in new if o.name.split(".")[0].split("_")[0] in ("tree", "person")]
    for i, o in enumerate(toys):
        at, tall = o.matrix_world.translation.copy(), o.get("h", 4)
        if o.name.startswith("tree"):
            grown = tree(tall * 1.12, leaf, bark, i + len(name))
        else:
            grown = add("person", body, smooth=False)
            grown.rotation_euler.z = 2.1 * i
        grown.location, grown.parent = at, root
    gone = {c for o in toys for c in (o, *o.children_recursive)}
    for o in new:
        if o not in gone and o.parent is None:
            o.parent = root
    for o in gone:
        bpy.data.objects.remove(o)
    return root


class Board:
    def __init__(self):
        self.turn = bpy.data.objects.new("turn", None)
        bpy.context.collection.objects.link(self.turn)
        rim = [
            (0, -1.4),
            (29.6, -1.4, 0.3),
            (30.2, -0.9, 0.4),
            (30.2, -0.4, 0.4),
            (29.6, 0, 0.3),
            (0, 0),
        ]
        lathe("board", rim, timber((3, 40), 0.8, 0.34), seg=240).parent = self.turn
        leaf, bark, body = leaves(), mat("bark", "5b4a3a", 0.9), figure()
        for i, (name, ahead) in enumerate(NAMES.items()):
            a = math.radians(-90 + 120 * i)
            o = building(name, leaf, bark, body)
            far = 17 - ahead
            o.location = (far * math.cos(a), far * math.sin(a), 0.5)
            o.rotation_euler.z = a + math.pi / 2
            o.parent = self.turn
        self.lamps = []
        for m in bpy.data.materials:
            if m.use_nodes and m.node_tree.nodes.get("Principled BSDF"):
                dress(m)
                if m.name.split(".")[0] in ("lit", "warm"):
                    self.lamps.append(bsdf(m).inputs["Emission Strength"])
        self.windows()
        room("room-tagaytay-1600.webp", 0.5, 60)
        self.air = bpy.context.scene.world.node_tree.nodes["Background"].inputs[1]
        up = (0, -10, 4)
        self.day = [
            [
                light("noon", (-80, -50, 75), up, (16, 16), 250000, "ffe2b4"),
                light("sky", (40, -60, 90), up, (90, 90), 90000, "e3ecf5"),
            ],
            [
                light("moon", (70, 40, 90), up, (40, 40), 60000, "7f9cff"),
                light("dusk", (-60, -90, 50), up, (80, 60), 14000, "5f78c8"),
                light("sign", (2, -34, 1.2), (1, -21, 5.4), (7, 0.6), 1500, "ffd3a0", 90),
            ],
            [
                light("dawn", (95, -45, 30), up, (14, 14), 260000, "ffb07a"),
                light("mist", (-60, -60, 80), up, (90, 90), 80000, "cfd3f2"),
            ],
        ]
        self.power = [[o.data.energy for o in lamps] for lamps in self.day]

    def windows(self):
        """Lit rooms in the towers behind BGC."""
        glow, dark = mat("window-lit", "ffd9a0", 0.4), mat("window", "39424a", 0.12)
        bsdf(glow).inputs["Emission Color"].default_value = srgb("ffcf8f")
        self.rooms = bsdf(glow).inputs["Emission Strength"]
        root = bpy.data.objects["bgc"]
        for m, lit in ((glow, True), (dark, False)):
            vs, fs = [], []
            state = random.Random(9)  # noqa: S311 - same rooms in both passes
            for x, y, w, h in TOWERS:
                n = round(w / 0.42)
                for row in range(int((h - 1.1) / 0.85)):
                    for k in range(n):
                        for side in range(4):
                            if (state.random() < 0.36) != lit:
                                continue
                            z, u = 1.38 + row * 0.85, (k + 0.5) / n * w - w / 2
                            b = len(vs)
                            for du, dz in ((-0.14, 0), (0.14, 0), (0.14, 0.5), (-0.14, 0.5)):
                                s = 1 if side % 2 else -1
                                if side > 1:
                                    across = (u + du) * 2.6 / w
                                    vs.append((x + s * (w / 2 + 0.012), y + across, z + dz))
                                else:
                                    vs.append((x + u + du, y + s * 1.412, z + dz))
                            fs.append((b, b + 1, b + 2, b + 3))
            me = bpy.data.meshes.new("windows")
            me.from_pydata(vs, [], fs)
            add("windows", me, m, smooth=False).parent = root

    def frame(self, k, n):
        self.turn.rotation_euler.z = -2 * math.pi * k / n
        at = 3 * k / n
        share = []
        for i in range(3):
            off = abs((at - i + 1.5) % 3 - 1.5)
            share.append(max(0, 1 - off) ** 2 * (3 - 2 * max(0, 1 - off)))
        for lamps, power, w in zip(self.day, self.power, share, strict=True):
            for o, p in zip(lamps, power, strict=True):
                o.data.energy = p * w
        self.air.default_value = 0.5 - 0.42 * share[1]
        for lamp in self.lamps:
            lamp.default_value = 1.2 + 4.2 * share[1] + 0.8 * share[2]
        self.rooms.default_value = 0.15 + 2.2 * share[1]
