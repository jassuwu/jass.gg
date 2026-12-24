/** Draw the folds and the six little pictures: writes src/styles/print/plane.svg */
import { readFileSync, writeFileSync } from "node:fs";
import { D, TAN, W } from "./plane.mjs";

const digits = JSON.parse(readFileSync(new URL("digits.json", import.meta.url)));
const n = (v) => String(+v.toFixed(2)).replace(/^(-?)0\./, "$1.");
const line = (...p) => "M" + p.map(([x, t]) => `${n(x)} ${n(-t)}`).join("L");
const both = (f) => f(1) + f(-1);
const E = W / TAN; /* where the 22.5 line leaves the side of the sheet */

const mountain =
  both((s) => line([0, 0], [s * W, W])) +
  both((s) => line([0, 0], [s * W, E])) +
  both((s) => line([s * D, D / TAN], [s * D, 297]));
const valley = line([0, 0], [0, 128]);
const num = (d, x, t) => `<path d="${digits[d]}" transform="translate(${n(x)} ${n(-t)})"/>`;

/* the pictures: 1/14 of the real thing, blank side drawn as it is */
const K = 0.07;
const pic = (x, t, solid, dash = "", arrow = "") =>
  `<g transform="translate(${n(x)} ${n(-t)})"><path d="${solid}"/>${dash && `<path stroke-dasharray="1 .7" d="${dash}"/>`}${arrow && `<path stroke-width=".3" d="${arrow}"/>`}</g>`;
const k = (pts) => line(...pts.map(([x, t]) => [x * K, t * K]));
const H = 290;
const tip = (x, t, a) => {
  const r = 1.3, g = 0.5;
  const at = (q) => [x + r * Math.cos(q), t + r * Math.sin(q)];
  return line(at(a + g), [x, t], at(a - g));
};
const arc = ([x0, t0], [cx, ct], [x1, t1]) =>
  `M${n(x0)} ${n(-t0)}Q${n(cx)} ${n(-ct)} ${n(x1)} ${n(-t1)}` +
  tip(x1, t1, Math.atan2(ct - t1, cx - x1));

/* his own letters, for the two faces that carry them */
const letters = `<defs><path id="j" d="M166 -316Q208 -289 212 -253Q260 -38 285 241Q290 305 259 349Q221 376 171 376Q130 376 69 355Q32 341 -47 290Q-69 280 -80 256Q-90 233 -85 208Q-79 190 -57 177Q-35 164 -13 164Q1 164 10 170Q16 179 24 202Q33 225 34 227Q103 282 153 282Q184 282 196 260Q205 200 185 76Q165 -47 164 -62Q160 -82 153 -128Q146 -175 138 -212Q131 -248 120 -277Q119 -292 135 -304Q151 -317 166 -316ZM175 -415Q154 -417 118 -439Q83 -461 79 -463Q41 -495 51 -550Q73 -583 95 -583Q126 -583 130 -579Q136 -574 146 -565Q157 -556 162 -550Q168 -545 174 -536Q181 -528 183 -519Q186 -514 192 -502Q199 -490 202 -483Q206 -476 210 -466Q214 -455 216 -446Q216 -430 204 -420Q191 -411 175 -415ZM523 7Q492 11 459 -2Q426 -14 407 -37Q398 -51 394 -56Q391 -62 384 -74Q377 -87 374 -95Q372 -103 369 -114Q366 -125 366 -136Q366 -146 369 -157Q370 -191 392 -226Q413 -261 435 -282Q457 -303 492 -332Q499 -337 502 -340Q544 -374 616 -374Q631 -374 711 -366Q713 -364 724 -359Q736 -354 741 -348Q746 -343 742 -334L755 -321Q777 -308 783 -296Q792 -281 816 -202Q818 -194 836 -148Q853 -102 855 -93Q880 -47 881 -32L886 -16Q885 -11 877 -5Q869 1 868 2Q851 8 816 -4Q809 -7 804 -12Q798 -16 796 -20Q793 -23 786 -33Q780 -43 777 -48L773 -53Q762 -79 739 -145Q699 -77 642 -34Q585 8 523 7ZM518 -86Q535 -86 565 -94Q614 -112 654 -157Q693 -211 698 -252Q698 -255 702 -276Q706 -296 705 -304Q685 -299 648 -296Q610 -294 590 -290Q564 -286 537 -266Q510 -245 496 -227Q482 -209 458 -176Q441 -155 464 -113Q482 -86 518 -86Z"/><path id="s" d="M376 -361Q371 -361 344 -360Q317 -359 309 -358Q301 -358 279 -356Q257 -353 245 -350Q233 -347 217 -341Q201 -335 187 -327Q173 -322 168 -311Q164 -300 180 -292Q227 -260 317 -217Q407 -174 439 -156Q528 -100 528 -34Q528 60 301 68Q251 70 194 53Q137 36 97 5Q57 -10 66 -70Q68 -74 75 -85Q82 -96 85 -102Q137 -93 173 -58Q188 -46 205 -39Q222 -32 244 -30Q265 -27 279 -26Q293 -25 320 -26Q346 -26 357 -26Q385 -26 414 -37Q424 -41 426 -52Q428 -63 420 -70Q401 -84 322 -123Q242 -162 237 -165Q151 -192 85 -246Q80 -253 68 -262Q57 -272 50 -282Q43 -291 41 -303Q40 -342 79 -372L142 -412Q235 -449 319 -455Q321 -455 330 -454Q340 -453 342 -453Q343 -453 351 -452Q359 -451 361 -450Q363 -449 369 -447Q375 -445 378 -442Q380 -440 384 -436Q388 -433 390 -428Q393 -424 395 -418Q401 -383 376 -361Z"/></defs>`;
const F = 66 * K;
const name = (x, t, gap) =>
  `<g transform="translate(${n(x - gap * K - 0.904 * F)} ${n(-t - (H - 44) * K)})scale(${(F / 1000).toFixed(5)})" fill="#000" stroke="none"><use href="#j"/><use href="#s" x="${n(904 + (2 * gap * K * 1000) / F)}"/><use href="#s" x="${n(1447 + (2 * gap * K * 1000) / F)}"/></g>`;

