"use strict";
/* ---------- Twelve Kizuki: the techniques of the second bishop and of the two knights ----------
   Daki (slot b2, obi sashes), Gyokko (slot n1, pots and sea life) and Hantengu (slot n2, his four
   emotion clones, one for each form): four techniques each, played in this order, one for each capture.

   What the engine (js/core/vfx-core.js) does for every technique is not repeated here: the afterimages
   of the dash, the black-and-white flash of the hit, its rings and speed lines, the shake, the scar and
   the drifting motes. A run() below only draws the technique itself, and lands its peak on impact.at.

   A knight does not run at its target, it jumps: from and to are 2.24 squares apart on a slant. So the
   knights' forms come down on the square, stand beside it or follow the jump.

   Kept throughout:
   - paths are built once, in run(), and only their visible part changes from frame to frame; option
     objects are made in run() too and only their fields change. Where a shape really moves (silk that
     flutters, a sash that draws tight, a tentacle that sways) its points are written again each frame
     into arrays made once, in place: nothing is created while a frame is drawn.
   - the emitters a particle carries (sub, die) are made once, at the top of this file
   - light is kept low: the glow layer is added about twice over, and a pale square has no room for it.
     The dark ink edge carries every shape.
   - with reduced motion nothing shakes, flutters or strobes; the clean strokes stay.
   Every name of this file's own starts with kzc or KZC_. */

var KZC_TAU = 6.283185307179586;
// ink dark and a little tinted, glow saturated, core near white, hot and alt for accents
var KZC_OBI = { ink: "#3A0E33", glow: "#D9318C", core: "#FFF1F7", hot: "#FF9CCB", alt: "#A31D6E" };       // magenta and pink silk, plum ink
var KZC_POT = { ink: "#0A2B2C", glow: "#1F9A84", core: "#F3FBF6", hot: "#9FE6CF", alt: "#8A5BD0" };       // jade, porcelain, and purple for the accents
var KZC_SEKIDO = { ink: "#16143A", glow: "#D9301E", core: "#FFF4D2", hot: "#FFB92E", alt: "#FF6A2A" };    // anger: red and gold
var KZC_KARAKU = { ink: "#16143A", glow: "#34A853", core: "#F4FFE6", hot: "#B9EE8C", alt: "#1B7F4C" };    // pleasure: green
var KZC_AIZETSU = { ink: "#16143A", glow: "#2C66DC", core: "#F1F7FF", hot: "#9CC4FF", alt: "#1A3CA4" };   // sorrow: blue
var KZC_UROGI = { ink: "#16143A", glow: "#E8801A", core: "#FFF6DC", hot: "#FFCB6B", alt: "#C94E16" };     // joy: orange
var KZC_WATER = "#1C7C8A", KZC_WATER_LIT = "#58B9BE", KZC_WATER_DEEP = "#135A68";      // the murky teal of what his pots hold
var KZC_PORC_SHADE = "#B7D6CB";                                                        // porcelain in shadow
var KZC_OCTO = "#7446B8", KZC_OCTO_LIT = "#A586E2";                                    // an octopus arm and its lit flank
var KZC_SILK_PALE = "#FFE4F0";                                                         // the pale blossom woven into a sash
var KZC_BRONZE = "#8C5E26";                                                            // the shaft of a khakkhara
// Ribbon shapes: a sash (broad and even, closed off short at both ends), a sliver, an arm (cut square
// where it leaves the ground, long taper to the tip), a staff (a pole, hardly tapered).
var KZC_SASH = [0.16, 0.2], KZC_SLIVER = [0.5, 0.5], KZC_ARM = [0.04, 0.82], KZC_POLE = [0.03, 0.08];
var kzcPt = [0, 0, 0];                  // where vfxPathPoint writes

/* Emitters that particles carry. Each distinct object takes one of the engine's 128 rows for as long as
   its particles live, so they are made here, once, and shared by every play. */
var KZC_DRIP_FUME = { kind: "mist", n: 1, o: { speed: [3, 12], life: [180, 300], size: [10, 17], color: "rgba(120,200,196,0.5)", color2: "rgba(28,124,138,0.4)", layer: "back" } };      // pot water steams where it lands
var KZC_LEAF_DUST = { kind: "dust", n: 1, o: { speed: [4, 14], life: [160, 260], size: [4, 7], color: "rgba(190,226,160,0.5)", color2: "rgba(52,140,83,0.36)", layer: "back" } };        // a leaf ends as a puff

/* ---------- small things ---------- */
function kzcClamp(t) { return t < 0 ? 0 : t > 1 ? 1 : t; }
function kzcSmooth(t) { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }
// Fast at first, then settling.
function kzcOut(t) { t = t < 0 ? 1 : t > 1 ? 0 : 1 - t; return 1 - t * t * t; }
// Slow at first, then away.
function kzcIn(t) { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * t; }
// A little past the mark and back: a snap, a stamp.
function kzcBack(t) { if (!(t > 0)) return 0; if (t >= 1) return 1; t -= 1; return 1 + 2.70158 * t * t * t + 1.70158 * t * t; }
function kzcEdge(v, m) { return v < m ? m : v > 800 - m ? 800 - m : v; }
// The length of a path up to its point number k.
function kzcLenTo(p, k) {
  var s = 0, i, dx, dy, n = 2 * k + 2;
  if (n > p.length) n = p.length;
  for (i = 2; i < n; i += 2) { dx = p[i] - p[i - 2]; dy = p[i + 1] - p[i - 1]; s += Math.sqrt(dx * dx + dy * dy); }
  return s;
}
function kzcLen(p) { return kzcLenTo(p, (p.length >> 1) - 1); }

/* The motes that drift up from the square when all is over. The engine's own have no second tone, and an
   ember draws its trail in that one, orange-red over pink and jade alike. So every technique here turns
   the engine's off (after: { motes: false }) and sets its own adrift in its own colours. */
function kzcAfter(fx, trail) {
  var A = fx.at, P = fx.pal, o;
  if (fx.reduced) return;
  o = { spread: KZC_TAU, speed: [8, 44], life: [600, 1300], size: [1.6, 4], color: [P.glow, P.hot, P.alt], color2: trail, curl: 0.8 };
  fx.at2(0.78, function () { fx.emit("ember", A.x, A.y, 7, o); });
  fx.at2(0.86, function () { fx.emit("ember", A.x + 22, A.y - 10, 2, o); });
  fx.at2(0.94, function () { fx.emit("ember", A.x - 18, A.y + 12, 2, o); });
}

/* ---------- paths that are written again, in place ---------- */
/* A sine across the line from a to b, bowed to one side by "bow". free: the far end swings too (a loose
   end of cloth); otherwise the swing eases to nothing at both ends. out keeps its length. */
function kzcWaveInto(out, ax, ay, bx, by, amp, cycles, phase, n, bow, free) {
  var dx = bx - ax, dy = by - ay, len = Math.sqrt(dx * dx + dy * dy), nx = 0, ny = 0, i, t, env, off;
  if (len > 1e-9) { nx = -dy / len; ny = dx / len; }
  for (i = 0; i <= n; i++) {
    t = i / n;
    env = free ? t * 4 : Math.min(t, 1 - t) * 6; if (env > 1) env = 1; env = env * env * (3 - 2 * env);
    off = Math.sin(t * cycles * KZC_TAU + phase) * amp * env + Math.sin(Math.PI * t) * bow;
    out[2 * i] = ax + dx * t + nx * off; out[2 * i + 1] = ay + dy * t + ny * off;
  }
  return out;
}
// A spiral from radius r0 in to r1, a little flattened (sq): the board is seen from above and a little from the front.
function kzcSpiralInto(out, cx, cy, r0, r1, a0, turns, n, sq) {
  var i, t, a, r;
  for (i = 0; i <= n; i++) {
    t = i / n; a = a0 + turns * KZC_TAU * t; r = r0 + (r1 - r0) * t;
    out[2 * i] = cx + Math.cos(a) * r; out[2 * i + 1] = cy + Math.sin(a) * r * sq;
  }
  return out;
}
// src with a wave laid across it that is still at the root and widest at the tip: an arm that sways. dst and src have the same length.
function kzcSway(dst, src, amp, cycles, phase) {
  var n = (src.length >> 1) - 1, i, a, b, tx, ty, d, t, env, off;
  dst[0] = src[0]; dst[1] = src[1];
  for (i = 1; i <= n; i++) {
    a = i - 1; b = i < n ? i + 1 : n;
    tx = src[2 * b] - src[2 * a]; ty = src[2 * b + 1] - src[2 * a + 1]; d = Math.sqrt(tx * tx + ty * ty);
    if (d < 1e-9) { dst[2 * i] = src[2 * i]; dst[2 * i + 1] = src[2 * i + 1]; continue; }
    t = i / n; env = t * 3; if (env > 1) env = 1;
    off = Math.sin(t * cycles * KZC_TAU + phase) * amp * env;
    dst[2 * i] = src[2 * i] - ty / d * off; dst[2 * i + 1] = src[2 * i + 1] + tx / d * off;
  }
  return dst;
}

/* ---------- motifs and set pieces of these three ---------- */
// An eye-shaped sliver from a to b, hw at its widest, added to the current path.
function kzcLens(ctx, ax, ay, bx, by, hw) {
  var mx = (ax + bx) / 2, my = (ay + by) / 2, dx = bx - ax, dy = by - ay, d = Math.sqrt(dx * dx + dy * dy), nx, ny;
  if (!(d > 1e-6)) return;
  nx = -dy / d * hw * 2; ny = dx / d * hw * 2;
  ctx.moveTo(ax, ay);
  ctx.quadraticCurveTo(mx - nx, my - ny, bx, by);
  ctx.quadraticCurveTo(mx + nx, my + ny, ax, ay);
  ctx.closePath();
}
function kzcDisc(ctx, x, y, r) { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, KZC_TAU, false); ctx.closePath(); }
// A ring of the given thickness: two circles wound against each other, so one fill leaves the hole.
function kzcHoop(ctx, x, y, r, th) {
  ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, KZC_TAU, false); ctx.closePath();
  if (r - th > 0.4) { ctx.moveTo(x + r - th, y); ctx.arc(x, y, r - th, 0, KZC_TAU, true); ctx.closePath(); }
}

/* The blossom woven along a sash: small pale five-petalled flowers, one near each edge in turn. The brush
   says only where; how the stroke is shaped there is left in kzcFl by whoever draws the stroke, so the
   flowers shrink away towards its two ends. */
var kzcFl = { col: KZC_SILK_PALE, eye: "#A31D6E", size: 3.2, w: 28, step: 24, len: 1, tail: 0, head: 1, alpha: 1, layer: "front" };
function kzcFlower(L, x, y, a, i) {
  var S = kzcFl, ctx = S.layer === "back" ? L.back : L.front, t = ((i + 0.5) * S.step / S.len - S.tail) / (S.head - S.tail), k, r, q, j, b, ga;
  if (!ctx || !(t > 0.1 && t < 0.9)) return;
  k = Math.min(t, 1 - t) * 5; if (k > 1) k = 1;
  r = S.size * k;
  if (r < 1.1) return;
  q = (i % 2 ? 1 : -1) * S.w * 0.19;
  x -= Math.sin(a) * q; y += Math.cos(a) * q;
  ga = ctx.globalAlpha; ctx.globalAlpha = ga * S.alpha;
  ctx.fillStyle = S.col; ctx.beginPath();
  for (j = 0; j < 5; j++) { b = a + i * 0.9 + j * 1.2566; kzcDisc(ctx, x + Math.cos(b) * r * 0.95, y + Math.sin(b) * r * 0.95, r * 0.66); }
  ctx.fill();
  ctx.fillStyle = S.eye; ctx.beginPath(); kzcDisc(ctx, x, y, r * 0.42); ctx.fill();
  ctx.globalAlpha = ga;
}
/* The suckers of an octopus arm: porcelain discs with a dark ring, in a row along its under side,
   smaller towards the tip. */
