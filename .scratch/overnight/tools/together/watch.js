/* A page opened under a mouse that is already resting (put it there with a real
 * `preview_act hover` at 600,640 first), then scrolled. Only the browser's own
 * events count, so this is the one test the scripted hand cannot do. */
window.UNDER = async (y = 215, quiet = 2600) => {
  document.querySelectorAll("iframe").forEach((f) => f.remove());
  const p = await Page.open(0, { w: innerWidth, h: innerHeight, scale: 1, raw: true }); p.on = false; window.U = p; const log = (p.log = []); const t0 = performance.now(); const at = () => Math.round(performance.now() - t0);
  for (const t of ["pointerover", "pointermove"]) p.w.addEventListener(t, (e) => log.push(`${at()} ${t} ${e.clientX},${e.clientY} ${e.target.closest?.("li")?.dataset.entry ?? e.target.tagName}`), true);
  await p.until(() => p.d.querySelectorAll("li[data-acts]").length >= 13 && p.w.__friend, 6000); await wait(2200); await p.until(() => p.calm(), 6000);
  log.push(`${at()} scroll`); p.w.scrollTo(0, y); return { ...(await STARTS(quiet)), y: p.w.scrollY };
};
window.STARTS = async (ms = 1600) => { const p = U, t0 = performance.now(); let started = null; await p.until(() => { const o = p.owners(); o.delete("wordmark"); const f = p.w.__friend(); if (o.size || f.occupied) return (started = [Math.round(performance.now() - t0), ...o]); }, ms); return { started, log: p.log.splice(0), over: p.d.querySelector("li[data-entry]:hover")?.dataset.entry }; };
