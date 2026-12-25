/**
 * THE PHONE. The tank is in it: which way is down, how hard it is being
 * shaken, and the one question an iPhone wants answered first. Both waters
 * that can feel a phone read it here.
 *
 * It is a chunk of its own, so that a tap made while the water is still on its
 * way counts too.
 *
 * WHO IS ASKED. Not whoever has a `requestPermission`: Chrome has one as well
 * and hands out its events without it. It listens at once, and only where
 * nothing real has arrived in half a second does a tap ask. So a yes from
 * earlier needs no tap, and Android sees no question.
 *
 * THE TAP. iOS only takes the question from inside a touch that ENDS: a finger
 * going down does not count, and Safari never tells the window about a click
 * on something that is not a link or a button.
 *
 * THE SIGNS. Android says what a scale would, up at rest and along with every
 * push. An iPhone says the opposite of both. Which way the phone is turned
 * comes out the same on either, so that is what decides.
 */
interface Askable {
  requestPermission?: () => Promise<string>;
}
type V = [number, number, number];

/** m/s² */
const G = 9.81;
/** Silence for this long means nobody is sending, ms. */
const SILENCE = 500;
/** A finger that went further than this was doing something else, px. */
const SLIP = 12;
/** A hand holding still shakes less than this, m/s². */
const STILL = 1.2;
/** How long the last word on the shaking is good for, ms. */
const STALE = 60;

let open = false;
let askFrom = 0;
let since = 0;
let heard = false;
let asking = false;
let refused = false;
let agreed = false;

/** Unit vector to the ground: x right, y to the top edge, z out of the glass. */
let down: V | null = null;
let turned = false;
/** +1 an iPhone's signs, -1 the standard's, 0 not known yet. */
let sign = 0;
/** Gravity as the accelerometer has it, along the real one, m/s². */
let along = 0;
let sum: V = [0, 0, 0];
let count = 0;
let felt: V = [0, 0, 0];
let feltAt = 0;
let readAt = 0;

const real = (n: number | null | undefined): n is number =>
  typeof n === "number" && Number.isFinite(n);

const onTurn = (e: DeviceOrientationEvent): void => {
  if (!real(e.beta) || !real(e.gamma)) return;
  heard = turned = true;
  const b = (e.beta * Math.PI) / 180;
  const c = (e.gamma * Math.PI) / 180;
  down = [Math.cos(b) * Math.sin(c), -Math.sin(b), -Math.cos(b) * Math.cos(c)];
};

const onMotion = (e: DeviceMotionEvent): void => {
  const all = e.accelerationIncludingGravity;
  if (!all || !real(all.x) || !real(all.y) || !real(all.z)) return;
  heard = true;
  const raw: V = [all.x, all.y, all.z];
  const lin = e.acceleration;
  const own: V | null =
    lin && real(lin.x) && real(lin.y) && real(lin.z)
      ? [lin.x, lin.y, lin.z]
      : null;
  if (turned && down) {
    /* Without the shake it is gravity and nothing else, whichever way it is
       signed. Where the shake isn't told apart, it averages out: a phone
       thrown down at 2 g reads just like one at rest and upside down. */
    const d = down;
    const now = raw.reduce((n, v, i) => n + (v - (own?.[i] ?? 0)) * d[i], 0);
    along += (now - along) * 0.05;
    if (Math.abs(along) > 2) sign = Math.sign(along);
  } else {
    /* No compass, so gravity is whatever stays. WebKit counts the gap between
       two events in seconds and everybody else in milliseconds. */
    sign = e.interval < 1 ? 1 : -1;
    const size = Math.hypot(...raw) || 1;
    const was = down ?? (raw.map((v) => (sign * v) / size) as V);
    const k = down ? 0.065 : 1;
    const now = was.map((v, i) => v + ((sign * raw[i]) / G - v) * k) as V;
    const len = Math.hypot(...now) || 1;
    down = now.map((v) => v / len) as V;
  }
  if (!sign || !down) return;
  const push: V = own
    ? [sign * own[0], sign * own[1], sign * own[2]]
    : [
        sign * raw[0] - G * down[0],
        sign * raw[1] - G * down[1],
        sign * raw[2] - G * down[2],
      ];
  const now = performance.now();
  /* nobody has read it for a while: the water stood still, and what happened
     to the phone meanwhile is over */
  if (now - readAt > 100) count = 0;
  if (!count) sum = [0, 0, 0];
  for (let i = 0; i < 3; i++) sum[i] += push[i];
  count++;
  feltAt = now;
};

const listen = (): void => {
  addEventListener("devicemotion", onMotion, { passive: true });
  addEventListener("deviceorientation", onTurn, { passive: true });
};
const unlisten = (): void => {
  removeEventListener("devicemotion", onMotion);
  removeEventListener("deviceorientation", onTurn);
};

/* ---- the question ---- */

const gates = (): Askable[] => {
  const all: unknown[] = [];
  if (typeof DeviceMotionEvent !== "undefined") all.push(DeviceMotionEvent);
  if (typeof DeviceOrientationEvent !== "undefined")
    all.push(DeviceOrientationEvent);
  return (all as Askable[]).filter((k) => k.requestPermission);
};

let finger: { id: number; x: number; y: number } | null = null;

