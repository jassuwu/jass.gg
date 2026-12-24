/* Drives acts against each other. A page is a frame; a hand is a synthetic
 * mouse that does what a browser does, boundary events included, even when the
 * page moves under it and it does not. */
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const EXTRAS = ["wordmark", "agents", "toys", "window", "closer"];
/* which modules make an act's things */
const OWNERS = {
  "better-splitwise": /splitwise/, skills: /skills/, "subway-cursors": /subway/,
  "andrew-dictate": /^dictate/, ass: /^ass-slap/, "aula-f75-max-playground": /^board/, incomerank: /^incomerank/,
  "liquid-glass-cursor": /^liquid-glass/, mojify: /^mojify/, "music-to-my-ai": /^mtma/, "onandemo.js": /^onandemo/,
  quilt: /^quilt/, savemefrom: /^vergil/, wordmark: /^ink-/, agents: /^agents-swarm/, toys: /^toys-fling/,
  situation: /^situation/, curtain: /^curtain/, plane: /^paper-plane/, rewind: /^rewind/, drop: /^drop/,
};
/* The three small sets on the words and the room behind them are one act with
 * two sizes; a test that means the small one says "peek". */
const actOf = (n) => (n === "peek" ? "situation" : n);

class Page {
  static async open(slot = 0, { w = 1280, h = 1300, scale = 0.3, touch = false, quick = false, raw = false, sharp = false } = {}) {
    const f = document.createElement("iframe");
    f.style.cssText = `width:${w}px;height:${h}px;transform:scale(${scale});left:${slot * w * scale}px;top:0`;
    f.allow = "autoplay"; f.src = (touch ? "/?touch" : "/?") + (sharp ? "" : "dpr1") + Math.random().toString(36).slice(2);
    document.body.append(f);
    await new Promise((r) => (f.onload = r));
    const p = new Page(); p.f = f; p.touch = touch; p.hookup();
    if (raw) return p;
    await p.until(() => p.d.querySelectorAll("li[data-acts]").length >= 8, 6000);
    /* the signature has to have dried, or it is a difference of its own */
    if (!quick) { await wait(2200); await p.until(() => p.calm(), 30000); await wait(100); }
    return p;
  }
  hookup() {
    this.w = this.f.contentWindow; this.d = this.w.document; this.x = this.y = 3; this.path = []; this.on = true;
    const loop = () => { if (!this.on) return; this.rest(); this.w.__p && this.sample(); this.w.requestAnimationFrame(loop); };
    loop.__quiet = true; this.w.requestAnimationFrame(loop);
    this.most = 0; this.together = new Set();
  }
  close() { this.on = false; this.f.remove(); }
  async until(fn, ms) { const t = performance.now(); while (performance.now() - t < ms) { if (fn()) return true; await wait(16); } return false; }

  calm() { return !this.w.__p.gl().some((g) => /^ink/.test(g)) && !this.w.__p.rafs().some((g) => /ink|page|Wordmark/.test(g)) && !this.owners().size && !this.d.querySelector(".signing"); }

  /* ---- the hand ---- */
  ev(type, C, el, more = {}) {
    const e = new this.w[C](type, { bubbles: !/enter|leave/.test(type), cancelable: !/enter|leave/.test(type), composed: true, view: this.w, clientX: this.x, clientY: this.y, pointerId: 1, isPrimary: true, pointerType: this.touch ? "touch" : "mouse", button: 0, ...more });
    el.dispatchEvent(e); return e;
  }
  at() { return this.d.elementFromPoint(this.x, this.y) ?? this.d.documentElement; }
  /* boundary events, as a browser sends them with no move at all */
  rest() {
    if ((this.touch && !this.down_) || this.on2) return;
    const cap = this.w.__p.captured; const el = cap?.isConnected ? cap : this.at(); const now = [];
    for (let e = el; e; e = e.parentElement) now.push(e);
    if (now[0] === this.path[0] && now.length === this.path.length) return;
    const was = this.path; this.path = now;
    if (was[0]?.isConnected) this.ev("pointerout", "PointerEvent", was[0]);
    for (const e of was) if (!now.includes(e) && e.isConnected) { this.ev("pointerleave", "PointerEvent", e); this.ev("mouseleave", "MouseEvent", e); }
    this.ev("pointerover", "PointerEvent", now[0]);
    for (const e of [...now].reverse()) if (!was.includes(e)) { this.ev("pointerenter", "PointerEvent", e); this.ev("mouseenter", "MouseEvent", e); }
  }
  move(x, y) { this.x = x; this.y = y; this.rest(); const el = this.w.__p.captured ?? this.at(); const o = this.down_ ? { buttons: 1, button: -1 } : { button: -1 }; this.ev("pointermove", "PointerEvent", el, o); this.ev("mousemove", "MouseEvent", el, o); }
  async glide(x, y, n = 6, gap = 16) { const [a, b] = [this.x, this.y]; for (let i = 1; i <= n; i++) { this.move(a + ((x - a) * i) / n, b + ((y - b) * i) / n); await wait(gap); } }
  down() {
    this.down_ = true; this.rest(); const el = this.at(); this.pressed = el;
    this.ev("pointerdown", "PointerEvent", el, { buttons: 1 });
    const m = this.ev("mousedown", "MouseEvent", el, { buttons: 1, detail: 1 });
    if (!m.defaultPrevented) { const t = el.closest?.("a[href],button,input,[tabindex]"); if (t) t.focus({ preventScroll: true }); else this.d.activeElement?.blur?.(); }
  }
  up() {
    const el = this.w.__p.captured ?? this.at();
    this.ev("pointerup", "PointerEvent", el); this.ev("mouseup", "MouseEvent", el, { detail: 1 });
    this.w.__p.captured = null; this.down_ = false;
    /* a finger has left before its click is made */
    if (this.touch) { for (const e of this.path) if (e.isConnected) this.ev("pointerleave", "PointerEvent", e); this.path = []; }
    if (this.pressed?.isConnected) { let t = el; while (t && !t.contains(this.pressed)) t = t.parentElement; if (t && !t.closest("a[href]")) this.ev("click", "PointerEvent", t, { detail: 1 }); }
  }
  async click(x, y) { this.move(x, y); this.down(); await wait(30); this.up(); }
  /* A picture from somewhere else, let go over the page. It says nothing with a
   * pointer: the hand left the window before it came back with the file. */
  async give(x = 640, y = 500) {
    const { w } = this; const c = document.createElement("canvas"); c.width = c.height = 240; const g = c.getContext("2d"); const f = g.createRadialGradient(120, 120, 10, 120, 120, 120); f.addColorStop(0, "#fd4"); f.addColorStop(1, "#224"); g.fillStyle = f; g.fillRect(0, 0, 240, 240);
    const blob = await new Promise((r) => c.toBlob(r)); const dt = new w.DataTransfer(); dt.items.add(new w.File([await blob.arrayBuffer()], "sun.png", { type: "image/png" }));
    if (!this.touch) { for (const e of this.path) if (e.isConnected) this.ev("pointerleave", "PointerEvent", e); if (this.path[0]?.isConnected) this.ev("pointerout", "PointerEvent", this.path[0]); this.path = []; } this.on2 = true;
    const say = (type) => this.at().dispatchEvent(new w.DragEvent(type, { bubbles: true, cancelable: true, clientX: this.x, clientY: this.y, dataTransfer: dt }));
    this.x = x - 60; this.y = y - 60; say("dragenter"); for (let i = 0; i < 6; i++) { this.x += 10; this.y += 10; say("dragover"); await wait(16); } say("drop"); this.on2 = false;
  }
  /* A link picked up and thrown. Once a drag is on, the page gets no more
   * pointer events until the hand is empty again. */
  async drag(s, dx = 260, dy = 160) {
    const { w } = this; this.move(s.x, s.y); await wait(250); this.move(s.x, s.y); this.down(); await wait(30); const el = this.pressed.closest?.("a"); if (!el) { this.up(); return; } /* something is on top of it */
    const dt = new w.DataTransfer(); const say = (type, to) => { const e = new w.DragEvent(type, { bubbles: true, cancelable: true, clientX: this.x, clientY: this.y, dataTransfer: dt }); to.dispatchEvent(e); return e; };
    this.x += 6; if (say("dragstart", el).defaultPrevented) return;
    this.ev("pointercancel", "PointerEvent", el); this.w.__p.captured = null; for (const e of this.path) if (e.isConnected) this.ev("pointerleave", "PointerEvent", e); this.path = []; this.down_ = false; this.on2 = true;
    for (let i = 0; i < 6; i++) { await wait(16); this.x += dx / 6; this.y += dy / 6; say("dragover", this.at()); }
    say("drop", this.at()); say("dragend", el); this.on2 = false; el.blur();
  }
  key(k, more = {}) {
    const to = this.d.activeElement ?? this.d.body; const o = { key: k, code: k === " " ? "Space" : k, bubbles: true, cancelable: true, ...more };
    to.dispatchEvent(new this.w.KeyboardEvent("keydown", o)); to.dispatchEvent(new this.w.KeyboardEvent("keyup", o));
  }