var kzcSk = { col: "#F3FBF6", ink: "#0A2B2C", w: 24, step: 15, len: 1, tail: 0, head: 1, side: 1 };
function kzcSucker(L, x, y, a, i) {
  var S = kzcSk, ctx = L.front, t = (i + 0.5) * S.step / S.len, k, r, q;
  if (!ctx || !(t > S.tail + 0.02) || !(t < S.head - 0.05)) return;
  k = (S.head - t) / (S.head - S.tail); k = k > 0.62 ? 1 : 0.3 + 0.7 * k / 0.62;      // the arm is full for its first third and thins from there
  r = S.w * 0.15 * k;
  if (r < 1.2) return;
  q = S.side * S.w * 0.2 * k;
  x -= Math.sin(a) * q; y += Math.cos(a) * q;
  ctx.fillStyle = S.ink; ctx.beginPath(); kzcDisc(ctx, x, y, r + 1.1); ctx.fill();
  ctx.fillStyle = S.col; ctx.beginPath(); kzcHoop(ctx, x, y, r, r * 0.6); ctx.fill();
}

/* A fish seen from the side, heading along (c, s): a lens of a body and a forked tail, in one outline
   added to the current path. len: nose to tail root and a little more; fat: half its depth; tail: how
   wide the tail spreads, in fats; g: grown outwards by this much (the ink under it). */
function kzcFishAdd(ctx, x, y, c, s, len, fat, tail, g) {
  var nx = x + c * (len * 0.5 + g), ny = y + s * (len * 0.5 + g), rx = x - c * len * 0.28, ry = y - s * len * 0.28;
  var mx = (nx + rx) / 2, my = (ny + ry) / 2, h = (fat + g) * 2, tx = x - c * (len * 0.66 + g), ty = y - s * (len * 0.66 + g), tw = fat * tail + g;
  ctx.moveTo(nx, ny);
  ctx.quadraticCurveTo(mx - s * h, my + c * h, rx - s * g, ry + c * g);
  ctx.lineTo(tx - s * tw, ty + c * tw);
  ctx.lineTo(x - c * (len * 0.48 + g), y - s * (len * 0.48 + g));
  ctx.lineTo(tx + s * tw, ty - c * tw);
  ctx.lineTo(rx + s * g, ry - c * g);
  ctx.quadraticCurveTo(mx + s * h, my - c * h, nx, ny);
  ctx.closePath();
}
/* One of Gyokko's goldfish: a porcelain body, jade fins, a purple eye. It heads along ang; puff (0 to 1)
   blows its cheeks out before it spits. Flat tones only; nothing of it is laid on the light layer, which
   would bleach a white fish to a blank. */
function kzcGoldfish(L, x, y, ang, len, puff, alpha, pal) {
  var f = L.front, c = Math.cos(ang), s = Math.sin(ang), fat = len * (0.25 + 0.09 * puff), up = c >= 0 ? -1 : 1, ga, ex, ey;
  if (!f || !(len > 3) || !(alpha > 0.01)) return;
  ga = f.globalAlpha; f.globalAlpha = ga * alpha;
  f.fillStyle = pal.ink; f.beginPath();
  kzcFishAdd(f, x, y, c, s, len, fat, 1.55, 2);
  kzcLens(f, x + c * len * 0.22 - s * up * fat * 0.5, y + s * len * 0.22 + c * up * fat * 0.5, x - c * len * 0.26 - s * up * fat * 1.9, y - s * len * 0.26 + c * up * fat * 1.9, fat * 0.42 + 1.6);
  f.fill();
  f.fillStyle = pal.glow; f.beginPath();
  kzcFishAdd(f, x, y, c, s, len, fat, 1.55, 0);
  kzcLens(f, x + c * len * 0.22 - s * up * fat * 0.5, y + s * len * 0.22 + c * up * fat * 0.5, x - c * len * 0.26 - s * up * fat * 1.9, y - s * len * 0.26 + c * up * fat * 1.9, fat * 0.42);      // the back fin
  f.fill();
  f.fillStyle = pal.core; f.beginPath(); kzcLens(f, x + c * len * 0.5, y + s * len * 0.5, x - c * len * 0.3, y - s * len * 0.3, fat); f.fill();
  f.fillStyle = KZC_PORC_SHADE; f.beginPath();      // the belly, in shadow
  kzcLens(f, x + c * len * 0.36 + s * up * fat * 0.5, y + s * len * 0.36 - c * up * fat * 0.5, x - c * len * 0.24 + s * up * fat * 0.42, y - s * len * 0.24 - c * up * fat * 0.42, fat * 0.3);
  f.fill();
  ex = x + c * len * 0.27 - s * up * fat * 0.22; ey = y + s * len * 0.27 + c * up * fat * 0.22;
  f.fillStyle = pal.alt; f.beginPath(); kzcDisc(f, ex, ey, len * 0.075); f.fill();
  f.fillStyle = pal.ink; f.beginPath(); kzcDisc(f, ex + c * len * 0.012, ey + s * len * 0.012, len * 0.036); f.fill();
  f.globalAlpha = ga;
}
/* A pot of his: a porcelain vase with a jade band and a dark mouth. k: half its height; rot: how far it
   is tipped. Its outline is a row of points rounded off, in the vase's own space (x across, y down). */
var KZC_VASE = [0.36, -1, 0.24, -0.8, 0.3, -0.55, 0.58, -0.25, 0.66, 0.12, 0.54, 0.55, 0.32, 0.9, -0.32, 0.9, -0.54, 0.55, -0.66, 0.12, -0.58, -0.25, -0.3, -0.55, -0.24, -0.8, -0.36, -1];
function kzcVaseAdd(ctx, x, y, c, s, k) {
  var V = KZC_VASE, n = V.length >> 1, i, j, ax, ay, bx, by;
  ax = x + (V[2 * n - 2] * c - V[2 * n - 1] * s) * k; ay = y + (V[2 * n - 2] * s + V[2 * n - 1] * c) * k;
  bx = x + (V[0] * c - V[1] * s) * k; by = y + (V[0] * s + V[1] * c) * k;
  ctx.moveTo((ax + bx) / 2, (ay + by) / 2);
  for (i = 0; i < n; i++) {
    j = (i + 1) % n;
    ax = x + (V[2 * i] * c - V[2 * i + 1] * s) * k; ay = y + (V[2 * i] * s + V[2 * i + 1] * c) * k;
    bx = x + (V[2 * j] * c - V[2 * j + 1] * s) * k; by = y + (V[2 * j] * s + V[2 * j + 1] * c) * k;
    ctx.quadraticCurveTo(ax, ay, (ax + bx) / 2, (ay + by) / 2);
  }
  ctx.closePath();
}
// A box in the vase's own space: middle (u, v), half sizes (hu, hv).
function kzcVaseBox(ctx, x, y, c, s, k, u, v, hu, hv) {
  ctx.moveTo(x + ((u - hu) * c - (v - hv) * s) * k, y + ((u - hu) * s + (v - hv) * c) * k);
  ctx.lineTo(x + ((u + hu) * c - (v - hv) * s) * k, y + ((u + hu) * s + (v - hv) * c) * k);
  ctx.lineTo(x + ((u + hu) * c - (v + hv) * s) * k, y + ((u + hu) * s + (v + hv) * c) * k);
  ctx.lineTo(x + ((u - hu) * c - (v + hv) * s) * k, y + ((u - hu) * s + (v + hv) * c) * k);
  ctx.closePath();
}
function kzcVase(L, x, y, k, rot, alpha, pal) {
  var f = L.front, c = Math.cos(rot), s = Math.sin(rot), ga;
  if (!f || !(k > 2) || !(alpha > 0.01)) return;
  ga = f.globalAlpha; f.globalAlpha = ga * alpha;
  f.fillStyle = pal.ink; f.beginPath(); kzcVaseAdd(f, x, y, c, s, k + 2.2); f.fill();
  f.fillStyle = pal.core; f.beginPath(); kzcVaseAdd(f, x, y, c, s, k); f.fill();
  f.fillStyle = KZC_PORC_SHADE; f.beginPath(); kzcLens(f, x + (0.4 * c + 0.5 * s) * k, y + (0.4 * s - 0.5 * c) * k, x + (0.34 * c - 0.7 * s) * k, y + (0.34 * s + 0.7 * c) * k, k * 0.11); f.fill();
  f.fillStyle = pal.glow; f.beginPath(); kzcVaseBox(f, x, y, c, s, k, 0, 0.13, 0.6, 0.12); f.fill();
  f.fillStyle = pal.alt; f.beginPath(); kzcVaseBox(f, x, y, c, s, k, 0, -0.42, 0.33, 0.05); f.fill();
  f.fillStyle = pal.ink; f.beginPath(); kzcVaseBox(f, x, y, c, s, k, 0, -0.95, 0.27, 0.055); f.fill();
  f.globalAlpha = ga;
}
/* The head of a khakkhara, the ringed staff: a gold hoop on the end of the pole and a smaller one hung
   from each side of it. s: the radius of the big hoop. */
function kzcFinial(L, x, y, s, alpha, pal) {
  var f = L.front, g = L.glow, ga, op;
  if (!f || !(s > 1.5) || !(alpha > 0.01)) return;
  ga = f.globalAlpha; f.globalAlpha = ga * alpha;
  f.fillStyle = pal.ink; f.beginPath();
  kzcHoop(f, x, y, s + 1.6, s * 0.34 + 3.2); kzcHoop(f, x - s * 1.02, y + s * 0.62, s * 0.5 + 1.4, s * 0.2 + 2.8); kzcHoop(f, x + s * 1.02, y + s * 0.62, s * 0.5 + 1.4, s * 0.2 + 2.8);
  f.fill();
  f.fillStyle = pal.hot; f.beginPath();
  kzcHoop(f, x, y, s, s * 0.34); kzcHoop(f, x - s * 1.02, y + s * 0.62, s * 0.5, s * 0.2); kzcHoop(f, x + s * 1.02, y + s * 0.62, s * 0.5, s * 0.2);
  f.fill();
  f.globalAlpha = ga;
  if (!g) return;
  ga = g.globalAlpha; op = g.globalCompositeOperation;
  g.globalCompositeOperation = "lighter"; g.globalAlpha = ga * alpha * 0.22;
  g.fillStyle = pal.hot; g.beginPath(); kzcHoop(g, x, y, s, s * 0.34); g.fill();
  g.globalAlpha = ga; g.globalCompositeOperation = op;
}
/* Karaku's fan: a leaf of seven fingers on a short handle, the fan a tengu carries. (x, y) is where the
   hand holds it, rot the way the leaf points, s the length of its middle finger. */