const kite = k([[0, 0], [W, E], [W, H], [-W, H], [-W, E]]) + "Z";
const one = pic(-88, 17,
  k([[-W, 0], [W, 0], [W, H], [-W, H]]) + "Z",
  k([[0, 0], [0, H]]),
  arc([5.2, 8], [0, 12.5], [-5, 8])) + name(-88, 17, D);
const two = pic(-69, 17,
  k([[0, 0], [W, W], [W, H], [-W, H], [-W, W]]) + "Z" + both((s) => k([[0, 0], [0, W], [s * W, W]])),
  both((s) => k([[0, 0], [s * W, 0], [s * W, W]])),
  both((s) => arc([s * 6.8, 0.5], [s * 5.6, 4.6], [s * 1.6, 5.6])));
const three = pic(-50, 17,
  kite + both((s) => k([[0, 0], [0, W * Math.SQRT2], [s * W, E]])),
  both((s) => k([[0, 0], [s * W, W], [s * W, E]])),
  both((s) => arc([s * 6, 6.8], [s * 5, 9.4], [s * 1.8, 9.2])));
const four = pic(50, 17, kite, k([[0, 0], [0, H]]), arc([-4, 11.5], [0, 15.5], [4, 11.5])) + name(50, 17, D);
const five = pic(67, 17,
  k([[0, 0], [W, E], [W, H], [0, H]]) + "Z" + k([[0, W * Math.SQRT2], [W, E]]),
  k([[D, D / TAN], [D, H]]),
  arc([6, 18], [1.6, 22], [-3, 17.4]));
/* and it is a plane: from above, wings flat, the name closed up */
const w = W - D;
const six = pic(88, 17,
  k([[0, D / TAN], [w, E], [w, H], [-w, H], [-w, E]]) + "Z") + name(88, 17, 0);

/* turn it over: after the first picture, and again after the third */
const over = (x, t) =>
  `<path stroke-width=".3" d="M${n(x - 2.6)} ${n(-t)}h2.4c2.4 0 2.4-2.8 .4-2.8s-2 2.8 .4 2.8h2${tip(x + 2.8, t, Math.PI)}"/>`;
const turn = over(-78.6, 12.6) + over(-41, 12.6);

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-105 -297 210 297" fill="none" stroke="#000" stroke-width=".2" stroke-linejoin="round">${letters}<path stroke-dasharray="4 1 .4 1" d="${mountain}"/><path stroke-dasharray="1.6 1.1" d="${valley}"/>${turn}${one}${two}${three}${four}${five}${six}<g fill="#000" stroke="none">${[
  ["1", 3, 112], ["4", 3, 105],
  ["2", 92, 97], ["2", -92, 97],
  ["3", 91, 230], ["3", -91, 230],
  ["5", D + 3, 84], ["5", -D - 3, 84],
  ["1", -88, 40], ["2", -69, 40], ["3", -50, 40], ["4", 53.5, 40], ["5", 67.5, 40],
].map((a) => num(...a)).join("")}</g></svg>`;
writeFileSync(new URL("../../../../src/styles/print/plane.svg", import.meta.url), svg);
console.log(svg.length, "bytes");