  /* ---- the doors ---- */
  spot(name) {
    const d = this.d; let el;
    if (name === "wordmark") el = d.querySelector("svg.sig");
    else if (name === "agents") el = [...d.querySelectorAll("header span")].find((e) => e.textContent === "agents" && !e.closest("[aria-hidden]"));
    else if (name === "toys") el = d.querySelector("#toys h2 span span");
    else if (name === "window") el = d.querySelector("[data-window] button");
    else if (name === "closer") el = d.querySelector("header .text-accent-quiet");
    else if (name === "situation" || name === "peek") el = [...d.querySelectorAll("header p span")].find((e) => e.textContent === "monitoring the situation");
    else if (name === "rewind") el = d.querySelector("footer > span > time");
    else if (name === "plane") el = d.querySelector('li[data-entry="mojify"] > a');
    else if (name === "curtain" || name === "drop") return { el: d.body, x: 1180, y: 60 };
    else el = d.querySelector(`li[data-entry="${name}"] > a + span`);
    if (!el) return null;
    const r = el.getClientRects()[0]; return { el, x: r.left + Math.min(r.width / 2, 60), y: r.top + r.height / 2 };
  }
  async start(name, door = "click") {
    const s0 = name === "peek" && this.spot(name);
    if (name === "curtain") { this.w.history.replaceState(null, "", this.w.location.pathname + this.w.location.search); this.w.location.hash = "bow"; return; }
    if (name === "plane") return this.drag(this.spot(name));
    if (name === "drop") return this.give();
    /* A rest is somebody arriving. A hand already there after an act is not. */
    if (name === "peek") { door = "dwell"; if (Math.hypot(this.x - s0.x, this.y - s0.y) < 9) { this.move(1240, 1240); await wait(80); } }
    const s = this.spot(name); if (!s) throw new Error(`no ${name}`);
    if (door === "key") { (s.el.closest("[tabindex],button") ?? s.el).focus({ preventScroll: true }); this.key(name === "toys" ? "t" : "Enter"); return; }
    this.move(s.x, s.y);
    if (door === "dwell") return;
    if (name === "toys") { this.down(); await this.glide(s.x + 90, s.y + 70, 6); this.up(); return; }
    this.down(); await wait(30); this.up();
  }

  /* ---- what is there ---- */
  owners() {
    const out = new Set(); const made = this.w.__p.made; const { d } = this;
    const look = (e) => { const by = made.get(e); if (!by) return; for (const [n, re] of Object.entries(OWNERS)) if (re.test(by) && e.localName !== "style" && !e.matches('[role="status"]') && this.w.getComputedStyle(e).display !== "none") out.add(n); };
    for (const e of d.body.querySelectorAll("*")) if (made.has(e)) look(e);
    for (const e of d.documentElement.children) if (e !== d.body && e !== d.head) look(e);
    if (d.querySelector("[data-window][data-open]")) out.add("window");
    /* the two that still live in the cast's own chunk */
    if (d.querySelector("body > div[aria-hidden] > pre")) out.add("mojify");
    if (d.querySelector("body > div.font-machine > svg")) out.add("incomerank");
    return out;
  }
  sample() {
    if (this.w.__p && (this.n = (this.n ?? 0) + 1) % 3) return;
    const f = this.w.__friend?.(); if (f && f.occupied > this.most) this.most = f.occupied;
    /* An act's light may still be going out as the next comes up; a quarter of a second of that is no overlap. */
    const o = this.owners(); const k = o.size > 1 ? [...o].sort().join("+") : ""; if (k !== this.both) { this.both = k; this.bothAt = performance.now(); } else if (k && performance.now() - this.bothAt > 300) this.together.add(k);
  }
  /* The page as served. The window and the signature keep their own time. */
  face() {
    const h = this.d.documentElement.cloneNode(true);
    h.querySelectorAll("[data-window],[data-murmur],script,link[rel=modulepreload]").forEach((e) => e.remove());
    h.querySelectorAll('body > .sr-only[role="status"]').forEach((e) => e.remove());
    h.querySelectorAll("[style=''],[class='']").forEach((e) => { for (const a of ["style", "class"]) if (e.getAttribute(a) === "") e.removeAttribute(a); });
    return h.outerHTML;
  }
  state() {
    const { w, d } = this; const f = w.__friend();
    return { html: this.face(), listeners: w.__p.listeners(), occupied: f.occupied, outs: f.outs, scroll: Math.round(w.scrollY), focus: d.activeElement === d.body ? "body" : d.activeElement?.outerHTML.slice(0, 60), sound: w.__sound(), sources: w.__sound().state === "running" ? w.__p.sources() : [], gl: w.__p.gl(), media: w.__p.media(), rafs: w.__p.rafs().filter((r) => !/^(index|look|gl):|^window/.test(r)), inert: d.querySelector("main").inert, ac: w.__p.acs(), sel: w.getSelection().toString(), css: w.getComputedStyle(d.body).cursor + w.getComputedStyle(d.documentElement).overflow + w.getComputedStyle(d.querySelector("main")).visibility + w.getComputedStyle(d.querySelector("main")).opacity };
  }
  static diff(a, b) {
    const bad = [];
    if (a.html !== b.html) { let i = 0; while (i < a.html.length && a.html[i] === b.html[i]) i++; bad.push(`markup: …${a.html.slice(Math.max(0, i - 30), i + 50)}… is now …${b.html.slice(Math.max(0, i - 30), i + 90)}…`); }
    for (const k of new Set([...Object.keys(a.listeners), ...Object.keys(b.listeners)])) { const n = (b.listeners[k] ?? 0) - (a.listeners[k] ?? 0); if (n > 0 && !/ (window_index|Window):|(click|auxclick|pointerdown)! incomerank|window dragstart paper-plane/.test(k)) bad.push(`listener ${n > 0 ? "+" : ""}${n} ${k}`); }
    for (const k of ["occupied", "outs", "scroll", "focus", "inert", "sel", "css"]) if (a[k] !== b[k]) bad.push(`${k}: ${a[k]} is now ${b[k]}`);
    if (b.sources.length > 0 && b.ac.includes("running")) (bad.sounding = b.sources);
    if (b.media.length) bad.push(`still playing: ${b.media}`);
    if (b.rafs.length) bad.push(`still drawing: ${b.rafs}`);
    return bad;
  }
}