function kzcFanAdd(ctx, x, y, s, rot, g) {
  var j, a, len, bx = x + Math.cos(rot) * s * 0.2, by = y + Math.sin(rot) * s * 0.2;
  for (j = -3; j <= 3; j++) {
    a = rot + j * 0.37; len = s * (1 - 0.11 * (j < 0 ? -j : j)) + g;
    kzcLens(ctx, bx - Math.cos(a) * g, by - Math.sin(a) * g, bx + Math.cos(a) * len, by + Math.sin(a) * len, len * 0.15 + g);
  }
}
function kzcFan(L, x, y, s, rot, alpha, pal) {
  var f = L.front, c = Math.cos(rot), sn = Math.sin(rot), bx, by, j, a, len, ga;
  if (!f || !(s > 3) || !(alpha > 0.01)) return;
  bx = x + c * s * 0.2; by = y + sn * s * 0.2;
  ga = f.globalAlpha; f.globalAlpha = ga * alpha;
  f.fillStyle = pal.ink; f.beginPath();
  kzcLens(f, x - c * s * 0.36, y - sn * s * 0.36, bx, by, 3.6);
  kzcFanAdd(f, x, y, s, rot, 2);
  f.fill();
  f.fillStyle = KZC_BRONZE; f.beginPath(); kzcLens(f, x - c * s * 0.32, y - sn * s * 0.32, bx, by, 1.9); f.fill();
  f.fillStyle = pal.glow; f.beginPath(); kzcFanAdd(f, x, y, s, rot, 0); f.fill();
  f.fillStyle = pal.hot; f.beginPath();
  for (j = -3; j <= 3; j++) {      // the vein down each finger
    a = rot + j * 0.37; len = s * (1 - 0.11 * (j < 0 ? -j : j));
    kzcLens(f, bx, by, bx + Math.cos(a) * len * 0.86, by + Math.sin(a) * len * 0.86, 1.3);
  }
  f.fill();
  f.globalAlpha = ga;
}

/* The school of the slime fish: every fish of it is worked out first (where it is, which way it heads,
   how large) into these arrays, and then the whole school is drawn tone by tone, one fill for each. */
var KZC_SCHOOL = 30;
var kzcFishX = new Float64Array(KZC_SCHOOL), kzcFishY = new Float64Array(KZC_SCHOOL), kzcFishC = new Float64Array(KZC_SCHOOL),
  kzcFishS = new Float64Array(KZC_SCHOOL), kzcFishL = new Float64Array(KZC_SCHOOL);
function kzcSchoolPass(ctx, n, tone, g) {
  var i, any = false, l;
  for (i = 0; i < n; i++) {
    l = kzcFishL[i];
    if (!(l > 2.5) || (tone >= 0 && i % 3 !== tone)) continue;
    if (!any) { ctx.beginPath(); any = true; }
    kzcFishAdd(ctx, kzcFishX[i], kzcFishY[i], kzcFishC[i], kzcFishS[i], l, l * 0.27, 1.25, g);
  }
  if (any) ctx.fill();
}
function kzcSchool(L, n, pal) {
  var f = L.front, i, l;
  if (!f) return;
  f.fillStyle = pal.ink; kzcSchoolPass(f, n, -1, 1.7);
  f.fillStyle = pal.glow; kzcSchoolPass(f, n, 0, 0);
  f.fillStyle = pal.hot; kzcSchoolPass(f, n, 1, 0);
  f.fillStyle = KZC_OCTO_LIT; kzcSchoolPass(f, n, 2, 0);
  f.fillStyle = pal.ink; f.beginPath();
  for (i = 0; i < n; i++) {
    l = kzcFishL[i];
    if (l > 6) kzcDisc(f, kzcFishX[i] + kzcFishC[i] * l * 0.27, kzcFishY[i] + kzcFishS[i] * l * 0.27, l * 0.075);
  }
  f.fill();
}

