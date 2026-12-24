import { makeBed, type BedDay } from "../bed";
import {
  look,
  pick,
  project,
  projectSky,
  Rail,
  reach,
  shotAt,
  somewhere,
  SWITCH,
  turned,
  type Camera,
  type Place,
} from "../place/camera";
import { layGarden } from "../place/garden";
import { dyeOf, HOUR, later, lightAt } from "../place/hours";
import { SIGN_FONT } from "../place/signs";
import type { Heard, StartBed } from "../view";
import { Pace, qualityOf } from "./pace";
import { breath, canopyHeight, KINDS, plant } from "./plant";
import { renderer, type Hand, type Moment, type Renderer } from "./render";

/** Seconds without a hand on it before it starts to take things easy. */
const DOZE = 20;
/** And between frames then: the wind doesn't need more. */
const DOZING = 1 / 24;
/** How tall the grass stands in the flat graph. */
const FLAT = shotAt(0, 0, { weeks: 53, aspect: 1.6 }).grow;
/** A hand's share of the picture's height, and what that may be in patches. */
const PALM = 0.11;
const PALMS = [0.42, 1.6] as const;
/**
 * How much of its weight a hand that's come to rest leaves on the grass. Down
 * among the blades it goes on holding them apart, or there'd be no looking
 * through.
 */
const RESTING = [0.65, 0.3] as const;

