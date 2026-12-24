"""the thirteen seconds of bad apple the product repo ships, as eighty levels a frame.

  uv run --with numpy python .scratch/overnight/tools/board-film.py PRODUCT_REPO OUT.ts

the repo has no frame data: `keys play` decodes whatever file it is handed. what it does
ship is demos/bad-apple.gif, jass's board playing the film with the source frame inset
above it. this runs the product's own Sampler over that inset, the same area average in
linear light it runs over the file, so each number is what the board was sent. nothing
comes from the film itself or its audio.

156 frames at 12 a second, eighty keys in layout order, four bits a key stored as a
square root so the darks keep their steps, xor against the frame before, runs of zero
packed. base64.
"""
import base64
import subprocess
import sys

import numpy as np

repo, out = sys.argv[1], sys.argv[2]
sys.path.insert(0, repo)
from keys.layout import KEYS  # noqa: E402
from keys.sources.video import GRID_H, GRID_W, Sampler  # noqa: E402

# the inset's inside edge, one pixel clear of its grey border
X0, Y0, X1, Y1 = 250, 12, 390, 116
raw = subprocess.run(
    ["ffmpeg", "-v", "error", "-i", f"{repo}/demos/bad-apple.gif", "-vf",
     f"crop={X1 - X0}:{Y1 - Y0}:{X0}:{Y0},scale={GRID_W}:{GRID_H}:flags=area",
     "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], capture_output=True, check=True).stdout
size = GRID_W * GRID_H * 3
n = len(raw) // size
s = Sampler()
levels = np.zeros((n, 80), np.uint8)
for i in range(n):
    f = s.sample(raw[i * size:(i + 1) * size])
    levels[i] = [round(15 * (f[k.name][1] / 255) ** 0.5) for k in KEYS]

d = levels.copy()
d[1:] ^= levels[:-1]
packed = bytearray()
flat = d.ravel()
i = 0
while i < len(flat):
    if flat[i] == 0:                       # 0x00..0x7f: a run of zeros
        j = i
        while j < len(flat) and flat[j] == 0 and j - i < 128:
            j += 1
        packed.append(j - i - 1)
        i = j
    else:                                  # 0x80 | level: one changed key
        packed.append(0x80 | int(flat[i]))
        i += 1
b = base64.b64encode(bytes(packed)).decode()
open(out, "w").write(b)
print(n, "frames", len(packed), "bytes packed", len(b), "base64")
np.save("/tmp/jassgg-board/x/levels.npy", levels)
