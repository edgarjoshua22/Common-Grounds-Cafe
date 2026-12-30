"""Latte art as a real pour, worked out on the surface of the cup.

Only numpy, so it can be tested flat. Milk rises from one spot and spreads. The falling stream also
drives the surface forward, so it comes back round at the sides: that is what curls each layer
around the next. One last thin stream is pulled through the middle and draws the stem.
"""

import math
from concurrent.futures import ThreadPoolExecutor

import numpy as np

# Units are cup radii, -y is forward. r: size of the pour. gap: share of it that is crema, folded
# under first. lines: crema stripes from rocking the jug. push, reach: how hard and wide it drives.
POURS = [
    {"y": -0.15, "r": 0.52, "push": 0.6, "reach": 0.42, "gap": 0.0, "lines": 5, "sway": 0.025},
    {"y": 0.18, "r": 0.375, "push": 0.5, "reach": 0.32, "gap": 0.3, "lines": 2, "sway": 0.015},
    {"y": 0.41, "r": 0.29, "push": 0.4, "reach": 0.27, "gap": 0.35, "lines": 0, "sway": 0.0},
    {"y": 0.62, "r": 0.22, "push": 0.2, "reach": 0.22, "gap": 0.3, "lines": 0, "sway": 0.0},
]
STEPS = 26
CUT = 46


def drive(x, y, cy, reach, push):
    """Moves points back against one small shove of the stream. The flow never crosses the wall."""

    def speed(x, y):
        down = y - cy
        wall = 1 - np.minimum(x * x + y * y, 1)
        g = push * np.exp(-(x * x + down * down) / (2 * reach * reach))
        along = g * (wall - x * x / (reach * reach) * wall - 2 * x * x)
        return -x * g * (down / (reach * reach) * wall + 2 * y), -along

    u, v = speed(x, y)
    u, v = speed(x - u / 2, y - v / 2)
    return x - u, y - v


def flow(x, y, poured, pull):
    """Milk (1) or crema (0) at each point, found by running the pour backwards from it."""
    milk = np.zeros_like(x)
    start, end = POURS[-1]["y"] + 0.17, -0.86
    for k in reversed(range(round(CUT * pull))):
        x, y = drive(x, y, start + (end - start) * (k + 0.5) / CUT, 0.055, 0.9 / CUT)
    left = np.arange(x.size)
    for i in reversed(range(math.ceil(poured))):
        p = POURS[i]
        area = p["r"] ** 2 / STEPS
        for k in reversed(range(round(STEPS * min(1, poured - i)))):
            t = (k + 0.5) / STEPS
            cx = p["sway"] * math.sin(2 * math.pi * p["lines"] * t)
            cy = p["y"] + 0.02 * p["lines"] * t
            x, y = drive(x, y, cy - 0.05, p["reach"], p["push"] / STEPS)
            q = (x - cx) ** 2 + (y - cy) ** 2
            hit = q < area
            if hit.any():
                when = ((k + 1 - q[hit] / area) / STEPS - p["gap"]) / (1 - p["gap"])
                stripe = (when * p["lines"]) % 1 < 0.28 if p["lines"] else False
                milk[left[hit]] = (when > 0) & ~np.asarray(stripe)
                x, y, q, left = x[~hit], y[~hit], q[~hit], left[~hit]
            back = np.sqrt(1 - area / q)
            x, y = cx + (x - cx) * back, cy + (y - cy) * back
    return milk


def tulip(n=1400, poured=4.0, pull=1.0):
    """An n by n picture of the surface.

    poured counts pours, so 1.5 is halfway through the second."""
    a = np.linspace(-1.02, 1.02, n, dtype=np.float32)
    x, y = np.meshgrid(a, a)
    # A hand is never perfectly steady.
    x, y = (
        x + 0.010 * np.sin(5 * y + 1) + 0.004 * np.sin(13 * y + 9 * x),
        y + 0.010 * np.sin(4 * x + 2) + 0.004 * np.sin(12 * x - 7 * y),
    )
    parts = zip(np.array_split(x.ravel(), 48), np.array_split(y.ravel(), 48), strict=True)
    with ThreadPoolExecutor(8) as pool:
        milk = np.concatenate(list(pool.map(lambda p: flow(*p, poured, pull), parts)))
    return milk.reshape(n, n)


def blur(a, s):
    """Gaussian blur, s in pixels."""
    fy = np.fft.fftfreq(a.shape[0])[:, None]
    fx = np.fft.rfftfreq(a.shape[1])[None]
    return np.fft.irfft2(
        np.fft.rfft2(a) * np.exp(-2 * (math.pi * s) ** 2 * (fx**2 + fy**2)), a.shape
    )