export const start: StartBed = (setup) => {
  const { canvas } = setup;
  const bed = makeBed(setup.accounts);
  const weeks = Math.max(1, bed.weeks);
  const still = setup.still ?? null;
  const byPatch = new Map(bed.days.map((d) => [d.week * 7 + d.weekday, d]));

  let rail = new Rail("today", weeks - 1, weeks, still !== null);
  let hour = HOUR;
  let haste: (hour: number) => number = () => 1;
  const dye = dyeOf();

  // it's planted before it's anywhere, and will fill the window when it is
  const width = () => canvas.clientWidth || innerWidth;
  const height = () => canvas.clientHeight || innerHeight;
  const tall = (week: number, weekday: number) =>
    canopyHeight(byPatch.get(week * 7 + weekday)?.growth ?? 0);
  /** How high the seed heads stand, on the days that have any. */
  const heads = (week: number, weekday: number) => {
    const h = tall(week, weekday);
    return h > 0.35 ? h * camera.grow : 0;
  };
  const place = (aspect: number): Place => ({
    weeks,
    aspect,
    tall,
    flat: rail.height < 1 ? flat() : undefined,
  });
  const flat = () => {
    const at = setup.flat?.();
    if (!at) return undefined;
    const h = height();
    return { x: at.x / h, y: at.y / h, size: at.size / h };
  };
  /** How far you've dragged yourself round, and how far it's got. */
  const round = { yaw: 0, pitch: 0, toYaw: 0, toPitch: 0 };
  const lookNow = (aspect = width() / height()): Camera => {
    const where = place(aspect);
    // the flat graph has only the one side
    const k = Math.min(1, rail.height);
    return look(
      turned(
        shotAt(rail.height, rail.week, where),
        { yaw: round.yaw * k, pitch: round.pitch * k },
        where,
      ),
      aspect,
    );
  };

  const quality = qualityOf();
  const pace = new Pace(
    Math.min(devicePixelRatio || 1, quality.ratio),
    still !== null,
  );
  let camera = lookNow();
  let draws: Renderer | null = null;
  let over = false;
  /**
   * On the way down out of the flat graph the days get up one after another.
   * They're never shorter than they were in it.
   */
  let risen = 1;
  let falling = 0;
  /** Flat until it's told to open: the squares are grass before they move. */
  let held = false;
  /** Between `begin` and `rest`. */
  let seen = false;
  let clock = still ?? 20;
  /** A held bed is only drawn when something about it changed. */
  let stale = true;
  let idle = 0;
  let last = 0;
  let cpu = 0;
  let gap = 16.7;

  // ---- what's touched, lit and standing ----

  const hand = {
    x: 0,
    z: -99,
    wasX: 0,
    wasZ: -99,
    vx: 0,
    vz: 0,
    weight: 0,
    on: false,
  };
  let touched = -1;
  /** Under the pointer. */
  let under: BedDay | null = null;
  const lit = { week: 0, weekday: 0, much: 0 };
  const stands = KINDS.map(() => 1);

  const wake = () => {
    stale = true;
    idle = 0;
  };

  const touch = (x: number, y: number) => {
    const at = reach(
      camera,
      x / width(),
      y / height(),
      place(width() / height()),
    );
    if (!at) return;
    const now = performance.now();
    const dt = Math.max(0.008, (now - touched) / 1000);
    if (hand.on && dt < 0.25) {
      hand.vx += ((at[0] - hand.x) / dt - hand.vx) * 0.4;
      hand.vz += ((at[1] - hand.z) / dt - hand.vz) * 0.4;
    } else {
      // set down somewhere new, not dragged there
      hand.vx = hand.vz = 0;
      [hand.wasX, hand.wasZ] = at;
    }
    touched = now;
    [hand.x, hand.z] = at;
    hand.on = true;
    // the still one has no hand in it
    if (still === null) wake();
  };

  const away = () => {
    const { eye } = camera;
    return Math.hypot(eye[0] - hand.x, eye[1], eye[2] - hand.z);
  };
  /** A hand's width where it is, in patches. */
  const palm = () => away() * camera.tanY * 2 * PALM;

  /** Moves the grass on, under the hand if there is one. */
  const press = (dt: number) => {
    const moving = performance.now() - touched < 120;
    const resting = RESTING[camera.eye[1] < 1.6 ? 0 : 1];
    hand.weight +=
      ((moving ? 1 : resting) - hand.weight) *
      (1 - Math.exp(-dt * (moving ? 14 : 2)));
    const held: Hand | null = hand.on
      ? {
          from: [hand.wasX, hand.wasZ],
          to: [hand.x, hand.z],
          radius: Math.min(PALMS[1], Math.max(PALMS[0], palm())),
          weight: hand.weight,
          heads: heads(Math.floor(hand.x), Math.floor(hand.z)),
        }
      : null;
    draws?.step(dt, held);
    hand.wasX = hand.x;
    hand.wasZ = hand.z;
  };

  const moment = (
    c: Camera,
    dt: number | null = null,
    grown = risen,
    least = Math.min(1, FLAT / c.grow),
  ): Moment => ({
    camera: c,
    light: lightAt(hour, { aspect: c.tanX / c.tanY }),
    dye,
    clock,
    wind: 1,
    lit,
    stands,
    grown,
    least,
    dt,
  });

  /** Eases whatever's on its way somewhere. Says whether anything still is. */
  const settle = (dt: number): boolean => {
    const day = under;
    const k = still === null ? 1 - Math.exp(-dt * 9) : 1;
    if (day && (lit.week !== day.week || lit.weekday !== day.weekday)) {
      // it goes out where it was before it comes on somewhere else
      if (lit.much < 0.3 || still !== null) {
        lit.week = day.week;
        lit.weekday = day.weekday;
        lit.much = still === null ? 0 : 1;
      } else lit.much *= 1 - k * 2 * (1 - k);
    } else lit.much += ((day ? 1 : 0) - lit.much) * k;
    return Math.abs((day ? 1 : 0) - lit.much) > 0.01;
  };

  /** Eases the way you're facing. Says whether it's still turning. */
  const wheel = (dt: number): boolean => {
    const [y, p] = [round.toYaw - round.yaw, round.toPitch - round.pitch];
    if (Math.abs(y) + Math.abs(p) < 1e-4) return false;
    const k = still !== null ? 1 : 1 - Math.exp(-dt * 11);
    round.yaw += y * k;
    round.pitch += p * k;
    return true;
  };

  const heard = (dt: number): Heard => {
    // what the lens is on, and as far again to either side of it
    const [x, , z] = camera.target;
    const side = Math.min(12, camera.focus * camera.tanX);
    const [left, here, right] = [-1, 0, 1].map((k) =>
      draws
        ? draws.gustAt(
            x + camera.right[0] * side * k,
            z + camera.right[2] * side * k,
            clock,
          )
        : 0,
    );
    // past Saturday the numbers go on into next week, and the grass doesn't
    const inBed = hand.x >= 0 && hand.x < weeks && hand.z >= 0 && hand.z < 7;
    const day = inBed
      ? byPatch.get(Math.floor(hand.x) * 7 + Math.floor(hand.z))
      : undefined;
    const most = day ? day.split.indexOf(Math.max(...day.split)) : 0;
    const [u] = project(camera, [hand.x, 0, hand.z]);
    const grown = day && day.growth > 0;
    return {
      dt,
      hour,
      gust: here,
      gustPan: Math.max(-1, Math.min(1, (right - left) * 1.6)),
      altitude: Math.min(1, Math.max(0, (camera.eye[1] - 0.8) / 14)),
      hand: hand.on
        ? {
            speed: Math.hypot(hand.vx, hand.vz) / palm(),
            on: grown ? "grass" : inBed ? "soil" : "stubble",
            near: Math.min(1, camera.focus / away()),
            pan: Math.max(-1, Math.min(1, u * 2 - 1)),
            height: Math.min(1, tall(Math.floor(hand.x), Math.floor(hand.z))),
            density: grown ? 0.35 + 0.65 * day.growth : 0,
            stiffness: KINDS[Math.max(0, most) % KINDS.length].stiff,
          }
        : null,
    };
  };

  // ---- the loop ----

  let frame = 0;
  const run = () => {
    if (!frame && !over && draws && seen) frame = requestAnimationFrame(tick);
  };
  const tick = (now: number) => {
    frame = 0;
    if (over || !draws || !seen) {
      last = 0;
      return;
    }
    run();
    const real = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60;
    if (idle > DOZE && !rail.moving && real < DOZING) return;
    const [w, h] = [width(), height()].map((v) =>
      Math.max(16, Math.round(v * pace.ratio)),
    );
    const resized = canvas.width !== w || canvas.height !== h;
    /* With something else busy on the card a browser goes on taking frames, and
       a new size waits for all of them: a third of a second of nothing. So it's
       only asked for once there are none. */
    if (draws.behind(resized ? 0 : undefined)) return;
    if (still !== null && !stale && !resized) return void (last = now);
    if (last && idle < DOZE) gap += (now - last - gap) * 0.05;
    last = now;
    stale = false;
    idle += real;

    const began = performance.now();
    if (!held) rail.step(real);
    if (risen < 1) {
      if (rail.height > 0) falling += real;
      // and if somebody takes over halfway, the rest get up by themselves
      risen = Math.min(
        1,
        Math.max(risen, rail.height, (falling - SWITCH.on) / 1.5),
      );
    }
    if (settle(real) || rail.moving || wheel(real)) stale = true;
    camera = lookNow();
    if (resized) [canvas.width, canvas.height] = [w, h];
    const dt = still === null ? Math.min(real, 1 / 20) : 0;
    clock += dt;
    // The day starts going by once it's open, and waits while somebody has the sun.
    if (dt && !sun && !leaving && rail.height > 0.99)
      hour = later(hour, dt * haste(hour));
    if (began - touched > 120) {
      hand.vx *= 0.8;
      hand.vz *= 0.8;
    }
    if (dt) press(dt);
    draws.draw(moment(camera, still === null ? real : null));
    const gpu = draws.gpu();
    if (idle < DOZE) pace.note(gpu, gap, rail.moving);
    // dozing there's no gap to go by, so only sharper if there's surely room
    else if (gpu !== null) pace.note(Math.min(gpu, 16), 1000 / 60, false);
    if (still === null) setup.onFrame?.(heard(real));
    cpu += (performance.now() - began - cpu) * 0.05;
    for (const done of waiting.splice(0)) requestAnimationFrame(done);
  };
  /** Told a frame after there's one on the screen. */
  const waiting: FrameRequestCallback[] = [];

  // ---- getting going ----

  const gone = () => new Error("the bed was cleared away before it grew");
  const lost = () => {
    if (over) return;
    draws = null;
    setup.onGone?.();
  };
  canvas.addEventListener("webglcontextlost", lost);
  /**
   * The card builds what it needs for a pass the first time it draws one, and
   * that's a long frame. So it draws them all small where nobody's looking: the
   * flat graph, the evening and the night.
   */
  const rehearse = async (made: Renderer) => {
    for (const [up, at] of [
      [0, HOUR],
      [1, HOUR],
      [1, 21.5],
    ]) {
      await breath();
      if (over) return;
      const now = [rail.height, hour] as const;
      // standing in an upright window, the signs are another set
      const tall = up && width() / height() < 0.9;
      [canvas.width, canvas.height] = tall ? [100, 160] : [160, 100];
      [rail.height, hour] = [up, at];
      made.draw(moment(lookNow(canvas.width / canvas.height), null, 1));
      [rail.height, hour] = now;
    }
    made.rinse();
  };
  const ready = (async () => {
    // the signs are painted once, so the typeface has to be there first
    const type = Promise.race([
      document.fonts.load(`700 80px ${SIGN_FONT}`, "today 1234"),
      new Promise((done) => setTimeout(done, 800)),
    ]).catch(() => null);
    // a piece at a time: somebody's on the page while this is going on
    await breath();
    const garden = layGarden(bed);
    await breath();
    const planting = await plant(bed, garden, quality.thin);
    await breath();
    const made = await renderer(canvas, bed, planting, garden, quality);
    await type;
    if (over) {
      made.dispose();
      throw gone();
    }
    await rehearse(made);
    if (over) {
      made.dispose();
      throw gone();
    }
    draws = made;
  })();
  ready.catch(() => {});

  // a held bed has to notice the window changing by itself
  const measure = new ResizeObserver(() => (stale = true));
  measure.observe(canvas);

  // ---- hands ----

  // A mouse going over the grass is a hand in it. Held down it looks round, and
  // the wheel goes in and out. One finger is a hand, two do the rest.

  const off = new AbortController();
  const on = <K extends keyof HTMLElementEventMap>(
    name: K,
    what: (e: HTMLElementEventMap[K]) => void,
    passive = true,
  ) => canvas.addEventListener(name, what, { signal: off.signal, passive });
  const fingers = new Map<number, [number, number]>();
  let sun: { x: number; hour: number } | null = null;
  let down = { at: 0, x: 0, y: 0 };
  let dragging = false;
  /** This press went somewhere, or wasn't the only one. */
  let roamed = false;
  /** On its way back to the flat graph, so nobody's steering. */
  let leaving = false;
  /** A tapped day stays up long enough to read. */
  let lingering = 0;

  const show = (day: BedDay | null, x: number, y: number) => {
    if (!day && !under) return;
    if (day !== under) stale = true;
    under = day;
    setup.onPoint?.(day, x, y);
  };
  /** The patch a press or a pointer is on. */
  const spot = (e: PointerEvent) =>
    pick(
      camera,
      e.offsetX / width(),
      e.offsetY / height(),
      place(width() / height()),
    );
  const feel = (e: PointerEvent) => {
    clearTimeout(lingering);
    lingering = 0;
    touch(e.offsetX, e.offsetY);
    // a mouse that's resting there while it opens isn't asking about a day
    if (rail.height < 1) return show(null, 0, 0);
    const at = spot(e);
    show((at && byPatch.get(at[0] * 7 + at[1])) ?? null, e.offsetX, e.offsetY);
  };
  /** Off the grass, and moving something bigger. */
  const steer = () => {
    hand.on = false;
    show(null, 0, 0);
    wake();
    if (dragging) return;
    dragging = true;
    canvas.style.cursor = "grabbing";
  };
  const goRound = (x: number, y: number) => {
    if (leaving) return;
    round.toYaw -= (x / width()) * Math.PI * 1.2;
    // no further than the camera can follow, or it would be slow to come back
    const from = camera.elevation - round.pitch;
    round.toPitch = Math.min(
      1.36 - from,
      Math.max(-0.12 - from, round.toPitch + (y / height()) * 1.7),
    );
  };
  /** In towards what's under the pointer, or the nearest grass, `by` heights. */
  const goIn = (by: number, along = 0) => {
    if (leaving) return;
    const left = 2 - rail.reached;
    let there = 0;
    if (by > 0 && left > 0.01) {
      const to =
        under?.week ?? somewhere(rail.heading, place(width() / height()));
      there = (to - rail.heading) * Math.min(1, by / left);
    }
    rail.slide(by, along + there);
    wake();
  };
  /** The sun itself, not the sky it's in. */
  const onSun = (x: number, y: number): boolean => {
    const { at } = lightAt(hour, { aspect: width() / height() });
    const [u, v, deep] = projectSky(camera, at);
    return (
      deep > 0 &&
      Math.hypot(u * width() - x, v * height() - y) < height() * 0.07 &&
      !pick(camera, x / width(), y / height(), place(width() / height()))
    );
  };

  canvas.style.cursor = "grab";
  on("pointerdown", (e) => {
    // the menu that opens keeps the release to itself
    if (e.button || e.ctrlKey) return;
    if (!fingers.size) roamed = false;
    else roamed = true;
    down = { at: performance.now(), x: e.offsetX, y: e.offsetY };
    fingers.set(e.pointerId, [e.offsetX, e.offsetY]);
    if (onSun(e.offsetX, e.offsetY)) sun = { x: e.offsetX, hour };
    canvas.setPointerCapture(e.pointerId);
    if (e.pointerType !== "mouse" && !sun && fingers.size < 2) feel(e);
  });
  const lift = (e: PointerEvent) => {
    const alone = fingers.delete(e.pointerId) && !fingers.size;
    if (e.type === "pointerup" && alone && !dragging && !sun && !roamed)
      setup.onPress?.(!!spot(e));
    if (!fingers.size) {
      sun = null;
      dragging = false;
      canvas.style.cursor = "grab";
    }
    if (e.pointerType === "mouse" && e.type === "pointerup") return;
    hand.on = false;
    const tap =
      e.type === "pointerup" &&
      performance.now() - down.at < 400 &&
      Math.hypot(e.offsetX - down.x, e.offsetY - down.y) < 12;
    if (tap) lingering = window.setTimeout(() => show(null, 0, 0), 2600);
    // a finger that's up has left as well, and says so
    else if (!lingering) show(null, 0, 0);
  };
  on("pointerup", lift);
  on("pointercancel", lift);
  on("pointerleave", lift);
  on("pointermove", (e) => {
    const was = fingers.get(e.pointerId);
    if (!was) return feel(e);
    const [x, y] = [e.offsetX, e.offsetY];
    roamed ||= Math.hypot(x - down.x, y - down.y) > 11;
    if (sun) {
      const to = sun.hour + ((x - sun.x) / width()) * 14;
      hour = ((to % 24) + 24) % 24;
      wake();
    } else if (fingers.size > 1) {
      const [other] = [...fingers].filter(([id]) => id !== e.pointerId);
      const [a, b] = other[1];
      steer();
      goRound((x - was[0]) / 2, (y - was[1]) / 2);
      const wide =
        Math.hypot(x - a, y - b) - Math.hypot(was[0] - a, was[1] - b);
      goIn((wide / height()) * 2.2);
    } else if (e.pointerType === "mouse") {
      if (!dragging && Math.hypot(x - down.x, y - down.y) < 4) return;
      steer();
      goRound(x - was[0], y - was[1]);
    } else feel(e);
    fingers.set(e.pointerId, [x, y]);
  });
  on(
    "wheel",
    (e) => {
      const unit = e.deltaMode === 1 ? 18 : 1;
      // it has the whole window, so there's no page to give the rest of it to
      e.preventDefault();
      goIn(
        (e.deltaY * unit) / (e.ctrlKey ? -120 : 900),
        (e.deltaX * unit) / 45,
      );
    },
    false,
  );

  return {
    ready,
    bed,
    get hour() {
      return hour;
    },
    get haste() {
      return haste;
    },
    set haste(to) {
      haste = to;
    },
    begin() {
      rail = new Rail("today", weeks - 1, weeks, still !== null);
      rail.open();
      Object.assign(round, { yaw: 0, pitch: 0, toYaw: 0, toPitch: 0 });
      Object.assign(hand, { on: false, weight: 0, vx: 0, vz: 0 });
      hour = HOUR;
      held = still === null;
      risen = held ? 0 : 1;
      falling = 0;
      lit.much = 0;
      under = null;
      sun = null;
      leaving = dragging = false;
      fingers.clear();
      camera = lookNow();
      const first = new Promise<void>((done) => waiting.push(() => done()));
      this.wake();
      return first;
    },
    open() {
      held = false;
      this.wake();
    },
    async close() {
      leaving = true;
      held = false;
      show(null, 0, 0);
      hand.on = false;
      rail.close();
      wake();
      if (still === null)
        await new Promise((done) => setTimeout(done, SWITCH.off * 1000 + 60));
    },
    rest() {
      seen = false;
      cancelAnimationFrame(frame);
      frame = last = 0;
    },
    wake() {
      seen = true;
      wake();
      run();
    },
    rinse: () => draws?.rinse(),
    hand: touch,
    stats() {
      const round = (v: number, n = 100) => Math.round(v * n) / n;
      const gpu = draws?.gpu() ?? null;
      return {
        ...draws?.drawn,
        cpuMs: round(cpu),
        gpuMs: gpu === null ? null : round(gpu),
        frameMs: round(gap, 10),
        pixelRatio: round(pace.ratio),
        size: [canvas.width, canvas.height],
      };
    },
    destroy() {
      if (over) return;
      over = true;
      cancelAnimationFrame(frame);
      canvas.removeEventListener("webglcontextlost", lost);
      off.abort();
      clearTimeout(lingering);
      measure.disconnect();
      draws?.dispose();
      draws = null;
    },
  };
};
