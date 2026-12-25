"use strict";
/* ---------- effect brushes ---------- */
/* The shapes every capture effect is drawn with: paths, sculpted ribbons, bolts, rings, speed lines,
   cel puffs, the set pieces of single techniques (flame tongue, wave crest, seal, staff, dome, cuts,
   fog, beast heads), ink splatter and the scars left on a square.

   Rules this file keeps, so the next brush added here keeps them too:
   - Everything is a FILLED outline with a width that changes along its length. Nothing here draws
     a line with the pen of the canvas: a line of one even width is what makes a drawing look
     machine-made.
   - No blur of any kind (no canvas shadow, no gradient). Soft light is the
     bloom's job: a brush only decides what goes on the glow layer.
   - A brush is called again on every frame with a new u, tail or head, so its shape must not
     change between two calls. The uneven edges therefore come from a seed (o.seed, or one worked
     out from the geometry), never from drawing fresh random numbers. o.rng is used only where a
     new shape on each call is the point: vfxJag, and a bolt that was given neither seed nor u.
   - Units are board units (one square = 100). Contexts arrive already scaled, so no transform is set
     here; every point is worked out by hand, which also keeps a decal provably inside its square.
   - Scratch arrays are reused. A brush may call another brush only after it has finished with them. */

var VFXB_TAU = Math.PI * 2;
var VFXB_INK = "#16120F", VFXB_GLOW = "#FFB23E", VFXB_CORE = "#FFFFFF";
var VFXB_NONE = {};
var VFXB_BOTH = [0.5, 0.5];                     // a taper that is a plain pointed sliver
var VFXB_LIGHT = Math.atan2(-0.8, -0.6);        // the light comes from the upper left, as on the pieces

/* ---------- numbers, seeds and noise ---------- */
function vfxBNum(v, d) { return typeof v === "number" && isFinite(v) ? v : d; }
function vfxBUnit(v, d) { v = vfxBNum(v, d); return v < 0 ? 0 : v > 1 ? 1 : v; }
function vfxBCol(v, d) { return typeof v === "string" && v ? v : d; }
// A size given in an option: any positive number that is not endless, else d.
function vfxBPos(v, d) { return v > 0 && v < Infinity ? +v : d; }
// A count given by a caller: a whole number from 1 to max, else d. Never 0: a count that rounds
// down to nothing would divide by it.
function vfxBCount(v, d, max) { if (!(v > 0)) return d; v = Math.round(v); return v < 1 ? 1 : v > max ? max : v; }
function vfxBSmooth(t) { if (!(t > 0)) return 0; if (t >= 1) return 1; return t * t * (3 - 2 * t); }
// Lands a little past the target and settles back: a stamp, a pop.
function vfxBBack(t) { if (!(t > 0)) return 0; if (t >= 1) return 1; t -= 1; return 1 + 2.70158 * t * t * t + 1.70158 * t * t; }

