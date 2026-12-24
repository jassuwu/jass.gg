/**
 * WHAT WAS THAT? Somebody let go of something over the page, and it could be
 * anything: this turns it into a picture the stage can set, or into its own
 * name, which it always has.
 *
 * NOTHING LEAVES. A file is read here, in the tab, by the browser's own
 * decoders. There is no request in this file and no place it could be kept.
 * What is made of it (an object URL, a decoder, a canvas) hangs off the Thing
 * and goes with it in `close()`.
 *
 * NOBODY'S FILE IS TRUSTED. The size is read from the first bytes before a
 * decoder is asked to make room for it. An svg is only ever the `src` of an
 * image that is never in the page, where it can run nothing and fetch nothing.
 * Whatever fails, by lying, by being empty or by taking too long, is still a
 * thing with a name and a weight, and that is what the page gets.
 */

import { rgba } from "../mojify/stage-page";
import { type Shape, speaker } from "./speaker";

export type Kind = "picture" | "film" | "sound" | "words" | "thing";

export interface Thing {
  kind: Kind;
  name: string;
  /** In bytes. */
  weight: number;
  /** What it looks like, now. Straight or premultiplied, as a canvas is. */
  face: HTMLCanvasElement;
  /** It has a next frame. True from `tick` means `face` has changed. */
  moves: boolean;
  tick(now: number): boolean;
  /** It is a name: all outline, no picture. */
  flat: boolean;
  /** What the type it is set in should say, if that is the reader's to say. */
  says?: string;
  /** It has a body of its own, and `tick` moves it. */
  shape?: Shape;
  /** It has landed. */
  begin?(): void;
  /** It is on its way out. */
  leave?(): void;
  /** A press, at 0..1 across it. True if that means something to the thing. */
  grip?(x: number, y: number, how: "down" | "move" | "up"): boolean;
  /** Seconds, either way. */
  skip?(s: number): void;
  /** Only for what has a beginning and an end. */
  readonly state?: "waiting" | "playing" | "over";
  close(): void;
}

export interface Given {
  file: File | null;
  /** Pasted. There is no file, only what it says. */
  text?: string;
  /** Folders come without a size, a type or an inside. */
  folder?: boolean;
}

/** The longest side a picture is kept at, and a film. */
const STILL = 1600;
const MOVING = 960;
/** Pixels a decoder may be asked for, all at once. */
const ROOMY = 150e6;
const TIGHT = 45e6;
/** Patience, in ms, for a file that will not say what it is. */
const PATIENCE = 6000;

/* With nothing inherited: a file may be called "constructor". */
const EXT: Record<string, Kind> = Object.create(null);
for (const [kind, list] of [
  ["picture", "png jpg jpeg jfif webp avif gif svg bmp ico heic heif apng"],
  ["film", "mp4 m4v mov webm mkv ogv"],
  ["sound", "mp3 m4a wav aac flac ogg oga opus aif aiff"],
] as const)
  for (const e of list.split(" ")) EXT[e] = kind;

/** By its type if it gave one, or by its name. Drags give the type only. */
export function kindOf(type: string, name = ""): Kind {
  if (/mpegurl/i.test(type)) return "words";
  if (type.startsWith("image/")) return "picture";
  if (type.startsWith("video/")) return "film";
  if (type.startsWith("audio/")) return "sound";
  if (type.startsWith("text/") || /json|javascript|xml|rtf|yaml/.test(type))
    return "words";
  return EXT[name.split(".").pop()!.toLowerCase()] ?? "thing";
}

const paper = (
  w: number,
  h: number,
): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  const pen = c.getContext("2d")!;
  pen.imageSmoothingQuality = "high";
  return [c, pen];
};
const empty = (c: HTMLCanvasElement): void => {
  c.width = c.height = 1;
};

/** `work`, or a refusal once the reader has waited long enough. */
function soon<T>(work: Promise<T>, late?: (v: T) => void): Promise<T> {
  let over = false;
  return new Promise<T>((yes, no) => {
    const clock = setTimeout(() => {
      over = true;
      no(new Error("late"));
    }, PATIENCE);
    work.then(
      (v) => {
        clearTimeout(clock);
        if (over) late?.(v);
        else yes(v);
      },
      (e: unknown) => {
        clearTimeout(clock);
        no(e);
      },
    );
  });
}