/* The second wave. None of these is a row. */
const NEW = ["situation", "curtain", "plane", "rewind", "drop"];
const ROWS = () => [...new Set(["andrew-dictate", "quilt", "ass", "aula-f75-max-playground", "music-to-my-ai", "onandemo.js", "incomerank", "mojify", "liquid-glass-cursor", "savemefrom", "better-splitwise", "skills", "subway-cursors", "wordmark", "agents", "toys", "window", ...NEW])];
const away = async (p) => { p.rest(); await p.glide(1240, 1240, 4); };
const clean = async (p, base, ms = 2500) => {
  let bad; await p.until(() => { bad = Page.diff(base, p.state()); return !bad.length; }, ms); return bad;
};

/* One act alone: in by a door, out by an exit. */
const EXITS = {
  escape: (p) => p.key("Escape"), tab: (p) => p.key("Tab"),
  press: async (p) => { p.move(1240, 640); p.down(); await wait(30); p.up(); },
  hide: (p) => { Object.defineProperty(p.d, "hidden", { value: true, configurable: true }); Object.defineProperty(p.d, "visibilityState", { value: "hidden", configurable: true }); p.d.dispatchEvent(new p.w.Event("visibilitychange")); setTimeout(() => { delete p.d.hidden; delete p.d.visibilityState; p.d.dispatchEvent(new p.w.Event("visibilitychange")); }, 300); },
  scroll: (p) => { const y = p.w.scrollY; p.w.scrollTo(0, y ? y - 50 : 90); setTimeout(() => p.w.scrollTo(0, y), 700); },
  resize: (p) => { p.f.style.width = "900px"; return wait(900).then(() => { p.f.style.width = "1280px"; }); },
  leave: (p) => away(p), print: (p) => p.w.dispatchEvent(new p.w.Event("beforeprint")),
  enter: (p) => p.key("Enter"), none: () => {},
};
async function solo(p, name, door, exit, { hold = 500, patience = 6000 } = {}) {
  const low = name === "window" || name === "rewind";
  if (exit === "scroll") { p.f.style.height = low ? "1150px" : "900px"; await wait(300); if (low) p.w.scrollTo(0, 999); await wait(200); }
  await p.until(() => p.calm(), 6000);
  if (door === "key") { const s = p.spot(name); (s.el.closest("[tabindex],button") ?? s.el).focus({ preventScroll: true }); }
  const base = p.state(); p.most = 0; p.together.clear();
  const t0 = performance.now(); await p.start(name, door);
  const up = await p.until(() => p.owners().has(actOf(name)), patience); const lit = Math.round(performance.now() - t0);
  if (!up) { p.key("Escape"); await away(p); return { never: true, bad: await clean(p, base) }; }
  await wait(hold);
  const t1 = performance.now(); await EXITS[exit](p);
  const gone = await p.until(() => !p.owners().has(actOf(name)) && !p.w.__friend().occupied, exit === "none" ? 40000 : 3000);
  const out = Math.round(performance.now() - t1);
  const why = gone ? "" : JSON.stringify([[...p.owners()], p.w.__friend()]);
  if (!gone) { p.key("Escape"); await wait(300); }
  await away(p); const bad = await clean(p, base);
  if (exit === "scroll") p.f.style.height = "1300px";
  return { lit, ...(gone ? { out } : { STAYS: why }), ...(bad.length ? { bad } : {}), ...(p.most > 1 ? { most: p.most } : {}), ...(p.together.size ? { together: [...p.together] } : {}) };
}
const slow = (o) => fetch("/__slow", { method: "POST", body: JSON.stringify(o) });
/* B is pressed while A's code is still on the wire. Only B may come up. With
 * no B, the press is on nothing, and nothing may come up. */
async function loading(p, a, b, { ms = 900, door = "click", gap = 200 } = {}) {
  if (b === "scroll" && a === "rewind") { p.f.style.height = "800px"; await wait(60); p.w.scrollTo(0, 9999); await wait(200); }
  const seen = {}; const t0 = performance.now(); p.most = 0; p.together.clear();
  await p.start(a, door); await wait(gap);
  if (b === "escape" || b === "tab") p.key(b === "tab" ? "Tab" : "Escape");
  else if (b === "scroll") { p.f.style.height = "800px"; await wait(30); p.w.scrollTo(0, p.w.scrollY ? 0 : 200); }
  else if (b === "key") {}
  else { const s = b === "nothing" ? { x: 1100, y: 30 } : p.spot(b); if (!p.touch) await p.glide(s.x, s.y, 3); if (b === "toys") await p.start(b); else { p.x = s.x; p.y = s.y; p.down(); await wait(30); p.up(); } }
  while (performance.now() - t0 < ms * 2.5 + 3500) { for (const o of p.owners()) seen[o] ??= Math.round(performance.now() - t0); await wait(30); }
  p.key("Escape"); await wait(900);
  const left = [...p.owners()].join("+") + (p.w.__friend().occupied || "");
  const f = Object.keys(seen).filter((n) => n !== b && n !== "wordmark");
  return { seen, ...(left ? { left } : {}), ...(p.most > 1 ? { most: p.most } : {}), ...(p.together.size ? { together: [...p.together] } : {}), ...(f.length ? { bad: f.map((n) => `${n} came up`) } : {}), fresh: true };
}
/* A is up, the hand goes to rest on B's row, and Escape gives the page back.
 * B was not asked for. */
async function parked(p, a, b, { rest = 200 } = {}) {
  await p.until(() => p.calm(), 6000); await p.start(a); if (!(await p.until(() => p.owners().has(actOf(a)), 9000))) return { never: true };
  await wait(300); const s = p.spot(b); p.move(s.x, s.y); await wait(rest);
  const still = p.owners().has(actOf(a)); p.key("Escape"); let came; await p.until(() => (came = [...p.owners()].find((n) => n === b)), 1800);
  p.key("Escape"); await away(p); await wait(500); return { still, ...(came ? { bad: [`${b} started by itself`] } : {}) };
}
/* Two acts. The press that ends A must not start B; the next one must. Then A
 * again, and B in the same breath as the Escape that ended A. */
async function pair(p, a, b, { hold = 350, patience = 9000 } = {}) {
  const note = {}; await p.until(() => p.calm(), 15000);
  /* the window has no button until it has glass */
  if (a === "window" || b === "window") if (!(await p.until(() => { const w = p.d.querySelector("[data-window] button"); return w && !w.hidden; }, 6000))) return { never: true, glass: "none" };
  /* It takes 0.4 s to shut and hears nothing meanwhile: the last pair may have ended with it. */
  if (a === "window") await wait(600);
  const base = p.state(); p.most = 0; p.together.clear();
  const up = (n) => p.until(() => p.owners().has(actOf(n)), patience);
  const none = (ms = 1500) => p.until(() => !p.owners().size && !p.w.__friend().occupied, ms);
  const press = async (n) => { if (["toys", "curtain", "plane", "peek", "drop"].includes(n)) { await wait(40); await p.start(n); if (n === "toys") p.move(1240, 700); return; } /* or the hand rests on the row it threw over */ const s = p.spot(n); await p.glide(s.x, s.y, 4); aUp = p.owners().has(actOf(a)) && p.w.__friend().occupied > 0; p.down(); await wait(30); p.up(); };
  let aUp = false; await p.start(a); if (!(await up(a))) { note.a = "never"; }
  await wait(hold);
  await press(b); await wait(250);
  note.press = [...p.owners()].join("+") || "none"; const pressedOn = aUp;
  if (p.owners().has(actOf(a)) || p.w.__friend().occupied) { p.key("Escape"); if (!(await none())) note.stuck = [...p.owners()].join("+") + p.w.__friend().occupied; }
  await wait(b === "window" ? 600 : 200);
  await press(b); if (!(await up(b))) note.b = "never";
  await wait(hold); p.key("Escape"); if (!(await none())) note.stuck2 = [...p.owners()].join("+") + p.w.__friend().occupied;
  await wait(b === "window" ? 600 : 120);
  await p.start(a); if (!(await up(a))) note.a2 = "never"; await wait(120);
  p.key("Escape"); await press(b); if (!(await up(b))) note.b2 = "never";
  await wait(hold); p.key("Escape"); if (!(await none())) note.stuck3 = [...p.owners()].join("+") + p.w.__friend().occupied;
  await away(p); p.key("Escape"); p.d.activeElement?.blur?.();
  const bad = await clean(p, base, 4000);
  if (pressedOn && note.press === actOf(b)) bad.push(`the press that ended ${a} started ${b}`);
  return { ...note, ...(bad.length ? { bad } : {}), ...(p.most > 1 ? { most: p.most } : {}), ...(p.together.size ? { together: [...p.together] } : {}) };
}
/* Work through a list in several pages at once; read `window.R` for the rest.
 * T3 gives a tab nobody is looking at frames only while a call is waiting on
 * it. Keep one open (`preview_wait_for` on `#done`), or every act stands still. */