if (typeof vfxAbilities === "function") {

  /* ================= b2: Daki, Upper Moon Six ================= */
  /* Her sashes are cloth, not steel: broad, flat and even, with a pale highlight down one side and
     blossom woven in, and no white-hot core. What they strike off is scraps of silk. */
  vfxAbilities("kizuki", "b2", [{
    /* One broad sash thrown out along the bishop's line: it gathers for a moment where she stood, then
       cracks across the square like a whip and is drawn back. Fast and single. */
    name: "Obi Sash Lash",
    banner: "BLOOD DEMON ART \u00b7 OBI SASH LASH",
    ms: 740, pal: KZC_OBI, decal: null, dash: { ghosts: 3 }, impact: { at: 0.5, power: 1 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, dx = fx.dir.x, dy = fx.dir.y, nx = -dy, ny = dx, ang = fx.ang, red = fx.reduced, side = fx.side === "w" ? 1 : -1;
      var back = Math.min(Math.max(fx.dist * 0.8, 130), 215), sx = A.x - dx * back + nx * side * 34, sy = A.y - dy * back + ny * side * 34;
      var ex = A.x + dx * 118 - nx * side * 26, ey = A.y + dy * 118 - ny * side * 26, N = 36;
      var path = vfxLine(sx, sy, ex, ey, N), ph = fx.rng() * KZC_TAU;
      var sashO = { w: 32, taper: KZC_SASH, head: 0, tail: 0, seed: 11, hot: P.hot, core: false, aura: 0.1, flecks: 0, dry: false, motif: kzcFlower, step: 25 };
      var edgeO = { w: 5, taper: KZC_SLIVER, head: 0, tail: 0, seed: 12, glow: P.alt, core: false, aura: 0.08, flecks: 0, dry: false, alpha: 0.8 };
      var scrapO = { dir: ang, spread: 1.9, speed: [90, 260], life: [420, 760], size: [7, 12], color: [P.glow, P.hot, P.alt, KZC_SILK_PALE], z: [8, 26], vz: [20, 70], curl: 0.6, drag: 1.6, spin: 6 };
      var sparkO = { dir: ang, spread: 1.5, speed: [200, 520], life: [120, 260], size: [1.7, 3.2], color: [P.core, P.hot, P.glow] };
      var fleckO = { dir: ang, spread: 1.8, speed: [110, 300], life: [300, 520], size: [4, 8], color: P.ink };
      var scar = { rot: ang };
      kzcWaveInto(path, sx, sy, ex, ey, 24, 1.25, ph, N, side * 30, true);
      fx.span(0.15, 1, function (u) {
        var p = 0.15 + u * 0.85, S = kzcFl, h, t;
        if (!red) kzcWaveInto(path, sx, sy, ex, ey, 24 - 12 * kzcSmooth((p - 0.3) / 0.2), 1.25, ph - fx.t * 0.011, N, side * 30, true);      // the silk flutters, and is pulled all but straight as it cracks
        // where its end is: it gathers, then cracks out across the square, and is on it at half time
        if (p < 0.33) h = 0.3 * kzcSmooth((p - 0.15) / 0.18);
        else h = 0.3 + 0.7 * kzcOut((p - 0.33) / 0.2);
        t = kzcSmooth((p - 0.56) / 0.4) * 0.98;
        if (h <= t) return;
        edgeO.head = h; edgeO.tail = Math.min(h, t + 0.05);
        sashO.head = h; sashO.tail = t; sashO.w = 32 - 10 * kzcSmooth((p - 0.62) / 0.36);
        S.w = sashO.w; S.size = 3.3; S.step = 25; S.len = kzcLen(path); S.tail = t; S.head = h; S.alpha = 1; S.layer = "front";
        fx.ribbon(path, sashO);
        fx.light(A.x, A.y, 120, P.glow, 0.13 * kzcSmooth((p - 0.38) / 0.1) * (1 - kzcSmooth((p - 0.56) / 0.3)));
      });
      fx.at2(0.5, function () {
        fx.decal("gouges", A.x, A.y, scar);
        fx.emit("spark", A.x, A.y, 10, sparkO);
        fx.emit("fleck", A.x, A.y, 5, fleckO);
        fx.emit("petal", A.x, A.y, 9, scrapO);
      });
      kzcAfter(fx, P.alt);
    }
  }, {
    /* Eight sashes rise in a ring round the square like the hoods of eight snakes, hang there, and then
       all eight strike through it at once and stand crossed on it. It builds, and lands as one beat. */
    name: "Eight-Layered Obi Slash",
    banner: "BLOOD DEMON ART \u00b7 EIGHT-LAYERED OBI SLASH",
    ms: 880, pal: KZC_OBI, decal: null, dash: { ghosts: 4 }, impact: { at: 0.62, power: 1.1 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, ang = fx.ang, paths = [], lens = [], i, a, c, s, bow;
      var sashO = { w: 18, taper: KZC_SASH, head: 0, tail: 0, seed: 1, glow: P.glow, hot: P.hot, core: false, aura: 0.08, flecks: 0, dry: false, motif: kzcFlower, step: 22 };
      var scrapO = { spread: KZC_TAU, speed: [100, 280], life: [420, 760], size: [7, 12], color: [P.glow, P.hot, P.alt, KZC_SILK_PALE], z: [8, 26], vz: [30, 90], curl: 0.6, drag: 1.6, spin: 6 };
      var sparkO = { spread: KZC_TAU, speed: [200, 540], life: [130, 280], size: [1.7, 3.2], color: [P.core, P.hot, P.glow] };
      var fleckO = { spread: KZC_TAU, speed: [110, 300], life: [300, 520], size: [4, 8], color: P.ink };
      var scar = { rot: ang + 0.39 }, scar2 = { rot: ang + 0.39 + 1.5708, size: 80 };
      for (i = 0; i < 8; i++) {
        a = ang + 0.39 + i * 0.7854; c = Math.cos(a); s = Math.sin(a); bow = i % 2 ? 24 : -24;
        paths.push(vfxCurve([A.x + c * 178, A.y + s * 178, A.x + c * 96 - s * bow, A.y + s * 96 + c * bow, A.x + c * 10, A.y + s * 10, A.x - c * 54, A.y - s * 54], 20));
        lens.push(kzcLen(paths[i]));
      }
      fx.span(0.16, 1, function (u) {
        var p = 0.16 + u * 0.84, S = kzcFl, k, j, h, t;
        for (j = 0; j < 8; j++) {
          k = (j * 3) % 8;      // drawn in an order that weaves them over and under one another
          h = 0.34 * kzcOut((p - 0.16 - k * 0.022) / 0.2) + 0.03 * Math.sin(p * 20 + k) * (p < 0.5 ? 1 : 0) + 0.66 * kzcIn((p - 0.5) / 0.115);
          if (h > 1) h = 1;
          t = kzcSmooth((p - 0.74 - k * 0.012) / 0.22) * 0.98;      // and they are drawn back out the way they came, the far end last
          if (h <= t + 0.01) continue;
          sashO.head = h; sashO.tail = t; sashO.seed = 40 + k; sashO.glow = k % 2 ? P.alt : P.glow; sashO.w = 18 - 5 * kzcSmooth((p - 0.76) / 0.22);
          S.w = sashO.w; S.size = 2.6; S.step = 22; S.len = lens[k]; S.tail = t; S.head = h; S.alpha = 1; S.layer = "front";
          fx.ribbon(paths[k], sashO);
        }
        fx.light(A.x, A.y, 130, P.glow, 0.14 * kzcSmooth((p - 0.5) / 0.12) * (1 - kzcSmooth((p - 0.66) / 0.24)));
      });
      fx.at2(0.62, function () {
        fx.decal("gouges", A.x, A.y, scar);
        fx.decal("gouges", A.x, A.y, scar2);
        fx.emit("spark", A.x, A.y, 14, sparkO);
        fx.emit("fleck", A.x, A.y, 6, fleckO);
        fx.emit("petal", A.x, A.y, 12, scrapO);
      });
      kzcAfter(fx, P.alt);
    }
  }, {
    /* Three sashes wind in round the square from far out, turn about it, and draw tight in three pulls
       until the piece is a bundle of silk. On the last pull they snap, and are flung off in rags.
       Several beats, and the hit comes late. */
    name: "Sash Cocoon",
    banner: "BLOOD DEMON ART \u00b7 SASH COCOON",
    ms: 920, pal: KZC_OBI, decal: null, dash: { ghosts: 4 }, impact: { at: 0.7, power: 1 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, L = fx.L, red = fx.reduced, N = 44, turn = fx.rng() * KZC_TAU, wraps = [], i;
      var sashO = { w: 19, taper: KZC_SASH, head: 0, tail: 0, seed: 1, glow: P.glow, hot: P.hot, core: false, aura: 0.08, flecks: 0, dry: false, alpha: 1, motif: kzcFlower, step: 22 };
      var ringO = { w: 7, u: 0, alpha: 1, seed: 1, glow: P.alt, core: false, squash: 0.86, echo: false, segs: 6 };
      var inkO = { u: 0, alpha: 1, seed: 5127, ink: P.ink };
      var pullO = { spread: KZC_TAU, speed: [80, 220], life: [120, 240], size: [1.6, 3], color: [P.core, P.hot, P.glow] };
      var sparkO = { spread: KZC_TAU, speed: [200, 540], life: [140, 300], size: [1.8, 3.4], color: [P.core, P.hot, P.glow] };
      var ragO = { spread: KZC_TAU, speed: [130, 340], life: [460, 820], size: [8, 14], color: [P.glow, P.hot, P.alt, KZC_SILK_PALE], z: [10, 30], vz: [40, 110], curl: 0.5, drag: 1.5, spin: 7 };
      var scar = { rot: turn };
      for (i = 0; i < 3; i++) wraps.push(vfxSpiral(A.x, A.y, 132, 44, turn + i * 2.094, 1.3, N));
      fx.span(0.17, 0.93, function (u) {
        var p = 0.17 + u * 0.76, S = kzcFl, k, R, spin, h, t, fling;
        // how wide the wraps lie: three pulls, each a little too tight and easing, the last on the hit
        R = 1 - 0.3 * kzcBack((p - 0.48) / 0.05) - 0.2 * kzcBack((p - 0.585) / 0.05) - 0.15 * kzcBack((p - 0.685) / 0.025);
        fling = kzcOut((p - 0.715) / 0.2);
        R += 1.25 * fling;
        spin = turn + p * 2.6 + 0.9 * (kzcSmooth((p - 0.48) / 0.05) + kzcSmooth((p - 0.585) / 0.05) + kzcSmooth((p - 0.685) / 0.03));
        for (k = 0; k < 3; k++) {
          h = kzcSmooth((p - 0.17 - k * 0.035) / 0.3);
          t = 0.22 * kzcSmooth((p - 0.46) / 0.2) + 0.76 * kzcSmooth((p - 0.72) / 0.2);
          if (h <= t + 0.01) continue;
          kzcSpiralInto(wraps[k], A.x, A.y + (k - 1) * 9 * (1 - fling), 132 * R, (44 - 14 * kzcSmooth((p - 0.46) / 0.24)) * R, spin + k * 2.094, 1.3, N, 0.84);
          sashO.head = h; sashO.tail = t; sashO.seed = 70 + k; sashO.glow = k === 1 ? P.alt : P.glow;
          sashO.w = 19 - 4 * kzcSmooth((p - 0.46) / 0.24); sashO.alpha = 1 - fling * fling;
          S.w = sashO.w; S.size = 2.7; S.step = 22; S.len = kzcLen(wraps[k]); S.tail = t; S.head = h; S.alpha = sashO.alpha; S.layer = "front";
          fx.ribbon(wraps[k], sashO);
        }
        if (p >= 0.7) {      // the snap itself: one torn ring thrown outwards
          ringO.u = kzcClamp((p - 0.7) / 0.22); ringO.alpha = 1 - ringO.u * ringO.u; ringO.w = 8 - 5 * ringO.u;
          fx.ring(A.x, A.y, 26 + 96 * kzcOut(ringO.u), ringO);
        }
        fx.light(A.x, A.y, 120, P.glow, 0.13 * kzcSmooth((p - 0.46) / 0.2) * (1 - kzcSmooth((p - 0.72) / 0.2)));
      });
      fx.span(0.7, 0.96, function (u) { inkO.u = u; inkO.alpha = 1 - u * u; vfxInk(L, A.x, A.y, 70, 11, inkO); });
      fx.at2(0.49, function () { if (!red) fx.shake(1.5); fx.emit("spark", A.x, A.y, 6, pullO); });
      fx.at2(0.595, function () { if (!red) fx.shake(2.1); fx.emit("spark", A.x, A.y, 8, pullO); });
      fx.at2(0.7, function () {
        fx.decal("gouges", A.x, A.y, scar);
        fx.emit("spark", A.x, A.y, 16, sparkO);
        fx.emit("petal", A.x, A.y, 16, ragO);
      });
      kzcAfter(fx, P.alt);
    }
  }, {
    /* Sashes from every side, thrashing through the air all round the square, each across and gone
       before the next: a storm of silk with scraps flying in it, and the last and broadest of them goes
       through the square itself. The finisher, and the one form of hers that may fill the board. */
    name: "Silk Storm",
    banner: "BLOOD DEMON ART \u00b7 SILK STORM",
    ms: 950, pal: KZC_OBI, decal: null, dash: { ghosts: 5 }, impact: { at: 0.72, power: 1.2 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, ang = fx.ang, red = fx.reduced, N = 30, acc = 0, i, c, s, x, y;
      var turn = [0.5, 2.2, -1.2, 2.9, 0.95, -2.3, 1.7, -0.6, 0.32], off = [-74, 62, 96, -112, 34, -46, 124, -84, 0], when = [0.13, 0.2, 0.265, 0.33, 0.39, 0.45, 0.51, 0.57, 0.693];
      var paths = [], x0 = [], y0 = [], x1 = [], y1 = [], ph = [], half;
      var sashO = { w: 24, taper: KZC_SASH, head: 0, tail: 0, seed: 1, glow: P.glow, hot: P.hot, core: false, aura: 0.08, flecks: 0, dry: false, motif: kzcFlower, step: 26 };
      var scrapO = { dir: 0, spread: 1.3, speed: [120, 300], life: [420, 800], size: [7, 12], color: [P.glow, P.hot, P.alt, KZC_SILK_PALE], z: [8, 30], vz: [10, 60], curl: 0.7, drag: 1.4, spin: 6 };
      var ragO = { spread: KZC_TAU, speed: [140, 360], life: [460, 820], size: [8, 14], color: [P.glow, P.hot, P.alt, KZC_SILK_PALE], z: [10, 30], vz: [40, 110], curl: 0.5, drag: 1.5, spin: 7 };
      var sparkO = { dir: ang + turn[8], spread: 1.5, speed: [220, 580], life: [130, 300], size: [1.8, 3.4], color: [P.core, P.hot, P.glow] };
      var fleckO = { dir: ang + turn[8], spread: 1.9, speed: [120, 320], life: [300, 520], size: [4, 8], color: P.ink };
      var scar = { rot: ang + turn[8] };
      for (i = 0; i < 9; i++) {
        c = Math.cos(ang + turn[i]); s = Math.sin(ang + turn[i]); half = i === 8 ? 205 : 235;
        x = A.x - s * off[i]; y = A.y + c * off[i];
        x0.push(x - c * half); y0.push(y - s * half); x1.push(x + c * half); y1.push(y + s * half); ph.push(fx.rng() * KZC_TAU);
        paths.push(vfxLine(x0[i], y0[i], x1[i], y1[i], N));
        kzcWaveInto(paths[i], x0[i], y0[i], x1[i], y1[i], 22, 1.6, ph[i], N, i % 2 ? 34 : -34, false);
      }
      fx.span(0.12, 1.04, function (u) {
        var p = 0.12 + u * 0.92, S = kzcFl, k, t, h, tl, last;
        for (k = 0; k < 9; k++) {
          last = k === 8;
          if (red && !last && k % 3 !== 0) continue;      // reduced motion: three calm sashes and the last, not a storm of nine
          t = (p - when[k]) / 0.3;
          if (t <= 0 || t >= 1) continue;
          h = kzcOut(t / (last ? 0.3 : 0.42)); tl = kzcSmooth((t - (last ? 0.4 : 0.34)) / 0.6) * 0.98;
          if (h <= tl + 0.01) continue;
          if (!red) kzcWaveInto(paths[k], x0[k], y0[k], x1[k], y1[k], last ? 14 : 22, 1.6, ph[k] - fx.t * 0.012, N, k % 2 ? 34 : -34, false);
          sashO.head = h; sashO.tail = tl; sashO.seed = 90 + k; sashO.glow = k % 3 === 1 ? P.alt : P.glow; sashO.w = last ? 34 : 21 + (k % 3) * 3;
          S.w = sashO.w; S.size = last ? 3.4 : 2.8; S.step = 26; S.len = kzcLen(paths[k]); S.tail = tl; S.head = h; S.alpha = 1; S.layer = "front";
          fx.ribbon(paths[k], sashO);
        }
        if (!red) fx.dim(0.24 * kzcSmooth((p - 0.14) / 0.2) * (1 - kzcSmooth((p - 0.74) / 0.16)));
        fx.light(A.x, A.y, 150, P.glow, 0.12 * kzcSmooth((p - 0.6) / 0.12) * (1 - kzcSmooth((p - 0.76) / 0.2)));
      });
      // scraps of silk are carried along with whichever sash is passing
      fx.span(0.16, 0.7, function (u) {
        var k, r;
        acc += fx.dt;
        while (acc >= (red ? 70 : 26)) {
          acc -= red ? 70 : 26;
          k = Math.floor(u * 8.99); r = fx.rng();
          scrapO.dir = ang + turn[k];
          fx.emit("petal", x0[k] + (x1[k] - x0[k]) * (0.25 + 0.5 * r), y0[k] + (y1[k] - y0[k]) * (0.25 + 0.5 * r), 1, scrapO);
        }
      });
      fx.at2(0.72, function () {
        fx.decal("gouges", A.x, A.y, scar);
        fx.emit("spark", A.x, A.y, 20, sparkO);
        fx.emit("fleck", A.x, A.y, 6, fleckO);
        fx.emit("petal", A.x, A.y, 16, ragO);
      });
      kzcAfter(fx, P.alt);
    }
  }]);

  /* ================= n1: Gyokko, Upper Moon Five ================= */
  /* He fights with what he keeps in his pots: fish, water, an octopus. Nothing of his is a blade; it is
     porcelain, jade and murky water, and it leaves the square wet. */
  vfxAbilities("kizuki", "n1", [{
    /* Three goldfish hang in the air on the side the knight came from, blow out their cheeks and spit:
       two volleys of fine needles into the square. Quick, and a rattle of small hits. */
    name: "Thousand Needle Fish Kill",
    banner: "BLOOD DEMON ART \u00b7 THOUSAND NEEDLE FISH KILL",
    ms: 800, pal: KZC_POT, decal: "ripples", dash: { ghosts: 3 }, impact: { at: 0.56, power: 0.95 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, L = fx.L, red = fx.reduced, back = fx.ang + Math.PI, fxs = [], fys = [], fa = [], shot = [0, 0, 0, 0, 0, 0], i, a;
      var needleO = { dir: 0, spread: 0.3, speed: [600, 900], life: [110, 160], size: [1.5, 2.3], stretch: 2.4, drag: 0.5, color: ["#157A68", P.alt, KZC_WATER], color2: P.core, glow: false };
      var spitO = { dir: 0, spread: 0.9, speed: [60, 160], life: [260, 420], size: [2.4, 4], color: [KZC_WATER_LIT, P.hot], color2: P.core, vz: [30, 80], die: KZC_DRIP_FUME };
      var stuckO = { len: 30, dir: fx.ang, spread: 1.5, core: P.core, glow: false, ink: P.ink, alpha: 1, seed: 733 };      // fine and unlit: with a halo each needle is a shard of ice
      var puffO = { spread: KZC_TAU, speed: [8, 30], life: [280, 460], size: [20, 30], color: "rgba(214,240,231,0.85)", color2: "rgba(120,190,178,0.7)", layer: "front" };
      var hitO = { spread: KZC_TAU, speed: [160, 420], life: [120, 260], size: [1.6, 3], color: [P.core, P.hot, P.glow] };
      var splashO = { spread: KZC_TAU, speed: [60, 200], life: [360, 620], size: [3, 5.5], color: [KZC_WATER_LIT, P.hot, KZC_WATER], color2: P.core, vz: [70, 170], die: KZC_DRIP_FUME };
      for (i = 0; i < 3; i++) {
        a = back + (i - 1) * 0.78;
        fxs.push(kzcEdge(A.x + Math.cos(a) * 104, 34)); fys.push(kzcEdge(A.y + Math.sin(a) * 104 - 12, 34));
        fa.push(Math.atan2(A.y - fys[i], A.x - fxs[i]));
      }
      fx.span(0.12, 0.92, function (u) {
        var p = 0.12 + u * 0.8, k, pop, gone, puff, t1, t2, bob;
        for (k = 0; k < 3; k++) {
          pop = kzcBack((p - 0.12 - k * 0.04) / 0.11); gone = kzcSmooth((p - 0.66 - k * 0.03) / 0.14);
          if (pop <= 0 || gone >= 1) continue;
          t1 = (p - 0.34 - k * 0.055) / 0.06; t2 = (p - 0.49 - k * 0.02) / 0.06;
          // its cheeks: blown out before each spit, slack at once after it
          puff = t1 < 0 ? kzcSmooth((p - 0.2 - k * 0.04) / 0.12) : t1 < 1 ? 1 - t1 : t2 < 0 ? kzcSmooth((p - 0.4 - k * 0.055) / 0.07) : t2 < 1 ? 1 - t2 : 0;
          bob = red ? 0 : 3.5 * Math.sin(fx.t * 0.012 + k * 2);
          kzcGoldfish(L, fxs[k] - Math.cos(fa[k]) * 7 * (t1 > 0 && t1 < 1 ? 1 - t1 : t2 > 0 && t2 < 1 ? 1 - t2 : 0), fys[k] + bob - Math.sin(fa[k]) * 7 * (t1 > 0 && t1 < 1 ? 1 - t1 : t2 > 0 && t2 < 1 ? 1 - t2 : 0),
            fa[k], 40 * pop * (1 - 0.6 * gone), puff, 1, P);
          if (t1 >= 0 && !shot[k]) {
            shot[k] = 1; needleO.dir = fa[k]; spitO.dir = fa[k];
            fx.emit("spark", fxs[k] + Math.cos(fa[k]) * 22, fys[k] + Math.sin(fa[k]) * 22, 9, needleO);
            fx.emit("droplet", fxs[k] + Math.cos(fa[k]) * 22, fys[k] + Math.sin(fa[k]) * 22, 2, spitO);
          }
          if (t2 >= 0 && !shot[3 + k]) {
            shot[3 + k] = 1; needleO.dir = fa[k];
            fx.emit("spark", fxs[k] + Math.cos(fa[k]) * 22, fys[k] + Math.sin(fa[k]) * 22, 11, needleO);
          }
        }
      });
      // the needles as they stand in the square: a flurry of fine cuts, all leaning the way they came
      fx.span(0.38, 0.74, function (u) {
        vfxCuts(L, A.x, A.y, 28, red ? 22 : 60, u, stuckO);
        fx.light(A.x, A.y, 90, P.glow, 0.1 * Math.sin(Math.PI * u));
      });
      fx.at2(0.56, function () {
        fx.emit("spark", A.x, A.y, 12, hitO);
        fx.emit("droplet", A.x, A.y, 8, splashO);
      });
      fx.at2(0.74, function () { for (i = 0; i < 3; i++) fx.emit("smoke", fxs[i], fys[i], 1, puffO); });      // and each fish is gone in a puff
      kzcAfter(fx, P.glow);
    }
  }, {
    /* A pot tips over the square and pours. The water does not run off: it stands up as a dome, closes
       over the piece, wobbles, is squeezed, and bursts. It builds slowly and lands late. */
    name: "Water Prison Pot",
    banner: "BLOOD DEMON ART \u00b7 WATER PRISON POT",
    ms: 920, pal: KZC_POT, decal: "ripples", dash: { ghosts: 3 }, impact: { at: 0.72, power: 1 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, L = fx.L, red = fx.reduced, dx = fx.dir.x, dy = fx.dir.y, acc = 0;
      var hx = dx > 0.15 ? 1 : dx < -0.15 ? -1 : fx.side === "w" ? 1 : -1;
      var high = A.y > 150;      // on the top rank there is no room over the square: there the pot hangs beside it
      var px = kzcEdge(A.x - hx * (high ? 66 : 104), 40), py = high ? A.y - 92 : A.y - 6, tip = Math.atan2(A.y - py, A.x - px) - 1.5708;      // the pot hangs over the square on the side the knight came from, its mouth turned to it
      var mx = px + Math.sin(tip) * 26, my = py - Math.cos(tip) * 26;
      var pour = vfxCurve([mx, my, (mx + A.x) / 2 + (mx - px) * 0.5, (my + A.y) / 2 - 22, A.x, A.y - 6], 16);
      var pourO = { w: 11, taper: KZC_SLIVER, head: 0, tail: 0, seed: 7, glow: KZC_WATER, hot: KZC_WATER_LIT, core: P.core, coreW: 0.18, aura: 0.12, flecks: 0, dry: false };
      var domeO = { glow: KZC_WATER, core: P.core, ink: P.ink, tint: 0.4, alpha: 1 };
      var ringO = { w: 8, u: 0, alpha: 1, seed: 9, glow: KZC_WATER_DEEP, core: KZC_WATER_LIT, squash: 0.8, echo: false, segs: 7 };
      var bubbleO = { dir: -1.5708, spread: 1.2, speed: [6, 26], life: [240, 380], size: [1.8, 3.2], color: [P.core, P.hot], color2: P.core, z: [0, 8], vz: [20, 50], grav: -120, drag: 2, curl: 0.3, trail: 0 };
      var burstO = { spread: KZC_TAU, speed: [130, 360], life: [420, 760], size: [3, 6], color: [KZC_WATER_LIT, KZC_WATER, P.hot], color2: P.core, vz: [90, 220], die: KZC_DRIP_FUME };
      var sprayO = { spread: KZC_TAU, speed: [220, 520], life: [130, 280], size: [1.6, 3], color: [P.core, P.hot, KZC_WATER_LIT] };
      var mistO = { spread: KZC_TAU, speed: [40, 120], life: [420, 700], size: [30, 52], color: "rgba(150,214,208,0.6)", color2: "rgba(28,124,138,0.46)", drag: 2.2, layer: "back" };
      var goneO = { spread: KZC_TAU, speed: [8, 30], life: [260, 420], size: [18, 28], color: "rgba(214,240,231,0.85)", color2: "rgba(120,190,178,0.7)", layer: "front" };
      fx.span(0.1, 0.62, function (u) {
        var p = 0.1 + u * 0.52, pop = kzcBack((p - 0.1) / 0.12), gone = kzcSmooth((p - 0.5) / 0.12), lean = kzcSmooth((p - 0.18) / 0.1);
        kzcVase(L, px, py, 29 * pop * (1 - gone), tip * (0.25 + 0.75 * lean), 1, P);
        pourO.head = kzcOut((p - 0.24) / 0.12); pourO.tail = kzcSmooth((p - 0.4) / 0.14);
        if (p > 0.24 && pourO.head > pourO.tail) fx.ribbon(pour, pourO);
      });
      fx.span(0.32, 0.98, function (u) {
        var p = 0.32 + u * 0.66, s, r, wob, sq;
        // the dome's own clock: it swells as the water arrives, stands, and is released on the hit
        s = p < 0.48 ? 0.16 * kzcSmooth((p - 0.32) / 0.16) : p < 0.72 ? 0.16 + 0.58 * (p - 0.48) / 0.24 : 0.76 + 0.24 * kzcClamp((p - 0.72) / 0.2);
        wob = red || p >= 0.72 ? 0 : Math.sin(fx.t * 0.034) * kzcSmooth((p - 0.44) / 0.1);
        sq = kzcSmooth((p - 0.6) / 0.11);      // squeezed before it bursts
        r = 64 * (1 + 0.045 * wob) * (1 - 0.2 * sq) * (p >= 0.72 ? 1.22 : 1);
        vfxDome(L, A.x + 2.4 * wob, A.y - 2 + 1.6 * Math.cos(fx.t * 0.027) * (wob === 0 ? 0 : 1), r, s, domeO);
        if (p >= 0.72) {
          ringO.u = kzcClamp((p - 0.72) / 0.24); ringO.alpha = 1 - ringO.u * ringO.u; ringO.w = 9 - 6 * ringO.u;
          fx.ring(A.x, A.y, 40 + 92 * kzcOut(ringO.u), ringO);
        } else if (p > 0.46 && !red) {
          acc += fx.dt;
          while (acc >= 60) { acc -= 60; fx.emit("droplet", A.x + (fx.rng() - 0.5) * 60, A.y + 10 + (fx.rng() - 0.5) * 30, 1, bubbleO); }      // air going up through it
        }
        fx.light(A.x, A.y, 120, P.glow, 0.1 * kzcSmooth((p - 0.34) / 0.14) * (1 - kzcSmooth((p - 0.72) / 0.2)));
      });
      fx.at2(0.55, function () { fx.emit("smoke", px, py, 2, goneO); });
      fx.at2(0.72, function () {
        fx.emit("droplet", A.x, A.y, 22, burstO);
        fx.emit("spark", A.x, A.y, 14, sprayO);
        fx.emit("mist", A.x, A.y + 8, 5, mistO);
      });
      kzcAfter(fx, P.glow);
    }
  }, {
    /* Five arms of an octopus break up through the board in a ring round the square, stand swaying over
       it, and then all five come down on it together. The heavy one: the ground breaks where they
       come up, and they sink back when it is done. */
    name: "Octopus Vase Hell",
    banner: "BLOOD DEMON ART \u00b7 OCTOPUS VASE HELL",
    ms: 940, pal: KZC_POT, decal: "ripples", dash: { ghosts: 4 }, impact: { at: 0.68, power: 1.15 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, red = fx.reduced, base = [], arms = [], bx = [], by = [], up = [0, 0, 0, 0, 0], i, a, x, y, ox, oy;
      var armO = { w: 25, taper: KZC_ARM, head: 0, tail: 0, seed: 1, glow: KZC_OCTO, hot: KZC_OCTO_LIT, core: false, aura: 0.07, flecks: 0, dry: false, motif: kzcSucker, step: 15 };
      var holeO = { w: 6, u: 0, alpha: 1, seed: 3, glow: KZC_WATER_DEEP, core: KZC_WATER_LIT, squash: 0.45, echo: false, segs: 6, layer: "back" };
      var waveO = { w: 9, u: 0, alpha: 1, seed: 21, glow: KZC_WATER_DEEP, core: KZC_WATER_LIT, squash: 0.8, echo: false, segs: 7 };
      var shardO = { dir: -1.5708, spread: 2.4, speed: [60, 190], life: [420, 700], size: [4, 7.5], color: [P.core, KZC_PORC_SHADE, P.glow], color2: KZC_PORC_SHADE, vz: [110, 230], bounce: 0.4, dust: false };
      var wetO = { dir: -1.5708, spread: 2.6, speed: [50, 170], life: [340, 600], size: [2.6, 4.6], color: [KZC_WATER_LIT, KZC_WATER], color2: P.core, vz: [80, 180], die: KZC_DRIP_FUME };
      var crushO = { spread: KZC_TAU, speed: [130, 340], life: [400, 720], size: [3, 5.5], color: [KZC_WATER_LIT, KZC_WATER, P.hot], color2: P.core, vz: [90, 200], die: KZC_DRIP_FUME };
      var sparkO = { spread: KZC_TAU, speed: [200, 520], life: [130, 280], size: [1.7, 3.2], color: [P.core, P.hot, KZC_OCTO_LIT] };
      var fleckO = { spread: KZC_TAU, speed: [110, 300], life: [300, 520], size: [4, 8], color: P.ink };
      for (i = 0; i < 5; i++) {
        a = fx.ang + 0.55 + i * 1.2566; ox = Math.cos(a); oy = Math.sin(a);
        x = kzcEdge(A.x + ox * 94, 16); y = kzcEdge(A.y + oy * 80, 16);
        bx.push(x); by.push(y);
        // out of the ground, up (which on this board is up the screen), over, and down on the middle of the square
        base.push(vfxCurve([x, y, x + ox * 16, y + oy * 10 - 50, x + (A.x - x) * 0.42 + ox * 8, y + (A.y - y) * 0.42 - 88, A.x + ox * 20, A.y + oy * 14 - 44, A.x + ox * 3, A.y + oy * 3 - 4], 26));
        arms.push(base[i].slice());
      }
      fx.span(0.18, 1, function (u) {
        var p = 0.18 + u * 0.82, S = kzcSk, k, h, crush, sink, t0;
        crush = kzcIn((p - 0.6) / 0.08); sink = kzcSmooth((p - 0.76) / 0.22);
        for (k = 0; k < 5; k++) {
          t0 = 0.18 + k * 0.035;
          if (p <= t0) continue;
          h = (0.62 * kzcBack((p - t0) / 0.15) + 0.38 * crush) * (1 - sink);
          // the hole it came up through, a ring of dark water on the ground
          holeO.u = 0.2 + 0.5 * sink; holeO.alpha = kzcClamp((p - t0) / 0.05) * (1 - sink); holeO.seed = 3 + k;
          fx.ring(bx[k], by[k] + 3, 17, holeO);
          if (h < 0.03) continue;
          if (red) kzcSway(arms[k], base[k], 0, 1, 0);
          else kzcSway(arms[k], base[k], 10 * (1 - crush) * (1 - sink), 1.2, k * 1.7 - fx.t * 0.013);
          armO.head = h > 1 ? 1 : h; armO.seed = 300 + k; armO.w = 25 - 3 * (k % 2);
          S.w = armO.w; S.step = 15; S.len = kzcLen(arms[k]); S.tail = 0; S.head = armO.head; S.side = bx[k] < A.x ? -1 : 1; S.col = P.core; S.ink = P.ink;
          fx.ribbon(arms[k], armO);
          if (!up[k]) {
            up[k] = 1;
            fx.emit("shard", bx[k], by[k], 4, shardO);
            fx.emit("droplet", bx[k], by[k], 3, wetO);
          }
        }
        if (p >= 0.68 && p < 0.94) {
          waveO.u = (p - 0.68) / 0.26; waveO.alpha = 1 - waveO.u * waveO.u; waveO.w = 10 - 7 * waveO.u;
          fx.ring(A.x, A.y, 34 + 100 * kzcOut(waveO.u), waveO);
        }
        fx.light(A.x, A.y, 120, KZC_OCTO_LIT, 0.1 * kzcSmooth((p - 0.3) / 0.2) * (1 - kzcSmooth((p - 0.7) / 0.2)));
      });
      fx.at2(0.2, function () { if (!red) fx.shake(1.6); });
      fx.at2(0.68, function () {
        fx.emit("droplet", A.x, A.y, 16, crushO);
        fx.emit("spark", A.x, A.y, 14, sparkO);
        fx.emit("fleck", A.x, A.y, 6, fleckO);
      });
      kzcAfter(fx, KZC_OCTO_LIT);
    }
  }, {
    /* A school of small fish pours along the knight's jump, across the square, curls round on itself and
       streams over the square a second time and away, a thread of slime lying where it went. No single
       blow: a rush that goes on past the hit. */
    name: "Ten Thousand Gliding Slime Fish",
    banner: "BLOOD DEMON ART \u00b7 TEN THOUSAND GLIDING SLIME FISH",
    ms: 900, pal: KZC_POT, decal: "ripples", dash: { ghosts: 4 }, impact: { at: 0.58, power: 0.95 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, L = fx.L, red = fx.reduced, dx = fx.dir.x, dy = fx.dir.y, nx = -dy, ny = dx, s = fx.side === "w" ? 1 : -1;
      var back = Math.min(Math.max(fx.dist * 0.85, 140), 205), n = Math.min(KZC_SCHOOL, fx.n(KZC_SCHOOL)), gap = [], lat = [], size = [], i, ft, path;
      var slimeO = { w: 15, taper: KZC_SLIVER, head: 0, tail: 0, seed: 17, glow: KZC_WATER, hot: KZC_WATER_LIT, core: false, ink: KZC_WATER_DEEP, inkW: 1.6, aura: 0.06, flecks: 0, dry: false, alpha: 0.6, layer: "back" };
      var ringO = { w: 7, u: 0, alpha: 1, seed: 31, glow: KZC_WATER_DEEP, core: KZC_WATER_LIT, squash: 0.8, echo: false, segs: 7, layer: "back" };
      var dropO = { dir: fx.ang, spread: 2.4, speed: [70, 220], life: [340, 600], size: [2.6, 5], color: [KZC_WATER_LIT, P.hot, KZC_WATER], color2: P.core, vz: [70, 170], die: KZC_DRIP_FUME };
      var sparkO = { dir: fx.ang, spread: 1.8, speed: [180, 460], life: [120, 260], size: [1.6, 3], color: [P.core, P.hot, P.glow] };
      var wakeO = { dir: 0, spread: 1, speed: [20, 70], life: [240, 400], size: [2, 3.6], color: [KZC_WATER_LIT, P.hot], color2: P.core, vz: [30, 80] };
      path = vfxCurve([A.x - dx * back + nx * s * 22, A.y - dy * back + ny * s * 22,
        A.x - dx * back * 0.5 - nx * s * 28, A.y - dy * back * 0.5 - ny * s * 28,
        A.x, A.y,
        A.x + dx * 62 + nx * s * 38, A.y + dy * 62 + ny * s * 38,
        A.x + dx * 26 + nx * s * 98, A.y + dy * 26 + ny * s * 98,
        A.x - dx * 52 + nx * s * 66, A.y - dy * 52 + ny * s * 66,
        A.x - dx * 30 - nx * s * 30, A.y - dy * 30 - ny * s * 30,
        A.x + dx * 72 - nx * s * 96, A.y + dy * 72 - ny * s * 96], 63);
      for (i = 2; i < path.length; i++) path[i] = kzcEdge(path[i], 16);      // not its first point: that is where the knight stood
      ft = kzcLenTo(path, 18) / kzcLen(path);      // how far along the path the square is
      for (i = 0; i < n; i++) {
        gap.push(0.44 * (i + fx.rng() * 0.8) / n); lat.push((fx.rng() - 0.5) * 44 * (i ? 1 : 0)); size.push(i ? 15 + fx.rng() * 9 : 26);
      }
      fx.span(0.14, 1.14, function (u) {
        var p = 0.14 + u, lead = ft * (p - 0.14) / 0.26 + 0.72 * (p > 0.6 ? p - 0.6 : 0), pt      /* once the hit has landed the school hurries away */ = kzcPt, k, q, l, c, sn, w;
        slimeO.head = Math.min(1, lead - 0.02); slimeO.tail = Math.max(0, lead - 0.5); slimeO.alpha = 0.6 * (1 - kzcSmooth((p - 0.92) / 0.2));
        if (slimeO.head > slimeO.tail + 0.01 && slimeO.alpha > 0.02) fx.ribbon(path, slimeO);
        for (k = 0; k < n; k++) {
          q = lead - gap[k];
          if (q <= 0 || q >= 1) { kzcFishL[k] = 0; continue; }
          vfxPathPoint(path, q, pt);
          c = Math.cos(pt[2]); sn = Math.sin(pt[2]);
          w = red ? 0 : Math.sin(fx.t * 0.021 + k * 1.9);      // each wriggles as it goes
          l = lat[k] + 3 * w;
          kzcFishX[k] = pt[0] - sn * l; kzcFishY[k] = pt[1] + c * l;
          kzcFishC[k] = Math.cos(pt[2] + 0.22 * w); kzcFishS[k] = Math.sin(pt[2] + 0.22 * w);
          kzcFishL[k] = size[k] * Math.min(1, q * 14, (1 - q) * 9);
        }
        kzcSchool(L, n, P);
        if (p >= 0.58 && p < 0.86) {
          ringO.u = (p - 0.58) / 0.28; ringO.alpha = 1 - ringO.u * ringO.u; ringO.w = 8 - 5 * ringO.u;
          fx.ring(A.x, A.y, 30 + 90 * kzcOut(ringO.u), ringO);
        }
        fx.light(A.x, A.y, 110, P.glow, 0.09 * kzcSmooth((p - 0.36) / 0.14) * (1 - kzcSmooth((p - 0.7) / 0.3)));
      });
      fx.at2(0.4, function () { wakeO.dir = fx.ang + Math.PI; fx.emit("droplet", A.x, A.y, 4, wakeO); });
      fx.at2(0.58, function () {
        fx.emit("droplet", A.x, A.y, 12, dropO);
        fx.emit("spark", A.x, A.y, 10, sparkO);
      });
      fx.at2(0.8, function () { wakeO.dir = fx.ang; fx.emit("droplet", A.x - dx * 30 - nx * s * 30, A.y - dy * 30 - ny * s * 30, 4, wakeO); });
      kzcAfter(fx, P.glow);
    }
  }]);

  /* ================= n2: Hantengu, Upper Moon Four ================= */
  /* He does not fight himself: each form is one of the four clones his feelings split into, and each has
     its own colour inside the one dark indigo ink they share. Anger, pleasure, sorrow, joy. */
  vfxAbilities("kizuki", "n2", [{
    /* Sekido, anger. The ringed staff comes straight down on the square, and where it lands red-gold
       lightning runs out along the ground on all sides, in two claps. The quick one: it lands early. */
    name: "Sekido: Khakkhara Lightning",
    banner: "BLOOD DEMON ART \u00b7 SEKIDO: KHAKKHARA LIGHTNING",
    ms: 760, pal: KZC_SEKIDO, decal: "bolt", dash: { ghosts: 4 }, impact: { at: 0.42, power: 1.25 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, L = fx.L, red = fx.reduced, lean = fx.dir.x > 0.15 ? -1 : fx.dir.x < -0.15 ? 1 : fx.side === "w" ? -1 : 1;
      var low = A.y < 170;      // on the top ranks there is no room over the square: there the staff comes in on a slant, from the side
      var tx = A.x + lean * (low ? 112 : 26), ty = A.y - (low ? 74 : 132), sl = Math.sqrt((A.x - tx) * (A.x - tx) + (A.y + 2 - ty) * (A.y + 2 - ty)), ux = (A.x - tx) / sl, uy = (A.y + 2 - ty) / sl;
      var staff = vfxLine(tx, ty, A.x, A.y + 2, 6), ex = [], ey = [], t0 = [], i, a, len;
      var staffO = { w: 8, taper: KZC_POLE, head: 1, tail: 0, seed: 5, glow: KZC_BRONZE, hot: "#C9953F", core: false, aura: 0.06, flecks: 0, dry: false, alpha: 1 };
      var boltO = { w: 9, jag: 13, branches: 2, u: 0, rejag: red ? 1 : 4, head: 1, tail: 0, alpha: 1, glow: P.glow, core: P.hot };
      var clapO = { w: 12, u: 0, alpha: 1, seed: 41, glow: "#7A1D12", core: "#8A5A14", squash: 0.8, segs: 7, echo: false };
      var arcO = { spread: KZC_TAU, speed: [120, 380], life: [110, 230], size: [12, 24], color: [P.hot, P.alt], color2: P.core };
      var sparkO = { spread: KZC_TAU, speed: [260, 680], life: [130, 300], size: [1.8, 3.6], color: [P.hot, P.core, P.alt] };
      var shardO = { spread: KZC_TAU, speed: [90, 260], life: [460, 760], size: [4, 7.5], color: ["#55506E", "#3A3658"], color2: "#8E88A8", vz: [110, 230], bounce: 0.4, dust: true };
      var smokeO = { spread: KZC_TAU, speed: [40, 120], life: [360, 600], size: [20, 34], color: "#5A4A66", color2: "#352C48", ink: P.ink, layer: "back" };
      for (i = 0; i < 6; i++) {
        a = fx.ang + 0.4 + i * 1.0472 + (fx.rng() - 0.5) * 0.5; len = 112 + fx.rng() * 54;
        ex.push(A.x + Math.cos(a) * len); ey.push(A.y + Math.sin(a) * len * 0.86);
        t0.push(i % 2 ? 0.52 : 0.42);
      }
      fx.span(0.12, 1, function (u) {
        var p = 0.12 + u * 0.88, fall = 1 - kzcIn((p - 0.12) / 0.29), drop = fall * 190, k, q, away = kzcSmooth((p - 0.72) / 0.24), s;
        // the staff is one stiff thing: it falls whole, stands in the square, and is taken up again
        for (k = 0; k <= 6; k++) { q = k / 6; staff[2 * k] = tx + (A.x - tx) * q - ux * (drop + 60 * away); staff[2 * k + 1] = ty + (A.y + 2 - ty) * q - uy * (drop + 60 * away); }
        staffO.alpha = kzcClamp((p - 0.12) / 0.05) * (1 - away);
        if (staffO.alpha > 0.01) {
          fx.ribbon(staff, staffO);
          kzcFinial(L, tx - ux * (drop + 60 * away + 9), ty - uy * (drop + 60 * away + 9), 10, staffO.alpha, P);
        }
        for (k = 0; k < 6; k++) {
          s = p - t0[k];
          if (s <= 0 || s >= 0.3) continue;
          boltO.head = kzcOut(s / 0.05); boltO.tail = kzcSmooth((s - 0.15) / 0.15); boltO.u = s / 0.3; boltO.alpha = 1 - 0.5 * kzcClamp((s - 0.2) / 0.1);
          if (boltO.head > boltO.tail) fx.bolt(A.x, A.y, ex[k], ey[k], boltO);
        }
        if (p >= 0.42 && p < 0.8) {
          s = (p - 0.42) / 0.38; clapO.u = s; clapO.alpha = 1 - s; clapO.w = 12 * (1 - s) + 2;
          fx.ring(A.x, A.y, 26 + 150 * kzcOut(s), clapO);
        }
        if (!red) fx.dim(0.22 * kzcSmooth((p - 0.3) / 0.1) * (1 - kzcSmooth((p - 0.6) / 0.2)));
        fx.light(A.x, A.y, 150, P.glow, 0.2 * kzcSmooth((p - 0.4) / 0.03) * (1 - kzcSmooth((p - 0.46) / 0.34)));
      });
      fx.at2(0.42, function () {
        fx.emit("spark", A.x, A.y, 22, sparkO);
        fx.emit("arc", A.x, A.y, 8, arcO);
        fx.emit("shard", A.x, A.y, 5, shardO);
        fx.emit("smoke", A.x, A.y + 6, 3, smokeO);
      });
      fx.at2(0.52, function () { if (!red) fx.shake(2.2); fx.emit("arc", A.x, A.y, 7, arcO); });
      kzcAfter(fx, P.alt);
    }
  }, {
    /* Karaku, pleasure. He takes his time: the leaf fan is raised, swung once across, and a green gale
       goes over the square and far past it, flattening everything in its way. One wide, level blow. */
    name: "Karaku: Maple Fan Gale",
    banner: "BLOOD DEMON ART \u00b7 KARAKU: MAPLE FAN GALE",
    ms: 880, pal: KZC_KARAKU, decal: null, dash: { ghosts: 3 }, impact: { at: 0.58, power: 1.05 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, L = fx.L, red = fx.reduced, dx = fx.dir.x, dy = fx.dir.y, nx = -dy, ny = dx, ang = fx.ang, side = fx.side === "w" ? 1 : -1;
      var hx = kzcEdge(A.x - dx * 92, 30), hy = kzcEdge(A.y - dy * 92, 30), gusts = [], off = [-62, -37, -13, 13, 38, 63], i, acc = 0;
      var gustO = { w: 10, taper: KZC_SLIVER, head: 0, tail: 0, seed: 1, glow: P.glow, hot: P.hot, core: P.core, coreW: 0.22, aura: 0.1, flecks: 0, dry: false, alpha: 1 };
      var linesO = { n: 16, r0: 46, r1: 250, w: 5, u: 0, dir: ang, spread: 1.1, flick: 3, alpha: 1, seed: 77, core: P.core };
      var flatO = { w: 9, u: 0, alpha: 1, seed: 13, glow: P.alt, core: P.hot, squash: 0.5, echo: false, segs: 6, layer: "back" };
      var leafO = { dir: ang, spread: 0.7, speed: [260, 520], life: [420, 760], size: [8, 13], color: [P.glow, P.hot, P.alt, "#D8B43A"], z: [6, 26], vz: [10, 70], curl: 0.5, drag: 1.3, spin: 9, die: KZC_LEAF_DUST };
      var dustO = { dir: ang, spread: 0.8, speed: [150, 380], life: [320, 560], size: [12, 22], color: "rgba(206,224,180,0.6)", color2: "rgba(120,150,104,0.45)", drag: 2.4, layer: "back" };
      var puffO = { dir: ang, spread: 0.5, speed: [120, 260], life: [300, 500], size: [22, 36], color: "rgba(226,240,208,0.8)", color2: "rgba(140,180,120,0.62)", ink: "#2C4A3A", drag: 2.6, layer: "back" };
      var scar = { rot: ang };
      for (i = 0; i < 6; i++) {
        gusts.push(vfxWave(A.x - dx * 78 + nx * off[i] * 0.45, A.y - dy * 78 + ny * off[i] * 0.45,
          A.x + dx * (176 + (i * 37) % 60) + nx * off[i] * 1.5, A.y + dy * (176 + (i * 37) % 60) + ny * off[i] * 1.5, 8, 1.4, i * 1.3, 26));
      }
      // the fan: raised, held back, swung through, and lowered
      fx.span(0.1, 0.7, function (u) {
        var p = 0.1 + u * 0.6, pop = kzcBack((p - 0.1) / 0.1), gone = kzcSmooth((p - 0.56) / 0.14), sw;
        sw = -1.25 - 0.2 * kzcSmooth((p - 0.2) / 0.12) + 2.65 * kzcSmooth((p - 0.34) / 0.11);
        kzcFan(L, hx, hy, 46 * pop * (1 - gone), ang + side * sw, 1, P);
      });
      fx.span(0.38, 1, function (u) {
        var p = 0.38 + u * 0.62, k, s;
        for (k = 0; k < 6; k++) {
          gustO.head = kzcOut((p - 0.4 - k * 0.012) / 0.2); gustO.tail = kzcSmooth((p - 0.52 - k * 0.012) / 0.34);
          if (gustO.head <= gustO.tail + 0.01) continue;
          gustO.seed = 20 + k; gustO.w = 8 + (k * 5) % 6;
          fx.ribbon(gusts[k], gustO);
        }
        if (p >= 0.42 && p < 0.74 && !red) { linesO.u = (p - 0.42) / 0.32; linesO.alpha = 0.85; fx.speed(A.x - dx * 60, A.y - dy * 60, linesO); }
        if (p >= 0.58 && p < 0.9) {      // the square pressed flat under it
          s = (p - 0.58) / 0.32; flatO.u = s; flatO.alpha = 1 - s; flatO.w = 9 * (1 - s) + 2;
          fx.ring(A.x + dx * 30 * s, A.y + dy * 30 * s, 34 + 70 * kzcOut(s), flatO);
        }
        if (p < 0.66) {
          acc += fx.dt;
          while (acc >= (red ? 80 : 30)) { acc -= red ? 80 : 30; fx.emit("petal", A.x - dx * 70 + nx * (fx.rng() - 0.5) * 90, A.y - dy * 70 + ny * (fx.rng() - 0.5) * 90, 1, leafO); }
        }
        fx.light(A.x, A.y, 130, P.glow, 0.1 * kzcSmooth((p - 0.42) / 0.12) * (1 - kzcSmooth((p - 0.62) / 0.3)));
      });
      fx.at2(0.44, function () { fx.emit("dust", A.x - dx * 50, A.y - dy * 50 + 8, 5, dustO); });
      fx.at2(0.58, function () {
        fx.decal("gouges", A.x, A.y, scar);
        fx.emit("smoke", A.x, A.y + 6, 4, puffO);
        fx.emit("dust", A.x, A.y + 8, 6, dustO);
        fx.emit("petal", A.x, A.y, 8, leafO);
      });
      kzcAfter(fx, P.hot);
    }
  }, {
    /* Aizetsu, sorrow. Three fast jabs of the spear at the square, each from a little to one side of the
       last, a breath, and then the true thrust: straight through, with the cross blade of the spear
       standing across it on the hit. Beats, then one. */
    name: "Aizetsu: Cross Spear Thrust",
    banner: "BLOOD DEMON ART \u00b7 AIZETSU: CROSS SPEAR THRUST",
    ms: 820, pal: KZC_AIZETSU, decal: "cracks", dash: { ghosts: 4 }, impact: { at: 0.64, power: 1.1 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, dx = fx.dir.x, dy = fx.dir.y, nx = -dy, ny = dx, ang = fx.ang;
      var turn = [-0.3, 0.27, -0.1], off = [-15, 13, -5], when = [0.17, 0.27, 0.37], jabs = [], tipx = [], tipy = [], done = [0, 0, 0], i, c, s, x, y, back = Math.min(Math.max(fx.dist * 0.8, 130), 190);
      var thrust = vfxLine(A.x - dx * back, A.y - dy * back, A.x + dx * 78, A.y + dy * 78, 12);
      var cross = vfxCurve([A.x - nx * 56 - dx * 22, A.y - ny * 56 - dy * 22, A.x - nx * 28 + dx * 2, A.y - ny * 28 + dy * 2, A.x + dx * 8, A.y + dy * 8, A.x + nx * 28 + dx * 2, A.y + ny * 28 + dy * 2, A.x + nx * 56 - dx * 22, A.y + ny * 56 - dy * 22], 20);
      var jabO = { w: 9, taper: "blade", head: 0, tail: 0, seed: 1, glow: P.glow, hot: P.hot, coreW: 0.3, aura: 0.16, flecks: 2, dry: false };
      var thrustO = { w: 15, taper: "blade", head: 0, tail: 0, seed: 55, glow: P.glow, hot: P.hot, coreW: 0.3, aura: 0.18, flecks: 6 };
      var crossO = { w: 13, taper: KZC_SLIVER, head: 0.5, tail: 0.5, seed: 56, glow: P.glow, hot: P.hot, coreW: 0.3, aura: 0.18, flecks: 0, dry: false };
      var ringO = { w: 6, u: 0, alpha: 1, seed: 8, glow: P.alt, core: P.hot, echo: false, segs: 6 };
      var tickO = { dir: 0, spread: 1.1, speed: [160, 420], life: [100, 200], size: [1.5, 2.8], color: [P.core, P.hot, P.glow] };
      var sparkO = { dir: ang, spread: 1.2, speed: [260, 680], life: [130, 300], size: [1.8, 3.6], color: [P.core, P.hot, P.glow] };
      var sideO = { dir: 0, spread: 0.7, speed: [180, 460], life: [120, 260], size: [1.6, 3], color: [P.core, P.hot] };
      var shardO = { dir: ang, spread: 1.6, speed: [90, 260], life: [460, 760], size: [4, 7], color: ["#55506E", "#3A3658"], color2: "#8E88A8", vz: [110, 220], bounce: 0.4, dust: true };
      var fleckO = { dir: ang, spread: 1.6, speed: [120, 320], life: [300, 520], size: [4, 8], color: P.ink };
      for (i = 0; i < 3; i++) {
        c = Math.cos(ang + turn[i]); s = Math.sin(ang + turn[i]); x = A.x + nx * off[i]; y = A.y + ny * off[i];
        jabs.push(vfxLine(x - c * 150, y - s * 150, x + c * 30, y + s * 30, 10));
        tipx.push(x + c * 30); tipy.push(y + s * 30);
      }
      fx.span(0.16, 1, function (u) {
        var p = 0.16 + u * 0.84, k, t, g, e;
        for (k = 0; k < 3; k++) {
          t = (p - when[k]) / 0.1;
          if (t <= 0 || t >= 1) continue;
          jabO.head = kzcOut(t / 0.42); jabO.tail = kzcSmooth((t - 0.4) / 0.6) * 0.97; jabO.seed = 30 + k;
          if (jabO.head > jabO.tail) fx.ribbon(jabs[k], jabO);
          if (!done[k] && t > 0.36) {
            done[k] = 1; tickO.dir = ang + turn[k];
            fx.emit("spark", tipx[k], tipy[k], 5, tickO);
          }
        }
        if (p >= 0.46) {      // the spear is levelled where he stands, held for a breath, and driven home
          e = kzcSmooth((p - 0.74) / 0.26);
          thrustO.head = 0.5 * kzcSmooth((p - 0.46) / 0.07) + 0.24 * kzcIn((p - 0.57) / 0.07) + 0.26 * kzcOut((p - 0.64) / 0.05); thrustO.tail = e * 0.97; thrustO.w = 15 - 6 * e;
          if (thrustO.head > thrustO.tail) fx.ribbon(thrust, thrustO);
        }
        if (p >= 0.63) {      // the cross blade: it opens from the shaft to both sides, stands, and thins away
          g = kzcBack((p - 0.63) / 0.06); e = kzcSmooth((p - 0.78) / 0.22);
          crossO.tail = 0.5 - 0.5 * (g > 1 ? 1 : g) * (1 - e); crossO.head = 0.5 + 0.5 * (g > 1 ? 1 : g) * (1 - e); crossO.w = 13 * (g > 1.1 ? 1.1 : g) * (1 - 0.5 * e);
          if (crossO.head - crossO.tail > 0.04) fx.ribbon(cross, crossO);
          if (p < 0.86) { ringO.u = (p - 0.63) / 0.23; ringO.alpha = 1 - ringO.u; ringO.w = 6 * (1 - ringO.u) + 1.5; fx.ring(A.x, A.y, 20 + 74 * kzcOut(ringO.u), ringO); }
        }
        fx.light(A.x, A.y, 120, P.glow, 0.16 * kzcSmooth((p - 0.56) / 0.08) * (1 - kzcSmooth((p - 0.66) / 0.3)));
      });
      fx.at2(0.64, function () {
        fx.emit("spark", A.x, A.y, 18, sparkO);
        sideO.dir = ang + 1.5708; fx.emit("spark", A.x, A.y, 6, sideO);
        sideO.dir = ang - 1.5708; fx.emit("spark", A.x, A.y, 6, sideO);
        fx.emit("shard", A.x, A.y, 4, shardO);
        fx.emit("fleck", A.x, A.y, 5, fleckO);
      });
      kzcAfter(fx, P.hot);
    }
  }, {
    /* Urogi, joy. He drops out of the sky on his wings, hangs over the square and screams down at it:
       rings of sound fall from his mouth in a widening cone, faster and faster, the ground rings under
       them, and the last of them breaks it. The slow build and the latest hit. */
    name: "Urogi: Sonic Screech",
    banner: "BLOOD DEMON ART \u00b7 UROGI: SONIC SCREECH",
    ms: 940, pal: KZC_UROGI, decal: "ripples", dash: { ghosts: 4 }, impact: { at: 0.7, power: 1.1 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, red = fx.reduced, hx = fx.dir.x > 0.15 ? 1 : fx.dir.x < -0.15 ? -1 : fx.side === "w" ? 1 : -1, mx, my, rest;
      var dive, wingL, wingR, ph = 0;
      var diveO = { w: 13, taper: "blade", head: 0, tail: 0, seed: 3, glow: P.glow, hot: P.hot, coreW: 0.26, aura: 0.14, flecks: 4 };
      var wingO = { w: 13, taper: "crescent", head: 0, tail: 0, seed: 4, glow: P.alt, hot: P.glow, core: false, aura: 0.08, flecks: 0, dry: false };
      var waveO = { w: 5, u: 0.08, alpha: 1, seed: 19, rot: 0.4, glow: "#A8520E", core: false, squash: 0.42, echo: false, segs: 6 };
      var floorO = { w: 7, u: 0, alpha: 1, seed: 23, glow: "#8A440C", core: "#9A6A1E", squash: 0.5, echo: false, segs: 7, layer: "back" };
      var breakO = { w: 13, u: 0, alpha: 1, seed: 29, glow: "#8A440C", core: "#9A6A1E", squash: 0.62, segs: 7, echo: false };
      var dustO = { spread: KZC_TAU, speed: [60, 190], life: [320, 560], size: [12, 22], color: "rgba(232,206,160,0.6)", color2: "rgba(150,110,70,0.45)", drag: 2.6, layer: "back" };
      var sparkO = { spread: KZC_TAU, speed: [200, 560], life: [130, 300], size: [1.8, 3.4], color: [P.core, P.hot, P.glow] };
      var shardO = { spread: KZC_TAU, speed: [90, 260], life: [460, 760], size: [4, 7.5], color: ["#55506E", "#3A3658"], color2: "#8E88A8", vz: [110, 230], bounce: 0.4, dust: true };
      var featherO = { dir: 1.5708, spread: 2.2, speed: [20, 80], life: [520, 900], size: [7, 11], color: [P.glow, P.hot, P.alt], z: [20, 50], vz: [0, 30], curl: 0.7, drag: 1.4, spin: 5 };
      // where he hangs: over the square, a little back along the jump; on the top two ranks, where there is no "over", beside it
      mx = A.x - hx * 34; my = A.y - 122;
      if (my < 34) { my = 34; rest = 126 * 126 - (A.y - my) * (A.y - my); mx = A.x - hx * Math.sqrt(rest > 34 * 34 ? rest : 34 * 34); }
      mx = kzcEdge(mx, 40);
      dive = vfxCurve([mx - hx * 150, my - 250, mx - hx * 60, my - 120, mx - hx * 8, my - 30, mx, my], 18);
      wingL = vfxCurve([mx - 6, my - 2, mx - 34, my - 30, mx - 66, my - 18, mx - 82, my + 14], 14);
      wingR = vfxCurve([mx + 6, my - 2, mx + 34, my - 30, mx + 66, my - 18, mx + 82, my + 14], 14);
      fx.span(0.1, 1, function (u) {
        var p = 0.1 + u * 0.9, open = kzcBack((p - 0.28) / 0.1), away = kzcSmooth((p - 0.76) / 0.2), k, f, g, n, s, flap;
        diveO.head = kzcIn((p - 0.1) / 0.19); diveO.tail = kzcSmooth((p - 0.24) / 0.14);
        if (diveO.head > diveO.tail) fx.ribbon(dive, diveO);
        if (open > 0 && away < 1) {      // the wings, spread to hold him there
          flap = red ? 0 : 1.6 * Math.sin(fx.t * 0.03);
          wingO.head = (open > 1 ? 1 : open) * (1 - away); wingO.tail = 0; wingO.w = (12 + flap) * (open > 1.08 ? 1.08 : open) * (1 - 0.5 * away);
          wingO.seed = 4; fx.ribbon(wingL, wingO);
          wingO.seed = 6; fx.ribbon(wingR, wingO);
        }
        // the scream: rings that leave his mouth small and reach the square wide, more of them and faster as it goes on
        if (p >= 0.32 && p < 0.74) {
          g = kzcSmooth((p - 0.32) / 0.06) * (1 - kzcSmooth((p - 0.7) / 0.04));
          ph += fx.dt * (0.0016 + 0.0026 * kzcSmooth((p - 0.34) / 0.34));
          n = red ? 3 : 5;
          for (k = 0; k < n; k++) {
            f = (ph + k / n) % 1;
            waveO.alpha = g * Math.pow(Math.sin(Math.PI * f), 0.5); waveO.w = 3.5 + 3.5 * f; waveO.seed = 19 + k;
            if (waveO.alpha > 0.03) fx.ring(mx + (A.x - mx) * (0.1 + 0.86 * f), my + (A.y - my) * (0.1 + 0.86 * f), 7 + 50 * f, waveO);
          }
        }
        // and the ground answering: a ring spreads on the floor at each of three beats, each wider than the last
        for (k = 0; k < 3; k++) {
          s = (p - 0.4 - k * 0.1) / 0.2;
          if (s <= 0 || s >= 1) continue;
          floorO.u = s * 0.8; floorO.alpha = 0.9 * (1 - s); floorO.w = 6 * (1 - s) + 1.5; floorO.seed = 23 + k;
          fx.ring(A.x, A.y + 8, 22 + (64 + 22 * k) * kzcOut(s), floorO);
        }
        if (p >= 0.7 && p < 0.98) {
          s = (p - 0.7) / 0.28; breakO.u = s; breakO.alpha = 1 - s * s; breakO.w = 13 * (1 - s) + 2;
          fx.ring(A.x, A.y + 4, 30 + 130 * kzcOut(s), breakO);
        }
        fx.light(A.x, A.y, 130, P.glow, 0.12 * kzcSmooth((p - 0.36) / 0.3) * (1 - kzcSmooth((p - 0.72) / 0.2)));
      });
      fx.at2(0.3, function () { fx.emit("petal", mx, my, 4, featherO); });
      fx.at2(0.4, function () { if (!red) fx.shake(1.2); });
      fx.at2(0.5, function () { if (!red) fx.shake(1.8); fx.emit("dust", A.x, A.y + 10, 3, dustO); });
      fx.at2(0.6, function () { if (!red) fx.shake(2.4); fx.emit("dust", A.x, A.y + 10, 4, dustO); });
      fx.at2(0.7, function () {
        fx.emit("spark", A.x, A.y, 16, sparkO);
        fx.emit("shard", A.x, A.y, 6, shardO);
        fx.emit("dust", A.x, A.y + 10, 6, dustO);
      });
      fx.at2(0.78, function () { fx.emit("petal", mx, my, 3, featherO); });
      kzcAfter(fx, P.hot);
    }
  }]);
}
