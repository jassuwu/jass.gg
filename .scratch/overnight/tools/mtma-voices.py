#!/usr/bin/env python3
"""Cuts music-to-my-ai's four voice files (public/sounds/mtma/<voice>.mp3).

    git archive 07d282d public/sounds/mtma | tar -x -C /tmp/mtma-src
    python3 mtma-voices.py /tmp/mtma-src/public/sounds/mtma out/

Reads the per-note recordings the site used to ship (<voice>/<midi>.mp3), and
writes one mono file per voice: 50ms of silence, note, 50ms, note, in the order
below. `VOICES` in src/scripts/demos/mtma/score.ts needs the same notes, the
same slot lengths, and the `cut` printed here, which puts back the level each
file gives up to be encoded near full scale.

Needs numpy, ffmpeg and lame.
"""
import subprocess, sys
from pathlib import Path

import numpy as np

SR = 48000
GAP = 0.05
#         notes, and how much of each the act's envelope ever lets through
VOICES = {
    "kalimba": ([67, 72, 79, 84], 0.7),
    "piano": ([60, 67, 72, 79, 84], 1.4),
    "sitar": ([60, 67, 72, 79, 84], 1.4),
    "harp": ([72, 79, 84], 1.4),
}


def decode(path):
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-ar", str(SR), "-ac", "2", "-f", "f32le", "-"],
        capture_output=True, check=True,
    ).stdout
    return np.frombuffer(raw, np.float32).reshape(-1, 2).T


def note(path, seconds):
    x = decode(path)
    # One microphone, brought up to the power of both. The two channels are
    # partly out of phase, and their sum loses up to half the note.
    y = x[0] * np.sqrt((x**2).sum() / 2 / (x[0] ** 2).sum())
    on = max(0, int(np.argmax(np.abs(y) > 0.01 * np.abs(y).max())) - 48)
    y = y[on : on + int(seconds * SR)].copy()
    fade = int(0.25 * SR)
    y[-fade:] *= np.cos(np.linspace(0, np.pi / 2, fade)) ** 2
    return y


def main(src, out):
    out.mkdir(parents=True, exist_ok=True)
    total = 0
    for voice, (notes, seconds) in VOICES.items():
        parts = []
        for midi in notes:
            parts += [np.zeros(int(GAP * SR)), note(src / voice / f"{midi}.mp3", seconds)]
        s = np.concatenate(parts)
        cut = np.abs(s).max() / 0.89
        wav, mp3 = out / f"{voice}.wav", out / f"{voice}.mp3"
        # The act's lowpass never opens past 4 kHz, so 24 kHz is all of it.
        subprocess.run(
            ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "1", "-i", "-",
             "-ar", "24000", "-c:a", "pcm_s24le", str(wav)],
            input=(s / cut).astype(np.float32).tobytes(), check=True,
        )
        subprocess.run(["lame", "--quiet", "-m", "m", "-V", "5", str(wav), str(mp3)], check=True)
        wav.unlink()
        size = mp3.stat().st_size
        total += size
        print(f"{voice:8} {size:6} bytes  cut {cut:.4f}  slot {seconds + GAP:.2f}s")
    print(f"{'all':8} {total:6} bytes")


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