function run(jobs, lanes = 3, opt = {}) {
  const left = [...jobs]; const R = (window.R = { left: jobs.length, out: {}, t0: performance.now() });
  document.querySelectorAll("iframe,#done").forEach((f) => f.remove());
  const lane = async (i) => {
    let p;
    for (let j; (j = left.shift()); ) {
      try { if (!p) p = await Page.open(i, opt); R.out[j[0]] = await j[1](p); } catch (e) { R.out[j[0]] = `broke: ${e.stack?.slice(0, 300)}`; }
      if (p?.w.__p.errors.length) R.out[j[0] + " !"] = p.w.__p.errors.splice(0);
      R.left--;
      const r = R.out[j[0]];
      if (typeof r === "string" || r?.bad?.length || r?.STAYS || r?.fresh) { p?.close(); p = null; }
    }
    p?.close();
  };
  Promise.all(Array.from({ length: lanes }, (_, i) => lane(i))).then(() => { R.done = Math.round((performance.now() - R.t0) / 1000); const i = document.createElement("i"); i.id = "done"; document.body.append(i); });
  return `${jobs.length} jobs`;
}
/* What is worth reading of what has run so far. */
window.POLL = async (from = 0, all) => {
  for (let i = 0; i < 12 && !R.done; i++) await wait(1000);
  const o = []; const es = Object.entries(R.out);
  for (const [k, v] of es.slice(from)) { if (!all && v && typeof v === "object" && !Array.isArray(v) && !v.bad?.length && !v.STAYS && !Object.values(v).includes("never") && !v.never && !v.most && !v.together && !v.stuck && !v.stuck2 && !v.stuck3) continue; o.push(`${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`); }
  return { seen: es.length, left: R.left, done: R.done, o };
};
Object.assign(window, { Page, solo, pair, loading, parked, slow, run, ROWS, EXITS, clean, away, wait });
/* How long Escape holds the page, act by act, with other pages keeping the
 * card busy, and how long the act takes to be gone. */
const cut = (names, n = 4) => async (p) => {
  const out = {};
  for (const a of names) {
    out[a] = [];
    for (let i = 0; i < n; i++) {
      await p.start(a); if (!(await p.until(() => p.owners().has(actOf(a)), 6000))) { out[a].push("never"); continue; }
      await wait(700); const t = performance.now(); p.key("Escape"); const held = Math.round(performance.now() - t);
      await p.until(() => !p.owners().has(actOf(a)), 5000); out[a].push(`${held}/${Math.round(performance.now() - t)}`); await away(p); await wait(250);
    }
  }
  return { ...out, fresh: true };
};
const busy = async (p) => {
  for (let i = 0; i < 2; i++) {
    await p.start("liquid-glass-cursor"); await p.until(() => p.owners().has("liquid-glass-cursor"), 5000);
    for (let k = 0; k < 100; k++) { p.move(400 + 300 * Math.sin(k / 4), 600 + 200 * Math.cos(k / 5)); await wait(50); }
    p.key("Escape"); await wait(200);
  }
  return { fresh: true };
};
const job = {
  solo: (a, door, exit, o) => [`${a} ${door} ${exit}`, (p) => solo(p, a, door, exit, o)],
  pair: (a, b) => [`${a} > ${b}`, (p) => pair(p, a, b)],
};
Object.assign(window, { cut, busy, job });
/* After an act is over, does Enter on a link still follow it? An act that
 * owes itself one click may not take somebody else's. */
async function follows(p, name, { door = "click", exit = "escape", hold = 400 } = {}) {
  await p.until(() => p.spot(name), 5000); await wait(300);   await p.start(name, door); const up = await p.until(() => p.owners().has(actOf(name)), 6000); await wait(hold);
  await EXITS[exit](p); await p.until(() => !p.owners().size, 3000); await wait(300);
  const a = p.d.querySelector('li[data-entry="skills"] > a'); let got = false;
  const see = (e) => { got = !e.defaultPrevented; e.preventDefault(); };
  p.d.addEventListener("click", see); a.focus(); a.dispatchEvent(new p.w.PointerEvent("click", { bubbles: true, cancelable: true, detail: 0 })); p.d.removeEventListener("click", see);
  await away(p); return { ...(up ? {} : { never: true }), ...(got ? {} : { bad: [`Enter on a link did nothing after ${name}`] }), fresh: true };
}
Object.assign(window, { follows, FOLLOWS: (ex = ["escape", "press"]) => ROWS().slice(0, 10).concat("toys", "agents", "wordmark", "window").flatMap((n) => ex.map((x) => [`follows ${n} ${x}`, (p) => follows(p, n, { exit: x })])) });
/* A is asked for and still loading; the hand goes on to B and rests there. B
 * was asked for last, so only B may come. */
async function restB(p, a, b, { door = "click" } = {}) {
  p.most = 0; p.together.clear(); const seen = {}; const t0 = performance.now();
  await p.start(a, door); await wait(60); const s = p.spot(b); await p.glide(s.x, s.y, 3);
  while (performance.now() - t0 < 6000) { for (const o of p.owners()) seen[o] ??= Math.round(performance.now() - t0); await wait(30); }
  p.key("Escape"); await wait(600); await away(p);
  return { seen, ...(p.most > 1 || seen[a] ? { bad: [`most ${p.most}`, ...p.together] } : {}), fresh: true };
}
Object.assign(window, { restB });
/* A whole visit: every act once by its handle, then nothing. What is still
 * busy after `quiet` ms, second by second? */
async function visit(p, { names = ROWS(), hold = 900, quiet = 32000 } = {}) {
  const P = p.w.__p; const heap = () => Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6);
  const o = { heap: [heap()], never: [] }; const base = p.state();
  for (const n of names) {
    await p.until(() => p.spot(n) && !p.owners().size && !p.w.__friend().occupied, 5000); await p.start(n);
    if (!(await p.until(() => p.owners().has(actOf(n)), 8000))) o.never.push(n);
    await wait(hold); p.key("Escape"); await wait(150); await away(p); await wait(150);
  }
  o.heap.push(heap()); o.glMost = P.glMost; o.glMade = P.glMade; o.gl = [P.gl().length]; o.ac = [P.acs()[0]];
  const t0 = performance.now(); let f0;
  while (performance.now() - t0 < quiet) { await wait(1000); if (!f0 && performance.now() - t0 > quiet - 6000) { f0 = { ...P.frameBy }; o.t0 = { ...P.timerBy }; } o.gl.push(P.gl().length); o.ac.push(P.acs()[0]); }
  const more = (a, b) => Object.fromEntries(Object.entries(b).map(([k, n]) => [k, n - (a[k] ?? 0)]).filter(([, n]) => n));
  o.last6s = { frames: more(f0, P.frameBy), timers: more(o.t0, P.timerBy) }; delete o.t0;
  o.gl = o.gl.join(" "); o.ac = o.ac.join(" ").replace(/(\w+)( \1)*/g, (m, w) => `${w}x${m.split(" ").length}`);
  o.left = P.gl(); o.media = P.media(); o.heap.push(heap()); o.lost = P.lost; o.differs = Page.diff(base, p.state()); o.fresh = true;
  return o;
}
Object.assign(window, { visit });
/* The bus goes to sleep when nobody needs it, never under an act, and wakes
 * for the next one by any door. */
