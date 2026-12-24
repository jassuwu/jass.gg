import {
  Color,
  DirectionalLight,
  Euler,
  Group,
  HemisphereLight,
  Mesh,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Scene,
  ShadowMaterial,
  Vector2,
  Vector3,
  type Material,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from "three";
import { fitting, Lull } from "@/scripts/gl-rig";
import type { Gesture, Note } from "../band/types";
import type { Orchestra } from "./instruments";
import { forget, Kit, Spring, V, type Rig } from "./kit";
import type { Look } from "./light";

/**
 * THE ROOM, from music-to-my-ai's own page (`site/room/`), where jass said
 * "beautiful this website". Same walls, same instruments, same way about them.
 * What changed is around it: the words are this page's, the act draws it a frame
 * at a time instead of it drawing itself, and it can be taken down.
 *
 * An instrument is here from its first note until a moment after its last, and
 * every move it makes is a note the engine wrote, at the time you hear it.
 *
 * The page is a sheet of paper this far behind the players, and the lamp their
 * shadows come from is high, a little to the left and mostly in front, so a
 * shadow is down and to the right of whoever it belongs to and close enough to
 * be seen to belong to them.
 */

const PAPER = -1.05;
const SUN = [-2.4, 4.6, 10] as const;
/** How dark a shadow is, on white and on black. */
const SHADE = { day: 0.19, night: 0.6 };
/** How big they are on the page, next to how big they are in the room. */
const ON_PAGE = 0.78;
/** The gap between the words and whoever is playing them, css pixels. */
const APART = 26;

/** How long one stays after it's gone quiet, seconds. Long enough to sit out a short rest, and something that rings gets to ring. */
const STAYS: Record<string, number> = {
  harp: 1.5,
  timpani: 1.9,
  cymbal: 2.6,
  glock: 1.5,
};
/**
 * How many of each there are, waiting. There's one here for every part you can
 * hear and no more, and this is the most parts each ever gets.
 */
const SEATS: Record<string, number> = {
  violins: 4,
  horn: 3,
  celli: 2,
  clarinet: 2,
  flute: 2,
  trumpet: 2,
};
/** And on a phone it's nearly all words. This many at a time, besides whoever has the tune. */
const HANDFUL = 7;
/** Where they like to be: which side, how high, how far back. The same side you hear them on. */
const HOME: Record<string, readonly [number, number, number]> = {
  violins: [-0.6, 0.1, 0],
  violas: [0.45, 0.15, -0.5],
  celli: [0.6, -0.25, 0.1],
  basses: [0.8, -0.2, -1.8],
  flute: [-0.35, 0.7, 0.3],
  oboe: [0.4, 0.7, 0.2],
  clarinet: [-0.5, 0.6, -0.4],
  bassoon: [0.6, 0.45, -1],
  horn: [-0.7, 0.55, -1.8],
  trumpet: [0.6, 0.75, -1],
  trombone: [0.6, 0.35, -2],
  tuba: [0.75, 0.4, -2.6],
  harp: [-0.75, -0.3, -1],
  timpani: [-0.45, -0.75, -0.8],
  cymbal: [0.6, 0.8, -1.4],
  glock: [-0.4, -0.75, 0.2],
};
/** How each hangs in the air, facing you: tipped back, turned, leaning. */
const POSE: Record<string, readonly [number, number, number]> = {
  violins: [-0.25, 0.35, -0.55],
  violas: [-0.22, -0.3, 0.45],
  celli: [-0.08, -0.32, 0.12],
  basses: [-0.05, -0.35, 0.08],
  flute: [0.1, 0.2, 1.25],
  oboe: [-0.35, -0.2, 0.45],
  clarinet: [-0.35, 0.2, -0.5],
  bassoon: [-0.1, -0.35, 0.35],
  horn: [0, 0.35, 0.1],
  trumpet: [0.05, -0.75, 0.16],
  trombone: [0.1, -0.6, 0.14],
  tuba: [-0.05, -0.3, 0.12],
  harp: [0.02, 0.5, -0.06],
  timpani: [0.5, 0.2, 0],
  cymbal: [0.35, 0.1, 0.12],
  glock: [0.75, 0.25, 0.1],
};

const LAMP = new Color(0xf0ffd0);
/** How far off the camera is. */
const EYE = 10;

class Flyer {
  readonly out = new Group();
  readonly turn = new Group();
  readonly at = V(0, 0);
  readonly v = V(0, 0);
  readonly to = V(0, 0);
  here = false;
  /** 0 gone, 1 here, and a bit over on the way. */
  readonly size = new Spring(0, 0, 330, 21);
  readonly nod = new Spring(0, 0, 90, 9);
  readonly spin = new Spring(0, 0, 60, 11);
  lit = 0;
  lead = 0;
  leads = false;
  /** Held notes it has going, and when the last short one was. */
  line = -1;
  until = -Infinity;
  last = -Infinity;
  moves = 0;
  readonly seed = Math.random() * 100;
  /** It has been drawn, so the card has its shapes. */
  warm = false;
  private gone = 0;

  constructor(
    readonly who: string,
    readonly rig: Rig,
    readonly kit: Kit,
  ) {
    this.turn.add(rig.body);
    this.out.add(this.turn);
    this.out.visible = false;
  }

  come(): void {
    this.here = true;
    this.gone = 0;
    this.size.to = 1;
    this.out.visible = true;
    // It turns as it arrives, and has stopped by the time you've seen it.
    this.spin.x = (this.seed % 2 < 1 ? -1 : 1) * 2.2;
    this.spin.v = 0;
  }
  go(): void {
    this.here = false;
    this.gone = 0.001;
    this.leads = false;
    this.rig.rest?.();
  }
  /** Gone, with no exit. */
  vanish(): void {
    this.here = this.leads = this.out.visible = false;
    this.gone = this.lit = this.lead = 0;
    this.line = -1;
    this.until = this.last = -Infinity;
    this.size.x = this.size.v = this.size.to = 0;
    this.rig.rest?.();
  }
  step(dt: number, t: number): void {
    if (this.gone > 0) {
      // Out: a breath in, then nothing.
      this.gone += dt;
      const k = this.gone / 0.3;
      const s =
        k < 0.35
          ? 1 + 0.16 * Math.sin((k / 0.35) * Math.PI * 0.5)
          : Math.max(0, 1.16 * (1 - Math.pow((k - 0.35) / 0.65, 2)));
      this.size.x = s * Math.min(1, this.size.x || 1);
      this.spin.x += dt * 7 * k;
      if (k >= 1) {
        this.gone = 0;
        this.size.x = this.size.to = this.size.v = 0;
        this.out.visible = false;
      }
    } else this.size.step(dt);
    if (!this.out.visible) return;
    this.rig.step(dt, t);
  }
}

export class Room {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(34, 1, 0.1, 60);
  private readonly env: WebGLRenderTarget;
  private readonly pool: Flyer[] = [];
  private readonly lines = new Map<number, Flyer>();
  private waiting: Gesture[] = [];
  private readonly word = new PointLight(LAMP, 0, 0, 1.5);
  private readonly lamp = V(0, 0, 1);
  private readonly lampTo = V(0, 0, 1);
  private flash = 0;
  private lit = 0;
  private wake = 0;
  private readonly sun = new DirectionalLight();
  private clock = 0;
  /** Half the room you can see at nought, and half of that the words take. */
  private half = V(5, 3);
  private col = 2;
  private tall = false;
  private scale = 1;
  private readonly ndc = new Vector2();
  private clear = 0;
  /** Nobody else leaves until then. They go one at a time. */
  private door = 0;

  /** `now` is the clock the notes are written on, in seconds. */
  constructor(
    { renderer, env }: { renderer: WebGLRenderer; env: WebGLRenderTarget },
    private readonly look: Look,
    private readonly orchestra: Orchestra,
    private readonly now: () => number,
  ) {
    this.renderer = renderer;
    this.env = env;
    if (look !== "day") {
      const top = new DirectionalLight(0xffdcae, 1.5);
      top.position.set(1.5, 7, -4);
      this.scene.add(top, this.word);
    }
    this.lay();
    this.camera.position.z = EYE;
  }

  /** The page: paper to stand in front of, and the light that puts them there. */
  private lay(): void {
    const day = this.look === "day";
    const paper = new Mesh(
      new PlaneGeometry(40, 30),
      new ShadowMaterial({
        color: day ? 0x2b1a0c : 0,
        opacity: SHADE[day ? "day" : "night"],
      }),
    );
    paper.position.z = PAPER;
    paper.receiveShadow = true;
    this.sun.color.set(day ? 0xfff3e2 : 0xffe6c4);
    this.sun.intensity = day ? 2.2 : 0.5;
    this.sun.position.set(...SUN);
    this.sun.castShadow = true;
    const { shadow } = this.sun;
    /* Small and blurred: it's a window and not a bulb. */
    shadow.mapSize.set(640, 480);
    shadow.radius = 6;
    shadow.blurSamples = 16;
    shadow.camera.near = 4;
    shadow.camera.far = 18;
    this.scene.add(paper, this.sun, this.sun.target);
    if (day) this.scene.add(new HemisphereLight(0xffffff, 0xd9cfc2, 0.5));
  }

  /**
   * Everyone made before they're needed, one at a time, and their shaders built
   * on the driver's own thread, so nobody's entrance is late and the page never
   * stands still for it.
   */
  async ready(breathe: () => Promise<void>): Promise<void> {
    for (const who of Object.keys(this.orchestra)) {
      const make = this.most(who);
      for (
        let i = this.pool.filter((f) => f.who === who).length;
        i < make;
        i++
      ) {
        this.make(who);
        await breathe();
      }
    }
    this.scene.updateMatrixWorld();
    await this.renderer.compileAsync(this.scene, this.camera);
    // Drawn once, too small to see, a few at a time: that's when shapes and paint go to the card.
    const cold = this.pool.filter((f) => !f.warm);
    while (cold.length > 0) {
      const some = cold.splice(0, 3);
      for (const f of some) {
        f.warm = f.out.visible = true;
        f.out.scale.setScalar(0.0001);
      }
      this.renderer.shadowMap.needsUpdate = true;
      this.renderer.render(this.scene, this.camera);
      for (const f of some) f.out.visible = false;
      await breathe();
    }
  }

  /** The room as it was before anybody came in. */
  reset(): void {
    this.waiting = [];
    this.lines.clear();
    for (const f of this.pool) f.vanish();
    this.lit = this.flash = this.wake = this.door = 0;
  }

  /** Everything the card was holding. The context is the caller's. */
  dispose(): void {
    for (const f of this.pool) for (const m of f.kit.skins) m.dispose();
    this.scene.traverse((o) => {
      if (o instanceof Mesh) {
        o.geometry.dispose();
        (o.material as Material).dispose();
      }
    });
    forget();
    this.env.dispose();
    this.renderer.dispose();
  }

  /** Fewer pixels, for a machine that can't keep up. False when there's nothing left to give. */
  coarser(): boolean {
    const now = this.renderer.getPixelRatio();
    if (now <= 0.75) return false;
    this.lull ??= new Lull(
      this.renderer.getContext() as WebGL2RenderingContext,
    );
    this.lull.first(() => {
      this.ratio = Math.max(0.75, now * 0.75);
      this.renderer.setPixelRatio(this.ratio);
    });
    return true;
  }
  private ratio = Infinity;
  private lull: Lull | undefined;
  private high = 1;
  private broad = 1;
  /** `words` is how wide the column of text is. All of it in css pixels. */
  fit(w: number, h: number, words: number): void {
    this.tall = w < h * 0.85;
    this.high = h;
    this.broad = w;
    this.renderer.setPixelRatio(
      Math.min(fitting(w, h, this.tall ? 2 : 1.75), this.ratio),
    );
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const y = Math.tan((this.camera.fov * Math.PI) / 360) * 10;
    this.half.set(y * this.camera.aspect, y, 0);
    this.col = (words / h) * y;
    const c = this.sun.shadow.camera;
    c.right = -(c.left = -(this.half.x * 1.16 + 1));
    c.top = -(c.bottom = -(y * 1.16 + 1));
    c.updateProjectionMatrix();
    this.scale = this.tall ? 0.46 : ON_PAGE;
    for (const f of this.pool) if (f.here) this.seat(f, true);
  }

  /** Everything that will be played, in order. */
  hear(list: readonly Gesture[]): void {
    this.waiting = [...list];
  }

  /** A bit more text, and where it ended. `clear` is where the words round there end. All of it in css pixels. */
  say(x: number, y: number, clear: number, weight: number): void {
    this.ndc.set((x / this.broad) * 2 - 1, 1 - (y / this.high) * 2);
    this.clear = clear;
    this.flash = Math.min(1.6, this.flash + 0.35 + 0.5 * weight);
    this.wake = 1;
  }
  /** Nobody's writing. */
  hushed(): void {
    this.wake = 0;
  }
  /** Thank you all. */
  dismiss(): void {
    for (const f of this.pool) if (f.here) this.leave(f);
  }
  /** Whether anybody's still in the room. */
  get empty(): boolean {
    return !this.pool.some((f) => f.out.visible);
  }

  /* who's here */

  private make(who: string): Flyer {
    const kit = new Kit(this.env.texture, this.look === "day");
    const f = new Flyer(who, this.orchestra[who]!(kit), kit);
    f.out.traverse((o) => {
      if (o instanceof Mesh)
        o.castShadow = !(o.material as Material).transparent;
    });
    this.scene.add(f.out);
    this.pool.push(f);
    return f;
  }

  private most(who: string): number {
    return this.tall ? 1 : (SEATS[who] ?? 1);
  }

  private find(who: string, line: number, lead: boolean): Flyer | null {
    if (!this.orchestra[who]) return null;
    const all = this.pool.filter((f) => f.who === who);
    if (lead) {
      /* The tune comes from next to the words. Whoever has it keeps it, and
         otherwise it's somebody new, because the ones who are here would have
         to cross the page to get there. */
      const now =
        all.find((f) => f.leads && f.here) ?? all.find((f) => !f.here);
      if (now) return now;
    }
    const mine = lead ? all : all.filter((f) => !f.leads || !f.here);
    const free = mine.filter((f) => f.line < 0);
    // Whoever's already here and has a hand free, then someone new, then whoever has been on the longest.
    const here = free
      .filter((f) => f.here)
      .sort((a, b) => (line < 0 ? b.last - a.last : a.last - b.last));
    if (line < 0 && here[0]) return here[0];
    if (line >= 0 && here[0] && this.clock - here[0].last > 0.3) return here[0];
    const away = free.find((f) => !f.here);
    if (away) return away;
    // A phone hasn't the room for sections. One of each there.
    if (mine.length < this.most(who)) return this.make(who);
    return here[0] ?? mine.sort((a, b) => a.last - b.last)[0] ?? null;
  }

  /** `ago`: how late this is. Not nought when you've been in another tab. */
  private play(g: Gesture, ago: number): void {
    const at = this.clock - Math.max(0, ago);
    if (g.type === "damp") {
      for (const f of this.pool)
        if (f.here) {
          f.until = Math.min(f.until, at + g.over * 0.4);
          f.last = Math.min(f.last, at - 0.6);
          f.line = -1;
          f.rig.rest?.();
        }
      this.lines.clear();
      return;
    }
    const line = g.hint?.["line"] ?? -1;
    if (g.art === "lean") return;
    const was = line >= 0 ? this.lines.get(line) : undefined;
    const who = g.who;
    if (was && (g.art === "off" || was.who !== who)) {
      was.line = -1;
      was.until = Math.min(was.until, at);
      was.rig.rest?.();
      this.lines.delete(line);
    }
    if (g.art === "off" || !who || (ago > 0.5 && at + g.hold < this.clock))
      return;
    const f =
      was && was.who === who ? was : this.find(who, line, g.role === "lead");
    if (!f) return;
    if (!f.here) {
      f.leads = g.role === "lead";
      this.arrive(f);
    }
    if (line >= 0) {
      if (f.line >= 0 && f.line !== line) this.lines.delete(f.line);
      f.line = line;
      this.lines.set(line, f);
      f.until = at + g.hold;
    }
    f.last = at;
    this.strike(f, g);
  }

  private strike(f: Flyer, g: Note): void {
    f.rig.hit({
      midi: g.midi,
      vel: g.vel,
      hold: g.hold,
      art: g.art ?? "pluck",
    });
    f.lit = Math.max(f.lit, 0.45 + 0.75 * g.vel);
    f.nod.v += (0.5 + 1.1 * g.vel) * (g.midi % 2 < 1 ? 1 : -1);
    f.leads = g.role === "lead";
    if (!f.leads) return;
    /* One of them has the tune. Whoever had it goes and joins the others. */
    for (const o of this.pool)
      if (o !== f && o.leads) {
        o.leads = false;
        if (!o.here) continue;
        /* Unless there's one of them there already. */
        if (this.pool.some((p) => p !== o && p.here && p.who === o.who))
          this.leave(o);
        else this.seat(o);
      }
    /* It goes for the word it's playing, harder the more there is of it. */
    const at = this.pen(f.at.z);
    const to = at.sub(f.at).setZ(0).normalize();
    f.v.addScaledVector(to, 1.1 + 2.4 * g.vel);
    f.size.v += 1.2 + 2.6 * g.vel;
  }

  /** Where the writing is, this far back. */
  private pen(z: number): Vector3 {
    const k = (10 - z) / 10;
    return V(this.ndc.x * this.half.x * k, this.ndc.y * this.half.y * k, z);
  }

  /** Next to the line that's being written: off the end of it, or under it where there's no off the end. */
  private beside(f: Flyer): void {
    const z = 0.35;
    const k = (10 - z) / 10;
    const unit = this.high / (2 * this.half.y * k);
    const r = f.rig.reach * this.scale * 1.05;
    const pen = this.pen(z);
    const wide = this.half.x * k;
    const x = (this.clear + APART) / unit - wide + r * 0.72;
    if (!this.tall && x < wide - r * 0.6)
      f.to.set(
        x,
        Math.min(
          this.half.y * k - r * 1.1,
          Math.max(-this.half.y * k + r * 0.7, pen.y - 0.12),
        ),
        z,
      );
    else {
      const y = pen.y - 0.35 - r * 0.8;
      f.to.set(
        Math.max(-wide + r * 0.7, Math.min(wide - r * 0.7, pen.x + 0.2)),
        Math.max(-this.half.y * k + r * 0.6, y),
        z,
      );
    }
    f.moves = this.clock + 9;
  }

  private arrive(f: Flyer): void {
    if (this.tall) {
      const here = this.pool.filter((o) => o.here && !o.leads);
      if (here.length >= HANDFUL)
        this.leave(here.sort((a, b) => a.last - b.last)[0]!);
    }
    if (f.leads) this.beside(f);
    else this.seat(f, true);
    f.at.copy(f.to);
    // Already moving, away from the words.
    f.v.set(Math.sign(f.to.x) * 0.9, 0.5, 0.6);
    f.come();
  }
  private leave(f: Flyer): void {
    if (f.line >= 0) this.lines.delete(f.line);
    f.line = -1;
    f.go();
  }

  /** Somewhere to be: near home, out of the way of the words, and not where someone else is. */
  private seat(f: Flyer, fresh = false): void {
    const [hx, hy, hz] = HOME[f.who] ?? [0.5, 0, 0.2];
    const others = this.pool.filter((o) => o !== f && o.here);
    let best = -Infinity;
    const side = this.half.x - this.col;
    const reach = f.rig.reach * this.scale;
    /* They'd have to go behind the words to change sides. */
    const mine = fresh ? 0 : Math.sign(f.at.x);
    for (let i = 0; i < 40; i++) {
      const z = this.tall
        ? -0.7 + Math.random() * 0.8
        : f.leads
          ? 0.9
          : -0.75 + Math.random() * 1.1;
      // Further back you can see more of the room.
      const wide = (10 - z) / 10;
      let x: number,
        y: number,
        off = 0;
      if (this.tall) {
        // A phone has no sides. They're under what's been written so far, and when that's the whole screen, behind it.
        const floor = -0.82,
          top = Math.max(floor, this.ndc.y - 0.1 - reach / this.half.y);
        x = (Math.random() - 0.5) * 1.5 * this.half.x * wide;
        y = (floor + Math.random() * (top - floor)) * this.half.y * wide;
      } else {
        const s = mine || (Math.random() < 0.5 ? -1 : 1);
        // Its own side, unless that one's full.
        if (s !== Math.sign(hx)) off = 0.5;
        off +=
          0.45 *
          Math.max(
            0,
            others.filter((o) => Math.sign(o.to.x) === s).length -
              others.length / 2,
          );
        // All of it on the screen, and none of it on the words.
        const near = Math.min(0.6, reach / side),
          far = Math.max(near + 0.1, 1 - (0.5 * reach) / side);
        const u = near + (far - near) * Math.random();
        x = s * (this.col + side * u) * wide;
        y =
          Math.min(0.8, Math.max(-0.62, hy + (Math.random() - 0.5) * 1.2)) *
          this.half.y *
          wide *
          (1 - 0.22 * reach * 0.5);
      }
      let score = -off - Math.abs(z - hz) * 0.1 + Math.random() * 0.2;
      for (const o of others) {
        const d =
          Math.hypot(
            o.to.x / (10 - o.to.z) - x / (10 - z),
            o.to.y / (10 - o.to.z) - y / (10 - z),
          ) * 10;
        score -=
          Math.max(0, (f.rig.reach + o.rig.reach) * this.scale - d) *
          (f.leads || o.leads ? 3 : 2);
      }
      if (score > best) {
        best = score;
        f.to.set(x, y, z);
      }
    }
    f.moves = this.clock + 1.8 + Math.random() * 3.6;
  }

  /* drawing */

  /** One step of everything. */
  draw(dt: number, passed = dt): void {
    const heard = this.now();
    this.clock += passed;
    while (this.waiting.length > 0 && this.waiting[0]!.at <= heard) {
      const g = this.waiting.shift()!;
      this.play(g, heard - g.at);
    }
    const t = this.clock;

    let count = 0;
    /* Nobody goes while there's still something to say. It only ever grows. */
    if (!this.wake && t > this.door) {
      const over = (f: Flyer): number =>
        t -
        (f.line >= 0
          ? f.until + 0.12
          : Math.max(f.until + 1, f.last + (STAYS[f.who] ?? 1.5)));
      const next = this.pool
        .filter((f) => f.here && over(f) > 0)
        .sort((a, b) => over(b) - over(a))[0];
      if (next) {
        this.leave(next);
        this.door = t + 0.07;
      }
    }
    for (const f of this.pool) {
      if (!f.out.visible) continue;
      count += f.here ? 1 : 0;
      f.lead +=
        ((f.leads && f.here ? 1 : 0) - f.lead) * (1 - Math.exp(-dt * 3));
      if (f.leads && f.here) this.beside(f);
      else if (f.here && t > f.moves) this.seat(f);
      this.fly(f, dt, t);
    }

    this.flash *= Math.exp(-dt * 4.5);
    this.lit +=
      ((this.wake ? 1 : count > 0 ? 0.8 : 0.06) * (0.75 + 0.35 * this.flash) -
        this.lit) *
      (1 - Math.exp(-dt * 9));
    /* Whoever has the tune is right next to it. Not too close. */
    this.lampTo.copy(this.pen(1.9));
    this.lamp.lerp(this.lampTo, 1 - Math.exp(-dt * 7));
    this.word.position.copy(this.lamp);
    this.word.intensity = 25 * this.lit;

    if (this.lull?.on) return;
    /* Shadows this soft can be a frame behind, and that's half the work. */
    this.renderer.shadowMap.needsUpdate = this.odd = !this.odd;
    this.camera.updateMatrixWorld();
    this.renderer.render(this.scene, this.camera);
  }
  private odd = false;

  private readonly e = new Euler();
  private readonly pullV = new Vector3();
  private fly(f: Flyer, dt: number, t: number): void {
    f.step(dt, t);
    const s = f.seed;
    const p = this.pullV.copy(f.to);
    const drift = f.leads ? 0.12 : 0.36;
    p.add(
      V(
        Math.sin(t * 0.9 + s) * 0.42 * drift,
        (Math.sin(t * 1.15 + s * 2) * 0.4 + Math.sin(t * 2.1 + s) * 0.07) *
          drift,
        Math.sin(t * 0.7 + s * 3) * 0.9 * drift,
      ),
    );
    let hurry = false;
    if (!f.leads) {
      /* The writing comes down a phone and they back away from it, as far as there is to go. */
      if (this.tall)
        p.y = Math.max(
          -0.96 * this.half.y,
          Math.min(
            p.y,
            this.ndc.y * this.half.y - 0.3 - f.rig.reach * this.scale * 0.8,
          ),
        );
      if (this.yield(f, p)) hurry = true;
    }
    const keen = f.leads;
    f.v
      .addScaledVector(p.sub(f.at), dt * (keen ? 60 : hurry ? 26 : 4.2))
      .multiplyScalar(Math.exp(-dt * (keen ? 11 : hurry ? 7 : 2.5)));
    f.at.addScaledVector(f.v, dt);
    f.out.position.copy(f.at);
    f.out.scale.setScalar(
      Math.max(0.0001, f.size.x) * (1 + 0.16 * f.lead) * this.scale,
    );

    const [px, py, pz] = POSE[f.who] ?? [0, 0, 0];
    const flip =
      Math.sign(f.at.x || 1) !== Math.sign((HOME[f.who] ?? [f.at.x || 1])[0]!)
        ? -1
        : 1;
    // It leans into where it's going, and nods at what it plays.
    this.e.set(
      px - f.v.y * 0.16 + Math.sin(t * 0.7 + s) * 0.07 + f.nod.step(dt) * 0.35,
      py * flip +
        f.v.x * 0.16 +
        Math.sin(t * 0.5 + s * 1.7) * 0.16 +
        f.spin.step(dt),
      pz - f.v.x * 0.24 + Math.sin(t * 0.6 + s * 2.3) * 0.07 + f.nod.x * 0.2,
    );
    f.turn.rotation.copy(this.e);

    f.lit += ((f.line >= 0 ? 0.55 : 0.3) - f.lit) * (1 - Math.exp(-dt * 2.4));
    /* By day everybody's lit already. */
    const shine =
      this.look === "day"
        ? 0.82 + 0.22 * f.lit
        : 0.16 + f.lit * (0.62 + 0.5 * f.lead);
    for (const m of f.kit.skins) m.envMapIntensity = shine;
  }

  /** Out of the way of whoever has the tune. */
  private yield(f: Flyer, p: Vector3): boolean {
    let moved = false;
    for (const o of this.pool) {
      if (!o.leads || !o.here || o === f) continue;
      const room = (f.rig.reach + o.rig.reach) * this.scale * 0.95;
      const dx = p.x - o.at.x;
      const dy = p.y - o.at.y;
      const d = Math.hypot(dx, dy) || 0.01;
      if (d > room) continue;
      p.x += Math.max(0.2, dx / d) * (room - d);
      p.y += (dy / d) * (room - d);
      moved = true;
    }
    return moved;
  }
}
