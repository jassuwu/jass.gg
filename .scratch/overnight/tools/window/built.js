/* The built page, with nothing patched: does anything shift, what is fetched
   at rest and then at the end of the page, does it draw. Paste into
   preview_evaluate at the top of a fresh load. */
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  let cls = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) cls += e.value; }).observe({ type: 'layout-shift', buffered: true });
  const errors = []; addEventListener('error', (e) => errors.push(e.message)); addEventListener('unhandledrejection', (e) => errors.push(String(e.reason)));
  const names = () => performance.getEntriesByType('resource').map((e) => new URL(e.name).pathname.split('/').pop() + ' ' + e.encodedBodySize);
  await wait(1500); const rest = names(), foot = () => document.querySelector('footer').getBoundingClientRect().height, tall = [document.documentElement.scrollHeight, foot()];
  scrollTo(0, 1e6); const box = document.querySelector('[data-window]'); for (let i = 0; i < 160 && box.querySelector('canvas')?.style.opacity !== ''; i++) await wait(50);
  await wait(300); const near = names().filter((n) => !rest.includes(n)), all = performance.getEntriesByType('resource').filter((e) => new URL(e.name).origin !== location.origin).length;
  return JSON.stringify({ cls, tall, after: [document.documentElement.scrollHeight, foot()], atRest: rest, atTheEnd: near, elsewhere: all, drawn: box.querySelector('canvas')?.style.opacity === '', errors, label: box.querySelector('button')?.getAttribute('aria-label'), sideways: document.documentElement.scrollWidth > innerWidth });
})()