async function doze(p) {
  const s = () => p.w.__sound().state; const o = {};
  await p.click(1200, 640); o.gesture = s(); await wait(300); o.after300 = s(); await wait(6500); o.idle = s();
  await p.start("music-to-my-ai"); await p.until(() => p.owners().has("music-to-my-ai"), 6000); const seen = []; for (let i = 0; i < 9; i++) { await wait(1000); seen.push(s() + p.w.__p.sources().length); } o.under = seen.join(" ");
  p.key("Escape"); await away(p); await wait(7000); o.over = s();
  await p.start("savemefrom", "dwell"); await p.until(() => p.owners().has("savemefrom"), 6000); await wait(400); o.dwell = s(); o.dwellSources = p.w.__p.sources().length;
  p.key("Escape"); await away(p); await wait(7000); o.over2 = s();
  await p.start("quilt"); await wait(6500); o.silentAct = s(); p.key("Escape"); await away(p); await wait(7000); o.over3 = s(); o.fresh = true; return o;
}
Object.assign(window, { doze });
/* What an act does without a speaker: `refuse` never starts, `throw` cannot
 * even be made, `stop` goes quiet halfway through. It has to end by itself in
 * the time it takes with one, and leave on Escape. */
async function deaf(p, name, how, most = 45000) {
  const AC = p.w.AudioContext, all = [];
  p.w.AudioContext = how === "throw" ? class { constructor() { throw new Error("no more contexts"); } }
    : class extends AC { constructor(...a) { super(...a); all.push(this); if (how === "refuse") super.suspend(); } resume() { return how === "refuse" || this.shut ? new Promise(() => {}) : super.resume(); } };
  await p.until(() => p.spot(name), 5000); await wait(300); const t0 = performance.now(); await p.start(name);
  const o = {}; if (!(await p.until(() => p.owners().has(actOf(name)), 7000))) return { never: true, fresh: true };
  o.lit = Math.round(performance.now() - t0);
  if (how === "stop") { await wait(600); for (const c of all) { c.shut = true; await c.suspend(); } }
  const t1 = performance.now(); const gone = await p.until(() => !p.owners().size && !p.w.__friend().occupied, most);
  o.itself = gone ? Math.round((performance.now() - t1) / 100) / 10 : `not in ${most / 1000} s`;
  if (!gone) { p.key("Escape"); o.escape = await p.until(() => !p.owners().size, 1500); }
  o.fresh = true; return o;
}
Object.assign(window, { deaf });
window.PEEK = (from = 0, all) => {
  const o = []; const es = Object.entries(R.out);
  for (const [k, v] of es.slice(from)) { if (!all && v && typeof v === "object" && !Array.isArray(v) && !v.bad?.length && !v.STAYS && !Object.values(v).includes("never") && !v.never && !v.most && !v.together && !v.stuck && !v.stuck2 && !v.stuck3) continue; o.push(`${k}: ${typeof v === "string" ? v : JSON.stringify(v)}`); }
  return { seen: es.length, left: R.left, done: R.done, o };
};

/* A press before the cast is here is kept and pressed again when it is. Unless
 * the reader has gone on: `then` is what they did meanwhile. Run with `raw`. */
async function early(p, name, then) {
  const s = p.spot(name); p.x = s.x; p.y = s.y; p.down(); await wait(30); p.up(); await wait(250);
  if (then === "escape") p.key("Escape"); else if (then === "tab") p.key("Tab"); else if (then === "scroll") { p.f.style.height = "800px"; await wait(60); p.w.scrollTo(0, 200); } else if (then === "nothing") { p.x = 1200; p.y = 40; p.down(); await wait(30); p.up(); } else if (then === "finger") { p.x = 1200; p.y = 40; p.down(); p.ev("pointercancel", "PointerEvent", p.at()); p.down_ = false; }
  const waited = p.d.querySelectorAll("li[data-acts]").length; const came = await p.until(() => p.owners().has(actOf(name)), 3500); p.key("Escape");
  return { waited, came, ...(came === (then === "wait") ? {} : { bad: [came ? "came anyway" : "was lost"] }), fresh: true };
}
Object.assign(window, { early });
/* A hand that will not settle. `sweep` crosses every row without resting,
 * `mash` clicks every handle one after another, `dwellpress` presses in the
 * middle of a rest. Whatever happens, one act at most, and the page back. */
const rows = (p) => ROWS().filter((n) => p.spot(n));
async function sweep(p, gap = 60) {
  const base = p.state(); p.most = 0; const seen = new Set(); const look = setInterval(() => p.owners().forEach((o) => seen.add(o)), 30);
  for (let k = 0; k < 2; k++) for (const n of rows(p)) { const s = p.spot(n); await p.glide(s.x, s.y, 3, gap / 3); }
  p.move(1240, 1240); await wait(1500); clearInterval(look);
  const spare = p.w.__p.gl().length; const bad = await clean(p, base, 3000); if (seen.size) bad.push(`came up: ${[...seen]}`);
  return { spare, glMost: p.w.__p.glMost, most: p.most > 1 ? p.most : 0, bad, fresh: true };
}
async function mash(p, gap = 90, door = "mouse") {
  const base = p.state(); p.most = 0; p.together.clear(); const order = [];
  for (const n of rows(p)) { const s = p.spot(n); if (door === "keys") { (s.el.closest("[tabindex],button") ?? s.el).focus({ preventScroll: true }); p.key("Enter"); } else { p.move(s.x, s.y); p.down(); await wait(20); p.up(); } await wait(gap); order.push([...p.owners()].join("+") || "-"); }
  await wait(1500); order.push("then " + ([...p.owners()].join("+") || "-")); p.key("Escape"); await wait(200); await away(p);
  const bad = await clean(p, base, 4000); if (p.together.size) bad.push(...p.together); if (p.most > 1) bad.push(`occupied ${p.most}`);
  return { order: order.join(" "), glMost: p.w.__p.glMost, bad, fresh: true };
}
async function dwellpress(p, n) {
  const base = p.state(); p.most = 0; p.together.clear(); const s = p.spot(n); p.move(s.x, s.y); await wait(330); p.down(); await wait(60); p.up();
  const up = await p.until(() => p.owners().has(actOf(n)), 7000); await wait(900); const still = p.owners().has(actOf(n));
  p.key("Escape"); const gone = await p.until(() => !p.owners().size, 1500); await wait(900); const again = p.owners().has(actOf(n));
  await away(p); const bad = await clean(p, base, 3000); if (!up) bad.push("never came"); if (!gone) bad.push("stayed"); if (again) bad.push("came back"); if (p.most > 1) bad.push(`occupied ${p.most}`);
  return { still, bad };
}
/* Everything that is not a row, and a row, asked for in the same breath. */
async function all(p, row) {
  const base = p.state(); p.most = 0; p.together.clear(); const log = [];
  for (const n of ["wordmark", "agents", "toys", "window", row, "agents", "wordmark", row, "toys"]) { await p.start(n); await wait(140); log.push([...p.owners()].join("+") || "-"); }
  await wait(900); log.push("then " + ([...p.owners()].join("+") || "-")); p.key("Escape"); await wait(200); await away(p);
  const bad = await clean(p, base, 4000); if (p.together.size) bad.push(...p.together); if (p.most > 1) bad.push(`occupied ${p.most}`);
  return { log: log.join(" "), bad, fresh: true };
}
Object.assign(window, { sweep, mash, dwellpress, all });
/* The cast comes on one at a time. A press on somebody who is already on, while
 * the rest are still coming, is one press. Run with `raw`. */