// One number in 0..1 for a whole number and a seed. The same pair always gives the same answer,
// which is what lets a shape stay still from frame to frame.
function vfxBHash(i, seed) {
  var h = (Math.imul(i | 0, 374761393) + Math.imul(seed | 0, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// Smooth noise along a line, 0..1.
function vfxBNoise(x, seed) {
  var i = Math.floor(x), f = x - i, a = vfxBHash(i, seed), b = vfxBHash(i + 1, seed);
  f = f * f * (3 - 2 * f);
  return a + (b - a) * f;
}
// A seed from where a shape is, for callers that gave none.
function vfxBSeed(a, b, c) {
  return (Math.imul(Math.round(a * 8) | 0, 73856093) ^ Math.imul(Math.round(b * 8) | 0, 19349663) ^ Math.imul(Math.round(c * 8) | 0, 83492791)) | 0;
}
function vfxBSeedOf(v) {
  if (typeof v !== "number" || !isFinite(v)) return 0;
  if (v > -1 && v < 1 && v !== 0) v *= 4294967296;          // a 0..1 random number is a fine seed too
  return Math.floor(v) | 0;
}
// A stream of random numbers that needs no closure: sow a seed, then read. Used by the shapes that
// need many numbers on every frame (decals, bolts), where making a new generator each time would
// feed the garbage collector. The state sits in a typed array for the same reason: a plain variable
// holding a large whole number is given a new number object each time it changes.
var vfxBState = new Int32Array(1);
function vfxBSow(seed) { vfxBState[0] = (seed | 0) ^ 0x2545F491; }
function vfxBR() {
  var t = (vfxBState[0] + 0x6D2B79F5) | 0;
  vfxBState[0] = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
// The same generator as a function of its own, for when the particle file is not loaded.
function vfxBRng(seed) {
  var s = seed | 0;
  return function () {
    var t = (s = (s + 0x6D2B79F5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function vfxBRngOf(rng, seed) {
  if (typeof rng === "function") return rng;
  return typeof vfxRng === "function" ? vfxRng(seed) : vfxBRng(seed);
}

/* ---------- path builders ---------- */
/* A path is a flat array [x0, y0, x1, y1, and so on]. n is the number of segments, so n + 1 points
   (at most 256 segments; left out, each builder picks a number that suits the shape).
   Every coordinate is turned into a number first: "5" + 1 is "51", and a path of such strings would
   be drawn somewhere far away without any error. */
function vfxLine(ax, ay, bx, by, n) {
  var out = [], i, t;
  ax = +ax; ay = +ay; bx = +bx; by = +by;
  n = vfxBCount(n, 12, 256);
  for (i = 0; i <= n; i++) { t = i / n; out.push(ax + (bx - ax) * t, ay + (by - ay) * t); }
  return out;
}
function vfxArc(cx, cy, r, a0, a1, n) {
  var out = [], i, a;
  cx = +cx; cy = +cy; r = +r; a0 = +a0; a1 = +a1;
  n = vfxBCount(n, Math.max(8, Math.min(72, Math.ceil(Math.abs(a1 - a0) * Math.abs(r) / 9))), 256);
  for (i = 0; i <= n; i++) { a = a0 + (a1 - a0) * i / n; out.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r); }
  return out;
}
// A sine across the line from a to b. The swing eases to nothing at both ends, so the stroke still
// leaves from a and lands on b.
function vfxWave(ax, ay, bx, by, amp, cycles, phase, n) { return vfxBWaveInto([], ax, ay, bx, by, amp, cycles, phase, n); }
// The builders that also fill the scratch paths of this file write by index and then set the
// length: emptying an array and pushing into it again would make the engine throw its storage
// away and grow a new one on every frame.
function vfxBWaveInto(out, ax, ay, bx, by, amp, cycles, phase, n) {
  var dx = bx - ax, dy = by - ay, len = Math.sqrt(dx * dx + dy * dy), nx = 0, ny = 0, i, t, env, off;
  ax = +ax; ay = +ay; bx = +bx; by = +by;
  amp = vfxBNum(amp, 10); cycles = vfxBNum(cycles, 2); phase = vfxBNum(phase, 0);
  n = vfxBCount(n, Math.max(16, Math.min(96, Math.round(Math.abs(cycles) * 14))), 256);
  if (len > 1e-9) { nx = -dy / len; ny = dx / len; }
  for (i = 0; i <= n; i++) {
    t = i / n;
    env = Math.min(1, Math.min(t, 1 - t) * 6); env = env * env * (3 - 2 * env);
    off = Math.sin(t * cycles * VFXB_TAU + phase) * amp * env;
    out[2 * i] = ax + dx * t + nx * off; out[2 * i + 1] = ay + dy * t + ny * off;
  }
  if (out.length !== 2 * n + 2) out.length = 2 * n + 2;
  return out;
}
function vfxSpiral(cx, cy, r0, r1, a0, turns, n) {
  var out = [], i, t, a, r;
  cx = +cx; cy = +cy; r0 = +r0; r1 = +r1; a0 = +a0;
  turns = vfxBNum(turns, 1);
  n = vfxBCount(n, Math.max(16, Math.min(160, Math.ceil(Math.abs(turns) * 28))), 256);
  for (i = 0; i <= n; i++) {
    t = i / n; a = a0 + turns * VFXB_TAU * t; r = r0 + (r1 - r0) * t;
    out.push(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
  }
  return out;
}
// A smooth curve through every given point (Catmull-Rom), n segments in all.
function vfxCurve(points, n) {
  var out = [], m = points ? points.length >> 1 : 0, k, i, t, i0, i3, j, p0, p1, p2, p3;
  if (m < 1) return out;
  if (m === 1) { out.push(+points[0], +points[1], +points[0], +points[1]); return out; }
  n = vfxBCount(n, Math.min(256, (m - 1) * 10), 256);
  for (k = 0; k <= n; k++) {
    t = k / n * (m - 1); i = Math.floor(t); if (i > m - 2) i = m - 2; t -= i;
    i0 = i > 0 ? i - 1 : 0; i3 = i + 2 < m ? i + 2 : m - 1;
    for (j = 0; j < 2; j++) {
      p0 = +points[2 * i0 + j]; p1 = +points[2 * i + j]; p2 = +points[2 * i + 2 + j]; p3 = +points[2 * i3 + j];
      out.push(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t));
    }
  }
  return out;
}
// A lightning polyline: joints thrown to alternate sides of the line, the ends pinned.
function vfxJag(ax, ay, bx, by, jag, n, rng) {
  return vfxBJagInto([], ax, ay, bx, by, vfxBNum(jag, 12), n, vfxBRngOf(rng, vfxBSeed(ax + bx, ay + by, 7)));
}
function vfxBJagInto(out, ax, ay, bx, by, jag, n, rnd) {
  var dx = bx - ax, dy = by - ay, len = Math.sqrt(dx * dx + dy * dy), nx = 0, ny = 0, i, t, env, off, side = rnd() < 0.5 ? -1 : 1;
  ax = +ax; ay = +ay; bx = +bx; by = +by;
  n = vfxBCount(n, Math.max(3, Math.min(60, Math.round(len / 22))), 60);
  if (len > 1e-9) { nx = -dy / len; ny = dx / len; }
  out[0] = ax; out[1] = ay;
  for (i = 1; i < n; i++) {
    t = (i + (rnd() - 0.5) * 0.7) / n;
    if (rnd() < 0.74) side = -side;                         // mostly zigzag, now and then two the same way
    env = Math.min(1, Math.min(t, 1 - t) * 5);
    off = side * jag * (0.3 + 0.7 * rnd()) * env;
    if (!(t > 0 && t < 1) || off !== off) { t = i / n; off = 0; }      // a generator that returns rubbish must not put a hole in the path
    out[2 * i] = ax + dx * t + nx * off; out[2 * i + 1] = ay + dy * t + ny * off;
  }
  out[2 * n] = bx; out[2 * n + 1] = by;
  if (out.length !== 2 * n + 2) out.length = 2 * n + 2;
  return out;
}
// Pulls every joint of a path back inside a circle: how a decal keeps its cracks on its own square.
function vfxBPull(p, cx, cy, lim) {
  var i, dx, dy, d;
  for (i = 0; i < p.length; i += 2) {
    dx = p[i] - cx; dy = p[i + 1] - cy; d = Math.sqrt(dx * dx + dy * dy);
    if (d > lim) { p[i] = cx + dx * lim / d; p[i + 1] = cy + dy * lim / d; }
  }
}
// The point at share u (0..1) of the path's length, and the direction of travel there.
// out[0] = x, out[1] = y, out[2] = angle. A path with no length answers with its first point.
function vfxPathPoint(path, u, out) {
  var n = path ? path.length >> 1 : 0, i, dx, dy, d, len = 0, want, acc = 0, lx = 1, ly = 0;
  out = out || [0, 0, 0];
  out[0] = n ? +path[0] || 0 : 0; out[1] = n ? +path[1] || 0 : 0; out[2] = 0;
  if (n < 2) return out;
  for (i = 1; i < n; i++) { dx = path[2 * i] - path[2 * i - 2]; dy = path[2 * i + 1] - path[2 * i - 1]; len += Math.sqrt(dx * dx + dy * dy); }
  if (!(len > 1e-9) || len === Infinity) return out;
  u = u > 0 ? (u < 1 ? u : 1) : 0;
  want = u * len;
  for (i = 1; i < n; i++) {
    dx = path[2 * i] - path[2 * i - 2]; dy = path[2 * i + 1] - path[2 * i - 1]; d = Math.sqrt(dx * dx + dy * dy);
    if (d < 1e-9) continue;
    lx = dx; ly = dy;
    if (acc + d >= want) {
      d = (want - acc) / d;
      out[0] = +path[2 * i - 2] + dx * d; out[1] = +path[2 * i - 1] + dy * d; out[2] = Math.atan2(dy, dx);
      return out;
    }
    acc += d;
  }
  out[0] = +path[2 * n - 2]; out[1] = +path[2 * n - 1]; out[2] = Math.atan2(ly, lx);      // rounding left us a hair short of the end
  return out;
}

/* ---------- ribbon outlines ---------- */
/* A ribbon is built in two steps. vfxBStations walks the visible part of the path and leaves a row
   of stations (point, sideways direction, how far along). vfxBOutline then gives every station a
   half-width from the taper and writes the two edges. Several outlines (ink, body, core, bristles)
   are cut from one row of stations, which is why the steps are apart. */
var VFXB_MAX = 256;
var vfxBSx = new Float64Array(VFXB_MAX), vfxBSy = new Float64Array(VFXB_MAX);      // station
var vfxBNx = new Float64Array(VFXB_MAX), vfxBNy = new Float64Array(VFXB_MAX);      // its sideways unit vector
var vfxBSa = new Float64Array(VFXB_MAX);                                           // distance along the whole path
var vfxBSt = new Float64Array(VFXB_MAX);                                           // 0..1 along the visible part
var vfxBMi = new Float64Array(VFXB_MAX);                                           // widening at a sharp corner
var vfxBOut = new Float64Array(VFXB_MAX * 4 + 8);                                  // one edge forward, the other back
var vfxBCum = new Float64Array(320);
var vfxBWin = 0, vfxBLen = 0, vfxBStep = 16, vfxBFit = 1;
var vfxBPt = [0, 0, 0];

function vfxBMeasure(path, n) {
  var cum = vfxBCum, i, dx, dy, len = 0;
  if (cum.length < n) cum = vfxBCum = new Float64Array(n + 64);
  cum[0] = 0;
  for (i = 1; i < n; i++) {
    dx = path[2 * i] - path[2 * i - 2]; dy = path[2 * i + 1] - path[2 * i - 1];
    len += Math.sqrt(dx * dx + dy * dy); cum[i] = len;
  }
  return len;
}
// Returns how many stations it laid, 0 when there is nothing to draw (no length, or tail >= head).
// It keeps every joint of the path that is in view, so a lightning bolt keeps its corners, and adds
// stations between far-apart joints so that a two-point line can still swell and taper.
function vfxBStations(path, tail, head) {
  var n = path ? path.length >> 1 : 0, cum, len, s0, s1, win, step, m = 0, i, k, a, b, d, from, to, pieces, s, x0, y0, ux, uy, pux = 0, puy = 0, tx, ty, l, c;
  vfxBWin = 0; vfxBLen = 0;
  if (n < 2) return 0;
  len = vfxBMeasure(path, n);
  if (!(len > 1e-6)) return 0;
  tail = tail > 0 ? (tail < 1 ? tail : 1) : 0;
  head = head > 0 ? (head < 1 ? head : 1) : 0;
  if (!(head > tail)) return 0;
  s0 = tail * len; s1 = head * len; win = s1 - s0;
  if (!(win > 1e-6)) return 0;
  vfxBWin = win; vfxBLen = len;
  cum = vfxBCum;
  step = win / vfxBStep; if (step < 1.5) step = 1.5;
  if (n + vfxBStep + 6 > VFXB_MAX) return vfxBStationsEven(path, n, s0, s1);
  for (i = 1; i < n; i++) {
    a = cum[i - 1]; b = cum[i]; d = b - a;
    if (d < 1e-9 || b <= s0) continue;
    if (a >= s1) break;
    from = a > s0 ? a : s0; to = b < s1 ? b : s1;
    if (to - from < 1e-12) continue;
    x0 = +path[2 * i - 2]; y0 = +path[2 * i - 1];
    ux = (path[2 * i] - x0) / d; uy = (path[2 * i + 1] - y0) / d;
    if (m === 0) {
      vfxBSx[0] = x0 + ux * (from - a); vfxBSy[0] = y0 + uy * (from - a); vfxBNx[0] = -uy; vfxBNy[0] = ux; vfxBSa[0] = from; vfxBSt[0] = 0; vfxBMi[0] = 1;
      m = 1;
    }
    else {
      // A joint: the station already there leans half-way into the new direction, and is widened
      // so the ribbon keeps its width round the corner instead of pinching.
      tx = pux + ux; ty = puy + uy; l = Math.sqrt(tx * tx + ty * ty);
      if (l > 1e-6) {
        tx /= l; ty /= l; c = tx * ux + ty * uy;
        vfxBNx[m - 1] = -ty; vfxBNy[m - 1] = tx; vfxBMi[m - 1] = 1 / (c > 0.45 ? c : 0.45);
      }
    }
    pieces = Math.ceil((to - from) / step - 1e-9); if (pieces < 1) pieces = 1;
    for (k = 1; k <= pieces; k++) {
      s = from + (to - from) * k / pieces;
      vfxBSx[m] = x0 + ux * (s - a); vfxBSy[m] = y0 + uy * (s - a); vfxBNx[m] = -uy; vfxBNy[m] = ux; vfxBSa[m] = s; vfxBSt[m] = (s - s0) / win; vfxBMi[m] = 1;
      m++;
    }
    pux = ux; puy = uy;
  }
  if (m < 2) return 0;
  vfxBSt[m - 1] = 1;                                         // rounding must not leave the tip a hair short
  return m;
}
// A path with more joints than there is room for is simply sampled at even steps.
function vfxBStationsEven(path, n, s0, s1) {
  var cum = vfxBCum, m = VFXB_MAX - 8, i = 1, j, k, s, a, d, f, win = s1 - s0, x0, y0;
  for (k = 0; k < m; k++) {
    s = s0 + win * k / (m - 1);
    while (i < n - 1 && (cum[i] < s || cum[i] - cum[i - 1] < 1e-9)) i++;
    j = i; while (j > 1 && cum[j] - cum[j - 1] < 1e-9) j--;
    a = cum[j - 1]; d = cum[j] - a; if (d < 1e-9) d = 1e-9;
    x0 = +path[2 * j - 2]; y0 = +path[2 * j - 1];
    f = Math.min(1, (s - a) / d);
    vfxBSx[k] = x0 + (path[2 * j] - x0) * f; vfxBSy[k] = y0 + (path[2 * j + 1] - y0) * f;
    vfxBNx[k] = -(path[2 * j + 1] - y0) / d; vfxBNy[k] = (path[2 * j] - x0) / d;
    vfxBSa[k] = s; vfxBSt[k] = k / (m - 1); vfxBMi[k] = 1;
  }
  return m;
}

/* The width of a ribbon, 0..1, along its visible length. Every named shape is smooth where it is
   widest (no corner in the silhouette) and comes to a point with a real angle at the tip.
   It is worked out for a whole row at once: dst[i] for the share (src[i] - t0) / span, i from i0 to
   i1. One call for a row instead of one for each station keeps the numbers out of the garbage
   collector's way (a number handed to another function is boxed). A share outside 0..1 is width 0. */
var vfxBTf = new Float64Array(VFXB_MAX), vfxBTg = new Float64Array(VFXB_MAX);       // the taper of an outline, and of the body it follows
var vfxBOne = new Float64Array(1);
function vfxBTapers(dst, src, i0, i1, taper, t0, span) {
  var kind = 1, a = 0.12, b = 0.12, i, t, k, x;
  if (taper != null) {
    if (typeof taper === "string") kind = taper === "even" ? 0 : taper === "crescent" ? 2 : taper === "wave" ? 3 : taper === "spike" ? 4 : taper === "flame" ? 5 : taper === "claw" ? 6 : 1;
    else {
      kind = 0;
      if (taper.length >= 2) {
        a = +taper[0]; b = +taper[1];
        if (!(a > 0)) a = 0; if (!(b > 0)) b = 0;
        if (a + b > 1) { k = a + b; a /= k; b /= k; }
      }
    }
  }
  for (i = i0; i <= i1; i++) {
    t = (src[i] - t0) / span;
    if (!(t >= 0 && t <= 1)) k = 0;
    else if (kind === 0) {
      // "even" and [in, out]: swell over the first share, full in the middle, narrow over the last
      // share. A share of 0 leaves that end cut square.
      k = 1;
      if (t < a) k = Math.sin(t / a * Math.PI / 2);
      if (t > 1 - b) { x = Math.sin((1 - t) / b * Math.PI / 2); if (x < k) k = x; }
    }
    else if (t === 0) k = kind === 4 ? 1 : 0;
    else if (t === 1) k = 0;
    else if (kind === 2) k = Math.pow(Math.sin(Math.PI * t), 0.9);                 // "crescent"
    else if (kind === 3) k = Math.pow(Math.sin(Math.PI * t), 0.6) * (0.66 + 0.34 * Math.cos((t - 0.5) * VFXB_TAU * 3));      // "wave"
    else if (kind === 4) k = Math.pow(1 - t, 0.85);                                // "spike", a crack: full at the root
    else if (kind === 5) {                                                         // "flame": round foot, long licking tip
      if (t < 0.3) k = Math.pow(Math.sin(t / 0.3 * Math.PI / 2), 0.6);
      else k = Math.pow(Math.cos((t - 0.3) / 0.7 * Math.PI / 2), 1.9);
    }
    else if (kind === 6) {                                                         // "claw", a wave's back: broad foot, hooked end
      if (t < 0.1) k = Math.sin(t / 0.1 * Math.PI / 2);
      else k = Math.pow(Math.cos((t - 0.1) / 0.9 * Math.PI / 2), 1.15);
    }
    // "blade": a hair at the start, fattest three quarters along, then a sharp tip
    else if (t < 0.76) { x = t / 0.76; k = x * Math.sqrt(x) * (2.5 - 1.5 * x); }
    else { x = (t - 0.76) / 0.24; k = 1 - Math.pow(x, 1.8); }
    dst[i] = k;
  }
}
// The same for a single share t.
function vfxBTaper(taper, t) {
  vfxBOne[0] = t;
  vfxBTapers(vfxBOne, vfxBOne, 0, 0, taper, 0, 1);
  return vfxBOne[0];
}

/* The pen: how the next outline differs from the plain one. Set after vfxBPen(), read by vfxBOutline. */
var vfxBGrowL = 0, vfxBGrowR = 0;       // extra width on each side, in units (the ink edge)
var vfxBRough = 0, vfxBRSeed = 0;       // how uneven that extra width is, 0..1, and its seed
var vfxBOff = 0;                        // shift the whole outline sideways, in units (bristles, staff lines)
var vfxBOffF = 0;                       // shift it by a share of the body's half-width (a stripe that follows an edge)
var vfxBFitW = 0;                       // the body's half-width, when this outline is a part of a wider ribbon
var vfxBRefT = null;                    // the body's taper, for vfxBOffF
var vfxBT0 = 0, vfxBT1 = 1;             // use only this share of the stations
function vfxBPen() { vfxBGrowL = vfxBGrowR = vfxBRough = vfxBRSeed = vfxBOff = vfxBOffF = vfxBFitW = 0; vfxBRefT = null; vfxBT0 = 0; vfxBT1 = 1; }

// How uneven the ink edge is at each station, about -1..1, for one side of a ribbon. A row at a
// time, like the tapers and for the same reason.
var vfxBQl = new Float64Array(VFXB_MAX), vfxBQr = new Float64Array(VFXB_MAX);
function vfxBRoughRow(dst, i0, i1, lam, seed, seed2) {
  var i, s;
  for (i = i0; i <= i1; i++) { s = vfxBSa[i] * lam; dst[i] = vfxBNoise(s, seed) * 1.3 + vfxBNoise(s * 2.7, seed2) * 0.7 - 1; }
}
// Writes an outline into vfxBOut: k points along one edge, then k points back along the other.
// Returns k (0 = nothing).
function vfxBOutline(m, hw, taper) {
  var out = vfxBOut, tf = vfxBTf, tg = vfxBTg, t0 = vfxBT0, t1 = vfxBT1, sub = t0 > 0 || t1 < 1, rough = vfxBRough > 0 && (vfxBGrowL > 0 || vfxBGrowR > 0), i0 = 0, i1 = m - 1, k, i, j, f, e, l, r, lam, fit, ref, x, y, nx, ny, mi, shift;
  if (m < 2 || !(hw >= 0)) return 0;
  if (sub) {
    if (!(t1 > t0)) return 0;
    while (i0 < m - 1 && vfxBSt[i0 + 1] <= t0) i0++;
    while (i1 > 0 && vfxBSt[i1 - 1] >= t1) i1--;
    if (i1 - i0 < 1) return 0;
  }
  k = i1 - i0 + 1;
  // A stroke that is still short must not be as fat as it will be when it is long: it would read
  // as a blob. Keep it at least twice as long as it is wide.
  ref = vfxBFitW > 0 ? vfxBFitW : hw;
  fit = vfxBWin / (ref * 4 + 1e-9); if (fit > 1) fit = 1;
  vfxBFit = fit; hw *= fit; ref *= fit;
  lam = 1 / (ref * 1.7 > 9 ? ref * 1.7 : 9);
  if (sub) vfxBTapers(tf, vfxBSt, i0, i1, taper, t0, t1 - t0); else vfxBTapers(tf, vfxBSt, i0, i1, taper, 0, 1);
  if (vfxBOffF !== 0 && vfxBRefT) vfxBTapers(tg, vfxBSt, i0, i1, vfxBRefT, 0, 1); else tg = tf;
  if (rough) { vfxBRoughRow(vfxBQl, i0, i1, lam, vfxBRSeed, vfxBRSeed + 7); vfxBRoughRow(vfxBQr, i0, i1, lam, vfxBRSeed + 13, vfxBRSeed + 19); }
  for (i = i0; i <= i1; i++) {
    f = tf[i];
    l = r = hw * f;
    if (vfxBGrowL > 0 || vfxBGrowR > 0) {
      // The ink edge thins towards a tip more slowly than the body does, so the very tip is pure ink.
      e = f > 0 ? Math.sqrt(f) : 0;
      if (rough) { l += vfxBGrowL * e * (1 + vfxBRough * vfxBQl[i]); r += vfxBGrowR * e * (1 + vfxBRough * vfxBQr[i]); }
      else { l += vfxBGrowL * e; r += vfxBGrowR * e; }
    }
    mi = vfxBMi[i]; l *= mi; r *= mi;
    nx = vfxBNx[i]; ny = vfxBNy[i];
    shift = vfxBOff;
    if (vfxBOffF !== 0) shift += vfxBOffF * ref * tg[i];
    x = vfxBSx[i] + nx * shift; y = vfxBSy[i] + ny * shift;
    j = i - i0;                                              // this order winds the outline clockwise on screen
    out[2 * j] = x - nx * r; out[2 * j + 1] = y - ny * r;
    j = 2 * k - 1 - j;
    out[2 * j] = x + nx * l; out[2 * j + 1] = y + ny * l;
  }
  return k;
}
// Adds the outline in vfxBOut to the current path. Smooth unless sharp is set: each edge is a chain of
// curves through the stations that still lands exactly on the tip, so points stay points.
function vfxBTrace(ctx, k, sharp) {
  var o = vfxBOut, n = 2 * k, i;
  if (k < 2) return;
  ctx.moveTo(o[0], o[1]);
  if (sharp || k < 3) {
    for (i = 1; i < n; i++) ctx.lineTo(o[2 * i], o[2 * i + 1]);
  } else {
    for (i = 1; i < k - 2; i++) ctx.quadraticCurveTo(o[2 * i], o[2 * i + 1], (o[2 * i] + o[2 * i + 2]) / 2, (o[2 * i + 1] + o[2 * i + 3]) / 2);
    ctx.quadraticCurveTo(o[2 * k - 4], o[2 * k - 3], o[2 * k - 2], o[2 * k - 1]);
    ctx.lineTo(o[2 * k], o[2 * k + 1]);
    for (i = k + 1; i < n - 2; i++) ctx.quadraticCurveTo(o[2 * i], o[2 * i + 1], (o[2 * i] + o[2 * i + 2]) / 2, (o[2 * i + 1] + o[2 * i + 3]) / 2);
    ctx.quadraticCurveTo(o[2 * n - 4], o[2 * n - 3], o[2 * n - 2], o[2 * n - 1]);
  }
  ctx.closePath();
}
// A thin tapered sliver along a short path, added to the current path: cracks, burns, twigs.
function vfxBSliver(ctx, path, w, taper) {
  var m, k;
  vfxBStep = 5; m = vfxBStations(path, 0, 1); vfxBStep = 16;
  if (m < 2) return;
  vfxBPen(); k = vfxBOutline(m, w / 2, taper);
  if (k) vfxBTrace(ctx, k, true);
}

// The closed outline of a ribbon of widest width w over the part tail..head of the path, as a flat
// array that ends where it starts. Empty when there is nothing to show.
function vfxRibbonPoly(path, w, tail, head, taper) {
  var out = [], src = vfxBOut, m, k, i, n;
  w = vfxBPos(w, 0);
  if (!(w > 0)) return out;
  vfxBStep = 16;
  m = vfxBStations(path, vfxBNum(tail, 0), vfxBNum(head, 1));
  if (m < 2) return out;
  vfxBPen();
  k = vfxBOutline(m, w / 2, taper);
  n = 4 * k;
  for (i = 0; i < n; i++) out.push(src[i]);
  if (n >= 4 && (out[0] !== out[n - 2] || out[1] !== out[n - 1])) out.push(out[0], out[1]);
  return out;
}

/* ---------- the ribbon ---------- */
var vfxBGa = 1, vfxBGc = "source-over";
// Light on the glow layer adds up, so two crossing strokes burn brighter where they cross.
function vfxBGlowOn(g, alpha) {
  vfxBGa = g.globalAlpha; vfxBGc = g.globalCompositeOperation;
  g.globalCompositeOperation = "lighter"; g.globalAlpha = vfxBGa * alpha;
}
function vfxBGlowOff(g) { g.globalAlpha = vfxBGa; g.globalCompositeOperation = vfxBGc; }

// Ink flecks thrown off the edge as the head of the stroke passes. Each fleck has a fixed place on
// the path and is drawn from how long ago the head went by, so no state is kept between frames.
function vfxBFlecks(ctx, path, count, w, tail, head, seed) {
  var pt = vfxBPt, any = false, i, a, k, side, ang, d, size, fl, x, y, ca, sa;
  for (i = 0; i < count; i++) {
    a = 0.06 + 0.9 * vfxBHash(i, seed + 101);
    k = (head - a) / 0.42;
    if (!(k > 0 && k < 1)) continue;
    vfxPathPoint(path, a, pt);
    side = vfxBHash(i, seed + 211) < 0.5 ? -1 : 1;
    ang = pt[2] + side * (0.55 + 0.75 * vfxBHash(i, seed + 307));
    d = w * (0.55 + 1.5 * vfxBHash(i, seed + 401)) * (1 - (1 - k) * (1 - k));         // out fast, then it hangs
    size = (1 + w * (0.05 + 0.09 * vfxBHash(i, seed + 503))) * (1 - k * k) * (1 - vfxBSmooth((tail - a + 0.3) / 0.3));
    if (size < 0.3) continue;
    ca = Math.cos(ang); sa = Math.sin(ang);
    x = pt[0] + ca * d; y = pt[1] + sa * d;
    fl = size * (1.6 + 2.2 * (1 - k));                                               // long while it is fast
    if (!any) { ctx.beginPath(); any = true; }
    ctx.moveTo(x + ca * fl, y + sa * fl);
    ctx.lineTo(x - sa * size * 0.5, y + ca * size * 0.5);
    ctx.lineTo(x - ca * fl * 0.5, y - sa * fl * 0.5);
    ctx.lineTo(x + sa * size * 0.5, y - ca * size * 0.5);
    ctx.closePath();
  }
  if (any) ctx.fill();
}

/* vfxRibbon(L, path, o): one brush stroke in four passes.
   o.w            widest width in units (16)
   o.tail, o.head the visible part of the path, 0..1 (0 and 1). Raise head to draw the stroke in,
                  raise tail so that it leaves from the back. The taper always fits what is visible,
                  so a growing stroke has its sharp tip the whole time.
   o.taper        "blade" (default), "crescent", "wave", "even" or [in, out]
   o.ink, o.glow, o.core   colours of the edge, the body and the hot middle; false leaves that pass out
   o.hot          optional second body tone, laid along the lit side like a cel highlight
   o.coreW        width of the core as a share of w (0.3)
   o.aura         strength of the body on the glow layer, 0..1 (0.5)
   o.flecks       how many ink flecks the stroke throws (6; 0 for none)
   o.dry          false to leave out the split-bristle hairs at the tail
   o.sharp        true keeps the corners of the path (lightning) instead of rounding them
   o.motif        function (L, x, y, angle, i) called every o.step units (default 1.6 w, at least 20)
                  along the visible part; i counts from the start of the path, so a motif keeps its
                  number while the stroke moves
   o.seed, o.alpha, o.layer ("front" or "back") */
function vfxRibbon(L, path, o) {
  var ctx, glow, w, tail, head, taper, alpha, sharp, m, len, seed, ink, body, core, hot, ga, k, i, fit, grow, coreW, count, step, s, x, y, a, pt;
  if (!L || !path) return;
  o = o || VFXB_NONE;
  ctx = o.layer === "back" ? L.back : L.front; glow = L.glow;
  if (!ctx) return;
  w = vfxBPos(o.w, 16);
  tail = vfxBNum(o.tail, 0); head = vfxBNum(o.head, 1);
  alpha = vfxBUnit(o.alpha, 1); if (alpha <= 0) return;
  taper = o.taper == null ? "blade" : o.taper; sharp = !!o.sharp;
  vfxBStep = sharp ? 6 : 16;
  m = vfxBStations(path, tail, head);
  vfxBStep = 16;
  if (m < 2) return;
  len = vfxBLen;
  tail = tail > 0 ? (tail < 1 ? tail : 1) : 0; head = head < 1 ? head : 1;
  seed = o.seed == null ? vfxBSeed(path[0], path[1], path.length) : vfxBSeedOf(o.seed);
  ink = o.ink === false ? "" : vfxBCol(o.ink, VFXB_INK);
  body = o.glow === false ? "" : vfxBCol(o.glow, VFXB_GLOW);
  core = o.core === false ? "" : vfxBCol(o.core, VFXB_CORE);
  hot = vfxBCol(o.hot, "");
  ga = ctx.globalAlpha;
  ctx.globalAlpha = ga * alpha;

  // (a) the ink: wider than the body, heavier on one side, uneven like a loaded brush
  if (ink) {
    grow = vfxBPos(o.inkW, Math.max(2.2, w * 0.15));
    vfxBPen(); vfxBFitW = w / 2; vfxBGrowL = grow * 0.8; vfxBGrowR = grow * 1.5; vfxBRough = 0.5; vfxBRSeed = seed;
    k = vfxBOutline(m, w / 2, taper); fit = vfxBFit;
    ctx.fillStyle = ink;
    ctx.beginPath(); vfxBTrace(ctx, k, sharp);
    if (!sharp && o.dry !== false && w >= 8) {
      // where the brush ran dry: a few hairs trailing beside the thin end of the stroke
      for (i = 0; i < 3; i++) {
        vfxBPen(); vfxBOff = (i % 2 ? 1 : -1) * w * (0.3 + 0.15 * i) * fit;
        vfxBT0 = 0.02 * i; vfxBT1 = Math.min(0.3 + 0.24 * vfxBHash(i, seed + 61), w * (4 + 5 * vfxBHash(i, seed + 67)) / vfxBWin);      // never longer than a few widths
        k = vfxBOutline(m, Math.max(0.55, w * 0.032), VFXB_BOTH);
        if (k) vfxBTrace(ctx, k, false);
      }
    }
    ctx.fill();
    count = o.flecks == null ? 6 : Math.min(40, o.flecks | 0);
    if (count > 0) vfxBFlecks(ctx, path, count, w, tail, head, seed);
  }

  // (b) the body, and the same shape as light on the glow layer
  if (body) {
    vfxBPen(); k = vfxBOutline(m, w / 2, taper);
    ctx.fillStyle = body;
    ctx.beginPath(); vfxBTrace(ctx, k, sharp); ctx.fill();
    if (glow) {
      vfxBGlowOn(glow, alpha * vfxBUnit(o.aura, 0.5)); glow.fillStyle = body;
      glow.beginPath(); vfxBTrace(glow, k, sharp); glow.fill();
      vfxBGlowOff(glow);
    }
    if (hot) {
      vfxBPen(); vfxBFitW = w / 2; vfxBRefT = taper; vfxBOffF = 0.3;
      k = vfxBOutline(m, w * 0.31, taper);
      ctx.fillStyle = hot;
      ctx.beginPath(); vfxBTrace(ctx, k, sharp); ctx.fill();
    }
  }

  // (c) the white-hot core: starts a little after the tail, runs right to the tip, sits off-centre
  coreW = vfxBNum(o.coreW, 0.3);
  if (core && coreW > 0) {
    vfxBPen(); vfxBFitW = w / 2; vfxBRefT = taper; vfxBOffF = 0.14; vfxBT0 = 0.05;
    k = vfxBOutline(m, w * coreW / 2, taper);
    if (k) {
      ctx.fillStyle = core;
      ctx.beginPath(); vfxBTrace(ctx, k, sharp); ctx.fill();
      if (glow) {
        vfxBGlowOn(glow, alpha); glow.fillStyle = core;
        glow.beginPath(); vfxBTrace(glow, k, sharp); glow.fill();
        vfxBGlowOff(glow);
      }
    }
  }
  ctx.globalAlpha = ga;

  // (d) the motif. It is called last and may itself draw ribbons, so nothing above is read after it.
  if (typeof o.motif === "function") {
    step = vfxBPos(o.step, Math.max(20, w * 1.6));
    pt = vfxBPt;
    i = Math.ceil(tail * len / step - 0.5); if (i < 0) i = 0;
    for (count = 0; count < 64; count++, i++) {
      s = (i + 0.5) * step;
      if (s > head * len) break;
      vfxPathPoint(path, s / len, pt);
      x = pt[0]; y = pt[1]; a = pt[2];
      o.motif(L, x, y, a, i);
    }
  }
}

/* ---------- lightning ---------- */
/* Scratch paths. Each has one user and so one size: an array that is cleared and filled again, or
   that changes its length from one call to the next, gets new storage every time. They are written
   by index and never cleared. */
var vfxBPathA = [], vfxBPathB = [], vfxBPathC = [];        // a bolt: its trunk, a twig, a twig's fork
var vfxBPathF = [];                                        // the staff's wave
var vfxBPathT = [], vfxBPathW = [], vfxBPathH = [];        // a flame's tongue, a wave's back, a dragon's whisker
var VFXB_BOLT = [0.05, 0.6], VFXB_TWIG = [0.04, 0.9];
var vfxBBoltO = { w: 0, tail: 0, head: 1, taper: null, ink: "", glow: "", core: "", coreW: 0.36, aura: 0.75, flecks: 0, dry: false, sharp: true, seed: 0, alpha: 1, layer: "front" };

/* vfxBolt(L, ax, ay, bx, by, o): a jagged strike from a to b with forks.
   o.w (about 4.5% of the length, 6..12), o.jag (sideways throw of a joint), o.n (joints),
   o.branches (3), o.tail, o.head (as for a ribbon: forks grow as the head passes their root),
   o.ink, o.glow, o.core, o.alpha, o.layer.
   Its shape: o.seed fixes it; with o.u (0..1) it holds still and re-strikes o.rejag (5) times over
   the span, the way lightning is animated on threes; with neither, each call takes a fresh shape
   from o.rng. */
function vfxBolt(L, ax, ay, bx, by, o) {
  var dx = bx - ax, dy = by - ay, dist = Math.sqrt(dx * dx + dy * dy), main = vfxBPathA, twig = vfxBPathB, fork = vfxBPathC,
    ro = vfxBBoltO, w, jag, n, np, seed, tail, head, branches, b, idx, rt, ang, bl, rx, ry, bh, bt, mid, fa, fl;
  if (!L || !isFinite(dist) || dist < 0.5) return;
  ax = +ax; ay = +ay; bx = +bx; by = +by;
  o = o || VFXB_NONE;
  w = vfxBPos(o.w, Math.max(6, Math.min(12, dist * 0.045)));
  jag = vfxBNum(o.jag, Math.max(5, Math.min(26, dist * 0.085)));
  n = o.n > 0 ? Math.round(o.n) : Math.max(4, Math.round(dist / 20));
  tail = vfxBNum(o.tail, 0); head = vfxBNum(o.head, 1);
  if (o.seed != null) seed = vfxBSeedOf(o.seed);
  else if (o.u != null) seed = vfxBSeed(ax + bx, ay + by, Math.floor(vfxBUnit(o.u, 0) * (o.rejag > 0 ? o.rejag : 5)) + 1);
  else if (typeof o.rng === "function") seed = Math.floor(o.rng() * 4294967296) | 0;
  else seed = vfxBSeed(ax + bx, ay + by, 3);
  vfxBSow(seed);
  vfxBJagInto(main, ax, ay, bx, by, jag, n, vfxBR);
  np = main.length >> 1;
  ro.ink = o.ink === false ? false : vfxBCol(o.ink, VFXB_INK);
  ro.glow = o.glow === false ? false : vfxBCol(o.glow, "#FFD84A");
  ro.core = o.core === false ? false : vfxBCol(o.core, VFXB_CORE);
  ro.alpha = vfxBUnit(o.alpha, 1); ro.layer = o.layer === "back" ? "back" : "front";
  branches = o.branches == null ? 3 : Math.max(0, Math.min(8, o.branches | 0));
  // The forks are drawn first so the main stroke lies over their roots. Every fork takes the same
  // count of random numbers whether it is in view or not: that keeps the rest from changing shape
  // while the head moves.
  for (b = 0; b < branches; b++) {
    idx = 1 + Math.floor(vfxBR() * (np - 2)); if (idx > np - 2) idx = np - 2;
    rt = idx / (np - 1);
    rx = main[2 * idx]; ry = main[2 * idx + 1];
    ang = Math.atan2(dy, dx) + (vfxBR() < 0.5 ? -1 : 1) * (0.35 + 0.6 * vfxBR());
    bl = dist * (0.16 + 0.26 * vfxBR()) * (1 - 0.45 * rt);
    vfxBJagInto(twig, rx, ry, rx + Math.cos(ang) * bl, ry + Math.sin(ang) * bl, jag * 0.6, Math.max(3, Math.round(bl / 16)), vfxBR);
    mid = (twig.length >> 2) * 2;
    fa = ang + (vfxBR() < 0.5 ? -1 : 1) * (0.4 + 0.4 * vfxBR()); fl = bl * (0.35 + 0.25 * vfxBR());
    vfxBJagInto(fork, twig[mid], twig[mid + 1], twig[mid] + Math.cos(fa) * fl, twig[mid + 1] + Math.sin(fa) * fl, jag * 0.4, 3, vfxBR);
    bh = (head - rt) / 0.22; bh = bh > 1 ? 1 : bh;
    bt = (tail - rt) / 0.35; bt = bt < 0 ? 0 : bt;
    if (!(bh > bt)) continue;
    ro.seed = seed + 31 * (b + 1);
    if (b % 2 === 0 && bh > 0.5) {
      ro.w = w * 0.34; ro.tail = bt; ro.head = (bh - 0.5) * 2; ro.taper = VFXB_TWIG;
      vfxRibbon(L, fork, ro);
    }
    ro.w = w * 0.56; ro.tail = bt; ro.head = bh; ro.taper = VFXB_TWIG;
    vfxRibbon(L, twig, ro);
  }
  ro.w = w; ro.tail = tail; ro.head = head; ro.taper = o.taper == null ? VFXB_BOLT : o.taper; ro.seed = seed;
  vfxRibbon(L, main, ro);
}

/* ---------- arcs, bands and discs ---------- */
/* Small pieces that add one closed shape to the current path. Shapes that share a path are always
   wound the same way round: where two overlap, the fill rule would otherwise punch a hole. */
function vfxBDisc(ctx, x, y, r, acw) {
  if (!(r > 0)) return;
  ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, VFXB_TAU, !!acw); ctx.closePath();
}
// A crescent lying on a circle: crisp outer edge at radius r, thickest (th) in the middle of its
// sweep and pointed at both ends. sq flattens the circle into an ellipse.
var vfxBBandPow = 0.7;                  // lower = the band keeps its thickness longer before it tapers
function vfxBBand(ctx, x, y, r, th, a0, a1, sq) {
  var span = a1 - a0, n = Math.ceil(Math.abs(span) * r / 7), i, a, rr;
  if (!(r > 0) || !(span > 0)) return;
  if (n < 5) n = 5; if (n > 44) n = 44;
  if (th > r) th = r;
  ctx.moveTo(x + Math.cos(a0) * r, y + Math.sin(a0) * r * sq);
  for (i = 1; i <= n; i++) { a = a0 + span * i / n; ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r * sq); }
  for (i = n - 1; i >= 1; i--) {
    a = a0 + span * i / n; rr = r - th * Math.pow(Math.sin(Math.PI * i / n), vfxBBandPow);
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr * sq);
  }
  ctx.closePath();
}
// A strip of even thickness along a circle from a0 to a1, cut square at the start and brought to
// a point over the last sixth: a ring being drawn.
function vfxBStrip(ctx, x, y, r, th, a0, a1) {
  var span = a1 - a0, n = Math.ceil(Math.abs(span) * r / 7), i, a, t, rr;
  if (!(r > 0) || !(span > 0)) return;
  if (n < 4) n = 4; if (n > 56) n = 56;
  if (th > r) th = r;
  ctx.moveTo(x + Math.cos(a0) * r, y + Math.sin(a0) * r);
  for (i = 1; i <= n; i++) { a = a0 + span * i / n; ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); }
  for (i = n - 1; i >= 0; i--) {
    t = i / n; a = a0 + span * t; rr = r - th * Math.min(1, (1 - t) * 6);
    ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  ctx.closePath();
}
// The band between a regular polygon and a smaller one inside it. Many sides make a ring.
function vfxBPolyBand(ctx, x, y, r, th, sides, rot) {
  var i, a, ri;
  if (!(r > 0) || !(th > 0)) return;
  ri = r - th / Math.cos(Math.PI / sides);
  for (i = 0; i < sides; i++) {
    a = rot + i / sides * VFXB_TAU;
    if (i) ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); else ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.closePath();
  if (!(ri > 0.2)) return;                                  // so thick that it is a solid shape
  for (i = sides; i > 0; i--) {
    a = rot + i / sides * VFXB_TAU;
    if (i < sides) ctx.lineTo(x + Math.cos(a) * ri, y + Math.sin(a) * ri); else ctx.moveTo(x + Math.cos(a) * ri, y + Math.sin(a) * ri);
  }
  ctx.closePath();
}
// A long eye-shaped cut from a to b, hw at its widest: two curves that meet in points.
function vfxBLens(ctx, ax, ay, bx, by, hw) {
  var mx = (ax + bx) / 2, my = (ay + by) / 2, dx = bx - ax, dy = by - ay, d = Math.sqrt(dx * dx + dy * dy), nx, ny;
  if (!(d > 1e-6)) return;
  nx = -dy / d * hw * 2; ny = dx / d * hw * 2;              // a curve reaches half-way to its handle
  ctx.moveTo(ax, ay);
  ctx.quadraticCurveTo(mx - nx, my - ny, bx, by);
  ctx.quadraticCurveTo(mx + nx, my + ny, ax, ay);
  ctx.closePath();
}
// An ink blot: a closed blob whose edge wanders inwards from radius r. Reads the sown stream.
var VFXB_POLY = 96;
var vfxBWx = new Float64Array(VFXB_POLY), vfxBWy = new Float64Array(VFXB_POLY);
var vfxBGx = new Float64Array(VFXB_POLY), vfxBGy = new Float64Array(VFXB_POLY);
function vfxBBlot(ctx, x, y, r, rough, n) {
  var px = vfxBWx, py = vfxBWy, i, j, a, rr;
  if (n > VFXB_POLY) n = VFXB_POLY;
  for (i = 0; i < n; i++) {
    a = i / n * VFXB_TAU; rr = r * (1 - rough * vfxBR());
    px[i] = x + Math.cos(a) * rr; py[i] = y + Math.sin(a) * rr;
  }
  if (!(r > 0)) return;
  ctx.moveTo((px[n - 1] + px[0]) / 2, (py[n - 1] + py[0]) / 2);
  for (i = 0; i < n; i++) { j = (i + 1) % n; ctx.quadraticCurveTo(px[i], py[i], (px[i] + px[j]) / 2, (py[i] + py[j]) / 2); }
  ctx.closePath();
}

/* ---------- shockwave ring ---------- */
function vfxBRingPass(ctx, x, y, r, th, segs, gap, rot, sq, seed, grow, core) {
  var sector = VFXB_TAU / segs, i, mid, span, pad = grow > 0 ? grow / r : 0;
  vfxBBandPow = 0.42;
  ctx.beginPath();
  for (i = 0; i < segs; i++) {
    mid = rot + (i + (vfxBHash(i, seed) - 0.5) * 0.5) * sector;
    span = sector * (1 - gap) * (0.72 + 0.56 * vfxBHash(i, seed + 50));
    if (core) vfxBBand(ctx, x, y, r - th * 0.1, th * 0.38, mid - span * 0.36, mid + span * 0.36, sq);
    else vfxBBand(ctx, x, y, r + grow, th + grow * 2, mid - span / 2 - pad, mid + span / 2 + pad, sq);
  }
  ctx.fill();
  vfxBBandPow = 0.7;
}
/* vfxRing(L, x, y, r, o): a shockwave ring at radius r, made of a few long crescents: a crisp outer
   edge, a thickness that swells and thins, a break here and there. The caller grows r; o.u (0..1,
   default 0) is the ring's age: it thins and its breaks open until it is a scatter of slivers.
   o.w (thickness, 13% of r, at least 3), o.segs (5), o.rot, o.squash (1; less lays it on the floor),
   o.echo (false to leave out the faint inner ring), o.ink, o.glow, o.core, o.alpha, o.seed, o.layer */
function vfxRing(L, x, y, r, o) {
  var ctx, glow, u, segs, w, th, sq, seed, rot, gap, alpha, ga, ink, body, core, grow;
  x = +x; y = +y; r = +r;
  if (!L || !(r > 0.5) || !isFinite(x + y + r)) return;
  o = o || VFXB_NONE;
  ctx = o.layer === "back" ? L.back : L.front; glow = L.glow;
  if (!ctx) return;
  alpha = vfxBUnit(o.alpha, 1); if (alpha <= 0) return;
  u = vfxBUnit(o.u, 0);
  segs = vfxBCount(o.segs, 5, 12);
  w = vfxBPos(o.w, Math.max(3, r * 0.13));
  th = w * (1 - 0.78 * u); if (th < 0.4) return;
  sq = vfxBNum(o.squash, 1);
  seed = o.seed == null ? vfxBSeed(x, y, 11) : vfxBSeedOf(o.seed);
  rot = vfxBNum(o.rot, vfxBHash(1, seed) * VFXB_TAU);
  gap = -0.1 + 0.8 * u;                                     // young: the crescents overlap into a ring with a break or two
  ink = o.ink === false ? "" : vfxBCol(o.ink, VFXB_INK);
  body = o.glow === false ? "" : vfxBCol(o.glow, VFXB_GLOW);
  core = o.core === false || !(r > th * 0.1) ? "" : vfxBCol(o.core, VFXB_CORE);      // a ring far thicker than it is wide has no room for a core
  grow = Math.max(1.4, th * 0.22);
  ga = ctx.globalAlpha; ctx.globalAlpha = ga * alpha;
  if (ink) { ctx.fillStyle = ink; vfxBRingPass(ctx, x, y, r, th, segs, gap, rot, sq, seed, grow, false); }
  if (body) {
    ctx.fillStyle = body; vfxBRingPass(ctx, x, y, r, th, segs, gap, rot, sq, seed, 0, false);
    if (o.echo !== false && r > 14) vfxBRingPass(ctx, x, y, r * 0.72, th * 0.45, segs + 2, gap + 0.2, rot + 0.6, sq, seed + 5, 0, false);
  }
  if (core) { ctx.fillStyle = core; vfxBRingPass(ctx, x, y, r, th, segs, gap, rot, sq, seed, 0, true); }
  ctx.globalAlpha = ga;
  if (glow) {
    vfxBGlowOn(glow, alpha * 0.75);
    if (body) { glow.fillStyle = body; vfxBRingPass(glow, x, y, r, th, segs, gap, rot, sq, seed, 0, false); }
    if (core) { glow.fillStyle = core; vfxBRingPass(glow, x, y, r, th, segs, gap, rot, sq, seed, 0, true); }
    vfxBGlowOff(glow);
  }
}

/* ---------- speed lines ---------- */
function vfxBSpeedPass(ctx, x, y, n, r0, r1, u, dir, spread, w, seed, light) {
  var i, a, inner, outer, da, any = false;
  for (i = 0; i < n; i++) {
    if ((i % 3 === 1) !== light) continue;
    a = dir + ((i + 0.5 + (vfxBHash(i, seed) - 0.5) * 0.8) / n - 0.5) * spread;
    inner = r0 * (0.8 + 0.6 * vfxBHash(i, seed + 3)) + (r1 - r0) * 0.55 * u;
    outer = r1 * (0.62 + 0.38 * vfxBHash(i, seed + 5));
    if (outer - inner < 4) continue;
    da = w * (0.35 + 0.65 * vfxBHash(i, seed + 7)) * (1 - 0.85 * u) / 2 / outer;
    if (!any) { ctx.beginPath(); any = true; }
    ctx.moveTo(x + Math.cos(a) * inner, y + Math.sin(a) * inner);
    ctx.lineTo(x + Math.cos(a - da) * outer, y + Math.sin(a - da) * outer);
    ctx.lineTo(x + Math.cos(a + da) * outer, y + Math.sin(a + da) * outer);
    ctx.closePath();
  }
  if (any) ctx.fill();
}
/* vfxSpeedLines(L, x, y, o): manga speed lines pointing at a centre: needles that are thick far out
   and come to a point near the hit. Two in three are ink, the third is white and also glows, the
   black-and-white of an impact frame.
   o.n (26), o.r0 (34, the clear space round the centre), o.r1 (150, how far out they start),
   o.w (4.5, thickness at the outer end), o.u (0..1, default 0: the lines thin and pull away outwards),
   o.dir (o.ang is read too) and o.spread (a fan instead of the full circle), o.flick (4: how many
   times the lines are redrawn as u runs; 0 holds them still), o.ink, o.core, o.alpha, o.seed, o.layer */
function vfxSpeedLines(L, x, y, o) {
  var ctx, glow, n, r0, r1, u, dir, spread, w, seed, alpha, ga, ink, core;
  x = +x; y = +y;
  if (!L || !isFinite(x + y)) return;
  o = o || VFXB_NONE;
  ctx = o.layer === "back" ? L.back : L.front; glow = L.glow;
  if (!ctx) return;
  alpha = vfxBUnit(o.alpha, 1); if (alpha <= 0) return;
  n = vfxBCount(o.n, 26, 96);
  r0 = Math.max(0, vfxBNum(o.r0, 34)); r1 = vfxBNum(o.r1, 150);
  if (!(r1 > r0)) return;
  u = vfxBUnit(o.u, 0); if (u >= 1) return;
  dir = vfxBNum(o.dir, vfxBNum(o.ang, 0)); spread = vfxBNum(o.spread, VFXB_TAU);
  w = vfxBPos(o.w, 4.5);
  seed = o.seed == null ? vfxBSeed(x, y, 17) : vfxBSeedOf(o.seed);
  // Speed lines are redrawn a few times in their short life, as an animator would redraw them on
  // each drawing. The redraws are tied to u and not to the frame, so every screen shows the same.
  seed += Math.floor(u * (o.flick >= 0 ? +o.flick : 4)) * 7919;
  ink = o.ink === false ? "" : vfxBCol(o.ink, VFXB_INK);
  core = o.core === false ? "" : vfxBCol(o.core, VFXB_CORE);
  ga = ctx.globalAlpha; ctx.globalAlpha = ga * alpha;
  if (ink) { ctx.fillStyle = ink; vfxBSpeedPass(ctx, x, y, n, r0, r1, u, dir, spread, w, seed, false); }
  if (core) { ctx.fillStyle = core; vfxBSpeedPass(ctx, x, y, n, r0, r1, u, dir, spread, w, seed, true); }
  ctx.globalAlpha = ga;
  if (glow && core) {
    vfxBGlowOn(glow, alpha * 0.8); glow.fillStyle = core;
    vfxBSpeedPass(glow, x, y, n, r0, r1, u, dir, spread, w, seed, true);
    vfxBGlowOff(glow);
  }
}

/* ---------- cel puffs ---------- */
/* A puff is a handful of overlapping round lobes, painted in three flat tones: an ink silhouette a
   little larger than the lobes, the shadow tone on the lobes themselves, and the lit tone on the
   same lobes shifted towards the light and shrunk by as much. What is left of the shadow tone is a
   hard crescent on the far side of every lobe.
   It dissolves by being eaten: each lobe has a round hole, off-centre towards the light, that grows.
   While the hole is inside the lobe the lobe is a ring with a fat side; when the hole breaks
   through the lit edge the lobe is a crescent whose horns pull back; when the hole has swallowed
   the lobe it is gone. Every piece is worked out as plain arcs (vfxBCelPass), all wound the same
   way, so one fill per tone paints "every lobe minus its hole" however the lobes overlap. Nothing
   is ever faded: no alpha ramp, no gradient.
   This is the one brush that runs once for every live particle, so its numbers travel in typed
   arrays and not as arguments: a fraction handed to another function costs a small allocation. */
var VFXB_LOBES = 5, VFXB_VARS = 8, VFXB_LMAX = 16;
var vfxBLx = new Float64Array(VFXB_LMAX), vfxBLy = new Float64Array(VFXB_LMAX), vfxBLr = new Float64Array(VFXB_LMAX);
var vfxBLd = new Float64Array(VFXB_LMAX), vfxBLa = new Float64Array(VFXB_LMAX);      // when it starts to go, and how its light is turned
var vfxBHx = new Float64Array(VFXB_LMAX), vfxBHy = new Float64Array(VFXB_LMAX), vfxBHh = new Float64Array(VFXB_LMAX);
var vfxBHi = new Float64Array(VFXB_LMAX), vfxBHc = new Float64Array(VFXB_LMAX), vfxBHs = new Float64Array(VFXB_LMAX);
var vfxBPuffTab = null;
var vfxBCp = new Float64Array(3);       // what vfxBCel is told: erode, the width of the ink, the width of the shadow crescent

// One tone of the lobes, in one fill: every lobe as "its disc minus its hole". pass 0 is the ink,
// 1 the shadow tone, 2 the lit tone. A tone with nothing left to paint touches the canvas not at all.
function vfxBCelPass(ctx, n, pass, col) {
  var shade = vfxBCp[2], any = false, i, iw, cx, cy, r, hx, hy, hr, dx, dy, d, phi, al, be, c;
  for (i = 0; i < n; i++) {
    hr = vfxBHh[i]; if (hr < 0) continue;
    hx = vfxBHx[i]; hy = vfxBHy[i];
    if (pass === 0) {
      // The ink is not an even rim: its disc is pushed away from the light, so the line is heavy on
      // the shadow side and fine on the lit side, like a line drawn with a brush.
      iw = vfxBHi[i];
      cx = vfxBLx[i] - vfxBHc[i] * iw * 0.3; cy = vfxBLy[i] - vfxBHs[i] * iw * 0.3; r = vfxBLr[i] + iw * 0.7; hr -= iw * 0.45;
    } else if (pass === 1) { cx = vfxBLx[i]; cy = vfxBLy[i]; r = vfxBLr[i]; }
    else { d = shade * vfxBLr[i]; cx = vfxBLx[i] + vfxBHc[i] * d; cy = vfxBLy[i] + vfxBHs[i] * d; r = vfxBLr[i] - d; }
    if (!(r > 0.3)) continue;
    dx = hx - cx; dy = hy - cy; d = Math.sqrt(dx * dx + dy * dy);
    if (hr > 0.4 && d + r <= hr) continue;                                // swallowed whole
    if (!any) { ctx.fillStyle = col; ctx.beginPath(); any = true; }
    if (!(hr > 0.4) || d >= r + hr) { ctx.moveTo(cx + r, cy); ctx.arc(cx, cy, r, 0, VFXB_TAU, false); ctx.closePath(); }
    else if (d + hr <= r) {                                               // a hole inside: the same circle, wound the other way
      ctx.moveTo(cx + r, cy); ctx.arc(cx, cy, r, 0, VFXB_TAU, false); ctx.closePath();
      ctx.moveTo(hx + hr, hy); ctx.arc(hx, hy, hr, 0, VFXB_TAU, true); ctx.closePath();
    } else {
      // The hole cuts the edge: a crescent. Round the far side of the disc from one crossing to
      // the other, then back along the hole's own edge.
      phi = Math.atan2(dy, dx);
      c = (d * d + r * r - hr * hr) / (2 * d * r); al = Math.acos(c < -1 ? -1 : c > 1 ? 1 : c);
      c = (d * d + hr * hr - r * r) / (2 * d * hr); be = Math.acos(c < -1 ? -1 : c > 1 ? 1 : c);
      ctx.moveTo(cx + Math.cos(phi + al) * r, cy + Math.sin(phi + al) * r);
      ctx.arc(cx, cy, r, phi + al, phi - al + VFXB_TAU, false);
      ctx.arc(hx, hy, hr, phi + Math.PI + be, phi + Math.PI - be, true);
      ctx.closePath();
    }
  }
  if (any) ctx.fill();
}
// Paints the n lobes waiting in vfxBLx, vfxBLy, vfxBLr with the three tones. Before the call,
// vfxBCp holds erode, the width of the ink line, and the width of the shadow crescent as a share of
// a lobe's radius.
function vfxBCel(ctx, n, inkCol, shadeCol, litCol) {
  var erode = vfxBCp[0], inkW = vfxBCp[1], i, e, r, h, eo, a, iw, live = 0;
  for (i = 0; i < n; i++) {
    r = vfxBLr[i]; e = vfxBLd[i]; e = e < 1 ? (erode - e) / (1 - e) : 0;
    if (!(r > 0.3) || e >= 1) { vfxBHh[i] = -1; continue; }
    eo = 0.3 * r;                                                         // how far off-centre the hole sits
    h = e > 0 ? (r + eo) * Math.pow(e, 0.75) : 0;
    a = VFXB_LIGHT + vfxBLa[i];
    vfxBHc[i] = Math.cos(a); vfxBHs[i] = Math.sin(a);
    vfxBHx[i] = vfxBLx[i] + vfxBHc[i] * eo; vfxBHy[i] = vfxBLy[i] + vfxBHs[i] * eo;
    vfxBHh[i] = h;
    iw = (r + eo - h) * 0.6 + 0.3; vfxBHi[i] = iw < inkW ? iw : inkW;     // the last wisp has a hair of ink, not a rope
    live++;
  }
  if (!live) return;
  if (inkCol && inkW > 0) vfxBCelPass(ctx, n, 0, inkCol);
  vfxBCelPass(ctx, n, 1, shadeCol);
  vfxBCelPass(ctx, n, 2, litCol);
}
// Eight cloud layouts and eight flame layouts, for a puff of radius 1: five lobes each, as
// x, y, radius, delay, turn of the light. Built on first use.
function vfxBPuffTable() {
  var t = new Float32Array(VFXB_VARS * 2 * VFXB_LOBES * 5), v, j, p, a, r, d, s;
  for (v = 0; v < VFXB_VARS; v++) {
    p = v * 2 * VFXB_LOBES * 5;
    t[p] = (vfxBHash(v, 1) - 0.5) * 0.1; t[p + 1] = 0.04; t[p + 2] = 0.6; t[p + 3] = 0.24 + 0.1 * vfxBHash(v, 2); t[p + 4] = (vfxBHash(v, 9) - 0.5) * 0.4;
    for (j = 1; j < VFXB_LOBES; j++) {
      p += 5;
      a = (j + vfxBHash(v, 3) + (vfxBHash(v * 8 + j, 4) - 0.5) * 0.5) / (VFXB_LOBES - 1) * VFXB_TAU;
      r = 0.33 + 0.16 * vfxBHash(v * 8 + j, 5);
      d = 0.97 - r - 0.05 * vfxBHash(v * 8 + j, 6);                       // its far edge just reaches the rim
      t[p] = Math.cos(a) * d; t[p + 1] = Math.sin(a) * d; t[p + 2] = r;
      t[p + 3] = 0.02 + 0.2 * vfxBHash(v * 8 + j, 7); t[p + 4] = (vfxBHash(v * 8 + j, 8) - 0.5) * 0.7;
    }
    // a flame: a fat foot and smaller lobes stacked up to a leaning tip; the tip goes first
    p += 5; s = v % 2 ? 1 : -1; a = (vfxBHash(v, 11) - 0.5) * 0.12;
    t[p] = 0.02 * s; t[p + 1] = 0.36; t[p + 2] = 0.56; t[p + 3] = 0.3; t[p + 4] = 0.1 * s;
    t[p + 5] = 0.14 * s; t[p + 6] = -0.02; t[p + 7] = 0.42; t[p + 8] = 0.2; t[p + 9] = -0.2 * s;
    t[p + 10] = -0.08 * s + a; t[p + 11] = -0.36; t[p + 12] = 0.31; t[p + 13] = 0.1; t[p + 14] = 0.25 * s;
    t[p + 15] = 0.08 * s + a * 2; t[p + 16] = -0.66; t[p + 17] = 0.21; t[p + 18] = 0.02; t[p + 19] = 0;
    t[p + 20] = -0.36 * s; t[p + 21] = 0.3; t[p + 22] = 0.3; t[p + 23] = 0.14; t[p + 24] = -0.3 * s;
  }
  vfxBPuffTab = t;
  return t;
}
/* vfxCelPuff(ctx, x, y, r, erode, o): one smoke or flame puff of radius r. erode 0 = whole, 1 = gone.
   o.body (lit tone; o.color and o.glow are read too), o.shade (shadow tone; o.color2 is read too),
   o.ink (false for no outline), o.inkW, o.seed (which of the eight shapes), o.rot (turns the shape;
   the light stays where it is), o.flame or o.kind "flame" (the tall layout), o.alpha.
   This is the hot path of the smoke and flame particles: at most three fills, no allocation. */
function vfxCelPuff(ctx, x, y, r, erode, o) {
  var t, p, i, c, s, dx, dy, rot, ga, alpha, ink;
  x = +x; y = +y; r = +r;
  if (!ctx || !(r > 0.5) || !isFinite(x + y + r)) return;
  erode = erode > 0 ? +erode : 0;
  if (erode >= 1) return;
  o = o || VFXB_NONE;
  alpha = vfxBUnit(o.alpha, 1); if (alpha <= 0) return;
  t = vfxBPuffTab || vfxBPuffTable();
  p = vfxBSeedOf(o.seed) % VFXB_VARS; if (p < 0) p += VFXB_VARS;
  p = (p * 2 + (o.flame || o.kind === "flame" || o.shape === "flame" ? 1 : 0)) * VFXB_LOBES * 5;
  rot = vfxBNum(o.rot, 0); c = Math.cos(rot); s = Math.sin(rot);
  for (i = 0; i < VFXB_LOBES; i++, p += 5) {
    dx = t[p]; dy = t[p + 1];
    vfxBLx[i] = x + (dx * c - dy * s) * r; vfxBLy[i] = y + (dx * s + dy * c) * r;
    vfxBLr[i] = t[p + 2] * r; vfxBLd[i] = t[p + 3]; vfxBLa[i] = t[p + 4];
  }
  ink = o.ink === false ? "" : vfxBCol(o.ink, VFXB_INK);
  ga = ctx.globalAlpha; if (alpha < 1) ctx.globalAlpha = ga * alpha;
  vfxBCp[0] = erode; vfxBCp[1] = vfxBPos(o.inkW, Math.max(1.1, r * 0.09)); vfxBCp[2] = 0.24;
  vfxBCel(ctx, VFXB_LOBES, ink, vfxBCol(o.color2, vfxBCol(o.shade, "#8E867A")), vfxBCol(o.color, vfxBCol(o.body, vfxBCol(o.glow, "#ECE6DA"))));
  if (alpha < 1) ctx.globalAlpha = ga;
}

/* vfxFog(L, x, y, w, h, u, o): a bank of cel fog w wide and h tall, centred on x, y. Three rows of
   lobes, the back rows paler and drifting against the front one. u 0..1: it billows up in the first
   quarter, drifts, and is eaten away by holes from 0.62 on.
   o.core (lit tone, pearl), o.glow (shadow tone, mint), o.ink (outline; false for none),
   o.layers (3, at most 4), o.alpha (0.94), o.seed, o.layer ("front": fog hides what is under it) */
function vfxFog(L, x, y, w, h, u, o) {
  var ctx, glow, layers, seed, rise, erode, alpha, ga, ink, lit, shade, l, j, n = 7, fx, rr, drift, yy, depth, pass, target;
  x = +x; y = +y; w = +w; h = +h;
  if (!L || !(w > 0) || !(h > 0) || !isFinite(x + y + w + h)) return;
  o = o || VFXB_NONE;
  ctx = o.layer === "back" ? L.back : L.front; glow = L.glow;
  if (!ctx) return;
  u = vfxBUnit(u, 0.5);
  alpha = vfxBUnit(o.alpha, 0.94); if (alpha <= 0) return;
  layers = vfxBCount(o.layers, 3, 4);
  seed = o.seed == null ? vfxBSeed(x, y, 23) : vfxBSeedOf(o.seed);
  rise = vfxBBack(u / 0.25); erode = vfxBSmooth((u - 0.62) / 0.38);
  if (erode >= 1 || rise <= 0) return;
  ink = o.ink === false ? "" : vfxBCol(o.ink, "#3C5A58");
  lit = vfxBCol(o.core, "#F3FBF7"); shade = vfxBCol(o.glow, "#A9DCCB");
  // The bank is painted on its layer, and once more faintly on the glow layer so it seems lit from
  // inside. Each row is laid out afresh for each: the layout is cheap and keeps no memory.
  for (pass = 0; pass < 2; pass++) {
    target = pass ? glow : ctx;
    if (!target) continue;
    if (pass) vfxBGlowOn(target, alpha * 0.1); else ga = target.globalAlpha;
    for (l = 0; l < layers; l++) {
      depth = layers > 1 ? l / (layers - 1) : 1;                          // 0 = the back row, 1 = the front
      yy = y + h * (-0.2 + 0.36 * depth);
      drift = (l % 2 ? 1 : -1) * w * 0.14 * (u - 0.5) * (0.6 + depth);
      for (j = 0; j < n; j++) {
        fx = (j + 0.5 + (vfxBHash(l * 16 + j, seed) - 0.5) * 0.7) / n - 0.5;
        rr = h * (0.2 + 0.15 * vfxBHash(l * 16 + j, seed + 1)) * (1 - 1.5 * fx * fx) * (0.75 + 0.25 * depth);
        vfxBLx[j] = x + drift + fx * w * 0.84;
        vfxBLy[j] = yy + h * 0.1 * (vfxBHash(l * 16 + j, seed + 2) - 0.5) + (1 - rise) * h * 0.25;
        vfxBLr[j] = rr * rise * (1 - 0.25 * vfxBSmooth((j % 3) * 0.2 + 1 - u * 6));      // the lobes swell one after another
        vfxBLd[j] = 0.04 + 0.3 * vfxBHash(l * 16 + j, seed + 3) + 0.12 * (1 - depth);
        vfxBLa[j] = (vfxBHash(l * 16 + j, seed + 4) - 0.5) * 0.6;
      }
      vfxBCp[0] = erode;
      if (pass) { vfxBCp[1] = 0; vfxBCp[2] = 0.22; vfxBCel(target, n, "", lit, lit); }
      else {
        target.globalAlpha = ga * alpha * (0.72 + 0.28 * depth);
        vfxBCp[1] = Math.max(1.4, h * 0.035); vfxBCp[2] = 0.3; vfxBCel(target, n, ink, shade, lit);
      }
    }
    if (pass) vfxBGlowOff(target); else target.globalAlpha = ga;
  }
}

/* ---------- flame tongue ---------- */
var VFXB_FLAME_IN = 0.27, VFXB_FLAME_HEART = 0.13;
// Lays the stations of one tongue: a line that climbs from the root and sways more the higher it gets.
function vfxBTongue(x, y, lean, hh, lift, sway, phase, root) {
  var p = vfxBPathT, n = 11, i, t, s, d, ux = Math.sin(lean), uy = -Math.cos(lean), ax = Math.cos(lean), ay = Math.sin(lean);
  for (i = 0; i <= n; i++) {
    t = i / n; d = lift + hh * t;
    s = root * (1 - t * 0.5) + Math.sin(t * 3.4 - phase) * sway * Math.pow(t, 1.3);
    p[2 * i] = x + ax * s + ux * d; p[2 * i + 1] = y + ay * s + uy * d;
  }
  return vfxBStations(p, 0, 1);
}
// One tone of the whole flame, added to the current path: the two side tongues, then the tall one.
// part 0 = ink, 1 = body, 2 = inner tongue, 3 = heart (the tall tongue only).
function vfxBFlamePass(ctx, x, y, lean, hh, ww, w, lift, phase, g, seed, part) {
  var i, m, k, th, tw, side;
  for (i = part === 3 ? 2 : 0; i < 3; i++) {
    side = i === 0 ? -1 : 1;
    th = i === 2 ? hh : hh * (i ? 0.46 : 0.62); tw = i === 2 ? ww : ww * (i ? 0.5 : 0.58);
    m = i === 2 ? vfxBTongue(x, y, lean, th, lift, w * 0.4, phase, 0)
      : vfxBTongue(x, y, lean + side * (0.36 + 0.1 * i), th, lift + hh * 0.07, w * 0.3, phase + 1.7 + 1.4 * i, side * ww * 0.1);      // rooted inside the foot of the tall one
    if (m < 2) continue;
    vfxBPen(); vfxBFitW = tw / 2;
    if (part === 0) { vfxBGrowL = g * 0.8; vfxBGrowR = g * 1.4; vfxBRough = 0.4; vfxBRSeed = seed + i; k = vfxBOutline(m, tw / 2, "flame"); }
    else if (part === 1) k = vfxBOutline(m, tw / 2, "flame");
    else if (part === 2) { vfxBRefT = "flame"; vfxBOffF = 0.12; vfxBT0 = 0.05; vfxBT1 = 0.76; k = vfxBOutline(m, tw * VFXB_FLAME_IN, "flame"); }
    else { vfxBRefT = "flame"; vfxBOffF = 0.16; vfxBT0 = 0.09; vfxBT1 = 0.5; k = vfxBOutline(m, tw * VFXB_FLAME_HEART, "flame"); }
    if (k) vfxBTrace(ctx, k, false);
  }
}
/* vfxFlameTongue(L, x, y, h, w, lean, u, o): a cel flame rooted at x, y: one tall tongue with a
   shorter one licking out on each side. It stands h tall and w wide at its foot; lean turns it
   (radians, 0 = straight up, positive = to the right, so a quarter turn makes a flame that licks
   sideways). u 0..1: it leaps up in the first fifth, sways (the sway travels up the tongues as u
   runs), then lifts off its root and thins away. A small lick keeps breaking from the tip.
   o.glow (the body), o.hot (the inner tongue; when absent the core colour is used for it),
   o.core (the white heart), o.ink, o.alpha, o.seed, o.layer */
function vfxFlameTongue(L, x, y, h, w, lean, u, o) {
  var ctx, glow, p = vfxBPathT, t, up, fade, hh, ww, lift, phase, ux, uy, ax, ay, g, alpha, ga, ink, body, inner, heart, seed, lx, ly, ls;
  x = +x; y = +y; h = +h; w = +w;
  if (!L || !(h > 0) || !(w > 0) || !isFinite(x + y + h + w)) return;
  o = o || VFXB_NONE;
  ctx = o.layer === "back" ? L.back : L.front; glow = L.glow;
  if (!ctx) return;
  u = vfxBUnit(u, 0.5); lean = vfxBNum(lean, 0);
  alpha = vfxBUnit(o.alpha, 1); if (alpha <= 0) return;
  up = vfxBBack(u / 0.2); fade = 1 - vfxBSmooth((u - 0.7) / 0.3);
  hh = h * (0.2 + 0.8 * up) * (0.8 + 0.2 * fade); ww = w * (0.45 + 0.55 * up) * Math.pow(fade, 0.8);
  if (ww < 0.5 || hh < 1) return;
  lift = h * 0.4 * (1 - fade);
  seed = o.seed == null ? vfxBSeed(x, y, 37) : vfxBSeedOf(o.seed);      // from where it stands, not from its size: a flame that is made to grow must not change its sway
  phase = vfxBHash(1, seed) * VFXB_TAU + u * 9;
  ux = Math.sin(lean); uy = -Math.cos(lean); ax = Math.cos(lean); ay = Math.sin(lean);
  ink = o.ink === false ? "" : vfxBCol(o.ink, VFXB_INK);
  body = vfxBCol(o.glow, "#FF6A1F");
  inner = vfxBCol(o.hot, ""); heart = o.core === false ? "" : vfxBCol(o.core, "#FFF3C4");
  if (!inner) { inner = heart; heart = ""; }
  g = Math.max(1.8, ww * 0.1);
  // the lick that has come away from the tip and is rising on its own
  vfxBTongue(x, y, lean, hh, lift, w * 0.4, phase, 0);
  t = (u * 2.3 + vfxBHash(2, seed)) % 1;
  ls = ww * 0.13 * Math.sin(Math.PI * t) * fade;
  lx = p[22] + ux * hh * (0.08 + 0.3 * t) + ax * w * 0.1 * Math.sin(t * 5 + phase);
  ly = p[23] + uy * hh * (0.08 + 0.3 * t) + ay * w * 0.1 * Math.sin(t * 5 + phase);
  ga = ctx.globalAlpha; ctx.globalAlpha = ga * alpha;
  if (ink) {
    ctx.fillStyle = ink;
    ctx.beginPath(); vfxBFlamePass(ctx, x, y, lean, hh, ww, w, lift, phase, g, seed, 0); ctx.fill();
    if (ls > 0.8) { ctx.beginPath(); vfxBLens(ctx, lx - ux * (ls * 2 + g * 0.6), ly - uy * (ls * 2 + g * 0.6), lx + ux * (ls * 3 + g), ly + uy * (ls * 3 + g), ls + g * 0.5); ctx.fill(); }
  }
  ctx.fillStyle = body;
  ctx.beginPath(); vfxBFlamePass(ctx, x, y, lean, hh, ww, w, lift, phase, 0, seed, 1); ctx.fill();
  if (ls > 0.8) { ctx.beginPath(); vfxBLens(ctx, lx - ux * ls * 2, ly - uy * ls * 2, lx + ux * ls * 3, ly + uy * ls * 3, ls); ctx.fill(); }
  if (inner) { ctx.fillStyle = inner; ctx.beginPath(); vfxBFlamePass(ctx, x, y, lean, hh, ww, w, lift, phase, 0, seed, 2); ctx.fill(); }
  if (heart) { ctx.fillStyle = heart; ctx.beginPath(); vfxBFlamePass(ctx, x, y, lean, hh, ww, w, lift, phase, 0, seed, 3); ctx.fill(); }
  ctx.globalAlpha = ga;
  if (glow) {
    vfxBGlowOn(glow, alpha * 0.7); glow.fillStyle = body;
    glow.beginPath(); vfxBFlamePass(glow, x, y, lean, hh, ww, w, lift, phase, 0, seed, 1); glow.fill();
    vfxBGlowOff(glow);
    if (inner) {
      vfxBGlowOn(glow, alpha * 0.85); glow.fillStyle = inner;
      glow.beginPath(); vfxBFlamePass(glow, x, y, lean, hh, ww, w, lift, phase, 0, seed, 2); glow.fill();
      vfxBGlowOff(glow);
    }
    if (heart) {
      vfxBGlowOn(glow, alpha); glow.fillStyle = heart;
      glow.beginPath(); vfxBFlamePass(glow, x, y, lean, hh, ww, w, lift, phase, 0, seed, 3); glow.fill();
      vfxBGlowOff(glow);
    }
  }
}

/* ---------- wave crest ---------- */
// One foam claw: a curved fang on the inner edge of the wave, hooking forward. b is the middle of
// its foot, t the wave's direction of travel there, n the way in towards the hollow.
function vfxBClaw(ctx, bx, by, tx, ty, nx, ny, len, base) {
  var px = bx + nx * len * 0.9 + tx * len * 0.95, py = by + ny * len * 0.9 + ty * len * 0.95;
  ctx.moveTo(bx - tx * base, by - ty * base);
  ctx.quadraticCurveTo(bx + nx * len * 1.05 - tx * base * 0.4, by + ny * len * 1.05 - ty * base * 0.4, px, py);
  ctx.quadraticCurveTo(bx + nx * len * 0.2 + tx * (base + len * 0.5), by + ny * len * 0.2 + ty * (base + len * 0.5), bx + tx * base, by + ty * base);
  ctx.closePath();
}
function vfxBClaws(ctx, path, tail, head, hw, r, flip, grow) {
  var pt = vfxBPt, nc = 5, j, f, pop, len, a, tx, ty, nx, ny, edge, any = false;
  for (j = 0; j < nc; j++) {
    f = 0.5 + 0.48 * (j + 0.5) / nc;
    pop = vfxBSmooth((head - f) / 0.1) * (1 - vfxBSmooth((tail - f + 0.12) / 0.12));
    if (pop <= 0.02) continue;
    vfxPathPoint(path, f, pt); a = pt[2];
    tx = Math.cos(a); ty = Math.sin(a); nx = -ty * flip; ny = tx * flip;
    edge = hw * vfxBTaper("claw", (f - tail) / (head - tail)) * 0.85;
    len = r * (0.3 - 0.03 * j) * pop;
    if (!any) { ctx.beginPath(); any = true; }
    vfxBClaw(ctx, pt[0] + nx * edge - nx * grow * 0.5, pt[1] + ny * edge - ny * grow * 0.5, tx, ty, nx, ny, len + grow * 1.8, len * 0.24 + grow);
  }
  if (any) ctx.fill();
}
function vfxBFoam(ctx, path, head, r, flip, u, seed, grow, fade) {
  var pt = vfxBPt, k, a, d, rad, ang, any = false, ox, oy;
  vfxPathPoint(path, head, pt); ox = pt[0]; oy = pt[1]; a = pt[2];
  for (k = 0; k < 8; k++) {
    d = r * (0.1 + 0.34 * vfxBHash(k, seed + 71)) * vfxBSmooth((u - 0.22 - 0.025 * k) / 0.4);
    rad = r * (0.022 + 0.03 * vfxBHash(k, seed + 73)) * fade;
    if (d < 1 || rad < 0.5) continue;
    ang = a + flip * (0.15 + 1.25 * vfxBHash(k, seed + 79));
    if (!any) { ctx.beginPath(); any = true; }
    vfxBDisc(ctx, ox + Math.cos(ang) * d, oy + Math.sin(ang) * d, rad + grow, false);
  }
  if (any) ctx.fill();
}
/* vfxWaveCrest(L, x, y, r, rot, u, o): a woodblock-print wave that rears up on the left, curls over
   the top and hooks down on the right, all inside radius r of x, y. rot turns it; o.flip makes it
   break to the left. u 0..1: it rears and curls until 0.45, hangs, and from 0.68 sinks away from
   its foot. White foam claws hook into the hollow and foam dots fly off the tip.
   o.glow (the water), o.core (the foam), o.alt (the pale lines along its back; the core colour
   when absent), o.ink, o.alpha, o.seed, o.layer */
function vfxWaveCrest(L, x, y, r, rot, u, o) {
  var ctx, glow, p = vfxBPathW, n = 28, i, t, th, rho, lx, ly, c, s, flip, head, tail, m, k, hw, g, fit, alpha, ga, ink, body, foam, alt, seed, fade;
  x = +x; y = +y; r = +r;
  if (!L || !(r > 1) || !isFinite(x + y + r)) return;
  o = o || VFXB_NONE;
  ctx = o.layer === "back" ? L.back : L.front; glow = L.glow;
  if (!ctx) return;
  u = vfxBUnit(u, 0.55); rot = vfxBNum(rot, 0);
  alpha = vfxBUnit(o.alpha, 1); if (alpha <= 0) return;
  flip = o.flip ? -1 : 1; c = Math.cos(rot); s = Math.sin(rot);
  for (i = 0; i <= n; i++) {
    t = i / n; th = (170 + 265 * t) * Math.PI / 180; rho = r * (0.78 - 0.37 * Math.pow(t, 1.6));
    lx = Math.cos(th) * rho * flip; ly = Math.sin(th) * rho;
    p[2 * i] = x + lx * c - ly * s; p[2 * i + 1] = y + lx * s + ly * c;
  }
  head = 0.3 + 0.7 * vfxBSmooth(u / 0.45); tail = 0.9 * vfxBSmooth((u - 0.68) / 0.32);
  m = vfxBStations(p, tail, head); if (m < 2) return;
  seed = o.seed == null ? vfxBSeed(x, y, 41) : vfxBSeedOf(o.seed);      // not from r: a wave that is made to swell keeps its edge and its foam
  ink = o.ink === false ? "" : vfxBCol(o.ink, "#0E1B33");
  body = vfxBCol(o.glow, "#1F5FD0"); foam = vfxBCol(o.core, VFXB_CORE); alt = vfxBCol(o.alt, foam);
  hw = r * 0.2; g = Math.max(1.8, r * 0.035); fade = 1 - vfxBSmooth((u - 0.8) / 0.2);
  ga = ctx.globalAlpha; ctx.globalAlpha = ga * alpha;
  // the back of the wave
  vfxBPen(); vfxBGrowL = g * (flip > 0 ? 0.8 : 1.5); vfxBGrowR = g * (flip > 0 ? 1.5 : 0.8); vfxBRough = 0.45; vfxBRSeed = seed;
  k = vfxBOutline(m, hw, "claw"); fit = vfxBFit;
  if (ink) {
    ctx.fillStyle = ink; ctx.beginPath(); vfxBTrace(ctx, k, false); ctx.fill();
    vfxBClaws(ctx, p, tail, head, hw * fit, r, flip, g);
    if (head > 0.75) vfxBFoam(ctx, p, head, r, flip, u, seed, g * 0.7, fade);
  }
  vfxBPen(); k = vfxBOutline(m, hw, "claw");
  ctx.fillStyle = body; ctx.beginPath(); vfxBTrace(ctx, k, false); ctx.fill();
  if (glow) { vfxBGlowOn(glow, alpha * 0.45); glow.fillStyle = body; glow.beginPath(); vfxBTrace(glow, k, false); glow.fill(); vfxBGlowOff(glow); }
  // the pale lines a print cuts along the back of a wave
  ctx.fillStyle = alt; ctx.globalAlpha = ga * alpha * 0.55; ctx.beginPath();
  for (i = 0; i < 2; i++) {
    vfxBPen(); vfxBFitW = hw; vfxBRefT = "claw"; vfxBOffF = flip * (i ? 0.1 : -0.45); vfxBT0 = 0.08 + 0.1 * i; vfxBT1 = 0.9 - 0.12 * i;
    k = vfxBOutline(m, hw * 0.09, "crescent");
    if (k) vfxBTrace(ctx, k, false);
  }
  ctx.fill();
  ctx.globalAlpha = ga * alpha;
  // foam: a white band along the inner edge of the curl, the claws, the flying dots
  ctx.fillStyle = foam;
  vfxBPen(); vfxBFitW = hw; vfxBRefT = "claw"; vfxBOffF = flip * 0.68; vfxBT0 = 0.42;
  k = vfxBOutline(m, hw * 0.3, "crescent");
  if (k) { ctx.beginPath(); vfxBTrace(ctx, k, false); ctx.fill(); }
  vfxBClaws(ctx, p, tail, head, hw * fit, r, flip, 0);
  if (head > 0.75) vfxBFoam(ctx, p, head, r, flip, u, seed, 0, fade);
  ctx.globalAlpha = ga;
  if (glow) {
    vfxBGlowOn(glow, alpha * 0.6); glow.fillStyle = foam;
    vfxBClaws(glow, p, tail, head, hw * fit, r, flip, 0);
    if (head > 0.75) vfxBFoam(glow, p, head, r, flip, u, seed, 0, fade);
    vfxBGlowOff(glow);
  }
}

/* ---------- seal ---------- */
function vfxBCrestBody(ctx, x, y, R, top, turn, sides, th, sweep, rayLen, g) {
  var step = VFXB_TAU / sides, k = 1 / Math.cos(Math.PI / sides), R2 = 0.84 * R * Math.cos(Math.PI / sides), i, a, r0, r1, da;
  ctx.beginPath();
  if (sweep >= 1) vfxBPolyBand(ctx, x, y, R + g, 0.07 * R * th + 2 * g, 48, top);
  else vfxBStrip(ctx, x, y, R + g, 0.07 * R * th + 2 * g, top, top + sweep * VFXB_TAU);
  vfxBPolyBand(ctx, x, y, 0.84 * R + g * k, 0.055 * R * th + 2 * g, sides, top + turn);
  vfxBPolyBand(ctx, x, y, R2 + g * k, 0.045 * R * th + 2 * g, sides, top + step / 2 - turn);       // its corners touch the middles of the outer one's sides
  vfxBPolyBand(ctx, x, y, 0.17 * R + g, 0.05 * R * th + 2 * g, 24, top);
  for (i = 0; i < sides; i++) {
    a = top + step / 2 - turn + i * step;
    vfxBLens(ctx, x + Math.cos(a) * 0.2 * R, y + Math.sin(a) * 0.2 * R, x + Math.cos(a) * 0.9 * R2, y + Math.sin(a) * 0.9 * R2, 0.03 * R * th + g);
  }
  if (rayLen > 1) {
    for (i = 0; i < sides * 2; i++) {
      a = top + i * step / 2; r0 = R * 1.08 - g; r1 = R * 1.08 + rayLen * (i % 2 ? 0.55 : 1) + g * 2; da = 0.045 + g / R;
      ctx.moveTo(x + Math.cos(a - da) * r0, y + Math.sin(a - da) * r0);
      ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
      ctx.lineTo(x + Math.cos(a + da) * r0, y + Math.sin(a + da) * r0);
      ctx.closePath();
    }
  }
  ctx.fill();
}
function vfxBCrestLight(ctx, x, y, R, top, turn, sides, th, sweep) {
  var step = VFXB_TAU / sides, R2 = 0.84 * R * Math.cos(Math.PI / sides), i, a;
  ctx.beginPath();
  if (sweep >= 1) vfxBPolyBand(ctx, x, y, 0.915 * R, 0.018 * R * th, 48, top);
  else vfxBStrip(ctx, x, y, 0.915 * R, 0.018 * R * th, top, top + sweep * VFXB_TAU);
  vfxBDisc(ctx, x, y, 0.06 * R * th, false);
  for (i = 0; i < sides; i++) {
    a = top + step / 2 - turn + i * step;
    vfxBLens(ctx, x + Math.cos(a) * 0.27 * R, y + Math.sin(a) * 0.27 * R, x + Math.cos(a) * 0.8 * R2, y + Math.sin(a) * 0.8 * R2, 0.011 * R * th);
  }
  ctx.fill();
}
/* vfxCrest(L, x, y, r, rot, u, o): a geometric seal of radius r: a ring, a polygon, a second polygon
   set inside it corner-to-side, spokes and a hub, with rays outside. u 0..1: it comes down oversized
   and lands with a small bounce (to 0.16) while the ring is drawn round, the inner polygons settle
   into place, the rays flash out and die back, and from 0.78 every line thins to nothing.
   o.sides (6), o.glow (the seal), o.core (the fine bright lines), o.ink, o.alpha, o.layer */
function vfxCrest(L, x, y, r, rot, u, o) {
  var ctx, glow, sides, R, th, sweep, turn, rayLen, top, g, alpha, ga, ink, body, core;
  x = +x; y = +y; r = +r;
  if (!L || !(r > 1) || !isFinite(x + y + r)) return;
  o = o || VFXB_NONE;
  ctx = o.layer === "back" ? L.back : L.front; glow = L.glow;
  if (!ctx) return;
  u = vfxBUnit(u, 0.5); rot = vfxBNum(rot, 0);
  alpha = vfxBUnit(o.alpha, 1); if (alpha <= 0) return;
  sides = o.sides >= 3 ? vfxBCount(o.sides, 6, 12) : 6;
  R = r * (1 + 0.5 * (1 - vfxBBack(u / 0.16)));
  th = 1 - vfxBSmooth((u - 0.78) / 0.22); if (th <= 0.02) return;
  sweep = vfxBSmooth(u / 0.22); if (sweep < 0.02) sweep = 0.02;
  turn = (1 - vfxBSmooth(u / 0.5)) * 0.7;
  rayLen = r * 0.42 * vfxBSmooth((u - 0.12) / 0.1) * (1 - vfxBSmooth((u - 0.3) / 0.45));
  top = rot - Math.PI / 2;
  g = Math.max(1.4, r * 0.022) * th;
  ink = o.ink === false ? "" : vfxBCol(o.ink, VFXB_INK);
  body = vfxBCol(o.glow, "#E9B949"); core = o.core === false ? "" : vfxBCol(o.core, VFXB_CORE);
  ga = ctx.globalAlpha; ctx.globalAlpha = ga * alpha;
  if (ink) { ctx.fillStyle = ink; vfxBCrestBody(ctx, x, y, R, top, turn, sides, th, sweep, rayLen, g); }
  ctx.fillStyle = body; vfxBCrestBody(ctx, x, y, R, top, turn, sides, th, sweep, rayLen, 0);
  if (core) { ctx.fillStyle = core; vfxBCrestLight(ctx, x, y, R, top, turn, sides, th, sweep); }
  ctx.globalAlpha = ga;
  if (glow) {
    vfxBGlowOn(glow, alpha * 0.7); glow.fillStyle = body;
    vfxBCrestBody(glow, x, y, R, top, turn, sides, th, sweep, rayLen, 0);
    if (core) { glow.fillStyle = core; vfxBCrestLight(glow, x, y, R, top, turn, sides, th, sweep); }
    vfxBGlowOff(glow);
  }
}

/* ---------- musical staff ---------- */
var VFXB_STAFF = [0.1, 0.3];
function vfxBStaffLines(ctx, m, gap, hw, grow) {
  var l, k;
  ctx.beginPath();
  for (l = -2; l <= 2; l++) {
    vfxBPen(); vfxBOff = l * gap; vfxBGrowL = vfxBGrowR = grow;
    k = vfxBOutline(m, hw, VFXB_STAFF);
    if (k) vfxBTrace(ctx, k, false);
  }
  ctx.fill();
}
// The note heads (part 0) or their stems and flags (part 1). A note pops up as the head of the
// staff passes it and shrinks away when the tail does.
function vfxBStaffNotes(ctx, path, notes, tail, head, gap, seed, grow, part) {
  var pt = vfxBPt, i, q, f, pop, a, li, tx, ty, nx, ny, cx, cy, rx, ry, ca, sa, ex, ey, sd, bx, by, hx, hy, any = false;
  for (i = 0; i < notes; i++) {
    f = (i + 0.6) / (notes + 0.4);
    pop = vfxBBack((head - f) / 0.1) * (1 - vfxBSmooth((tail - f + 0.1) / 0.1));
    if (pop <= 0.05) continue;
    vfxPathPoint(path, f, pt); a = pt[2];
    tx = Math.cos(a); ty = Math.sin(a); nx = -ty; ny = tx;
    li = Math.floor(vfxBHash(i, seed + 5) * 9) / 2 - 2;                // on a line or in a space
    cx = pt[0] + nx * li * gap; cy = pt[1] + ny * li * gap;
    rx = gap * 0.8 * pop; ry = gap * 0.56 * pop;
    if (!any) { ctx.beginPath(); any = true; }
    if (part === 0) {
      ca = Math.cos(a - 0.4); sa = Math.sin(a - 0.4);
      for (q = 0; q < 12; q++) {
        ex = Math.cos(q / 12 * VFXB_TAU) * (rx + grow); ey = Math.sin(q / 12 * VFXB_TAU) * (ry + grow);
        if (q) ctx.lineTo(cx + ex * ca - ey * sa, cy + ex * sa + ey * ca); else ctx.moveTo(cx + ex * ca - ey * sa, cy + ex * sa + ey * ca);
      }
      ctx.closePath();
    } else {
      sd = li > 0 ? -1 : 1;                                             // stems of low notes go up, of high notes down
      bx = cx - tx * rx * 0.8 * sd; by = cy - ty * rx * 0.8 * sd;
      hx = bx + nx * sd * gap * 3.3 * pop; hy = by + ny * sd * gap * 3.3 * pop;
      vfxBLens(ctx, bx - nx * sd * grow, by - ny * sd * grow, hx + nx * sd * grow, hy + ny * sd * grow, gap * 0.13 + grow);
      if (i % 2) vfxBLens(ctx, hx, hy, hx + tx * gap * 1.2 - nx * sd * gap * 1.3, hy + ty * gap * 1.2 - ny * sd * gap * 1.3, gap * 0.2 + grow);
    }
  }
  if (any) ctx.fill();
}
/* vfxStaff(L, ax, ay, bx, by, u, o): five staff lines from a to b that shiver like a plucked string,
   with note heads on them. u 0..1: the lines run out from a (to 0.4) and the notes pop up as the
   lines reach them; the shiver dies down; from 0.75 it all leaves from the a end.
   o.gap (7, the space between two lines), o.w (2, the thickness of a line), o.notes (5),
   o.glow (lines and stems), o.core (note heads), o.ink, o.alpha, o.seed, o.layer */
function vfxStaff(L, ax, ay, bx, by, u, o) {
  var ctx, glow, p = vfxBPathF, dist, gap, lw, notes, head, tail, m, g, seed, alpha, ga, ink, body, core;
  ax = +ax; ay = +ay; bx = +bx; by = +by;
  if (!L || !isFinite(ax + ay + bx + by)) return;
  dist = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
  if (dist < 2) return;
  o = o || VFXB_NONE;
  ctx = o.layer === "back" ? L.back : L.front; glow = L.glow;
  if (!ctx) return;
  u = vfxBUnit(u, 0.5);
  alpha = vfxBUnit(o.alpha, 1); if (alpha <= 0) return;
  gap = vfxBPos(o.gap, 7); lw = vfxBPos(o.w, 2);
  notes = o.notes == null ? 5 : Math.max(0, Math.min(12, o.notes | 0));
  head = vfxBSmooth(u / 0.4); tail = vfxBSmooth((u - 0.75) / 0.25);
  seed = o.seed == null ? vfxBSeed(ax + bx, ay + by, 29) : vfxBSeedOf(o.seed);
  vfxBWaveInto(p, ax, ay, bx, by, gap * (0.25 + 1.1 * (1 - u) * (1 - u)), Math.max(1, dist / 90), u * 26, 30);
  m = vfxBStations(p, tail, head); if (m < 2) return;
  g = Math.max(1, lw * 0.6);
  ink = o.ink === false ? "" : vfxBCol(o.ink, VFXB_INK);
  body = vfxBCol(o.glow, "#F5C542"); core = vfxBCol(o.core, VFXB_CORE);
  ga = ctx.globalAlpha; ctx.globalAlpha = ga * alpha;
  if (ink) {
    ctx.fillStyle = ink;
    vfxBStaffLines(ctx, m, gap, lw / 2, g);
    vfxBStaffNotes(ctx, p, notes, tail, head, gap, seed, g, 1);
    vfxBStaffNotes(ctx, p, notes, tail, head, gap, seed, g, 0);
  }
  ctx.fillStyle = body;
  vfxBStaffLines(ctx, m, gap, lw / 2, 0);
  vfxBStaffNotes(ctx, p, notes, tail, head, gap, seed, 0, 1);
  ctx.fillStyle = core;
  vfxBStaffNotes(ctx, p, notes, tail, head, gap, seed, 0, 0);
  ctx.globalAlpha = ga;
  if (glow) {
    vfxBGlowOn(glow, alpha * 0.8); glow.fillStyle = body;
    vfxBStaffLines(glow, m, gap, lw / 2, 0);
    glow.fillStyle = core;
    vfxBStaffNotes(glow, p, notes, tail, head, gap, seed, 0, 0);
    vfxBGlowOff(glow);
  }
}

/* ---------- dome ---------- */
function vfxBDomeRipples(ctx, x, y, R, u, k0, reach, th) {
  var k, f, rr, tt, s, sector, any = false;
  for (k = 0; k < 3; k++) {
    f = (u * 1.4 + k / 3) % 1;
    rr = R * (k0 + reach * f); tt = th * Math.sin(Math.PI * f);
    if (tt < 0.4 || rr < 2) continue;
    sector = VFXB_TAU / (3 + k);
    if (!any) { ctx.beginPath(); any = true; }
    for (s = 0; s < 3 + k; s++) vfxBBand(ctx, x, y, rr, tt, k * 1.3 + s * sector, k * 1.3 + (s + 0.8) * sector, 1);
  }
  if (any) ctx.fill();
}
function vfxBDomeRim(ctx, x, y, R, th, out, grow) {
  var s, sector = VFXB_TAU / 5, pad = grow / R;
  ctx.beginPath();
  if (out <= 0) vfxBPolyBand(ctx, x, y, R + grow, th + 2 * grow, 52, 0);
  else for (s = 0; s < 5; s++) vfxBBand(ctx, x, y, R + grow, th + 2 * grow, (s + 0.4 * out) * sector + 0.3 - pad, (s + 1 - 0.4 * out) * sector + 0.3 + pad, 1);
  ctx.fill();
}
/* vfxDome(L, x, y, r, u, o): a dome of still water seen from above: a glassy tinted disc with a bright
   rim, rings travelling outwards across it, a hard highlight on the side of the light and a thin
   reflection opposite. Rings also spread on the floor around it (on the back layer).
   u 0..1: it snaps out to full size in the first sixth, holds while the rings travel, and from 0.76
   the rim breaks into slivers and the glass clears.
   o.glow (the water), o.core (the highlights), o.ink, o.tint (0.26, how strong the glass is),
   o.alpha, o.layer */
function vfxDome(L, x, y, r, u, o) {
  var ctx, back, glow, R, out, th, g, alpha, ga, ink, body, core, tint;
  x = +x; y = +y; r = +r;
  if (!L || !(r > 1) || !isFinite(x + y + r)) return;
  o = o || VFXB_NONE;
  ctx = o.layer === "back" ? L.back : L.front; back = L.back; glow = L.glow;
  if (!ctx) return;
  u = vfxBUnit(u, 0.5);
  alpha = vfxBUnit(o.alpha, 1); if (alpha <= 0) return;
  out = vfxBSmooth((u - 0.76) / 0.24);
  R = r * vfxBBack(u / 0.16) * (1 + 0.06 * out);
  if (!(R > 1.5) || out >= 1) return;
  th = Math.max(1.6, R * 0.06) * (1 - out); g = Math.max(1.3, R * 0.028) * (1 - out);
  ink = o.ink === false ? "" : vfxBCol(o.ink, "#0D1B3A");
  body = vfxBCol(o.glow, "#3B8BFF"); core = vfxBCol(o.core, VFXB_CORE);
  tint = vfxBUnit(o.tint, 0.26);
  if (back) {
    ga = back.globalAlpha; back.globalAlpha = ga * alpha * 0.55 * (1 - out); back.fillStyle = body;
    vfxBDomeRipples(back, x, y, R, u, 1.04, 0.5, R * 0.05);
    back.globalAlpha = ga;
  }
  ga = ctx.globalAlpha;
  ctx.fillStyle = body; ctx.globalAlpha = ga * alpha * tint * (1 - out);
  ctx.beginPath(); vfxBDisc(ctx, x, y, R, false); ctx.fill();
  ctx.fillStyle = core; ctx.globalAlpha = ga * alpha * 0.5 * (1 - out);
  vfxBDomeRipples(ctx, x, y, R, u, 0.04, 0.9, R * 0.045);
  ctx.globalAlpha = ga * alpha;
  if (ink) { ctx.fillStyle = ink; vfxBDomeRim(ctx, x, y, R, th, out, g); }
  ctx.fillStyle = body; vfxBDomeRim(ctx, x, y, R, th, out, 0);
  // the highlights are flat shapes with hard edges: that is what makes it read as glass
  ctx.fillStyle = core; ctx.globalAlpha = ga * alpha * (1 - out);
  ctx.beginPath();
  vfxBBand(ctx, x, y, R * 0.84, R * 0.13, 3.42, 4.72, 1);
  vfxBDisc(ctx, x + R * 0.26, y - R * 0.7, R * 0.045, false);
  ctx.fill();
  ctx.globalAlpha = ga * alpha * 0.5 * (1 - out);
  ctx.beginPath(); vfxBBand(ctx, x, y, R * 0.88, R * 0.045, 0.35, 1.3, 1); ctx.fill();
  ctx.globalAlpha = ga;
  if (glow) {
    vfxBGlowOn(glow, alpha * 0.7 * (1 - out));
    glow.fillStyle = body; vfxBDomeRim(glow, x, y, R, th, out, 0);
    glow.fillStyle = core; glow.beginPath();
    vfxBBand(glow, x, y, R * 0.84, R * 0.13, 3.42, 4.72, 1);
    vfxBDisc(glow, x + R * 0.26, y - R * 0.7, R * 0.045, false);
    glow.fill();
    vfxBGlowOff(glow);
  }
}

/* ---------- flash cuts ---------- */
function vfxBCutsPass(ctx, x, y, r, n, u, seed, dir, spread, len, grow, wide) {
  var i, k, d, a, ang, cx, cy, hl, hw, head, ca, sa, any = false;
  for (i = 0; i < n; i++) {
    k = (u - vfxBHash(i, seed) * 0.78) / 0.22;                         // each cut lives for a fifth of the span
    if (!(k >= 0 && k < 1)) continue;
    d = Math.sqrt(vfxBHash(i, seed + 1)) * r; a = vfxBHash(i, seed + 2) * VFXB_TAU;
    cx = x + Math.cos(a) * d; cy = y + Math.sin(a) * d;
    ang = dir == null ? vfxBHash(i, seed + 3) * Math.PI : dir + (vfxBHash(i, seed + 3) - 0.5) * spread;
    hl = len * (0.5 + 0.7 * vfxBHash(i, seed + 4)) / 2;
    hw = Math.max(0.9, hl * 0.09) * (k < 0.3 ? 1 : (1 - k) / 0.7) * wide + grow;
    head = vfxBSmooth(k / 0.3) * 2 - 1;                                 // drawn across in a blink, then it thins
    if (!(hl * (1 + head) + grow * 3 > 1e-4)) continue;                 // not begun yet: nothing to add, and no path to fill
    ca = Math.cos(ang); sa = Math.sin(ang);
    if (!any) { ctx.beginPath(); any = true; }
    vfxBLens(ctx, cx - ca * (hl + grow * 1.5), cy - sa * (hl + grow * 1.5), cx + ca * (hl * head + grow * 1.5), cy + sa * (hl * head + grow * 1.5), hw);
  }
  if (any) ctx.fill();
}
/* vfxCuts(L, x, y, r, n, u, o): n short white cuts scattered within r of x, y. Each one flashes
   across in a blink at its own moment of u and then thins away, so at any instant only a handful
   are alight and the whole reads as a flurry.
   o.len (r, the length of a long cut), o.dir and o.spread (0.9) to make them all lean one way
   (free angles when dir is absent), o.core (the cut), o.glow (its halo on the glow layer),
   o.ink (a hairline under it so it shows on a pale square), o.alpha, o.seed, o.layer */
function vfxCuts(L, x, y, r, n, u, o) {
  var ctx, glow, seed, dir, spread, len, alpha, ga, ink, body, core;
  x = +x; y = +y; r = +r;
  if (!L || !(r > 0) || !isFinite(x + y + r)) return;
  o = o || VFXB_NONE;
  ctx = o.layer === "back" ? L.back : L.front; glow = L.glow;
  if (!ctx) return;
  u = vfxBUnit(u, 0.5);
  alpha = vfxBUnit(o.alpha, 1); if (alpha <= 0) return;
  n = vfxBCount(n, 24, 96);
  seed = o.seed == null ? vfxBSeed(x, y, 31) : vfxBSeedOf(o.seed);
  dir = typeof o.dir === "number" && isFinite(o.dir) ? o.dir : null; spread = vfxBNum(o.spread, 0.9);
  len = vfxBPos(o.len, r);
  ink = o.ink === false ? "" : vfxBCol(o.ink, VFXB_INK);
  body = o.glow === false ? "" : vfxBCol(o.glow, "#7FD4FF"); core = vfxBCol(o.core, VFXB_CORE);
  ga = ctx.globalAlpha;
  if (ink) { ctx.fillStyle = ink; ctx.globalAlpha = ga * alpha * 0.8; vfxBCutsPass(ctx, x, y, r, n, u, seed, dir, spread, len, 1.2, 1); }
  ctx.fillStyle = core; ctx.globalAlpha = ga * alpha;
  vfxBCutsPass(ctx, x, y, r, n, u, seed, dir, spread, len, 0, 1);
  ctx.globalAlpha = ga;
  if (glow) {
    if (body) { vfxBGlowOn(glow, alpha * 0.6); glow.fillStyle = body; vfxBCutsPass(glow, x, y, r, n, u, seed, dir, spread, len, 0, 2.4); vfxBGlowOff(glow); }
    vfxBGlowOn(glow, alpha); glow.fillStyle = core; vfxBCutsPass(glow, x, y, r, n, u, seed, dir, spread, len, 0, 1); vfxBGlowOff(glow);
  }
}

/* ---------- beast heads ---------- */
/* A head is a set of flat shapes in its own space: x runs forward along the snout, y down, and the
   whole head is about one unit long. A point written twice is a hard corner (a horn tip, the hinge
   of the jaw); every other point is rounded off. The ink silhouette is not a stroke: each shape is
   drawn once more, pushed outwards along its own edge by an uneven amount, in ink, underneath. */
var VFXB_DR_SKULL = [-0.50, -0.16, -0.50, -0.16, -0.30, -0.26, -0.10, -0.33, 0.04, -0.24, 0.22, -0.20, 0.38, -0.25, 0.52, -0.17, 0.55, -0.06,
  0.46, 0.00, 0.46, 0.00, 0.20, 0.01, -0.02, 0.03, -0.20, 0.06, -0.20, 0.06, -0.34, 0.10, -0.50, 0.12, -0.50, 0.12];
var VFXB_DR_JAW = [-0.24, 0.04, -0.24, 0.04, 0.00, 0.07, 0.24, 0.06, 0.42, 0.03, 0.42, 0.03, 0.44, 0.09, 0.44, 0.09, 0.30, 0.16, 0.10, 0.19,
  -0.05, 0.22, -0.14, 0.34, -0.14, 0.34, -0.20, 0.20, -0.36, 0.18, -0.36, 0.18];
var VFXB_DR_HORN = [-0.06, -0.30, -0.06, -0.30, -0.24, -0.50, -0.38, -0.585, -0.44, -0.80, -0.44, -0.80, -0.50, -0.61, -0.64, -0.635,
  -0.84, -0.60, -0.84, -0.60, -0.60, -0.535, -0.36, -0.41, -0.22, -0.27, -0.22, -0.27];
var VFXB_DR_MANE = [-0.28, -0.25, -0.52, -0.46, -0.52, -0.46, -0.47, -0.27, -0.74, -0.36, -0.74, -0.36, -0.58, -0.15, -0.84, -0.13, -0.84, -0.13,
  -0.60, -0.02, -0.80, 0.10, -0.80, 0.10, -0.52, 0.10, -0.34, 0.00];
var VFXB_DR_SHADE = [-0.48, 0.10, -0.30, 0.00, -0.05, -0.04, 0.20, -0.045, 0.44, -0.03, 0.46, 0.00, 0.46, 0.00, 0.20, 0.01, -0.02, 0.03, -0.20, 0.06, -0.34, 0.10];
var VFXB_DR_UPPER = [0.44, 0.00, 0.36, 0.005, 0.39, 0.13, 0.31, 0.005, 0.24, 0.01, 0.27, 0.09, 0.18, 0.01, 0.11, 0.015, 0.14, 0.085, 0.05, 0.02, -0.02, 0.03, 0.01, 0.085];
var VFXB_DR_LOWER = [0.40, 0.035, 0.33, 0.05, 0.365, -0.05, 0.26, 0.06, 0.19, 0.065, 0.225, -0.02, 0.12, 0.07, 0.05, 0.07, 0.085, 0.00];
var VFXB_DR_EYE = [-0.08, -0.125, -0.08, -0.125, 0.00, -0.20, 0.11, -0.165, 0.11, -0.165, 0.02, -0.115];
var VFXB_DR_BROW = [-0.13, -0.20, -0.13, -0.20, 0.00, -0.262, 0.15, -0.20, 0.15, -0.20, 0.01, -0.232];
var VFXB_SN_SKULL = [-0.50, -0.10, -0.50, -0.10, -0.28, -0.17, -0.06, -0.21, 0.14, -0.19, 0.34, -0.13, 0.50, -0.06, 0.56, 0.00, 0.56, 0.00,
  0.40, 0.035, 0.16, 0.04, -0.06, 0.05, -0.22, 0.07, -0.22, 0.07, -0.50, 0.10, -0.50, 0.10];
var VFXB_SN_JAW = [-0.25, 0.05, -0.25, 0.05, 0.00, 0.065, 0.28, 0.06, 0.47, 0.04, 0.47, 0.04, 0.34, 0.12, 0.10, 0.15, -0.12, 0.16, -0.36, 0.16, -0.36, 0.16];
// The hood is seen from above, the way the board is: one broad shield behind the head, tapering
// back onto the body, with the pale panel and the two eye-marks of a cobra.
var VFXB_SN_HOOD = [-0.06, -0.17, -0.06, -0.17, -0.26, -0.40, -0.52, -0.45, -0.80, -0.30, -0.98, -0.10, -0.98, -0.10, -0.98, 0.10, -0.98, 0.10,
  -0.80, 0.30, -0.52, 0.45, -0.26, 0.40, -0.10, 0.13, -0.10, 0.13];
var VFXB_SN_PANEL = [-0.24, -0.26, -0.50, -0.33, -0.74, -0.21, -0.86, -0.05, -0.86, 0.05, -0.74, 0.21, -0.50, 0.33, -0.24, 0.26, -0.36, 0.00];
var VFXB_SN_MARKS = [-0.50, -0.24, -0.58, -0.17, -0.50, -0.10, -0.42, -0.17, -0.50, 0.24, -0.42, 0.17, -0.50, 0.10, -0.58, 0.17];
var VFXB_SN_SHADE = [-0.48, 0.08, -0.20, 0.00, 0.10, -0.02, 0.40, -0.01, 0.56, 0.00, 0.56, 0.00, 0.40, 0.035, 0.16, 0.04, -0.06, 0.05, -0.22, 0.07];
var VFXB_SN_FANGS = [0.44, 0.03, 0.42, 0.14, 0.36, 0.26, 0.35, 0.13, 0.33, 0.035, 0.22, 0.04, 0.20, 0.10, 0.165, 0.17, 0.16, 0.09, 0.14, 0.04];
var VFXB_SN_LOWER = [0.38, 0.05, 0.31, 0.055, 0.35, -0.03, 0.20, 0.065, 0.13, 0.065, 0.165, 0.00];
var VFXB_SN_EYE = [0.05, -0.085, 0.05, -0.085, 0.14, -0.145, 0.24, -0.095, 0.24, -0.095, 0.14, -0.06];
var VFXB_SN_PUPIL = [0.14, -0.14, 0.158, -0.10, 0.14, -0.065, 0.122, -0.10];
var VFXB_SN_BROW = [0.00, -0.13, 0.00, -0.13, 0.14, -0.185, 0.29, -0.115, 0.29, -0.115, 0.14, -0.16];
var VFXB_SN_TONGUE = [0.40, 0.035, 0.70, 0.04, 0.93, -0.04, 0.93, -0.04, 0.80, 0.06, 0.95, 0.15, 0.95, 0.15, 0.70, 0.10, 0.40, 0.075];

var vfxBTx = 0, vfxBTy = 0, vfxBTa = 1, vfxBTb = 0, vfxBTm = 1;       // where a head is: origin, turn and size, mirror
var vfxBTurned = new Float64Array(64), vfxBTri = new Float64Array(12);

// Adds one shape of a head to the current path. pts holds n points from index from, in head
// space; grow > 0 pushes the shape outwards (the ink pass). Shapes always go in wound clockwise,
// mirrored or not, so shapes that overlap in one fill never cut each other out.
function vfxBPoly(ctx, pts, from, n, grow, sharp, seed) {
  var wx = vfxBWx, wy = vfxBWy, gx, gy, i, j, k, a, b, lx, ly, area = 0, ax, ay, bx, by, la, lb, nx, ny, l, c, g, fwd;
  if (n > VFXB_POLY) n = VFXB_POLY;
  if (n < 3) return;
  for (i = 0; i < n; i++) {
    lx = pts[from + 2 * i]; ly = pts[from + 2 * i + 1] * vfxBTm;
    wx[i] = vfxBTx + lx * vfxBTa - ly * vfxBTb; wy[i] = vfxBTy + lx * vfxBTb + ly * vfxBTa;
  }
  for (i = 0; i < n; i++) { j = (i + 1) % n; area += wx[i] * wy[j] - wx[j] * wy[i]; }
  fwd = area >= 0;
  if (grow > 0) {
    gx = vfxBGx; gy = vfxBGy;
    for (i = 0; i < n; i++) {
      // the edges into and out of this point, skipping the twin of a doubled point
      j = i; k = 0; do { j = (j + n - 1) % n; k++; } while (k < n && Math.abs(wx[j] - wx[i]) + Math.abs(wy[j] - wy[i]) < 1e-9);
      ax = wx[i] - wx[j]; ay = wy[i] - wy[j]; la = Math.sqrt(ax * ax + ay * ay);
      j = i; k = 0; do { j = (j + 1) % n; k++; } while (k < n && Math.abs(wx[j] - wx[i]) + Math.abs(wy[j] - wy[i]) < 1e-9);
      bx = wx[j] - wx[i]; by = wy[j] - wy[i]; lb = Math.sqrt(bx * bx + by * by);
      gx[i] = wx[i]; gy[i] = wy[i];
      if (la < 1e-9 || lb < 1e-9) continue;
      nx = ay / la + by / lb; ny = -ax / la - bx / lb; l = Math.sqrt(nx * nx + ny * ny);
      if (l < 1e-6) { nx = ay / la; ny = -ax / la; c = 1; }
      else { nx /= l; ny /= l; c = nx * ay / la - ny * ax / la; c = 1 / (c > 0.42 ? c : 0.42); }       // a sharp tip keeps a sharp ink tip
      g = grow * c * (fwd ? 1 : -1) * (0.72 + 0.56 * vfxBHash(Math.round(pts[from + 2 * i] * 211) + Math.round(pts[from + 2 * i + 1] * 199) * 977, seed));
      gx[i] = wx[i] + nx * g; gy[i] = wy[i] + ny * g;
    }
    wx = gx; wy = gy;
  }
  if (sharp) {
    for (i = 0; i < n; i++) {
      a = fwd ? i : n - 1 - i;
      if (i) ctx.lineTo(wx[a], wy[a]); else ctx.moveTo(wx[a], wy[a]);
    }
  } else {
    a = fwd ? n - 1 : 0; b = fwd ? 0 : n - 1;
    ctx.moveTo((wx[a] + wx[b]) / 2, (wy[a] + wy[b]) / 2);
    for (i = 0; i < n; i++) {
      a = fwd ? i : n - 1 - i; b = fwd ? (i + 1) % n : (n - 2 - i + n) % n;
      ctx.quadraticCurveTo(wx[a], wy[a], (wx[a] + wx[b]) / 2, (wy[a] + wy[b]) / 2);
    }
  }
  ctx.closePath();
}
// Copies n points into vfxBTurned, turned by ang about a pivot and moved by dx, dy: the lower jaw
// swinging on its hinge, the far horn set a little behind the near one.
function vfxBTurn(src, n, px, py, ang, dx, dy) {
  var dst = vfxBTurned, c = Math.cos(ang), s = Math.sin(ang), i, x, y;
  for (i = 0; i < n; i++) {
    x = src[2 * i] - px; y = src[2 * i + 1] - py;
    dst[2 * i] = px + x * c - y * s + dx; dst[2 * i + 1] = py + x * s + y * c + dy;
  }
  return dst;
}
function vfxBTeeth(ctx, src, count, per, px, py, ang) {
  var t = ang ? vfxBTurn(src, count * per, px, py, ang, 0, 0) : src, i;
  for (i = 0; i < count; i++) vfxBPoly(ctx, t, i * per * 2, per, 0, true, 0);
}
function vfxBWhisker(ctx, size, u, grow, seed) {
  var p = vfxBPathH, i, t, lx, ly, m, k;
  for (i = 0; i <= 9; i++) {
    t = i / 9;
    lx = 0.47 + 0.44 * t * (1 - t) - 0.8 * Math.pow(t, 1.6);
    ly = (-0.07 + 0.42 * Math.pow(t, 0.8) + 0.07 * Math.sin(t * 7 - u * 30 - seed % 7) * t) * vfxBTm;
    p[2 * i] = vfxBTx + lx * vfxBTa - ly * vfxBTb; p[2 * i + 1] = vfxBTy + lx * vfxBTb + ly * vfxBTa;
  }
  m = vfxBStations(p, 0, 1); if (m < 2) return;
  vfxBPen(); vfxBGrowL = vfxBGrowR = grow;
  k = vfxBOutline(m, size * 0.022, VFXB_TWIG);
  if (k) { ctx.beginPath(); vfxBTrace(ctx, k, false); ctx.fill(); }
}
/* vfxBeast(L, path, u, o): the head of a dragon or a serpent at share u of the path, facing the way
   the path runs. Draw the body as a ribbon along the same path with head: u and a blunt front
   (taper [x, 0]); the head covers the join. The neck sits on the path point, the snout leads it.
   o.kind  "dragon" (horns, mane, whisker, fangs) or "serpent" (a cobra's hood, long fangs,
           forked tongue)
   o.size  length of the head in units (64)
   o.jaw   0..1, how far the mouth is open. Left out, it gapes wider and wider and snaps shut
           over the last sixth of u.
   o.glow (hide), o.core (eye, teeth, the fire in the throat), o.alt (horns, tongue), o.ink,
   o.flip (turn it belly-up), o.alpha, o.seed, o.layer */
function vfxBeast(L, path, u, o) {
  var ctx, glow, pt = vfxBPt, size, x, y, x2, y2, ang, serpent, jaw, gape, g, seed, alpha, ga, ink, body, core, alt, px, py, t, tri = vfxBTri, sk, jw, nj;
  if (!L || !path || path.length < 4) return;
  o = o || VFXB_NONE;
  ctx = o.layer === "back" ? L.back : L.front; glow = L.glow;
  if (!ctx) return;
  u = vfxBUnit(u, 1);
  alpha = vfxBUnit(o.alpha, 1); if (alpha <= 0) return;
  size = vfxBPos(o.size, 64);
  // The direction is taken across a short stretch of the path, not from one segment: on a path of
  // few points the head would otherwise snap from angle to angle.
  vfxPathPoint(path, u - 0.035, pt); x = pt[0]; y = pt[1]; ang = pt[2];
  vfxPathPoint(path, u + 0.035, pt); x2 = pt[0]; y2 = pt[1];
  if ((x2 - x) * (x2 - x) + (y2 - y) * (y2 - y) > 1e-6) ang = Math.atan2(y2 - y, x2 - x);
  vfxPathPoint(path, u, pt); x = pt[0]; y = pt[1];
  if (!isFinite(x + y + ang)) return;
  serpent = o.kind === "serpent";
  jaw = o.jaw == null ? (u < 0.84 ? 0.3 + 0.7 * vfxBSmooth(u / 0.6) : 1 - vfxBSmooth((u - 0.84) / 0.16)) : vfxBUnit(o.jaw, 0.5);
  gape = jaw * (serpent ? 0.8 : 0.55);
  vfxBTm = Math.cos(ang) < -1e-4 ? -1 : 1;                             // travelling left: mirror it, so it is never upside down
  if (o.flip) vfxBTm = -vfxBTm;
  ang -= jaw * 0.1 * vfxBTm;                                           // the head lifts as the mouth opens
  vfxBTa = Math.cos(ang) * size; vfxBTb = Math.sin(ang) * size;
  vfxBTx = x + vfxBTa * 0.45; vfxBTy = y + vfxBTb * 0.45;
  seed = o.seed == null ? 5 : vfxBSeedOf(o.seed);
  g = Math.max(1.6, size * 0.032);
  ink = o.ink === false ? "" : vfxBCol(o.ink, VFXB_INK);
  body = vfxBCol(o.glow, serpent ? "#1FA98C" : "#FF7A1F"); core = vfxBCol(o.core, VFXB_CORE); alt = vfxBCol(o.alt, serpent ? "#E0335A" : "#FFE2A8");
  sk = serpent ? VFXB_SN_SKULL : VFXB_DR_SKULL; jw = serpent ? VFXB_SN_JAW : VFXB_DR_JAW; nj = jw.length >> 1;
  px = serpent ? -0.22 : -0.20; py = serpent ? 0.07 : 0.06;           // the hinge of the jaw
  // the dark of the open mouth: from the hinge to the tips of both jaws
  t = vfxBTurn(jw, nj, px, py, gape, 0, 0);
  tri[0] = px; tri[1] = py; tri[2] = serpent ? 0.56 : 0.46; tri[3] = 0; tri[4] = t[8]; tri[5] = t[9];
  tri[6] = px + 0.02; tri[7] = py; tri[8] = px + (tri[2] - px) * 0.5; tri[9] = py + (tri[3] - py) * 0.5; tri[10] = px + (tri[4] - px) * 0.5; tri[11] = py + (tri[5] - py) * 0.5;
  ga = ctx.globalAlpha; ctx.globalAlpha = ga * alpha;

  if (ink) {
    ctx.fillStyle = ink; ctx.beginPath();
    if (serpent) {
      vfxBPoly(ctx, VFXB_SN_HOOD, 0, 14, g, false, seed);
      vfxBPoly(ctx, vfxBTurn(VFXB_SN_TONGUE, 9, px, py, gape * 0.5, 0, 0.03 * Math.sin(u * 40)), 0, 9, g * 0.6, false, seed);
    } else {
      vfxBPoly(ctx, VFXB_DR_MANE, 0, 14, g, false, seed);
      vfxBPoly(ctx, vfxBTurn(VFXB_DR_HORN, 14, -0.14, -0.28, 0.16, 0.09, 0.03), 0, 14, g, false, seed);
      vfxBPoly(ctx, VFXB_DR_HORN, 0, 14, g, false, seed);
    }
    vfxBPoly(ctx, sk, 0, sk.length >> 1, g, false, seed);
    vfxBPoly(ctx, vfxBTurn(jw, nj, px, py, gape, 0, 0), 0, nj, g, false, seed);
    vfxBPoly(ctx, tri, 0, 3, 0, true, 0);
    ctx.fill();
    if (!serpent) vfxBWhisker(ctx, size, u, g * 0.7, seed);
  }
  // the fire at the back of the throat
  if (gape > 0.08) {
    ctx.fillStyle = core; ctx.beginPath(); vfxBPoly(ctx, tri, 6, 3, 0, true, 0); ctx.fill();
  }
  if (serpent) {
    ctx.fillStyle = alt; ctx.beginPath();
    vfxBPoly(ctx, vfxBTurn(VFXB_SN_TONGUE, 9, px, py, gape * 0.5, 0, 0.03 * Math.sin(u * 40)), 0, 9, 0, false, 0); ctx.fill();
    ctx.fillStyle = body; ctx.beginPath();
    vfxBPoly(ctx, VFXB_SN_HOOD, 0, 14, 0, false, 0); ctx.fill();
    ctx.fillStyle = core; ctx.globalAlpha = ga * alpha * 0.4; ctx.beginPath();
    vfxBPoly(ctx, VFXB_SN_PANEL, 0, 9, 0, false, 0); ctx.fill();
    ctx.globalAlpha = ga * alpha;
    if (ink) { ctx.fillStyle = ink; ctx.beginPath(); vfxBPoly(ctx, VFXB_SN_MARKS, 0, 4, 0, false, 0); vfxBPoly(ctx, VFXB_SN_MARKS, 8, 4, 0, false, 0); ctx.fill(); }
  } else {
    ctx.fillStyle = body; ctx.beginPath(); vfxBPoly(ctx, VFXB_DR_MANE, 0, 14, 0, false, 0); ctx.fill();
    ctx.fillStyle = alt; ctx.beginPath();
    vfxBPoly(ctx, vfxBTurn(VFXB_DR_HORN, 14, -0.14, -0.28, 0.16, 0.09, 0.03), 0, 14, 0, false, 0);
    vfxBPoly(ctx, VFXB_DR_HORN, 0, 14, 0, false, 0); ctx.fill();
    vfxBWhisker(ctx, size, u, 0, seed);
  }
  // Teeth go in before the jaw that hides them when the mouth is shut: the lower row behind the
  // upper head, the upper row behind the lower jaw.
  ctx.fillStyle = core; ctx.beginPath();
  if (serpent) vfxBTeeth(ctx, VFXB_SN_LOWER, 2, 3, px, py, gape); else vfxBTeeth(ctx, VFXB_DR_LOWER, 3, 3, px, py, gape);
  ctx.fill();
  ctx.fillStyle = body; ctx.beginPath(); vfxBPoly(ctx, sk, 0, sk.length >> 1, 0, false, 0); ctx.fill();
  ctx.fillStyle = core; ctx.beginPath();
  if (serpent) vfxBTeeth(ctx, VFXB_SN_FANGS, 2, 5, 0, 0, 0); else vfxBTeeth(ctx, VFXB_DR_UPPER, 4, 3, 0, 0, 0);
  ctx.fill();
  ctx.fillStyle = body; ctx.beginPath(); vfxBPoly(ctx, vfxBTurn(jw, nj, px, py, gape, 0, 0), 0, nj, 0, false, 0); ctx.fill();
  if (ink) {
    // one flat step of shadow along the lip, the brow that makes it glare, the nostril or the slit
    ctx.fillStyle = ink; ctx.globalAlpha = ga * alpha * 0.24; ctx.beginPath();
    if (serpent) vfxBPoly(ctx, VFXB_SN_SHADE, 0, 10, 0, false, 0); else vfxBPoly(ctx, VFXB_DR_SHADE, 0, 11, 0, false, 0);
    ctx.fill();
    ctx.globalAlpha = ga * alpha;
  }
  ctx.fillStyle = core; ctx.beginPath();
  if (serpent) vfxBPoly(ctx, VFXB_SN_EYE, 0, 6, 0, false, 0); else vfxBPoly(ctx, VFXB_DR_EYE, 0, 6, 0, false, 0);
  ctx.fill();
  if (ink) {
    ctx.fillStyle = ink; ctx.beginPath();
    if (serpent) { vfxBPoly(ctx, VFXB_SN_BROW, 0, 6, 0, false, 0); vfxBPoly(ctx, VFXB_SN_PUPIL, 0, 4, 0, true, 0); }
    else {
      vfxBPoly(ctx, VFXB_DR_BROW, 0, 6, 0, false, 0);
      vfxBLens(ctx, vfxBTx + 0.40 * vfxBTa + 0.17 * vfxBTm * vfxBTb, vfxBTy + 0.40 * vfxBTb - 0.17 * vfxBTm * vfxBTa,
        vfxBTx + 0.47 * vfxBTa + 0.13 * vfxBTm * vfxBTb, vfxBTy + 0.47 * vfxBTb - 0.13 * vfxBTm * vfxBTa, size * 0.012);
    }
    ctx.fill();
  }
  ctx.globalAlpha = ga;
  if (glow) {
    vfxBGlowOn(glow, alpha * 0.5); glow.fillStyle = body; glow.beginPath();
    vfxBPoly(glow, sk, 0, sk.length >> 1, 0, false, 0);
    vfxBPoly(glow, vfxBTurn(jw, nj, px, py, gape, 0, 0), 0, nj, 0, false, 0);
    if (serpent) vfxBPoly(glow, VFXB_SN_HOOD, 0, 14, 0, false, 0);
    else vfxBPoly(glow, VFXB_DR_MANE, 0, 14, 0, false, 0);
    glow.fill();
    vfxBGlowOff(glow);
    vfxBGlowOn(glow, alpha); glow.fillStyle = core; glow.beginPath();
    if (serpent) vfxBPoly(glow, VFXB_SN_EYE, 0, 6, 0, false, 0); else vfxBPoly(glow, VFXB_DR_EYE, 0, 6, 0, false, 0);
    if (gape > 0.08) vfxBPoly(glow, tri, 6, 3, 0, true, 0);
    glow.fill();
    vfxBGlowOff(glow);
  }
}

/* ---------- ink splatter ---------- */
/* vfxInk(L, x, y, r, n, o): n flecks of ink thrown from x, y to within r: drops with a round head and
   a tail that points back at where they came from, dots, and a blot in the middle.
   o.u (0..1, default 1: the flecks fly out to their places; draw it with a rising u to see them go),
   o.dir and o.spread (a fan instead of all round), o.blot (false for no middle blot),
   o.ink, o.alpha, o.seed, o.layer */
function vfxInk(L, x, y, r, n, o) {
  var ctx, seed, u, fly, dir, spread, alpha, ga, i, a, d, s, tl, ca, sa, hx, hy;
  x = +x; y = +y; r = +r;
  if (!L || !(r > 0) || !isFinite(x + y + r)) return;
  o = o || VFXB_NONE;
  ctx = o.layer === "back" ? L.back : L.front;
  if (!ctx) return;
  alpha = vfxBUnit(o.alpha, 1); if (alpha <= 0) return;
  n = vfxBCount(n, 10, 64);
  u = vfxBUnit(o.u, 1); fly = 1 - (1 - u) * (1 - u) * (1 - u);
  seed = o.seed == null ? vfxBSeed(x, y, 43) : vfxBSeedOf(o.seed);       // not from r: a splatter that is made to spread keeps its flecks
  dir = vfxBNum(o.dir, 0); spread = vfxBNum(o.spread, VFXB_TAU);
  ga = ctx.globalAlpha; ctx.globalAlpha = ga * alpha;
  ctx.fillStyle = vfxBCol(o.ink, VFXB_INK);
  ctx.beginPath();
  if (o.blot !== false) { vfxBSow(seed); vfxBBlot(ctx, x, y, r * 0.2 * (0.4 + 0.6 * fly), 0.45, 11); }
  for (i = 0; i < n; i++) {
    a = dir + (vfxBHash(i, seed + 1) - 0.5) * spread;
    d = r * (0.28 + 0.72 * Math.pow(vfxBHash(i, seed + 2), 0.7)) * fly;
    s = r * (0.02 + 0.07 * vfxBHash(i, seed + 3) * vfxBHash(i, seed + 4));        // many small, a few fat
    if (s < 0.5) s = 0.5;
    ca = Math.cos(a); sa = Math.sin(a);
    hx = x + ca * (d - s); hy = y + sa * (d - s);
    if (vfxBHash(i, seed + 5) < 0.68) {
      tl = s * (2.5 + 4 * vfxBHash(i, seed + 6)) * (0.5 + 0.9 * (1 - u));          // tails are long while it is still flying
      ctx.moveTo(hx - ca * tl, hy - sa * tl);
      ctx.lineTo(hx + sa * s, hy - ca * s);
      ctx.arc(hx, hy, s, a - Math.PI / 2, a + Math.PI / 2, false);
      ctx.closePath();
    } else vfxBDisc(ctx, hx, hy, s, false);
  }
  ctx.fill();
  ctx.globalAlpha = ga;
}

/* ---------- decals ---------- */
/* What a technique leaves on the square. Each scar keeps inside the circle of radius size / 2 round
   its centre: the lengths below are shares of that radius R chosen so that the furthest any point
   can land, with its ink width and the widening at corners counted in, is still short of R. */
var VFXB_KN = 24;
var vfxBKx = new Float64Array(VFXB_KN), vfxBKy = new Float64Array(VFXB_KN), vfxBKa = new Float64Array(VFXB_KN), vfxBKl = new Float64Array(VFXB_KN);

function vfxBDecalScorch(ctx, x, y, R, al, o) {
  var ink = vfxBCol(o.ink, VFXB_INK), ember = vfxBCol(o.glow, "#FF7A1A"), hot = vfxBCol(o.core, "#FFE9B0"),
    n = 11, rot = vfxBR() * VFXB_TAU, r0 = R * 0.22, i, a, ro, wa, bend, d, rad;
  // soot blown outwards
  ctx.fillStyle = ink; ctx.globalAlpha = al * 0.6; ctx.beginPath();
  for (i = 0; i < n; i++) {
    a = rot + (i + (vfxBR() - 0.5) * 0.7) / n * VFXB_TAU;
    ro = R * (0.52 + 0.43 * vfxBR()); wa = 0.08 + 0.1 * vfxBR(); bend = (vfxBR() - 0.5) * 0.3;
    ctx.moveTo(x + Math.cos(a - wa) * r0, y + Math.sin(a - wa) * r0);
    ctx.quadraticCurveTo(x + Math.cos(a + bend * 0.3 - wa * 0.3) * ro * 0.6, y + Math.sin(a + bend * 0.3 - wa * 0.3) * ro * 0.6, x + Math.cos(a + bend) * ro, y + Math.sin(a + bend) * ro);
    ctx.quadraticCurveTo(x + Math.cos(a + bend * 0.3 + wa * 0.3) * ro * 0.6, y + Math.sin(a + bend * 0.3 + wa * 0.3) * ro * 0.6, x + Math.cos(a + wa) * r0, y + Math.sin(a + wa) * r0);
    ctx.closePath();
  }
  ctx.fill();
  // the crater, with a lit lip on the side of the light
  ctx.globalAlpha = al * 0.92; ctx.beginPath(); vfxBBlot(ctx, x, y, R * 0.36, 0.28, 17); ctx.fill();
  ctx.fillStyle = hot; ctx.globalAlpha = al * 0.28; ctx.beginPath(); vfxBBand(ctx, x, y, R * 0.36, R * 0.035, 3.3, 5.1, 1); ctx.fill();
  // what still burns: a crescent of embers along the far wall, a coal in the middle
  ctx.fillStyle = ember; ctx.globalAlpha = al * 0.85; ctx.beginPath();
  vfxBBand(ctx, x, y, R * 0.25, R * 0.085, 0.3, 2.5, 1);
  vfxBBlot(ctx, x - R * 0.03, y - R * 0.03, R * 0.1, 0.4, 9);
  ctx.fill();
  ctx.fillStyle = hot; ctx.globalAlpha = al * 0.9; ctx.beginPath(); vfxBDisc(ctx, x - R * 0.03, y - R * 0.04, R * 0.035, false); ctx.fill();
  ctx.fillStyle = ink; ctx.globalAlpha = al * 0.7; ctx.beginPath();
  for (i = 0; i < 8; i++) {
    a = vfxBR() * VFXB_TAU; rad = R * (0.012 + 0.022 * vfxBR()); d = R * (0.42 + 0.5 * vfxBR());
    vfxBDisc(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d, rad, false);
  }
  ctx.fill();
}

// The cracks of a fracture web, added to the current path. Called twice with the same numbers
// sown: once shifted, for the pale lip, and once in place.
function vfxBCrackWeb(ctx, x, y, R, w) {
  var p = vfxBPathA, n = 5 + Math.floor(vfxBR() * 3), rot = vfxBR() * VFXB_TAU, lim = R * 0.86, i, j, a, len, bx, by, ba, bl;
  for (i = 0; i < n; i++) {
    a = rot + (i + (vfxBR() - 0.5) * 0.6) / n * VFXB_TAU;
    len = R * (0.6 + 0.26 * vfxBR());
    vfxBJagInto(p, x + Math.cos(a) * R * 0.03, y + Math.sin(a) * R * 0.03, x + Math.cos(a) * len, y + Math.sin(a) * len, R * 0.075, 5, vfxBR);
    vfxBPull(p, x, y, lim);
    vfxBKx[i] = p[4]; vfxBKy[i] = p[5]; bx = p[6]; by = p[7];          // the web and the side crack start from its joints
    vfxBSliver(ctx, p, w, "spike");
    ba = a + (vfxBR() < 0.5 ? -1 : 1) * (0.55 + 0.5 * vfxBR()); bl = R * (0.16 + 0.2 * vfxBR());
    vfxBJagInto(p, bx, by, bx + Math.cos(ba) * bl, by + Math.sin(ba) * bl, R * 0.04, 3, vfxBR);
    vfxBPull(p, x, y, lim);
    vfxBSliver(ctx, p, w * 0.6, "spike");
  }
  for (i = 0; i < n; i++) {
    j = (i + 1) % n;
    vfxBJagInto(p, vfxBKx[i], vfxBKy[i], vfxBKx[j], vfxBKy[j], R * 0.035, 3, vfxBR);
    vfxBPull(p, x, y, lim);
    if (vfxBR() < 0.78) vfxBSliver(ctx, p, w * 0.45, VFXB_BOTH);
  }
}
function vfxBDecalCracks(ctx, x, y, R, al, o) {
  var ink = vfxBCol(o.ink, VFXB_INK), light = vfxBCol(o.core, "#FFFFFF"), w = R * 0.07, off = Math.min(1.2, R * 0.02), st = vfxBState[0], i, a, d, s, rot;
  ctx.fillStyle = light; ctx.globalAlpha = al * 0.32; ctx.beginPath(); vfxBCrackWeb(ctx, x + off, y + off, R, w); ctx.fill();
  vfxBState[0] = st;
  ctx.fillStyle = ink; ctx.globalAlpha = al * 0.9; ctx.beginPath(); vfxBCrackWeb(ctx, x, y, R, w); ctx.fill();
  // the pit where it was struck, and chips of stone thrown clear
  ctx.beginPath(); vfxBBlot(ctx, x, y, R * 0.11, 0.4, 9);
  for (i = 0; i < 5; i++) {
    a = vfxBR() * VFXB_TAU; d = R * (0.25 + 0.5 * vfxBR()); s = R * (0.025 + 0.03 * vfxBR()); rot = vfxBR() * VFXB_TAU;
    ctx.moveTo(x + Math.cos(a) * d + Math.cos(rot) * s, y + Math.sin(a) * d + Math.sin(rot) * s);
    ctx.lineTo(x + Math.cos(a) * d + Math.cos(rot + 2.2) * s, y + Math.sin(a) * d + Math.sin(rot + 2.2) * s);
    ctx.lineTo(x + Math.cos(a) * d + Math.cos(rot + 4.1) * s * 0.8, y + Math.sin(a) * d + Math.sin(rot + 4.1) * s * 0.8);
    ctx.closePath();
  }
  ctx.fill();
}

function vfxBRipplePass(ctx, x, y, R, rot, sd, g, foam) {
  var k, s, segs, rr, th, mid, span, any = false;
  for (k = 0; k < 4; k++) {
    rr = R * (0.2 + 0.24 * k); th = R * (0.075 - 0.012 * k); segs = 3 + k;
    for (s = 0; s < segs; s++) {
      mid = (k % 2 ? -rot : rot) + k * 0.9 + (s + (vfxBHash(k * 16 + s, sd) - 0.5) * 0.4) / segs * VFXB_TAU;
      span = VFXB_TAU / segs * (0.55 + 0.3 * vfxBHash(k * 16 + s, sd + 1));
      if (foam && vfxBHash(k * 16 + s, sd + 2) < 0.4) continue;
      if (!any) { ctx.beginPath(); any = true; }
      if (foam) vfxBBand(ctx, x, y, rr - th * 0.15, th * 0.35, mid - span * 0.3, mid + span * 0.3, 1);
      else vfxBBand(ctx, x, y, rr + g, th + 2 * g, mid - span / 2 - g / rr, mid + span / 2 + g / rr, 1);
    }
  }
  if (any) ctx.fill();
}
function vfxBDecalRipples(ctx, x, y, R, al, o) {
  var ink = vfxBCol(o.ink, "#0D1B3A"), water = vfxBCol(o.glow, "#3FA7FF"), foam = vfxBCol(o.core, VFXB_CORE),
    rot = vfxBR() * VFXB_TAU, sd = Math.floor(vfxBR() * 1e9), g = Math.min(1.3, R * 0.025), i, a, d, rad;
  ctx.fillStyle = ink; ctx.globalAlpha = al * 0.5; vfxBRipplePass(ctx, x, y, R, rot, sd, g, false);
  ctx.fillStyle = water; ctx.globalAlpha = al * 0.85; vfxBRipplePass(ctx, x, y, R, rot, sd, 0, false);
  ctx.fillStyle = foam; ctx.globalAlpha = al * 0.9; vfxBRipplePass(ctx, x, y, R, rot, sd, 0, true);
  // a few drops that fell wide
  for (i = 0; i < 5; i++) {
    a = vfxBR() * VFXB_TAU; rad = R * (0.016 + 0.02 * vfxBR()); d = R * (0.3 + 0.55 * vfxBR());
    ctx.fillStyle = ink; ctx.globalAlpha = al * 0.5; ctx.beginPath(); vfxBDisc(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d, rad + g, false); ctx.fill();
    ctx.fillStyle = foam; ctx.globalAlpha = al * 0.9; ctx.beginPath(); vfxBDisc(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d, rad, false); ctx.fill();
  }
}

function vfxBDecalGouges(ctx, x, y, R, al, o) {
  var ink = vfxBCol(o.ink, VFXB_INK), light = vfxBCol(o.core, "#FFFFFF"), th = typeof o.rot === "number" && isFinite(o.rot) ? o.rot : -0.9 + (vfxBR() - 0.5) * 1.2,
    n = 3 + (vfxBR() < 0.4 ? 1 : 0), dx = Math.cos(th), dy = Math.sin(th), nx = -dy, ny = dx, lip = Math.min(1.4, R * 0.03), j, off, chord, hl, shift, cx, cy, hw, pass, ax, ay, bx, by, s;
  // work the cuts out once: both ends and the half-width of each
  for (j = 0; j < n; j++) {
    off = (j - (n - 1) / 2) * R * 0.3 + (vfxBR() - 0.5) * R * 0.08;
    chord = Math.sqrt(Math.max(0, R * R * 0.81 - off * off));
    hl = chord * (0.72 + 0.24 * vfxBR()); shift = (vfxBR() - 0.5) * 2 * (chord - hl);
    cx = x + nx * off + dx * shift; cy = y + ny * off + dy * shift;
    vfxBKx[j] = cx - dx * hl; vfxBKy[j] = cy - dy * hl; vfxBKx[j + 8] = cx + dx * hl; vfxBKy[j + 8] = cy + dy * hl;
    vfxBKl[j] = R * (0.035 + 0.03 * vfxBR());
  }
  // a pale lip on the wall that faces the light, the cut itself, the deepest dark along the near wall
  for (pass = 0; pass < 3; pass++) {
    ctx.fillStyle = pass ? ink : light; ctx.globalAlpha = al * (pass === 0 ? 0.4 : pass === 1 ? 0.85 : 1);
    s = pass === 0 ? lip : pass === 2 ? -lip * 0.4 : 0;
    ctx.beginPath();
    for (j = 0; j < n; j++) vfxBLens(ctx, vfxBKx[j] + s, vfxBKy[j] + s, vfxBKx[j + 8] + s, vfxBKy[j + 8] + s, vfxBKl[j] * (pass === 2 ? 0.42 : 1));
    ctx.fill();
  }
  // splinters lifted where the blade left the wood
  ctx.globalAlpha = al * 0.7; ctx.beginPath();
  for (j = 0; j < n; j++) {
    ax = vfxBKx[j + 8]; ay = vfxBKy[j + 8]; hw = vfxBKl[j]; s = j % 2 ? 1 : -1;
    bx = ax - dx * R * 0.2 + nx * s * hw * 0.6; by = ay - dy * R * 0.2 + ny * s * hw * 0.6;
    vfxBLens(ctx, bx, by, ax - dx * R * 0.03 + nx * s * hw * 2.2, ay - dy * R * 0.03 + ny * s * hw * 2.2, hw * 0.3);
  }
  ctx.fill();
}

// One branch of a lightning burn and, from two of its joints, its smaller children.
function vfxBBurn(ctx, x, y, cx, cy, a, len, w, depth, lim) {
  var p = vfxBPathA, mx, my, qx, qy, a1, a2, l1, l2;
  vfxBJagInto(p, x, y, x + Math.cos(a) * len, y + Math.sin(a) * len, len * 0.16, 4, vfxBR);
  vfxBPull(p, cx, cy, lim);
  mx = p[4]; my = p[5]; qx = p[6]; qy = p[7];
  vfxBSliver(ctx, p, w, "spike");
  a1 = a + 0.45 + 0.5 * vfxBR(); a2 = a - 0.45 - 0.5 * vfxBR();
  l1 = len * (0.45 + 0.25 * vfxBR()); l2 = len * (0.45 + 0.25 * vfxBR());
  if (depth > 0) {
    vfxBBurn(ctx, mx, my, cx, cy, a1, l1, w * 0.62, depth - 1, lim);
    vfxBBurn(ctx, qx, qy, cx, cy, a2, l2, w * 0.62, depth - 1, lim);
  }
}
function vfxBBurnAll(ctx, x, y, R, w) {
  var n = 4 + Math.floor(vfxBR() * 2), rot = vfxBR() * VFXB_TAU, i;
  for (i = 0; i < n; i++) vfxBBurn(ctx, x, y, x, y, rot + (i + (vfxBR() - 0.5) * 0.6) / n * VFXB_TAU, R * (0.4 + 0.25 * vfxBR()), w, 2, R * 0.86);
}
function vfxBDecalBolt(ctx, x, y, R, al, o) {
  var ink = vfxBCol(o.ink, VFXB_INK), hot = vfxBCol(o.glow, "#FFD84A"), core = vfxBCol(o.core, VFXB_CORE), st = vfxBState[0];
  // the burn, then the same tree again, thinner, as the heat still in it
  ctx.fillStyle = ink; ctx.globalAlpha = al * 0.88; ctx.beginPath(); vfxBBurnAll(ctx, x, y, R, R * 0.07); ctx.fill();
  vfxBState[0] = st;
  ctx.fillStyle = hot; ctx.globalAlpha = al * 0.75; ctx.beginPath(); vfxBBurnAll(ctx, x, y, R, R * 0.026); ctx.fill();
  ctx.fillStyle = ink; ctx.globalAlpha = al * 0.9; ctx.beginPath(); vfxBBlot(ctx, x, y, R * 0.13, 0.35, 11); ctx.fill();
  ctx.fillStyle = hot; ctx.globalAlpha = al * 0.8; ctx.beginPath(); vfxBBlot(ctx, x, y, R * 0.07, 0.3, 9); ctx.fill();
  ctx.fillStyle = core; ctx.globalAlpha = al * 0.9; ctx.beginPath(); vfxBDisc(ctx, x, y, R * 0.03, false); ctx.fill();
}

// One petal: pointed at both ends and widest past the middle.
function vfxBPetal(ctx, cx, cy, a, len, g) {
  var dx = Math.cos(a), dy = Math.sin(a), hl = len / 2 + g, wd = len * 0.55 + g * 2, kx = cx + dx * len * 0.1, ky = cy + dy * len * 0.1;
  ctx.moveTo(cx - dx * hl, cy - dy * hl);
  ctx.quadraticCurveTo(kx + dy * wd, ky - dx * wd, cx + dx * hl, cy + dy * hl);
  ctx.quadraticCurveTo(kx - dy * wd, ky + dx * wd, cx - dx * hl, cy - dy * hl);
  ctx.closePath();
}
function vfxBDecalPetals(ctx, x, y, R, al, o) {
  var ink = vfxBCol(o.ink, "#2A1846"), deep = vfxBCol(o.glow, "#9A6BE0"), pale = vfxBCol(o.alt, vfxBCol(o.core, "#EBDDFB")),
    n = 10 + Math.floor(vfxBR() * 4), g = Math.min(1.1, R * 0.022), i, a, d, pass;
  for (i = 0; i < n; i++) {
    a = vfxBR() * VFXB_TAU; d = Math.sqrt(vfxBR()) * R * 0.72;
    vfxBKx[i] = x + Math.cos(a) * d; vfxBKy[i] = y + Math.sin(a) * d;
    vfxBKa[i] = vfxBR() * VFXB_TAU; vfxBKl[i] = R * (0.16 + 0.1 * vfxBR());
  }
  // ink under all of them, then the two purples, then a crease down each
  for (pass = 0; pass < 4; pass++) {
    ctx.fillStyle = pass === 1 ? deep : pass === 2 ? pale : ink;
    ctx.globalAlpha = al * (pass === 0 ? 0.75 : pass === 3 ? 0.3 : 0.92);
    ctx.beginPath();
    for (i = 0; i < n; i++) {
      if (pass === 0) vfxBPetal(ctx, vfxBKx[i], vfxBKy[i], vfxBKa[i], vfxBKl[i], g);
      else if (pass === 3) vfxBLens(ctx, vfxBKx[i] - Math.cos(vfxBKa[i]) * vfxBKl[i] * 0.4, vfxBKy[i] - Math.sin(vfxBKa[i]) * vfxBKl[i] * 0.4,
        vfxBKx[i] + Math.cos(vfxBKa[i]) * vfxBKl[i] * 0.2, vfxBKy[i] + Math.sin(vfxBKa[i]) * vfxBKl[i] * 0.2, vfxBKl[i] * 0.035);
      else if ((i % 3 === 0) === (pass === 2)) vfxBPetal(ctx, vfxBKx[i], vfxBKy[i], vfxBKa[i], vfxBKl[i], 0);
    }
    ctx.fill();
  }
  ctx.fillStyle = deep; ctx.globalAlpha = al * 0.8; ctx.beginPath();
  for (i = 0; i < 6; i++) {
    a = vfxBR() * VFXB_TAU; d = R * (0.2 + 0.7 * vfxBR());
    vfxBDisc(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d, R * (0.015 + 0.015 * vfxBR()), false);
  }
  ctx.fill();
}

// One brush-drawn ring: the brush lands heavily, runs dry as it goes round, and lifts before it
// closes the circle.
function vfxBEnso(ctx, x, y, rr, th, a0, sweep, sd) {
  var n = 40, i, t, f, a, r;
  for (i = 0; i <= n; i++) {
    t = i / n; a = a0 + sweep * t;
    f = (t < 0.05 ? Math.sin(t / 0.05 * Math.PI / 2) : 1 - 0.65 * Math.pow((t - 0.05) / 0.95, 0.8)) * Math.min(1, (1 - t) / 0.12);
    r = rr + th * 0.5 * f * (0.8 + 0.4 * vfxBNoise(t * 9, sd));
    if (i) ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); else ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  for (i = n; i >= 0; i--) {
    t = i / n; a = a0 + sweep * t;
    f = (t < 0.05 ? Math.sin(t / 0.05 * Math.PI / 2) : 1 - 0.65 * Math.pow((t - 0.05) / 0.95, 0.8)) * Math.min(1, (1 - t) / 0.12);
    r = rr - th * 0.5 * f * (0.8 + 0.4 * vfxBNoise(t * 9, sd + 5));
    ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
  }
  ctx.closePath();
}
function vfxBDecalInk(ctx, x, y, R, al, o) {
  var ink = vfxBCol(o.ink, VFXB_INK), a0 = vfxBR() * VFXB_TAU, a1 = a0 + 2 + vfxBR() * 2, sd = Math.floor(vfxBR() * 1e9), i, a, d, rad;
  ctx.fillStyle = ink; ctx.globalAlpha = al * 0.84; ctx.beginPath();
  vfxBEnso(ctx, x, y, R * 0.72, R * 0.16, a0, 5.4, sd);
  vfxBDisc(ctx, x + Math.cos(a0) * R * 0.72, y + Math.sin(a0) * R * 0.72, R * 0.085, false);        // where the brush came down
  vfxBEnso(ctx, x, y, R * 0.36, R * 0.11, a1, 5.0, sd + 9);
  vfxBDisc(ctx, x + Math.cos(a1) * R * 0.36, y + Math.sin(a1) * R * 0.36, R * 0.06, false);
  ctx.fill();
  // hairs of a splitting brush beside the dry half of the big ring
  ctx.globalAlpha = al * 0.6; ctx.beginPath();
  vfxBBand(ctx, x, y, R * 0.855, R * 0.022, a0 + 2.9, a0 + 5.1, 1);
  vfxBBand(ctx, x, y, R * 0.615, R * 0.018, a0 + 3.3, a0 + 4.9, 1);
  ctx.fill();
  ctx.globalAlpha = al * 0.8; ctx.beginPath();
  for (i = 0; i < 7; i++) {
    a = vfxBR() * VFXB_TAU; rad = R * (0.012 + 0.03 * vfxBR() * vfxBR()); d = R * (0.1 + 0.82 * vfxBR());
    vfxBDisc(ctx, x + Math.cos(a) * d, y + Math.sin(a) * d, rad, false);
  }
  ctx.fill();
}

/* vfxDecal(ctx, kind, x, y, size, seed, alpha, o): the scar a technique leaves on a square, drawn on
   the given context (the back layer). kind is "scorch", "cracks", "ripples", "gouges", "bolt",
   "petals" or "ink"; anything else draws nothing. size is the side of the square it belongs to:
   nothing is drawn further than size / 2 from x, y. The same seed always gives the same scar, so
   it can be drawn again on every frame while it fades (alpha).
   o.ink, o.glow, o.core, o.alt recolour it; o.rot sets the direction of "gouges". */
function vfxDecal(ctx, kind, x, y, size, seed, alpha, o) {
  var R, ga;
  x = +x; y = +y; size = +size;
  if (!ctx || !(size > 4) || !isFinite(x + y + size)) return;
  alpha = vfxBUnit(alpha, 1); if (alpha <= 0) return;
  o = o || VFXB_NONE; R = size / 2;
  ga = ctx.globalAlpha;
  vfxBSow(vfxBSeedOf(seed));
  if (kind === "scorch") vfxBDecalScorch(ctx, x, y, R, ga * alpha, o);
  else if (kind === "cracks") vfxBDecalCracks(ctx, x, y, R, ga * alpha, o);
  else if (kind === "ripples") vfxBDecalRipples(ctx, x, y, R, ga * alpha, o);
  else if (kind === "gouges") vfxBDecalGouges(ctx, x, y, R, ga * alpha, o);
  else if (kind === "bolt") vfxBDecalBolt(ctx, x, y, R, ga * alpha, o);
  else if (kind === "petals") vfxBDecalPetals(ctx, x, y, R, ga * alpha, o);
  else if (kind === "ink") vfxBDecalInk(ctx, x, y, R, ga * alpha, o);
  ctx.globalAlpha = ga;
}
