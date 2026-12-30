# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "opencv-python-headless"]
# ///
"""How every spot of the home page's pictures moves until the next picture, and back again.

uv run scripts/flow.py [name ...]
Reads the packed pictures in public/, writes public/flow/<name>.webp and src/data/flow.json.
One sheet holds four tiles for each gap: across and down to the next, across and down back. A step
of one is nothing, 126 is the longest way (reach); src/scripts/between.ts reads them.
"""

import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).parent.parent
OUT = ROOT / "public" / "flow"
DATA = ROOT / "src" / "data" / "flow.json"
# name: pictures, how many, whether the last is next to the first, and the size of a tile
REELS = {
    "spin": ("story/spin", 72, True, (72, 72)),
    "p-grind": ("story/p-grind", 143, False, (80, 140)),
    "l-grind": ("story/l-grind", 143, False, (100, 100)),
    "p-near": ("bar/p-near", 36, False, (120, 160)),
    "l-near": ("bar/l-near", 36, False, (180, 112)),
    "p-served": ("story/p-served", 40, False, (120, 180)),
    "l-served": ("story/l-served", 40, False, (200, 100)),
    # The same for both sizes of the table.
    "branches": ("table/l", 144, True, (96, 62)),
}


cv2.setNumThreads(3)


def grey(path, size=None):
    a = cv2.imread(str(path), cv2.IMREAD_UNCHANGED).astype(np.float32)
    if a.shape[2] == 4:
        share = a[..., 3:] / 255
        a = a[..., :3] * share + 89 * (1 - share)
    a = cv2.cvtColor(np.clip(a, 0, 255).astype(np.uint8), cv2.COLOR_BGR2GRAY)
    # Some of a set may be packed a little larger than the rest.
    size = size or (a.shape[1] // 2, a.shape[0] // 2)
    return cv2.resize(a, size, interpolation=cv2.INTER_AREA)


def motion(a, b, tile):
    dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    dis.setFinestScale(0)
    dis.setVariationalRefinementIterations(8)
    dis.setPatchSize(12)
    dis.setPatchStride(4)
    f = dis.calc(a, b, None) / np.float32([a.shape[1], a.shape[0]])
    return cv2.resize(f, tile, interpolation=cv2.INTER_AREA)


def sheet(name):
    path, count, whole, tile = REELS[name]
    pics = []
    for k in range(count):
        size = pics[0].shape[::-1] if pics else None
        pics.append(grey(ROOT / "public" / f"{path}-{k:03d}.webp", size))
    gaps = count if whole else count - 1
    ways = []
    for k in range(gaps):
        a, b = pics[k], pics[(k + 1) % count]
        for f in (motion(a, b, tile), motion(b, a, tile)):
            ways += [f[..., 0], f[..., 1]]
    ways = np.stack(ways)
    reach = [float(np.abs(ways[i::2]).max()) for i in (0, 1)]
    for i in (0, 1):
        v = ways[i::2] / reach[i]
        ways[i::2] = np.where(np.abs(v) < 0.004, 128, 128 + v * 125 + np.sign(v))
    across = min(4096 // tile[0], int(np.ceil(np.sqrt(len(ways) * tile[1] / tile[0]))))
    down = int(np.ceil(len(ways) / across))
    whole_sheet = np.full((down * tile[1], across * tile[0]), 128, np.uint8)
    for i, w in enumerate(np.clip(np.rint(ways), 0, 255).astype(np.uint8)):
        y, x = i // across * tile[1], i % across * tile[0]
        whole_sheet[y : y + tile[1], x : x + tile[0]] = w
    file = OUT / f"{name}.webp"
    cv2.imwrite(str(file), whole_sheet, [cv2.IMWRITE_WEBP_QUALITY, 88])
    print(name, whole_sheet.shape[::-1], file.stat().st_size // 1024, "KB")
    return name, {
        "across": across,
        "down": down,
        "tile": tile,
        "reach": [round(r, 5) for r in reach],
    }


OUT.mkdir(exist_ok=True)
data = json.loads(DATA.read_text()) if DATA.exists() else {}
with ThreadPoolExecutor(4) as pool:
    for name, numbers in pool.map(sheet, sys.argv[1:] or REELS):
        data[name] = numbers
        DATA.write_text(json.dumps(data, indent=2) + "\n", newline="\n")
