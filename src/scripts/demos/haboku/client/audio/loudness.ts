/** Measures and prepares decoded sounds, so a recording and its synthesised stand-in land equally loud. */

/** Everything is matched to this (LUFS over the loudest 200 ms) before the manifest's gain applies. */
export const REFERENCE = -20;
const PEAK_CEILING = 0.94;

/** Below this most of the audience hears nothing: laptop and phone speakers simply do not go there. */
const AUDIBLE_FROM = 110;

/** Energy of the loudest `window` seconds in LUFS, K-weighted (ITU-R BS.1770) but with the low cut moved up,
 *  so that a sound cannot pass for loud on sub-bass alone. */
export function loudness(b: AudioBuffer, window = 0.2): number {
  const fs = b.sampleRate;
  const n = b.length;
  const hop = Math.round(fs * 0.01);
  const power = new Float64Array(Math.ceil(n / hop));
  let K = Math.tan((Math.PI * 1681.974450955533) / fs);
  let Q = 0.7071752369554196;
  const Vh = Math.pow(10, 3.999843853973347 / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K;
  const p0 = (Vh + (Vb * K) / Q + K * K) / a0;
  const p1 = (2 * (K * K - Vh)) / a0;
  const p2 = (Vh - (Vb * K) / Q + K * K) / a0;
  const q1 = (2 * (K * K - 1)) / a0;
  const q2 = (1 - K / Q + K * K) / a0;
  K = Math.tan((Math.PI * AUDIBLE_FROM) / fs);
  Q = 0.6;
  a0 = 1 + K / Q + K * K;
  const r1 = (2 * (K * K - 1)) / a0;
  const r2 = (1 - K / Q + K * K) / a0;
  for (let c = 0; c < b.numberOfChannels; c++) {
    const d = b.getChannelData(c);
    let s1 = 0;
    let s2 = 0;
    let t1 = 0;
    let t2 = 0;
    for (let i = 0; i < n; i++) {
      const w = d[i] - q1 * s1 - q2 * s2;
      const y = p0 * w + p1 * s1 + p2 * s2;
      s2 = s1;
      s1 = w;
      const v = y - r1 * t1 - r2 * t2;
      const z = v - 2 * t1 + t2;
      t2 = t1;
      t1 = v;
      power[(i / hop) | 0] += z * z;
    }
  }
  const blocks = Math.round(window * 100);
  let sum = 0;
  let best = 0;
  for (let i = 0; i < power.length; i++) {
    sum += power[i];
    if (i >= blocks) sum -= power[i - blocks];
    if (sum > best) best = sum;
  }
  return -0.691 + 10 * Math.log10(best / (blocks * hop) + 1e-12);
}

export function peakOf(b: AudioBuffer): number {
  let m = 0;
  for (let c = 0; c < b.numberOfChannels; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < d.length; i++) {
      const v = Math.abs(d[i]);
      if (v > m) m = v;
    }
  }
  return m;
}

export interface Sound {
  buffer: AudioBuffer;
  /** Brings it to REFERENCE. */
  gain: number;
  /** Where the sound really starts: encoders and generators pad the front. */
  at: number;
  end: number;
  loopStart: number;
  loopEnd: number;
}

/** loop: undefined = one-shot, else the second from which it sustains (0 = the whole file).
 *  lead: most seconds of run-up before the hit, for sounds that must land on the frame they belong to. */
export function prepare(b: AudioBuffer, loop?: number, lead = Infinity): Sound {
  const peak = peakOf(b) || 1;
  const { start: first, end } = extent(b, peak);
  const start = Number.isFinite(lead)
    ? Math.max(first, impact(b) - lead)
    : first;
  const buffer = loop === undefined ? b : seamless(b, start, end, loop);
  const match = Math.pow(10, (REFERENCE - loudness(buffer)) / 20);
  const x = loop === undefined ? 0 : loopEdge(start, end, loop);
  return {
    buffer,
    gain: Math.min(match, PEAK_CEILING / peak, 30),
    at: start,
    end: loop === undefined ? end : buffer.duration,
    loopStart: x,
    loopEnd: buffer.duration,
  };
}

/** When the sound first comes within 12 dB of its loudest 10 ms. */
function impact(b: AudioBuffer): number {
  const hop = Math.round(b.sampleRate * 0.01);
  const power = new Float64Array(Math.ceil(b.length / hop));
  for (let c = 0; c < b.numberOfChannels; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < d.length; i++) power[(i / hop) | 0] += d[i] * d[i];
  }
  const top = power.reduce((m, p) => Math.max(m, p), 0);
  return (power.findIndex((p) => p >= top / 16) * hop) / b.sampleRate;
}

function extent(b: AudioBuffer, peak: number): { start: number; end: number } {
  const lo = peak * 0.006;
  const tail = peak * 0.0012;
  let first = b.length;
  let last = 0;
  for (let c = 0; c < b.numberOfChannels; c++) {
    const d = b.getChannelData(c);
    let i = 0;
    while (i < first && Math.abs(d[i]) < lo) i++;
    first = Math.min(first, i);
    let j = d.length - 1;
    while (j > last && Math.abs(d[j]) < tail) j--;
    last = Math.max(last, j);
  }
  if (first >= last) return { start: 0, end: b.duration };
  return {
    start: Math.max(0, first / b.sampleRate - 0.002),
    end: Math.min(b.duration, last / b.sampleRate + 0.01),
  };
}

const seam = (start: number, end: number) =>
  Math.min(0.18, (end - start) * 0.2);
const loopEdge = (start: number, end: number, loop: number) =>
  Math.min(end - 0.05, Math.max(start + seam(start, end), loop));

/** Blends the end of the loop into the moment before its start, so nobody hears it come round. */
function seamless(
  b: AudioBuffer,
  start: number,
  end: number,
  loop: number,
): AudioBuffer {
  const r = b.sampleRate;
  const n = Math.floor(end * r);
  const x = Math.floor(seam(start, end) * r);
  const from = Math.floor(loopEdge(start, end, loop) * r);
  const out = new AudioBuffer({
    length: n,
    numberOfChannels: b.numberOfChannels,
    sampleRate: r,
  });
  for (let c = 0; c < b.numberOfChannels; c++) {
    const d = b.getChannelData(c).slice(0, n);
    for (let i = 0; i < x; i++) {
      const u = i / x;
      d[n - x + i] =
        d[n - x + i] * Math.cos((u * Math.PI) / 2) +
        d[from - x + i] * Math.sin((u * Math.PI) / 2);
    }
    out.copyToChannel(d, c);
  }
  return out;
}