/* ---- the first bytes ---- */

/** The pixels a file says it has, for the kinds that say so plainly. */
async function claims(file: File): Promise<[number, number] | undefined> {
  const b = new DataView(await file.slice(0, 256 * 1024).arrayBuffer());
  const n = b.byteLength;
  const tag = (i: number, s: string): boolean =>
    n >= i + s.length &&
    [...s].every((c, k) => b.getUint8(i + k) === c.charCodeAt(0));
  if (n > 24 && tag(1, "PNG")) return [b.getUint32(16), b.getUint32(20)];
  if (n > 10 && tag(0, "GIF"))
    return [b.getUint16(6, true), b.getUint16(8, true)];
  if (n > 30 && tag(0, "RIFF") && tag(8, "WEBP")) {
    if (tag(12, "VP8X"))
      return [
        1 + (b.getUint32(24, true) & 0xffffff),
        1 + (b.getUint32(26, true) >>> 8),
      ];
    if (tag(12, "VP8 "))
      return [b.getUint16(26, true) & 0x3fff, b.getUint16(28, true) & 0x3fff];
    const v = b.getUint32(21, true);
    return [1 + (v & 0x3fff), 1 + ((v >>> 14) & 0x3fff)];
  }
  if (n > 26 && tag(0, "BM"))
    return [b.getInt32(18, true), Math.abs(b.getInt32(22, true))];
  if (n > 4 && b.getUint16(0) === 0xffd8) {
    for (let i = 2; i + 9 < n;) {
      if (b.getUint8(i) !== 0xff) return undefined;
      const m = b.getUint8(i + 1);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc)
        return [b.getUint16(i + 7), b.getUint16(i + 5)];
      i += 2 + b.getUint16(i + 2);
    }
    return undefined;
  }
  /* AVIF and HEIC keep it in a box called ispe. */
  if (tag(4, "ftyp"))
    for (let i = 8, best: [number, number] | undefined; i + 16 < n; i++) {
      if (tag(i, "ispe")) best = [b.getUint32(i + 8), b.getUint32(i + 12)];
      if (best && !tag(i, "ispe")) return best;
    }
  return undefined;
}

const fits = (w: number, h: number, most: number): [number, number] => {
  const k = Math.min(1, most / Math.max(w, h));
  return [Math.max(1, w * k), Math.max(1, h * k)];
};

/* ---- a still ---- */

