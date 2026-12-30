"""The start of the story: one bean, ground into the handle, pressed flat. Then the cup, served."""

import math
from pathlib import Path

import bpy
import drinks
import machine
import numpy as np
import parts
from kit import add, bsdf, camera, grain, lathe, light, link, mat, node, room, srgb
from mathutils import Euler, Vector

TOP = 17.05  # the rim of the handle's basket
START = Vector((0, 0, 44))  # where the bean hangs
RNG = np.random.default_rng(11)


def smooth(a, b, t):
    t = min(1.0, max(0.0, (t - a) / (b - a)))
    return t * t * (3 - 2 * t)


def fit(cam):
    """The middle square of every picture shows the same, however wide or tall the picture is."""
    r = bpy.context.scene.render
    cam.data.sensor_fit = "HORIZONTAL"
    cam.data.sensor_width = 36 * max(1, r.resolution_x / r.resolution_y)


def bean_skin():
    m = grain(
        mat("bean", "2f1810", 0.5, Coat_Weight=0.12, Coat_Roughness=0.35),
        (6, 11, 11),
        0.9,
        (0.42, 0.68),
        0.05,
        detail=11,
    )
    # Pale silverskin stays in the fold.
    geo, ramp = node(m, "ShaderNodeVertexColor"), node(m, "ShaderNodeMixRGB")
    geo.layer_name = "fold"
    ramp.inputs[1].default_value, ramp.inputs[2].default_value = srgb("2c150c"), srgb("6e4526")
    link(m, geo.outputs[0], ramp.inputs[0])
    link(m, ramp.outputs[0], bsdf(m).inputs["Base Color"])
    return m


def bean():
    """A roasted bean about 1.1 cm long: round at the back, flat in front with a curved fold."""
    nu, nv = 260, 180
    vs, fold = [], []
    for i in range(nv + 1):
        b = math.pi * i / nv
        for j in range(nu):
            a = 2 * math.pi * j / nu
            x, y, z = -math.cos(b), math.sin(b) * math.cos(a), math.sin(b) * math.sin(a)
            # Uneven like a real one.
            r = 1 + 0.035 * math.sin(2.3 * x + 1.1) + 0.02 * math.sin(5 * y + 3 * x)
            r += 0.012 * math.sin(17 * x + 4 * math.sin(6 * y)) * math.cos(9 * y + 2 * z)
            px, py = 0.56 * x * r, 0.4 * y * r * (1 - 0.06 * x)
            up = max(0.0, z)
            pz = 0.33 * z if z < 0 else 0.15 * up**0.55
            line = 0.045 * math.sin(4.6 * x + 0.5)
            d = py - line
            deep = math.exp(-((d / 0.028) ** 2)) * smooth(0, 0.3, up)
            lip = math.exp(-((d / 0.11) ** 2)) * smooth(0, 0.4, up)
            pz -= 0.13 * deep + 0.05 * lip
            vs.append((px, py, pz * r))
            fold.append(min(1.0, deep * 1.1))
    fs = [
        (i * nu + j, i * nu + (j + 1) % nu, (i + 1) * nu + (j + 1) % nu, (i + 1) * nu + j)
        for i in range(nv)
        for j in range(nu)
    ]
    me = bpy.data.meshes.new("bean")
    me.from_pydata(vs, [], fs)
    layer = me.color_attributes.new("fold", "FLOAT_COLOR", "POINT")
    for k, c in enumerate(fold):
        layer.data[k].color = (c, c, c, 1)
    return add("bean", me, bean_skin())


def grit():
    m = mat("grounds", "2b160d", 0.75)
    n, r = node(m, "ShaderNodeObjectInfo"), node(m, "ShaderNodeValToRGB")
    g = node(m, "ShaderNodeNewGeometry")
    r.color_ramp.elements[0].color, r.color_ramp.elements[1].color = srgb("24120b"), srgb("5b3520")
    link(m, g.outputs["Random Per Island"], r.inputs[0])
    link(m, r.outputs[0], bsdf(m).inputs["Base Color"])
    m.node_tree.nodes.remove(n)
    return m


