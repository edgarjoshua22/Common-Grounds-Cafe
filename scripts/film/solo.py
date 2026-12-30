"""One product on its own, turning all the way round, for the order page. Every one is seen by the
same camera and stands on the same spot, so one can take the place of another."""

import json
import math
from pathlib import Path

import bpy
import drinks
import numpy as np
import parts
from kit import camera, light, room

FRONT = math.radians(-90)
FULL = 5.75
# What the depth pictures cover, in cm from the camera; src/scripts/turning.ts reads them back.
NEAR, FAR = 88, 112


def poured():
    """The tulip of the home page's live pour."""
    img = bpy.data.images.load(str(Path(__file__).parent / "tulip.png"))
    img.colorspace_settings.name = "Non-Color"
    px = np.empty(img.size[0] * img.size[1] * 4, np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(img.size[1], img.size[0], 4)[::-1, :, 0]


def foam(n=1000):
    """Milk to the wall with a ring of crema, and caramel over it in a loose grid."""
    x, y = np.meshgrid(*[np.linspace(-1.02, 1.02, n)] * 2)
    far = np.hypot(x, y) + 0.02 * np.sin(7 * np.arctan2(y, x))
    lines = np.zeros_like(x)
    for u, v in ((x + y, x - y), (x - y, x + y)):
        bent = u / math.sqrt(2) + 0.025 * np.sin(4 * v + 1)
        near = np.abs((bent / 0.27 + 0.5) % 1 - 0.5) * 0.27
        lines = np.maximum(lines, near < 0.021)
    return np.clip((0.86 - far) / 0.05, 0, 1), lines * (far < 0.8)


def hot(kind):
    cup = parts.cup((0, 0, 0), math.radians(24), FRONT)
    if kind == "americano":
        # Black, with what is left of the crema round the wall.
        x, y = np.meshgrid(*[np.linspace(-1.02, 1.02, 1000)] * 2)
        round_it = np.arctan2(y, x)
        wall = np.hypot(x, y) + 0.015 * np.sin(5 * round_it + 1) + 0.008 * np.sin(17 * round_it)
        rim = np.clip((wall - 0.93) / 0.03, 0, 1)
        top = drinks.art_surface(FULL, art=rim, tones=drinks.BLACK)
    elif kind == "caramel-macchiato":
        milk, lines = foam()
        top = drinks.art_surface(FULL, art=milk, drizzle=lines)
    elif kind == "matcha-latte":
        top = drinks.art_surface(FULL, art=poured(), tones=drinks.GREEN)
    elif kind == "spanish-latte":
        top = drinks.art_surface(FULL, n=1000, poured=2.0)
    else:
        top = drinks.art_surface(FULL, art=poured())
    top.parent = cup
    return cup


ICED = {"common-latte": "common latte", "matcha-latte": "matcha"}
BAKED = {
    "croissant": ("croissant", 13, 0.3),
    "carrot-cake": ("carrot_cake", 10.2, 0.6),
    "strawberry-chocolate-cake": ("strawberry_chocolate_cake", 10.6, 0.6),
}


class Solo:
    def __init__(self, name):
        kind, _, how = name.partition(".")
        room("room-los-banos-1600.webp", 0.6, 60)
        light("window", (-75, 55, 60), (0, 0, 4), (60, 50), 230000, "fbf6ec", 120)
        light("fill", (60, -60, 60), (0, 0, 4), (60, 60), 60000, "ffe9d0")
        light("over", (30, -55, 90), (0, 6, 8), (30, 30), 90000, "fff3e2")
        self.cam = camera((0, -86.6, 54.4), (0, 0, 4.0), 182, 14, (0, -3, 5))
        if kind in BAKED:
            import pastry

            self.thing = pastry.plated(*BAKED[kind], (0, 0, 0), 0)
        elif how == "hot":
            self.thing = hot(kind)
        else:
            self.thing = drinks.iced(ICED.get(kind, kind.replace("-", " ")), facing=FRONT)
        self.start = self.thing.rotation_euler.z

    def frame(self, k, n):
        self.thing.rotation_euler.z = self.start + 2 * math.pi * k / n

    def depth(self):
        """From here on only how far away things are: near is black, and the room is left out.
        The page moves every spot of a picture round by this, for angles between two pictures."""
        m = bpy.data.materials.new("depth")
        m.use_nodes = True
        t = m.node_tree
        t.nodes.clear()
        far, scale = t.nodes.new("ShaderNodeCameraData"), t.nodes.new("ShaderNodeMapRange")
        scale.inputs["From Min"].default_value, scale.inputs["From Max"].default_value = NEAR, FAR
        glow, out = t.nodes.new("ShaderNodeEmission"), t.nodes.new("ShaderNodeOutputMaterial")
        t.links.new(far.outputs["View Z Depth"], scale.inputs["Value"])
        t.links.new(scale.outputs[0], glow.inputs["Color"])
        t.links.new(glow.outputs[0], out.inputs["Surface"])
        bpy.context.view_layer.material_override = m
        for o in bpy.data.objects:
            # The clear tub is round and looks the same from every side; what it holds does not.
            if o.name.startswith(("tub", "ground")):
                o.hide_render = True
        self.cam.data.dof.use_dof = False
        s = bpy.context.scene
        s.view_settings.view_transform, s.view_settings.look = "Raw", "None"
        s.cycles.use_denoising = s.cycles.use_adaptive_sampling = False
        s.cycles.pixel_filter_type, s.cycles.filter_width = "BOX", 0.01

    def write(self, where, spot):
        """Where a name goes on each cup: its upper and lower edge in the picture, from one side
        of the cup to the other. The cups are round, so turning one only slides along these."""
        out = {"floor": spot(self.cam, (0, 0, 0))[1]}
        for cup, z, high, wall in (
            ("hot", 4.2, 1.5, parts.cup_wall),
            ("iced", 3.6, 1.7, lambda z: parts.wall(drinks.TUB, z, False, 2.5)),
        ):
            out[cup] = [
                [
                    spot(self.cam, (r * math.sin(a), -r * math.cos(a), e))
                    for e, r in (
                        (z + high / 2, wall(z + high / 2)),
                        (z - high / 2, wall(z - high / 2)),
                    )
                ]
                for a in (math.radians(d) for d in range(-90, 91, 5))
            ]
        (where / "cups.json").write_text(json.dumps(out))