const onTouch = (e: TouchEvent): void => {
  const t = e.changedTouches[0];
  finger =
    e.touches.length === 1 && t
      ? { id: t.identifier, x: t.clientX, y: t.clientY }
      : null;
};
const onLift = (e: TouchEvent): void => {
  const t = e.changedTouches[0];
  const from = finger;
  finger = null;
  if (!t || !from || t.identifier !== from.id || e.touches.length) return;
  if (Math.hypot(t.clientX - from.x, t.clientY - from.y) > SLIP) return;
  /* a tap on a link is about the link, and the plug is a button */
  if ((e.target as Element | null)?.closest?.("a,button")) return;
  const now = performance.now();
  if (heard || asking || refused || now < askFrom || now - since < SILENCE)
    return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  /* one alert answers for both, but only if both ask in this same touch */
  const asked = gates().map(async (k) => k.requestPermission?.());
  if (!asked.length) return;
  asking = true;
  void Promise.all(asked.map((a) => a.catch(() => ""))).then((said) => {
    asking = false;
    /* neither yes nor no: the next tap may ask again */
    if (!said.includes("granted")) {
      refused ||= said.includes("denied");
      return;
    }
    agreed = true;
    since = performance.now();
    if (!open) return;
    /* WebKit starts the listeners it already has. Asked twice, it starts. */
    unlisten();
    listen();
  });
};
const onShow = (): void => {
  /* a hidden page is sent nothing, and that silence says nothing */
  since = performance.now();
  finger = null;
  asking = false;
  count = 0;
};

/** Listens from now on, and lets a tap ask from `wait` ms on. Safe to call
 * twice. Does nothing on a desk. */
export function openPhone(wait = 0): void {
  if (open || !matchMedia("(pointer: coarse)").matches) return;
  open = true;
  since = performance.now();
  askFrom = since + wait;
  listen();
  addEventListener("touchstart", onTouch, { passive: true });
  addEventListener("touchend", onLift, { passive: true });
  addEventListener("pageshow", onShow);
  document.addEventListener("visibilitychange", onShow);
}

/** The water is gone, so nobody is listening and nobody asks. What was learned
 * about the phone stays, for the next water. */
export function closePhone(): void {
  open = heard = false;
  unlisten();
  removeEventListener("touchstart", onTouch);
  removeEventListener("touchend", onLift);
  removeEventListener("pageshow", onShow);
  document.removeEventListener("visibilitychange", onShow);
}

/* ---- what the water feels ---- */

/** Gravity never leans further than this, so a phone held flat or upside down
 * sloshes hard and still keeps its water. */
const LEAN = 1.05;
/** A shake this hard throws water about, m/s². */
const HARD = 14;
/** ms between two of those. The light on the water swings when it is thrown
 * about, and the page may flash twice a second. */
const APART = 700;
/** What somebody sees who has just said yes: the water swings over this long,
 * s, and is pushed to the low side at this many m/s². */
const HELLO = 0.4;
const NUDGE = 4;

export interface Phone {
  /** Radians the ground is away from the bottom of the screen, to the right
   * if positive. */
  readonly lean: number;
  /** What the water feels beyond gravity, m/s², screen axes, y down: it is
   * thrown the other way from the phone. */
  readonly ax: number;
  readonly ay: number;
  /** 0, or in the one frame a hard shake lands, how hard, up to 1. */
  readonly jolt: number;
  /** Once a frame. */
  step(dt: number): void;
}

export function readPhone(): Phone {
  let hello = 0;
  let side = 1;
  let jolted = -APART;
  const phone = {
    lean: 0,
    ax: 0,
    ay: 0,
    jolt: 0,
    step(dt: number): void {
      const now = performance.now();
      if (count) {
        felt = [sum[0] / count, sum[1] / count, sum[2] / count];
        count = 0;
      } else if (now - feltAt > STALE) felt = [0, 0, 0];
      readAt = now;

      /* the page may have turned since the event, so this happens here */
      const angle =
        screen.orientation?.angle ??
        (window as { orientation?: number }).orientation ??
        0;
      const c = Math.cos((angle * Math.PI) / 180);
      const s = Math.sin((angle * Math.PI) / 180);
      const onScreen = (v: V): [number, number] => [
        v[0] * c - v[1] * s,
        -v[1] * c - v[0] * s,
      ];

      let want = 0;
      if (down) {
        const [x, y] = onScreen(down);
        /* flat on a table there is no down in the glass: keep a floor */
        want = Math.atan2(x, Math.max(0.3, y));
        want = Math.max(-LEAN, Math.min(LEAN, want));
        if (agreed) {
          agreed = false;
          hello = HELLO;
          side = want < 0 ? -1 : 1;
        }
      }
      hello = Math.max(0, hello - dt);
      phone.lean +=
        (want - phone.lean) * (1 - Math.exp(-dt * (hello ? 8 : 24)));

      const size = Math.hypot(...felt);
      const keep = size > STILL ? 1 - STILL / size : 0;
      const [ax, ay] = onScreen(felt);
      phone.ax = ax * keep + (hello ? side * NUDGE : 0);
      phone.ay = ay * keep;
      phone.jolt = 0;
      if (size > HARD && now - jolted > APART) {
        jolted = now;
        phone.jolt = Math.min(1, 0.35 + (size - HARD) / 24);
      }
    },
  };
  return phone;
}