class Chips:
    """Many small broken pieces in one mesh."""

    def __init__(self, n, size, m):
        cube = np.array([(a, b, c) for a in (-1, 1) for b in (-1, 1) for c in (-1, 1)], float)
        turn = RNG.normal(size=(n, 3, 3))
        q, _ = np.linalg.qr(turn)
        s = size * RNG.lognormal(0, 0.45, (n, 1, 1))
        self.shape = ((cube + RNG.uniform(-0.55, 0.55, (n, 8, 3))) * s) @ q
        f = np.array(
            [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
        )
        me = bpy.data.meshes.new("chips")
        me.from_pydata(
            self.shape.reshape(-1, 3), [], (f + 8 * np.arange(n)[:, None, None]).reshape(-1, 4)
        )
        self.o = add("chips", me, m, smooth=False)

    def put(self, at, share=None):
        s = self.shape if share is None else self.shape * share[:, None, None]
        self.o.data.vertices.foreach_set("co", (at[:, None] + s).astype(np.float32).ravel())
        self.o.data.update()


class Grind:
    """t from 0 to 1: the bean breaks, the grounds fall and fill the basket, the tamper presses."""

    LONG = 72

    def __init__(self):
        bright = parts.chrome()
        black = grain(mat("black", "0b0b0c", 0.3), (3, 3, 3), 0.015, (0.24, 0.34), 0.004)
        machine.handle(0, bright, black, full=False)
        steel = parts.steel("basket", (0.5, 0.5, 6), (0.16, 0.26), 0.01)
        lathe(
            "basket",
            [
                (3.75, TOP + 0.03),
                (3.45, TOP + 0.05, 0.1),
                (3.1, TOP - 0.15, 0.1),
                (3.0, TOP - 2.5),
                (0, TOP - 2.5),
            ],
            steel,
            seg=200,
        )
        for s in (-1, 1):
            lathe("weld", [(0, 0), (0.1, 0)], bright, loc=(s, 0, TOP - 9))
        self.bean = bean()
        self.bean.location = START
        m = grit()
        n = 1500
        p = RNG.normal(size=(n, 3))
        p /= np.linalg.norm(p, axis=1)[:, None]
        self.inside = p * RNG.uniform(0, 1, (n, 1)) ** (1 / 3) * (0.5, 0.35, 0.22) - (0, 0, 0.08)
        self.away = p * RNG.uniform(0.3, 1, (n, 1)) + RNG.normal(0, 0.25, (n, 3))
        self.broken = Chips(n, 0.022, m)
        self.n = 9000
        self.falling = Chips(self.n, 0.032, m)
        a, r = RNG.uniform(0, 2 * math.pi, self.n), RNG.uniform(0, 1, self.n) ** 0.7
        self.where = np.stack([r * np.cos(a), r * np.sin(a)], 1)
        self.when = RNG.uniform(0, 1, self.n)
        self.top = Chips(9000, 0.03, m)
        a, r = RNG.uniform(0, 2 * math.pi, 9000), RNG.uniform(0, 1, 9000) ** 0.5
        self.on = np.stack([r * np.cos(a), r * np.sin(a)], 1)
        self.skin = grain(
            mat("bed", "2a150c", 0.8), (16, 16, 16), 1.0, (0.7, 0.95), 0.06, detail=12
        )
        self.flat = grain(
            mat("puck", "1c0d07", 0.9, Specular_IOR_Level=0.12),
            (26, 26, 26),
            0.9,
            (0.82, 1.0),
            0.03,
            detail=12,
        )
        rings, seg = 70, 160
        self.disc = [
            (i / rings, 2 * math.pi * j / seg) for i in range(rings + 1) for j in range(seg)
        ]
        me = bpy.data.meshes.new("bed")
        me.from_pydata(
            [(r * math.cos(t), r * math.sin(t), 0) for r, t in self.disc],
            [],
            [
                (
                    i * seg + j,
                    i * seg + (j + 1) % seg,
                    (i + 1) * seg + (j + 1) % seg,
                    (i + 1) * seg + j,
                )
                for i in range(rings)
                for j in range(seg)
            ],
        )
        self.bed = add("bed", me, self.skin)
        me.materials.append(self.flat)
        self.bump = RNG.uniform(0, 6.28, 6)
        self.tamper = lathe(
            "tamper",
            [
                (0, 0),
                (2.95, 0, 0.05),
                (2.95, 0.75, 0.12),
                (1.5, 1.15, 0.5),
                (0.95, 2.0, 0.6),
                (0.85, 3.2, 0.5),
                (1.55, 5.2, 1.2),
                (1.6, 6.6, 0.9),
                (0.9, 7.6, 0.6),
                (0, 7.75),
            ],
            bright,
            seg=200,
        )
        room("room-los-banos-1600.webp", 0.45, 60)
        up = (0, 0, TOP)
        light("window", (-75, 55, 77), up, (60, 50), 230000, "fbf6ec", 120)
        light("fill", (60, -60, 77), up, (60, 60), 40000, "ffe9d0")
        light("over", (30, -55, 107), up, (30, 30), 80000, "fff3e2")
        # The bean's own light, close and small, so its fold and its oil show.
        light("key", START + Vector((-9, 5, 10)), START, (6, 4), 1050, "ffdcb0")
        light("rim", START + Vector((9, 10, 1)), START, (4, 8), 1500, "ffb877")
        self.cam = camera((0, -10, 50), START, 85, 8)
        fit(self.cam)

    def look(self, t):
        # What it looks at, distance, height of the eye in degrees
        a = (START, 9.5, 24)
        b = (Vector((0, -2.6, TOP - 0.5)), 44, 50)
        c = (Vector((0, -4.0, TOP - 1.5)), 76, 15.2)
        s = smooth(0.0, 0.36, t)
        u = smooth(0.8, 1, t)
        at = a[0].lerp(b[0], s).lerp(c[0], u)
        self.at = at
        far = (a[1] ** (1 - s) * b[1] ** s) ** (1 - u) * c[1] ** u
        eye = math.radians((a[2] * (1 - s) + b[2] * s) * (1 - u) + c[2] * u)
        self.cam.location = at + Vector((0, -math.cos(eye), math.sin(eye))) * far
        self.cam.rotation_euler = (at - self.cam.location).to_track_quat("-Z", "Y").to_euler()
        self.cam.data.dof.focus_distance = far
        self.cam.data.dof.aperture_fstop = 5.6 * (1 - s) + 5 * s

    def height(self, x, y, full, press):
        r = np.hypot(x, y)
        b = self.bump
        rough = 0.1 * np.sin(2.1 * x + b[0]) * np.cos(1.7 * y + b[1]) + 0.05 * np.sin(
            5 * x + b[2] + 3 * y
        )
        cone = 2.5 * full * (1.0 - 0.55 * (r / 3) ** 1.3) + 0.55 * full * np.exp(-((r / 1.1) ** 2))
        loose = TOP - 2.5 + 1.28 * cone + rough * full
        return loose * (1 - press) + (TOP - 0.85) * press

    def grind(self, k, n):
        t = k / (n - 1)
        self.look(t)
        crack = smooth(0.0, 0.22, t)
        self.bean.rotation_euler = SPIN
        self.bean.hide_render = t > 0.012
        turn = np.array(Euler(SPIN).to_matrix())
        at = (self.inside * (1 + 2.0 * crack)) @ turn.T + self.away * 1.7 * crack**1.2
        # The pieces and the camera fall together, then the pieces go ahead into the basket.
        ahead = 3 * smooth(0.2, 0.36, t)
        middle = np.array([0, 0, max(self.at.z, TOP + 3) + 1.2 * smooth(0.1, 0.3, t)])
        at = (
            at * (1, 1, 1 + 2.2 * crack)
            + middle
            - np.array([0, 0, 1]) * ahead * (0.6 + RNG_SHARE[: len(at), None])
        )
        self.broken.o.hide_render = t < 0.012 or t > 0.37
        self.broken.put(at)
        full = smooth(0.27, 0.6, t)
        press = smooth(0.68, 0.76, t)
        # Every grain falls once, at its own moment.
        go = 0.2 + 0.38 * self.when
        age = (t - go) / 0.09
        z = TOP + 24 - 26 * np.clip(age, 0, 1) ** 1.6
        wide = 0.75 + 1.1 * np.clip(age, 0, 1)
        show = ((age > 0) & (age < 1)).astype(float)
        self.falling.o.hide_render = not show.any()
        self.falling.put(np.stack([self.where[:, 0] * wide, self.where[:, 1] * wide, z], 1), show)
        co = np.array([(r * 2.99 * math.cos(a), r * 2.99 * math.sin(a)) for r, a in self.disc])
        h = self.height(co[:, 0], co[:, 1], full, press)
        self.bed.data.vertices.foreach_set(
            "co", np.column_stack([co, h]).astype(np.float32).ravel()
        )
        self.bed.data.update()
        self.bed.hide_render = full == 0
        for p in self.bed.data.polygons:
            p.material_index = int(press > 0.9)
        on = self.on * 2.9
        self.top.o.hide_render = full == 0 or press > 0.9
        self.top.put(
            np.column_stack([on, self.height(on[:, 0], on[:, 1], full, press) + 0.01]),
            np.full(len(on), min(1, full * 6) * (1 - press)),
        )
        low = TOP - 0.85
        z = low + 26 * (1 - smooth(0.62, 0.75, t)) + 30 * smooth(0.79, 0.9, t)
        self.tamper.location = (0, 0, z)
        self.tamper.hide_render = t < 0.6 or t > 0.905

    def spin(self, k, n):
        """The bean alone, turning. The last picture is where it breaks."""
        self.grind(0, 72)
        self.cam.data.sensor_width = 36 * CLOSE
        a = 2 * math.pi * k / n
        self.bean.rotation_euler = (
            Euler((0, 0, a)).to_matrix() @ Euler(SPIN).to_matrix()
        ).to_euler()


# The bean alone only needs the middle of the picture.
CLOSE = 0.4
SPIN = (math.radians(52), math.radians(-18), math.radians(28))
RNG_SHARE = np.random.default_rng(5).uniform(0, 1, 4000)


class Served:
    """From the finished cup, back to the table with a croissant beside it."""

    LONG = 40

    def __init__(self):
        import pastry

        z = 5.75
        room("room-los-banos-1600.webp", 0.6, 60)
        light("window", (-75, 55, 60), (0, 0, 4), (60, 50), 230000, "fbf6ec", 120)
        light("fill", (60, -60, 60), (0, 0, 4), (60, 60), 40000, "ffe9d0")
        light("over", (30, -55, 90), (0, 6, 8), (30, 30), 90000, "fff3e2")
        parts.cup((0, 0, 0), math.radians(24), math.radians(-90))
        img = bpy.data.images.load(str(Path(__file__).parent / "tulip.png"))
        img.colorspace_settings.name = "Non-Color"
        px = np.empty(img.size[0] * img.size[1] * 4, np.float32)
        img.pixels.foreach_get(px)
        art = px.reshape(img.size[1], img.size[0], 4)[::-1, :, 0]
        drinks.art_surface(z, art=art)
        self.table = bpy.data.objects.new("table", None)
        bpy.context.collection.objects.link(self.table)
        rim = [
            (0, -1.4),
            (19.6, -1.4, 0.3),
            (20.2, -0.9, 0.4),
            (20.2, -0.4, 0.4),
            (19.6, 0, 0.3),
            (0, 0),
        ]
        lathe(
            "board", rim, parts.timber((3, 40), 0.8, 0.34), seg=240, loc=(5.5, 3, 0)
        ).parent = self.table
        saucer = pastry.plated("croissant", 13, 0.5, (13.2, 5.5, 0), 0.4)
        saucer.parent = self.table
        ground = lathe("ground", [(0, 0), (900, 0)], mat("ground", "808080", 0.8), seg=64)
        ground.is_shadow_catcher = True
        ground.location.z = -1.4
        ground.parent = self.table
        self.cam = camera((0, -30, 42), (0, 0.6, 4.2), 88, 11, (0, -1, z))
        fit(self.cam)

    def served(self, k, n):
        t = k / (n - 1)
        s = smooth(0, 1, t)
        a, b = Vector((0, 0.6, 4.2)), Vector((5.5, 2, 2.4))
        eye0 = Vector((0, -30.6, 37.8))
        eye1 = Vector((0, -math.cos(math.radians(21.7)), math.sin(math.radians(21.7)))) * 128
        far = eye0.length ** (1 - s) * eye1.length**s
        at = a.lerp(b, s)
        self.cam.location = at + eye0.normalized().slerp(eye1.normalized(), s) * far
        self.cam.rotation_euler = (at - self.cam.location).to_track_quat("-Z", "Y").to_euler()
        self.cam.data.dof.focus_distance = far
        # The cup is put down: the table comes up to meet it.
        self.table.location.z = -9 * (1 - smooth(0.0, 0.45, t)) ** 2
