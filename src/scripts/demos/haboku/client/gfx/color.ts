import { PAPER_COLOR } from "../../shared/identity.ts";

/** 0xRRGGBB + alpha packed for a normalised u8x4 vertex attribute (little endian r,g,b,a). */
export function pack(color: number, alpha: number): number {
  const a = alpha <= 0 ? 0 : alpha >= 1 ? 255 : (alpha * 255 + 0.5) | 0;
  return (
    (((color >> 16) & 255) |
      (color & 0xff00) |
      ((color & 255) << 16) |
      (a << 24)) >>>
    0
  );
}

export function pack4(a: number, b: number, c: number, d: number): number {
  const q = (v: number) => (v <= 0 ? 0 : v >= 1 ? 255 : (v * 255 + 0.5) | 0);
  return (q(a) | (q(b) << 8) | (q(c) << 16) | (q(d) << 24)) >>> 0;
}

export function rgb(color: number): [number, number, number] {
  return [
    ((color >> 16) & 255) / 255,
    ((color >> 8) & 255) / 255,
    (color & 255) / 255,
  ];
}

export const PAPER_RGB = rgb(PAPER_COLOR);