async function between(p, name, gap = 60) {
  p.w.scheduler.yield = () => new Promise((r) => p.w.setTimeout(r, gap));
  const row = p.d.querySelector(`li[data-entry="${name}"]`); let clicks = 0; row.addEventListener("click", () => clicks++);
  await p.until(() => row.hasAttribute("data-acts"), 6000); const s = p.spot(name); p.x = s.x; p.y = s.y; p.down(); await wait(30); p.up();
  const n = p.d.querySelectorAll("li[data-acts]").length; const up = await p.until(() => p.owners().has(actOf(name)), 4000); await wait(1200); const stays = p.owners().has(actOf(name));
  p.key("Escape"); return { registered: n, clicks, up, stays, ...(clicks === 1 && up && stays ? {} : { bad: ["pressed twice"] }), fresh: true };
}
Object.assign(window, { between });
/* The worst a hand can do to the graphics card: play what keeps a spare, then
 * cross every row, stopping on each just long enough to be taken seriously. */
async function hoard(p, gap = 200, rest = 22000, first = ["ass", "toys", "savemefrom", "quilt", "aula-f75-max-playground"]) {
  const P = p.w.__p; const log = [];
  for (const n of first) { await p.start(n); await p.until(() => p.owners().has(actOf(n)), 5000); await wait(120); p.key("Escape"); await wait(60); log.push(P.gl().length); }
  for (let k = 0; k < 2; k++) for (const n of rows(p)) { const s = p.spot(n); p.move(s.x, s.y); await wait(gap); log.push(P.gl().length); }
  const at = P.gl(); p.move(1240, 1240); await wait(1000); const by = {}; for (const g of at) by[g.replace(/:.*/, "")] = (by[g.replace(/:.*/, "")] ?? 0) + 1;
  await wait(rest); return { glMost: P.glMost, lost: P.lost, log: log.join(" "), by, after27s: P.gl(), fresh: true };
}
Object.assign(window, { hoard });
/* A link pressed while an act is up. Does the act end, and is the link
 * followed? The link is the name of a row well away from the act's own. */
async function link(p, name) {
  await p.until(() => p.calm(), 6000); await p.start(name); if (!(await p.until(() => p.owners().has(actOf(name)), 8000))) return { never: true };
  await wait(700); const a = [...p.d.querySelectorAll("li[data-entry] > a")].find((e) => e.parentElement.dataset.entry === (name === "quilt" ? "subway-cursors" : "quilt")) ?? p.d.querySelector("li > a");
  const r = a.getClientRects()[0]; let got = "swallowed"; const see = (e) => { got = e.defaultPrevented ? "stopped" : e.target.closest("a") ? "followed" : "elsewhere"; e.preventDefault(); }; p.d.addEventListener("click", see);
  const x = r.left + 12, y = r.top + r.height / 2; p.move(x, y); const over = p.at().closest("a") ? "link" : p.at().localName; p.down(); await wait(40);
  const cap = p.w.__p.captured ?? p.at(); p.ev("pointerup", "PointerEvent", cap); p.ev("mouseup", "MouseEvent", cap, { detail: 1 }); p.w.__p.captured = null; p.down_ = false; const up = p.at(); let t = up; while (t && p.pressed.isConnected && !t.contains(p.pressed)) t = t.parentElement; if (!p.pressed.isConnected) t = null;
  if (t) p.ev("click", "PointerEvent", t, { detail: 1 }); await wait(50); p.d.removeEventListener("click", see);
  const ended = await p.until(() => !p.owners().has(actOf(name)), 1500); p.key("Escape"); await away(p); await wait(300);
  return { over, click: got, ended, fresh: true };
}
/* Turned on its side, or a phone's bar folding, with an act up. */
async function turn(p, name, w, h, door = "click") {
  /* a phone is shorter than the page: bring the row up first, and let the signature dry */
  await p.until(() => p.calm(), 12000); p.spot(name).el.scrollIntoView({ block: "center" }); await wait(250); const top = p.w.scrollY;
  const base = p.state(); const [W, H] = [p.f.style.width, p.f.style.height]; p.together.clear();
  await p.start(name, door); if (!(await p.until(() => p.owners().has(actOf(name)), 8000))) return { never: true, fresh: true };
  await wait(500); p.f.style.width = `${w ?? parseInt(W)}px`; p.f.style.height = `${h}px`; await wait(900); const stays = p.owners().has(actOf(name)); const errs = p.w.__p.errors.length;
  p.key("Escape"); const gone = await p.until(() => !p.owners().has(actOf(name)), 1500); p.f.style.width = W; p.f.style.height = H; await wait(700); p.w.scrollTo(0, top); const back = p.owners().has(actOf(name)); if (!p.touch) await away(p);
  const bad = await clean(p, base, 3000); if (!gone) bad.push("would not leave"); if (back) bad.push("came back"); if (errs) bad.push("errors"); return { stays, bad };
}
Object.assign(window, { link, turn });
/* A letter dragged off the toys heading ends act A and leaves the hand on some
 * row. How long was the hand there before that row's act began? */
async function dropped(p, a) {
  await p.until(() => p.calm(), 6000); await p.start(a); if (!(await p.until(() => p.owners().has(actOf(a)), 8000))) return { never: true };
  await wait(350); let on, began; const rowAt = () => p.d.elementFromPoint(p.x, p.y)?.closest("li[data-entry]")?.dataset.entry;
  for (const li of p.d.querySelectorAll("li[data-entry]")) li.addEventListener("pointerenter", () => (on = [li.dataset.entry, performance.now()]), true);
  const tick = setInterval(() => { if (on && !began && p.w.__friend().occupied) began = performance.now(); }, 5);
  await p.start("toys"); await wait(1500); clearInterval(tick); const r = { row: rowAt(), entered: on?.[0], after: began && on ? Math.round(began - on[1]) : null, up: [...p.owners()] };
  p.key("Escape"); await away(p); await wait(300); return r;
}
Object.assign(window, { dropped });
/* One pair, slowly, with the clock: when A went, when the press landed, when B came. */
async function clocked(p, a, b) {
  await p.until(() => p.calm(), 6000); const log = []; const t0 = performance.now(); const at = () => Math.round(performance.now() - t0); let was = "";
  const tick = setInterval(() => { const f = p.w.__friend(); const n = [...p.owners()].join("+") + `/${f.occupied}`; if (n !== was) log.push(`${at()} ${(was = n)}`); }, 8);
  await p.start(a); await p.until(() => p.owners().has(actOf(a)), 8000); await wait(350); const s = p.spot(b); await p.glide(s.x, s.y, 4); log.push(`${at()} down on ${p.at().closest("li,[data-window],h2,svg")?.dataset?.entry ?? p.at().localName}`); p.down(); await wait(30); p.up(); log.push(`${at()} up`);
  await wait(900); clearInterval(tick); p.key("Escape"); await wait(200); p.key("Escape"); await away(p); await wait(300); return { log: log.join(" · ") };
}
Object.assign(window, { clocked });
/* Who took an act down, by name: the stack at the moment its canvas left. */
async function whodunit(p, a, b, hold = 1500) {
  await p.until(() => p.calm(), 6000); const P = p.w.Element.prototype, f = P.remove; const log = []; const t0 = performance.now();
  P.remove = function () { if (this.localName === "canvas") log.push(`${Math.round(performance.now() - t0)} ` + new Error().stack.split("\n").slice(2, 7).map((l) => l.trim().replace(/^at /, "").replace(/\(?http.*\/(.*?)\)?$/, "$1")).join(" < ")); return f.call(this); };
  await p.start(a); const up = await p.until(() => p.owners().has(actOf(a)), 8000); log.push(`${Math.round(performance.now() - t0)} up ${up}`); await wait(350);
  if (b) { const s = p.spot(b); await p.glide(s.x, s.y, 4); } const t1 = performance.now(); const gone = await p.until(() => !p.owners().has(actOf(a)), hold); log.push(`${Math.round(performance.now() - t0)} ${gone ? "GONE" : "still up"}`);
  p.key("Escape"); await away(p); P.remove = f; await wait(500); return { log, ...(gone ? { bad: ["ended by itself"] } : {}) };
}
Object.assign(window, { whodunit });
/* A link followed mid-act and then Back, as far as a page can act it out: it is
 * hidden and put away mid-act, comes back, and has to be as served, and alive. */
