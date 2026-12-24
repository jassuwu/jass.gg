/* Drives every act on the page from the keyboard and reports what a keyboard or
 * screen reader user would trip on. Paste the whole file into preview_evaluate
 * on / (dev or built). It returns at once; about 20s later read window.__acts,
 * which is "running" until it is a report. For some rows only, set
 * window.AUDIT_ONLY = "mojify,quilt" first.
 *
 * Each row gets a fresh copy of the page in a frame, four at a time. Then the
 * rows go again one by one for where focus sits, because a tab has only one
 * focus and frames side by side steal it from each other. [] means nothing
 * found. The keys are synthetic, so sound stays asleep and a dwell
 * never fires: press the real keys once for those. */
(() => {
  const audit = async (name, focus) => {
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const main = document.querySelector("main"), bad = [];
    const say = (e) => !e ? "nothing" : e === document.body ? "<body>" : `<${e.localName}${typeof e.className === "string" && e.className ? "." + e.className.split(" ")[0] : ""}>`;
    const key = (k, to = focus ? document.activeElement : h) => {
      const o = { key: k, code: k, bubbles: true, cancelable: true };
      to.dispatchEvent(new KeyboardEvent("keydown", o)); to.dispatchEvent(new KeyboardEvent("keyup", o));
    };
    const shown = (e) => !/^(STYLE|SCRIPT|LINK|TEMPLATE)$/.test(e.tagName) && !e.hidden && e.getAttribute("role") !== "status" && getComputedStyle(e).display !== "none";
    const stage = () => [...document.body.children, ...document.documentElement.children].filter((e) => {
      if (e === document.body || e === document.head || e === main || e.localName === "astro-dev-toolbar" || !shown(e)) return false;
      const r = e.getBoundingClientRect(); return r.width * r.height > 4;
    });
    /* the wordmark signs itself and the window opens on their own clocks, and the murmur is not the act's */
    const seen = () => [...main.querySelectorAll("*")].filter((e) => !e.closest("[data-window]") && e.checkVisibility({ opacityProperty: true })).length;
    const face = () => { const m = main.cloneNode(true); m.querySelectorAll(".sig,[data-murmur],[data-window]").forEach((e) => e.remove()); return m.outerHTML.replace(/ (class|style)=""/g, ""); };
    const mute = '[aria-hidden="true"],[inert]';
    /* what a screen reader would find inside something the act added */
    const heard = (e) => {
      if (e.closest(mute)) return "";
      for (const g of [e, ...e.querySelectorAll("canvas,video,img,svg")]) if (/^(canvas|video|img|svg)$/.test(g.localName) && !g.closest(mute) && !g.closest('[role="application"]') && !g.getAttribute("alt") && !g.getAttribute("aria-label")) return `an unnamed ${g.localName}`;
      const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
      for (let n; (n = w.nextNode()); ) if (n.data.trim() && !n.parentElement.closest(mute + ",style,script") && shown(n.parentElement)) return `"${n.data.trim().slice(0, 30)}"`;
      return "";
    };
    const row = document.querySelector(`li[data-entry="${name}"]`), h = row.querySelector(":scope > a + span");
    row.scrollIntoView({ block: "center" });
    /* An act takes a scroll for someone leaving, and on a busy machine this one's
       event is a second late. It is sent just before a frame, so wait for two. */
    for (let i = 0; i < 2; i++) await new Promise((r) => requestAnimationFrame(r));
    await wait(100);
    /* the cast comes on once the page has gone quiet, and four at once is not quiet */
    for (let i = 0; i < 120 && h.getAttribute("role") !== "button"; i++) await wait(50);
    if (h.getAttribute("role") !== "button" || h.tabIndex !== 0) return ["the handle is not a control"];
    const before = new Set(stage()), had = new Set(main.querySelectorAll("*")), bits = seen(), html = face();
    const live = () => stage().some((e) => !before.has(e)) || seen() !== bits || main.inert || getComputedStyle(main).visibility === "hidden" || main.getAnimations({ subtree: true }).some((a) => !a.effect?.target?.closest("[data-window],.sig"));
    const start = async () => { if (focus) h.focus(); key("Enter", h); for (let i = 0; i < 80 && !live(); i++) await wait(50); await wait(300); return live(); };
    const gone = async () => { for (let i = 0; i < 16 && live(); i++) await wait(50); return !live(); };
    if (focus) {
      if (!(await start())) return [];
      const at = document.activeElement;
      if (at !== h && !at.closest('[role="application"]')) bad.push(`focus went to ${say(at)}`);
      key("Escape"); if (!(await gone())) return bad;
      await wait(50);
      if (document.activeElement !== h) bad.push(`after Escape focus is on ${say(document.activeElement)}`);
      return bad;
    }
    if (!(await start())) return ["Enter shows nothing (fine for an act that is only sound)"];

    const inside = [...main.querySelectorAll("*")].filter((e) => !had.has(e) && (e.parentElement === main || had.has(e.parentElement)) && !e.matches("[data-murmur]") && !e.closest("[data-window]") && shown(e));
    for (const e of inside) { const w = heard(e); if (w) bad.push(`read out loud inside the page: ${w} in ${say(e)}`); }
    for (const e of stage()) { const w = before.has(e) ? "" : heard(e); if (w) bad.push(`read out loud: ${w} in ${say(e)}`); }
    const trap = [...document.querySelectorAll('a[href],button,input,select,textarea,summary,iframe,[tabindex]:not([tabindex="-1"]),[contenteditable]')].filter((e) => e.closest('[aria-hidden="true"]') && !e.closest("[inert]"));
    if (trap.length) bad.push(`${trap.length} focusable things inside aria-hidden, first ${say(trap[0])}`);
    const ids = [...document.querySelectorAll("[id]")].map((e) => e.id), twice = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
    if (twice.length) bad.push(`ids used twice: ${twice.slice(0, 4).join(", ")}`);

    key("Escape");
    if (!(await gone())) bad.push("Escape does not end it");
    else {
      await wait(100);
      if (main.inert || main.getAttribute("aria-hidden")) bad.push("<main> is still hidden after Escape");
      const now = face(); let i = 0; while (i < html.length && now[i] === html[i]) i++;
      if (now !== html) bad.push(`the page's markup is not what it was: ${now.slice(Math.max(0, i - 40), i + 60)}`);
      if (await start()) { key("Tab"); if (!(await gone())) bad.push("Tab does not end it"); key("Escape"); await gone(); }
      if ((await start()) && !document.querySelector('[role="application"]')) { key("Enter", h); if (!(await gone())) bad.push("Enter again does not end it"); key("Escape"); }
    }
    return bad;
  };
  const only = window.AUDIT_ONLY?.split(",");
  const rows = [...document.querySelectorAll("li[data-acts]")].map((r) => r.dataset.entry).filter((n) => !only || only.includes(n));
  const report = {}, left = [...rows];
  const visit = async (name, i, focus) => {
    const f = document.createElement("iframe");
    f.style.cssText = `position:fixed;z-index:999;left:${(i % 2) * 50}vw;top:${(i >> 1) * 50}vh;width:1000px;height:760px;border:0;transform-origin:0 0;transform:scale(.5)`;
    f.src = location.pathname + location.search; document.body.append(f);
    await new Promise((r) => (f.onload = r)); await new Promise((r) => setTimeout(r, focus ? 200 : 900));
    try { return await f.contentWindow.eval(`(${audit})(${JSON.stringify(name)}, ${focus})`); } catch (e) { return [`the audit broke: ${e.message}`]; } finally { f.remove(); }
  };
  const lane = async (i) => { for (let name; (name = left.shift()); ) report[name] = await visit(name, i, false); };
  window.__acts = "running"; const t0 = performance.now();
  Promise.all([0, 1, 2, 3].map(lane)).then(async () => {
    for (const name of rows) report[name].push(...(await visit(name, 0, true)));
    window.__acts = { ...Object.fromEntries(rows.map((n) => [n, report[n]])), seconds: Math.round((performance.now() - t0) / 1000) }; });
  return `auditing ${rows.length} rows, read window.__acts in about 20s`;
})();