async function picture(file: File): Promise<HTMLCanvasElement> {
  const svg = file.type === "image/svg+xml" || /\.svg$/i.test(file.name);
  if (!svg) {
    const size = await claims(file);
    const small = matchMedia("(pointer: coarse)").matches;
    if (size && size[0] * size[1] > (small ? TIGHT : ROOMY))
      throw new Error("too many pixels");
    /* Off the main thread, however large it is. */
    const map = await soon(
      createImageBitmap(
        file,
        size && Math.max(...size) > STILL * 1.5
          ? { resizeWidth: Math.round(fits(...size, STILL)[0]) }
          : {},
      ),
      (m) => m.close(),
    );
    const [w, h] = fits(map.width, map.height, STILL);
    const [c, pen] = paper(w, h);
    pen.drawImage(map, 0, 0, c.width, c.height);
    map.close();
    return c;
  }
  if (file.size > 3e6) throw new Error("too much drawing");
  const url = URL.createObjectURL(
    file.type ? file : new Blob([file], { type: "image/svg+xml" }),
  );
  try {
    const img = new Image();
    img.src = url;
    await soon(img.decode());
    /* One without a size gets a square. */
    const nw = img.naturalWidth || 600;
    const nh = img.naturalHeight || 600;
    const k = 1200 / Math.max(nw, nh);
    const [c, pen] = paper(nw * k, nh * k);
    pen.drawImage(img, 0, 0, c.width, c.height);
    /* A drawing with a web page inside it may be looked at but not read. This
       is where it says so, rather than later on the stage. */
    pen.getImageData(0, 0, 1, 1);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/* ---- something with a next frame ---- */

type Reel = Pick<Thing, "face" | "tick" | "close"> & Partial<Thing>;

/** WebCodecs' picture decoder, which the type library has not met yet. */
interface Pictures {
  tracks: {
    ready: Promise<void>;
    selectedTrack: { frameCount: number; animated: boolean } | null;
  };
  completed: Promise<void>;
  decode(o: { frameIndex: number }): Promise<{ image: VideoFrame }>;
  close(): void;
}
type PicturesMaker = new (o: {
  data: ReadableStream | ArrayBuffer;
  type: string;
}) => Pictures;

/** A gif, or anything else that is a stack of pictures. */
async function flick(file: File): Promise<Reel | undefined> {
  const Maker = (globalThis as { ImageDecoder?: PicturesMaker }).ImageDecoder;
  if (!Maker || !/gif|webp|apng|png|avif/.test(file.type) || file.size > 80e6)
    return undefined;
  const size = await claims(file);
  if (!size || size[0] * size[1] > 9e6) return undefined;
  const d = new Maker({ data: file.stream(), type: file.type });
  try {
    await soon(d.tracks.ready);
    await soon(d.completed);
    const track = d.tracks.selectedTrack;
    if (!track?.animated || track.frameCount < 2) {
      d.close();
      return undefined;
    }
    const first = (await soon(d.decode({ frameIndex: 0 }))).image;
    const [w, h] = fits(first.displayWidth, first.displayHeight, MOVING);
    const [face, pen] = paper(w, h);
    let next: VideoFrame | undefined = first;
    let due = 0;
    let i = 0;
    let asking = false;
    let shut = false;
    const show = (now: number): void => {
      pen.clearRect(0, 0, face.width, face.height);
      pen.drawImage(next!, 0, 0, face.width, face.height);
      /* As browsers do: one that asks for no time at all gets a tenth. */
      const ms = (next!.duration ?? 100_000) / 1000;
      due = Math.max(due, now - 60) + (ms < 20 ? 100 : ms);
      next!.close();
      next = undefined;
    };
    show(performance.now());
    due = 0;
    return {
      face,
      tick(now) {
        if (!next && !asking) {
          asking = true;
          i = (i + 1) % track.frameCount;
          d.decode({ frameIndex: i }).then(
            (r) => {
              asking = false;
              if (shut) r.image.close();
              else next = r.image;
            },
            () => {
              /* A frame it cannot read ends the film where it is. */
            },
          );
        }
        if (!due) due = now + 60;
        if (!next || now < due) return false;
        show(now);
        return true;
      },
      close() {
        shut = true;
        next?.close();
        next = undefined;
        d.close();
        empty(face);
      },
    };
  } catch (e) {
    d.close();
    throw e;
  }
}

async function film(file: File): Promise<Reel> {
  const url = URL.createObjectURL(file);
  const v = document.createElement("video");
  const close = (): void => {
    v.pause();
    v.removeAttribute("src");
    v.load();
    URL.revokeObjectURL(url);
  };
  try {
    v.muted = v.loop = v.playsInline = true;
    v.preload = "auto";
    v.disableRemotePlayback = true;
    v.src = url;
    const here = new Promise<void>((yes, no) => {
      v.onloadeddata = () => yes();
      v.onerror = () => no(new Error("no film"));
    });
    /* Now, not once it is here: an iPhone brings nothing until it is played. */
    void v.play().catch(() => {});
    await soon(here);
    if (!v.videoWidth) throw new Error("no picture");
    const [w, h] = fits(v.videoWidth, v.videoHeight, MOVING);
    const [face, pen] = paper(w, h);
    pen.drawImage(v, 0, 0, face.width, face.height);
    let seen = -1;
    return {
      face,
      tick() {
        if (v.currentTime === seen || v.readyState < 2) return false;
        seen = v.currentTime;
        pen.drawImage(v, 0, 0, face.width, face.height);
        return true;
      },
      close() {
        close();
        empty(face);
      },
    };
  } catch (e) {
    close();
    throw e;
  }
}

/* ---- its own name ---- */

/** Whatever it is, it is called something. Set that, as large as it goes. */
function nameplate(name: string): HTMLCanvasElement {
  const face = getComputedStyle(document.body).fontFamily;
  const words = name.slice(0, 80) || "?";
  /* Broken where a name may be broken: before a dot, after a dash or a gap. */
  const bits = words.match(/\.?[^\s._-]+[\s_-]*|[\s._-]+/g) ?? [words];
  const [probe, m] = paper(1, 1);
  m.font = `400 100px ${face}`;
  let best: { lines: string[]; w: number; score: number } | undefined;
  for (let n = 1; n <= Math.min(5, bits.length); n++) {
    const goal = m.measureText(words).width / n;
    const lines = [""];
    for (const b of bits) {
      const last = lines.at(-1)!;
      if (
        last &&
        lines.length < n &&
        m.measureText(last + b).width > goal * 1.15
      )
        lines.push(b);
      else lines[lines.length - 1] = last + b;
    }
    const w = Math.max(...lines.map((l) => m.measureText(l.trim()).width));
    const score = Math.min(1500 / w, 900 / (lines.length * 92));
    if (!best || score > best.score) best = { lines, w, score };
  }
  empty(probe);
  const size = 100 * Math.min(best!.score, 6);
  const line = size * 0.92;
  const [c, pen] = paper(
    (best!.w * size) / 100 + size * 0.3,
    best!.lines.length * line + size * 0.35,
  );
  pen.font = `400 ${size}px ${face}`;
  pen.textBaseline = "alphabetic";
  const hue = [...name].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 360, 7);
  const ink = pen.createLinearGradient(0, 0, c.width, c.height);
  ink.addColorStop(0, `oklch(0.8 0.17 ${hue})`);
  ink.addColorStop(1, `oklch(0.66 0.21 ${(hue + 70) % 360})`);
  pen.fillStyle = ink;
  pen.strokeStyle = ink;
  /* The face has one weight and it is a light one. A thing has more. */
  pen.lineWidth = size * 0.035;
  pen.lineJoin = "round";
  best!.lines.forEach((l, i) => {
    const y = size * 0.86 + i * line;
    pen.strokeText(l.trimEnd(), size * 0.15, y);
    pen.fillText(l.trimEnd(), size * 0.15, y);
  });
  return c;
}

const still = (face: HTMLCanvasElement): Reel => ({
  face,
  tick: () => false,
  close: () => empty(face),
});

/** Text, or a program: its name is set in what is in it. */
async function words(file: File): Promise<string | undefined> {
  const said = await soon(file.slice(0, 24_000).text());
  /* A file that is mostly not text only had the name of one. */
  const odd = said.match(/[\0-\x08\x0e-\x1f\ufffd]/g)?.length ?? 0;
  return odd > said.length * 0.02 ? undefined : said.replace(/\s+/g, " ");
}

/** Never refuses: at worst it is its name. */
export async function open(given: Given): Promise<Thing> {
  const { file, text } = given;
  const name = file?.name ?? text?.trim().slice(0, 60) ?? "";
  let kind: Kind = text ? "words" : "thing";
  let says = text?.slice(0, 24_000).replace(/\s+/g, " ");
  if (file && !given.folder) kind = kindOf(file.type, name);
  let reel: Reel | undefined;
  let moves = false;
  if (file?.size && !given.folder)
    try {
      /* A list of films elsewhere, calling itself a film, would be fetched. */
      if (
        (kind === "film" || kind === "sound") &&
        (await file.slice(0, 64).text()).includes("#EXTM3U")
      )
        kind = "words";
      if (kind === "picture") {
        reel = await flick(file).catch(() => undefined);
        moves = !!reel;
        reel ??= still(await picture(file));
      } else if (kind === "film") {
        reel = await film(file);
        moves = true;
      } else if (kind === "sound") {
        const [r, g, b] = rgba(getComputedStyle(document.body).backgroundColor);
        reel = await speaker(
          file,
          r + g + b > 1.5,
          matchMedia("(prefers-reduced-motion: reduce)").matches,
          soon,
        );
        moves = true;
      } else if (kind === "words" || kind === "thing") {
        says = await words(file);
        if (says) kind = "words";
      }
    } catch {
      /* It is not what it says it is. It is still called something. */
    }
  const flat = !reel;
  if (!reel) {
    if (kind !== "words") kind = "thing";
    reel = still(nameplate(name));
  }
  const weight = file?.size ?? says?.length ?? 0;
  /* Laid over the reel, not under it: a speaker's state is read, not kept. */
  return Object.defineProperties(
    { kind, name, weight, moves, flat, says: says?.trim() || undefined },
    Object.getOwnPropertyDescriptors(reel),
  ) as Thing;
}