async function back(p, name) {
  await p.until(() => p.calm(), 9000); const base = p.state(); const o = {}; const as = (v) => { for (const [k, x] of [["hidden", v === "hidden"], ["visibilityState", v]]) Object.defineProperty(p.d, k, { value: x, configurable: true }); p.d.dispatchEvent(new p.w.Event("visibilitychange")); };
  await p.start(name); if (!(await p.until(() => p.owners().has(actOf(name)), 8000))) return { never: true };
  await wait(400); p.w.dispatchEvent(new p.w.PageTransitionEvent("pagehide", { persisted: true })); as("hidden");
  await wait(250); o.away = [...p.owners()].join("+") || "none"; as("visible"); p.w.dispatchEvent(new p.w.PageTransitionEvent("pageshow", { persisted: true })); delete p.d.hidden; delete p.d.visibilityState;
  await away(p); const bad = await clean(p, base, 3000); if (o.away !== "none") bad.push(`put away with ${o.away} up`);
  await p.start(name); if (!(await p.until(() => p.owners().has(actOf(name)), 8000))) bad.push("dead after Back"); await wait(200); p.key("Escape"); await away(p); await wait(300);
  return { ...o, bad };
}
/* The same visit three times over: what does the page weigh after each? */
async function again(p, rounds = 3) {
  const heap = []; const nodes = []; let gl = 0;
  for (let i = 0; i < rounds; i++) { for (const n of ROWS()) { await p.until(() => p.spot(n) && !p.owners().size && !p.w.__friend().occupied, 4000); await p.start(n); await p.until(() => p.owners().has(actOf(n)), 6000); await wait(250); p.key("Escape"); await wait(120); await away(p); await wait(80); } await wait(2500); heap.push(Math.round(performance.memory.usedJSHeapSize / 1e6)); nodes.push(p.d.querySelectorAll("*").length); gl = Math.max(gl, p.w.__p.glMost); }
  return { heap, nodes, gl, lost: p.w.__p.lost, by: p.w.__p.lostBy, fresh: true };
}
Object.assign(window, { back, again });
/* The longest the page stood still on one question to the graphics driver while
 * an act got ready. The shaders are salted, or the driver's cache answers. */
async function asks(p, name) {
  const G = p.w.WebGL2RenderingContext.prototype, src = G.shaderSource, get = G.getProgramParameter; const o = { n: 0, worst: 0, first: null };
  G.shaderSource = function (s, t) { return src.call(this, s, `${t}\n// ${Math.random()}`); };
  G.getProgramParameter = function (q, k) { const t = performance.now(); const r = get.call(this, q, k); const ms = performance.now() - t; if (k === 0x91b1) { o.n++; o.first ??= +ms.toFixed(1); o.worst = Math.max(o.worst, +ms.toFixed(1)); } return r; };
  await p.start(name); await p.until(() => p.owners().has(actOf(name)), 6000); await wait(2600);
  const v = p.d.querySelector('body > .sr-only[role="status"]'); if (v) o.voice = [v.lang, v.textContent.slice(0, 24)];
  p.key("Escape"); await away(p); await wait(300); G.shaderSource = src; G.getProgramParameter = get; return { ...o, fresh: true };
}
/* Every pair that has one of `who` in it. */
const withs = (who, hold = 220) => { const N = [...new Set([...ROWS(), ...who])]; return N.flatMap((a) => N.filter((b) => b !== a && (who.includes(a) || who.includes(b))).map((b) => [`${a} > ${b}`, (p) => pair(p, a, b, { hold })])); };
Object.assign(window, { asks, withs });
const some = (names, times = 1) => Array.from({ length: times }, (_, i) => names.map((n) => { const [a, b] = n.split(" > "); return [`${n} #${i + 1}`, (p) => pair(p, a, b)]; })).flat();
Object.assign(window, { some });

/* ---- the curtain call ---- */
const FAKE = Array.from({ length: 10 }, (_, i) => `someone ${i}`);
const met = (p) => [...(p.w.__met ?? [])].filter((n) => !FAKE.includes(n)).map((n) => n.slice(0, 40));
/* What the curtain call counts after `todo` has been done to the page: a list
 * of [act, door, ms it is left to play]. "cross" is a hand going over a row. */
async function counts(p, todo) {
  await p.until(() => p.calm(), 6000);
  for (const [n, door, ms] of todo) {
    if (door === "cross") { const s = p.spot(n); p.move(s.x, s.y); await wait(ms); continue; }
    await p.until(() => p.spot(n), 8000); await p.start(n, door); if (!(await p.until(() => p.owners().has(actOf(n)), 9000))) return { never: n, met: met(p), fresh: true };
    await wait(ms); p.key("Escape"); await wait(200); p.key("Escape"); await wait(300);
  }
  p.move(1240, 1240); await wait(5500);
  return { met: met(p), fresh: true };
}
/* Somebody who has met everyone, and act `n` ends by `exit`. Does the curtain
 * come? It may only if the act ran out by itself and the hand is still. */
async function bows(p, n, exit, { hold = 2600, door = "click", patience = 45000, after = 4500, held = false } = {}) {
  await p.until(() => p.calm(), 6000); for (const f of FAKE) p.w.__met.add(f);
  const o = {}; await p.start(n, door); if (!(await p.until(() => p.owners().has(actOf(n)), 9000))) return { never: true, fresh: true };
  await wait(hold); if (exit === "scroll") { p.f.style.height = "800px"; await wait(100); }
  if (held) { p.move(p.x, p.y); p.down(); }
  if (exit === "paper") { p.key("p", { metaKey: true }); await wait(60); p.w.dispatchEvent(new p.w.Event("beforeprint")); const t = performance.now(); while (performance.now() - t < 2600); p.w.dispatchEvent(new p.w.Event("afterprint")); }
  else if (exit === "rowoff") { const s = p.spot("closer"); await p.glide(s.x, s.y - 40, 8); }
  else await EXITS[exit](p);
  const t0 = performance.now(); o.gone = await p.until(() => !p.owners().has(actOf(n)) && !p.w.__friend().occupied, exit === "none" ? patience : 3000); o.took = Math.round(performance.now() - t0);
  const t1 = performance.now(); o.bow = await p.until(() => p.owners().has("curtain") || p.w.__friend().occupied, after); if (o.bow) o.bowAt = Math.round(performance.now() - t1);
  if (held) p.up(); p.key("Escape"); o.met = met(p); o.fresh = true;
  if (o.bow !== (exit === "none" && !held && !["rewind", "plane", "drop", "window", "wordmark"].includes(n))) o.bad = [o.bow ? "a curtain nobody was waiting for" : "no curtain"];
  return o;
}
/* The real thing: ten acts, one after another, and the tenth is let run. */
async function ten(p, names, last, hold = 2400) {
  await p.until(() => p.calm(), 6000); const o = { log: [] };
  for (const n of names) { await p.until(() => p.spot(n) && !p.w.__friend().occupied, 5000); await p.start(n); const up = await p.until(() => p.owners().has(actOf(n)), 9000); await wait(hold); o.log.push(`${n} ${up ? "" : "never "}${p.w.__met.size}`); if (p.owners().has("curtain")) return { ...o, bad: ["curtain too early"], fresh: true }; p.key("Escape"); await wait(500); }
  o.before = p.w.__met.size; await p.start(last); o.up = await p.until(() => p.owners().has(actOf(last)), 9000); const t0 = performance.now();
  o.ended = await p.until(() => !p.owners().has(actOf(last)) && !p.w.__friend().occupied, 40000); o.after = Math.round(performance.now() - t0); const t1 = performance.now();
  o.bow = await p.until(() => p.owners().has("curtain"), 9000); o.bowAt = Math.round(performance.now() - t1); const t2 = performance.now(); window.TEN = p;
  o.over = await p.until(() => !p.owners().has("curtain") && !p.w.__friend().occupied, 40000); o.ran = Math.round((performance.now() - t2) / 100) / 10; o.met = p.w.__met.size; o.hash = p.w.location.hash;
  await wait(3000); o.again = p.owners().has("curtain"); if (!o.bow || !o.over || o.again) o.bad = ["the curtain call did not come once and go"];
  o.gl = p.w.__p.gl(); o.glMost = p.w.__p.glMost; o.fresh = true; return o;
}
Object.assign(window, { counts, bows, ten, met });

