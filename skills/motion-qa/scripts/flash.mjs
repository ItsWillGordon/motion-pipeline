// Flash gate: an approximation of the general flash threshold in WCAG 2.3.1.
// A flash is a pair of opposing changes in relative luminance of 0.10 or more, where the darker state is below 0.80.
// Each pixel of a small copy of the frame keeps the last extreme it turned at. When its luminance has moved 0.10 or
// more away from that extreme, that is one transition, and the pixel starts tracking the new direction. So a ramp
// that climbs slowly and drops at once counts both ways, and so does a sine wave whose steps are small frame to frame.
// A pixel's flashes in a one-second window are the pairs among its transitions there. One change alone, such as
// a cut or a fade, is not a flash.
// The gate fails when at least `area` of the frame has more than `limit` flashes inside the same one-second window.
// This measures screen area, which stands in for the 10 degree field of view, and it does not test saturated red
// separately. It is not a Harding or PSE test.
import { eachFrame, probe } from "../../../tools/lib/ff.mjs";

export const FLASH_DEFAULTS = { limit: 3, area: 0.25, width: 96, height: 54 };
const STEP = 0.1, DARK = 0.8, KEEP = 16;   // KEEP transitions a pixel is plenty: 16 of them is already 8 flashes

const LINEAR = Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });

export function luminance(rgb, pixels) {
  const L = new Float32Array(pixels);
  for (let i = 0, o = 0; i < pixels; i++, o += 3) L[i] = 0.2126 * LINEAR[rgb[o]] + 0.7152 * LINEAR[rgb[o + 1]] + 0.0722 * LINEAR[rgb[o + 2]];
  return L;
}

// Feed it one luminance frame at a time. It keeps a fixed amount of memory per pixel however long the video is.
export function createFlashCounter({ pixels, fps, area = FLASH_DEFAULTS.area }) {
  const dir = new Int8Array(pixels);            // 0 not known yet, 1 rising, -1 falling
  const ext = new Float32Array(pixels);         // the furthest value so far in the current direction
  const low = new Float32Array(pixels), high = new Float32Array(pixels);   // before the first transition
  const times = new Int32Array(pixels * KEEP).fill(-1e9), head = new Uint8Array(pixels);
  const need = Math.max(1, Math.ceil(pixels * area - 1e-9));
  const hist = new Int32Array(KEEP / 2 + 1);
  let frame = 0, worst = 0, at = 0;

  function mark(i) { times[i * KEEP + head[i]] = frame; head[i] = (head[i] + 1) % KEEP; }

  function push(L) {
    if (frame === 0) { low.set(L); high.set(L); ext.set(L); frame++; return; }
    hist.fill(0);
    for (let i = 0; i < pixels; i++) {
      const v = L[i];
      if (dir[i] === 0) {
        if (v < low[i]) low[i] = v;
        if (v > high[i]) high[i] = v;
        if (v - low[i] >= STEP && low[i] < DARK) { dir[i] = 1; ext[i] = v; mark(i); }
        else if (high[i] - v >= STEP && v < DARK) { dir[i] = -1; ext[i] = v; mark(i); }
      } else if (dir[i] === 1) {
        if (v > ext[i]) ext[i] = v;
        else if (ext[i] - v >= STEP && v < DARK) { dir[i] = -1; ext[i] = v; mark(i); }
      } else {
        if (v < ext[i]) ext[i] = v;
        else if (v - ext[i] >= STEP && ext[i] < DARK) { dir[i] = 1; ext[i] = v; mark(i); }
      }
      // transitions of this pixel inside the one-second window that ends at this frame
      let n = 0;
      for (let k = i * KEEP, end = k + KEEP; k < end; k++) if (frame - times[k] < fps - 1e-6) n++;
      hist[n >> 1]++;
    }
    // the highest flash count that at least `need` pixels share in this window
    let seen = 0;
    for (let f = hist.length - 1; f >= 1; f--) {
      seen += hist[f];
      if (seen >= need) { if (f > worst) { worst = f; at = Math.max(0, frame / fps - 1); } break; }
    }
    frame++;
  }

  return { push, result: () => ({ worst, at, frames: frame }) };
}

export async function flashGate(file, options = {}) {
  const { limit, area, width, height } = { ...FLASH_DEFAULTS, ...options };
  const fps = probe(file).fps || 30;
  const counter = createFlashCounter({ pixels: width * height, fps, area });
  await eachFrame(file, { width, height, onFrame: rgb => counter.push(luminance(rgb, width * height)) });
  const { worst, at, frames } = counter.result();
  return {
    id: "flash", name: "Flash safety",
    result: worst > limit ? "fail" : "pass",
    measured: `worst one-second window has ${worst} flash${worst === 1 ? "" : "es"}${worst ? ` from ${at.toFixed(2)} s` : ""} (limit ${limit}, ${frames} frames)`,
    data: { worst, at, frames, limit, area },
  };
}
