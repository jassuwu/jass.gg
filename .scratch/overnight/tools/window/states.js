/* The unlucky readers. Call one, BEFORE the footer is near: it patches the
   page, then goes to look. Needs film.js. Answers land on window.__s. */
const draws = () => { let n = 0; const d = WebGL2RenderingContext.prototype.drawArrays; WebGL2RenderingContext.prototype.drawArrays = function (...a) { if (this.getParameter(this.FRAMEBUFFER_BINDING) === null) n++; return d.apply(this, a); }; return () => n; };
const wait = (ms) => new Promise(r => setTimeout(r, ms));
const box = () => document.querySelector('[data-window]');
const canvas = () => box().querySelector('canvas');
const click = () => box().querySelector('button').dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }));
const glazed = async () => { for (let i = 0; i < 600 && !(canvas() && canvas().style.opacity === ''); i++) await wait(50); };
const key = (key) => { const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }); Object.defineProperty(e, 'timeStamp', { value: performance.now() }); document.body.dispatchEvent(e); }; /* the way out refuses a key older than the act, and film.js moves the clock */
const CASES = {
  async still() {
    const mm = window.matchMedia.bind(window); window.matchMedia = q => q.includes('reduced-motion') ? { matches: true, media: q, addEventListener() {}, removeEventListener() {} } : mm(q);
    const n = draws(); const ok = await __ready(); await wait(1500); const a = n(); const V = __vt; V.take(); V.run(8000, 50); await wait(400); const rest = n() - a;
    click(); V.run(200, 50); const up = box().hasAttribute('data-open'), t = box().querySelector(':scope > time').textContent, m = n(); V.run(4000, 50); const later = box().querySelector(':scope > time').textContent, held = box().hasAttribute('data-open');
    key('ArrowRight'); V.run(100, 50); key('Escape'); const shut = !box().hasAttribute('data-open'), style = canvas().style.position; V.give();
    return { ok, framesToSettle: a, framesAtRest: rest, opens: up, staysUp: held, clockHolds: t === later && t, framesWhileUp: n() - m, shutsAtOnce: shut && style };
  },
  async noGl() {
    const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (k, ...a) { return k === 'webgl2' ? null : g.call(this, k, ...a); };
    const t = Date.now(); scrollTo(0, document.querySelector('footer').offsetTop - innerHeight - 180); while (!box().hidden && Date.now() - t < 6000) await wait(50);
    return { gapClosed: box().hidden, button: !!box().querySelector('button'), height: box().getBoundingClientRect().height, footer: document.querySelector('footer').innerText };
  },
  async lost() {
    const ok = await __ready(); await wait(300); const first = canvas(); first.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext(); await wait(200); const bare = !canvas(); await glazed(); const back = canvas() && canvas() !== first;
    click(); __vt.take(); __vt.run(600, 33); const open = box().hasAttribute('data-open'); __vt.give(); canvas()?.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext(); await wait(200); const freed = !box().hasAttribute('data-open') && !canvas(); await glazed();
    return { ok, bare, back: !!back, open, freedWhenLostOpen: freed, backAgain: !!canvas(), canvases: document.querySelectorAll('[data-window] canvas').length };
  },
  async away() {
    const n = draws(); const ok = await __ready(); await wait(1500); const a = n(); await wait(1500); const near = n() - a;
    scrollTo(0, 0); await wait(1200); const b = n(); await wait(3000); const off = n() - b, still = !!canvas(); await wait(27500); const gone = !canvas();
    scrollTo(0, 1e6); await wait(800); await glazed(); return { ok, framesNear: near, framesAway: off, keptAtFirst: still, handedBackAfter30s: gone, backOnReturn: !!canvas() };
  },
};
window.__state = (k) => { window.__s = null; CASES[k]().then(r => window.__s = r, e => window.__s = String(e.stack)); };