window.COUNTS = () => Object.entries({
  "three sets, 3 s": [["peek", "dwell", 3000]], "the room, 3 s": [["situation", "click", 3000]], "agents, 3 s": [["agents", "click", 3000]],
  "over quilt, then the pen": [["quilt", "cross", 60], ["wordmark", "click", 3000]], "over quilt, then the window": [["quilt", "cross", 60], ["window", "click", 3000]],
  "over quilt, then rewind": [["quilt", "cross", 60], ["rewind", "click", 3000]], "mojify's link thrown": [["plane", "click", 3000]], "mojify, 3 s": [["mojify", "click", 3000]], "quilt by key": [["quilt", "key", 3000]], "the sets, then the room": [["peek", "dwell", 900], ["situation", "click", 3000]], "over quilt, then a file": [["quilt", "cross", 60], ["drop", "click", 4000]], "toys by key": [["toys", "key", 2500]],
}).map(([k, t]) => [k, (p) => counts(p, t)]);
window.BOWS = () => [["savemefrom", "none"], ["savemefrom", "escape", { hold: 2400 }], ["savemefrom", "tab"], ["savemefrom", "press"], ["savemefrom", "hide"], ["savemefrom", "paper"], ["savemefrom", "scroll"], ["incomerank", "leave", { door: "dwell" }], ["situation", "escape", { hold: 3500 }], ["peek", "rowoff", { door: "dwell" }], ["rewind", "none"], ["rewind", "escape"], ["plane", "none", { hold: 100 }], ["window", "press"], ["drop", "none", { hold: 500 }], ["incomerank", "rowoff", { door: "dwell" }], ["situation", "press", { hold: 500 }], ["ass", "none", { hold: 100 }]].map(([n, x, o]) => [`${n} ${x}`, (p) => bows(p, n, x, o)]);

/* The small sets were up and were sent away by Escape, the hand never moved,
 * and another act has the stage. The press that ends it is not for the room. */
async function stale(p, by = "incomerank") {
  await p.until(() => p.calm(), 15000); await p.start("peek"); if (!(await p.until(() => p.owners().has("situation"), 4000))) return { never: true, fresh: true };
  await wait(700); p.key("Escape"); await p.until(() => !p.owners().size, 1500); await wait(200); await p.start(by, "key"); const up = await p.until(() => p.owners().has(by), 6000); await wait(600);
  const s = p.spot("situation"); p.x = s.x; p.y = s.y; p.down(); await wait(30); p.up(); await wait(1500); const o = [...p.owners()]; p.key("Escape");
  return { up, after: o.join("+") || "none", fresh: true, ...(o.includes("situation") ? { bad: [`the press that ended ${by} opened the room`] } : {}) };
}
Object.assign(window, { stale });
/* Each new act asked for while its code is held back, and then taken back. */
window.LATE = (names = NEW.filter((n) => n !== "plane")) => names.flatMap((a) => ["escape", "tab", "nothing", "scroll", "quilt"].map((b) => [`${a} loading, ${b}`, (p) => loading(p, a, b, { ms: 1200 })]));

window.KEEP = async (ms = 13000) => { const a = performance.now(); while (performance.now() - a < ms && !R.done) await wait(100); return [Math.round((performance.now() - R.t0) / 1000), R.left]; };

/* A file let go of over row `b`, looked at, and sent away with Escape by a hand
 * that has not moved since. Nobody asked for the row. */
async function dropped2(p, b, exit = "escape") {
  await p.until(() => p.calm(), 15000); const s = p.spot(b); await p.give(s.x, s.y); if (!(await p.until(() => p.owners().has("drop"), 9000))) return { never: true, fresh: true };
  await wait(1200); await EXITS[exit](p); await p.until(() => !p.owners().has("drop"), 1500); let came; await p.until(() => (came = [...p.owners()].find((n) => n !== "wordmark")), 1800);
  p.key("Escape"); return { came: came ?? "none", fresh: true, ...(came ? { bad: [`${came} started by itself`] } : {}) };
}
Object.assign(window, { dropped2 });

window.TENS = () => [
  ["ten, by click", (p) => ten(p, ["andrew-dictate", "quilt", "ass", "aula-f75-max-playground", "music-to-my-ai", "incomerank", "mojify", "skills", "better-splitwise"], "savemefrom", 2600)],
  ["ten, with the words and other things between", (p) => ten(p, ["situation", "wordmark", "agents", "toys", "window", "rewind", "plane", "quilt", "ass", "mojify", "drop", "subway-cursors", "incomerank", "liquid-glass-cursor"], "savemefrom")],
];
/* Every way out of every new act, in the middle of it. */
window.WAYS = () => ["escape", "tab", "press", "hide", "print", "scroll", "resize", "leave"].flatMap((x) => NEW.map((n) => job.solo(n, "click", x, { patience: 9000, hold: n === "situation" ? 2300 : 1200 })));

/* The room is left by the big screen in the middle and by the space beside the
 * wall. Everywhere else a press is play. A press held down is not an answer. */
window.ROOM = () => [["room, big screen", 640, 600], ["room, floor", 640, 1285], ["room, ceiling", 640, 8], ["room, a set", 200, 500]].map(([k, x, y]) => [k, async (p) => {
  await p.until(() => p.calm(), 15000); await p.start("situation"); await p.until(() => p.owners().has("situation"), 6000); await wait(3200); p.move(x, y); await wait(60); p.down(); await wait(30); p.up(); await wait(700);
  const ends = !p.w.__friend().occupied; p.key("Escape"); await wait(500); return { ends, page: p.owners().size === 0, fresh: true };
}]);

/* Devtools are open, so the window is short, and `jass.toys.x` is asked for a
 * row that is out of sight. It has to come up, and stay up. */
async function console_(p, name, over) {
  await p.until(() => p.calm(), 15000); p.f.style.height = "420px"; await wait(200); p.key("F12", { code: "F12" }); if (!(await p.until(() => p.w.jass, 4000))) return { never: "no jass", fresh: true };
  const in_ = [...p.d.querySelectorAll("main section")].find((s) => s.querySelector(`li[data-entry="${name}"]`)).id; const base = p.state();
  if (over) { await p.start(over); await p.until(() => p.owners().has(actOf(over)), 7000); await wait(500); }
  p.w.scrollTo(0, /subway|savemefrom|liquid|mojify|incomerank|onandemo/.test(name) ? 0 : 9999); await wait(over ? 900 : 200); const y = p.w.scrollY; if (over) p.key("Escape"), await wait(500);
  const said = p.w.jass[in_][name]; const up = await p.until(() => p.owners().has(name), 7000); await wait(700); const stays = p.owners().has(name); p.key("Escape"); await wait(600);
  return { said: said?.slice(0, 30), moved: p.w.scrollY !== y, up, stays, left: [...p.owners()].join("+"), fresh: true, ...(up && stays ? {} : { bad: ["did not play"] }) };
}
window.CONSOLE = () => ROWS().slice(0, 13).map((n) => [`jass ${n}`, (p) => console_(p, n)]);
window.LINKS = () => ["situation", "curtain", "rewind", "drop", "plane"].map((n) => [`link under ${n}`, (p) => link(p, n)]);
