"use strict";
/* ---------- Demon Slayer Corps: techniques, part A ----------
   The capture techniques of three pieces: the pawns (one quick cut), the queen (Stone Breathing, four
   forms) and the rook that starts on the a-file (Flame Breathing, four forms). The engine in
   js/core/vfx-core.js plays the dash, the impact and the scar for every technique; what is written here
   is only the part in between, the drawing that makes each form its own.

   How each form is built, so the next one added keeps to it:
   - Paths and option objects are made once, when the technique starts. The callbacks that run on every
     frame only change numbers in them. Nothing is created while a frame is drawn.
   - Every shape is laid out from the direction of the capture, so it reads the same for White and for
     Black, from any side, over one square or over seven.
   - The four forms of a piece differ in shape and in rhythm: one is quick and flat, one builds, one
     comes in beats, one is the big finish. The engine's impact is set to the peak of each.
   - Light is kept moderate: the dark ink edge carries the shape, on a pale square as on a dark one.
     Whatever a brush also lays on the light layer is added to the picture about twice more (once
     sharp, and again by the two soft passes of the bloom), and the tones of one shape are added to
     each other there. A ring is seen at two and a half times what is written, the body of a flame
     tongue likewise and its heart at more than that. So a colour that has to stay amber, orange or
     crimson on the screen is written much darker than it should look (the DSA_ tones below), a
     stroke's share of light (aura) is kept under a quarter, and only a thin core is near white.
   - Nothing is drawn where it would be cut off by the rim of the board if another place serves: a
     shape that has a free side turns it to the middle of the board, a run-up that has no room behind
     the square comes in from where there is room.
   Every name of this file's own starts with dsa or DSA_, because the three ability files of this army
   share one page. */
var DSA_TAU = Math.PI * 2;
// ink dark and a little tinted, glow saturated, core near white, hot and alt for the accents
var DSA_STEEL = { ink: "#0C1520", glow: "#4C84C4", core: "#FFFFFF", hot: "#D3E5F8", alt: "#8DAFD8" };
var DSA_STONE = { ink: "#1D1710", glow: "#E39A2C", core: "#FFF5D8", hot: "#F7D27C", alt: "#3FAE7E" };
var DSA_FLAME = { ink: "#3A0A07", glow: "#FF5A14", core: "#FFF4D0", hot: "#FFC530", alt: "#D8201C" };
var DSA_STEEL_DEEP = "#2C5C9C";
var DSA_ROCK = "#7E828A", DSA_ROCK_LIT = "#B9BCC2", DSA_ROCK_DARK = "#50535B", DSA_IRON = "#C9CDD4";
var DSA_DUST = "#CFC3AA", DSA_DUST_SH = "#9E927B", DSA_JADE_LIT = "#C4F6DA", DSA_JADE_HOT = "#62D49C", DSA_FISSURE = "#2E1C10";
/* Tones written darker than they are meant to look, because the light layer brightens whatever is also
   laid on it (see the note on light above). What each is on the screen:
   DSA_OCHRE the amber stripe of a stone stroke, over DSA_AMBER_DEEP its body; DSA_LAVA and DSA_EMBER
   the two oranges of molten rock and DSA_LAVA_HOT the gold thread in it; DSA_BLAZE the orange stripe
   of a stroke of fire;
   DSA_RING_* the two tones of a shock ring in amber (first pulse) and in dull amber (second);
   DSA_VEIN_* the fire down inside a crack: yellow-hot, molten, cooling;
   DSA_FIRE the three tones of a cel flame: crimson-orange body, orange tongue, gold heart. If the
   brushes are ever changed to lay less on the light layer, these are the lines to brighten again. */
var DSA_OCHRE = "#C98522", DSA_AMBER_DEEP = "#9A6620", DSA_LAVA = "#B4500F", DSA_EMBER = "#D9650F", DSA_LAVA_HOT = "#7A4A12", DSA_BLAZE = "#F5861A";
var DSA_RING_A = "#6A4716", DSA_RING_A2 = "#6E2A0C", DSA_RING_B = "#523711", DSA_RING_B2 = "#3A240C";
var DSA_VEIN_HOT = "#8A5A1A", DSA_VEIN = "#64340D", DSA_VEIN_COOL = "#3E200C";
var DSA_FIRE = { body: "#631D08", mid: "#6E2D08", heart: "#70220F" };
// The same flame where several tongues stand in one another: their light is added together, so each is darker still.
var DSA_PYRE = { body: "#4A1506", mid: "#4C1E06", heart: "#481608" };
var DSA_SLIVER = [0.5, 0.5];            // pointed at both ends
var DSA_NECK = [0.6, 0];                // swells slowly and ends blunt: a body whose front a head will cover
var dsaPt = [0, 0, 0];                  // where vfxPathPoint writes

/* What particles throw off in flight and leave when they die. Each of these objects holds one of the
   particle engine's 128 rows for as long as its particles live, so they are made once, here. */
var DSA_GRIT = { kind: "dust", every: 60, n: 1, o: { speed: [6, 26], life: [200, 340], size: [5, 9], color: DSA_DUST, color2: DSA_DUST_SH, spread: 1.2, layer: "back" } };
var DSA_CHIPS = { kind: "shard", n: 2, o: { speed: [50, 130], life: [300, 480], size: [3, 5.5], color: [DSA_ROCK, DSA_ROCK_DARK], color2: DSA_DUST, vz: [70, 150], spread: DSA_TAU, bounce: 0.35, dust: true } };
var DSA_GLINT = { kind: "spark", every: 64, n: 1, o: { speed: [20, 70], life: [90, 170], size: [1.2, 2.1], color: DSA_FLAME.hot, color2: DSA_FLAME.core, spread: 1.5 } };
var DSA_SOOT = { kind: "smoke", n: 1, o: { speed: [6, 22], life: [280, 440], size: [9, 15], color: "#A3928A", color2: "#74625B", ink: "#43322D", vz: [8, 20], layer: "back" } };
var DSA_CINDER = { kind: "ember", n: 1, o: { speed: [20, 70], life: [260, 460], size: [2, 3.4], color: [DSA_FLAME.hot, DSA_FLAME.glow], curl: 0.8, spread: DSA_TAU, trail: 5, glow: true } };

/* ---------- small things ---------- */
function dsaUnit(v) { return v > 0 ? (v < 1 ? v : 1) : 0; }
function dsaSmooth(v) { v = dsaUnit(v); return v * v * (3 - 2 * v); }
// Fast at first, then settling: a stroke of the arm.
function dsaOut(v) { v = 1 - dsaUnit(v); return 1 - v * v * v; }
// Lands a little past the mark and comes back: a thing that pops open.
function dsaPop(v) { if (!(v > 0)) return 0; if (v >= 1) return 1; v -= 1; return 1 + 2.70158 * v * v * v + 1.70158 * v * v; }
// An arc written into a path that already exists: for a shape that grows from frame to frame.
function dsaArcInto(out, cx, cy, r, a0, a1) {
  var n = (out.length >> 1) - 1, i, a;
  for (i = 0; i <= n; i++) { a = a0 + (a1 - a0) * i / n; out[2 * i] = cx + Math.cos(a) * r; out[2 * i + 1] = cy + Math.sin(a) * r; }
  return out;
}
// The lean a flame tongue needs to lick towards the angle a (the brush counts from straight up).
function dsaLean(a) { return a + Math.PI / 2; }
// How far behind x, y something heading the way a can start and still be on the board.
function dsaRoom(x, y, a) {
  var c = Math.cos(a), s = Math.sin(a), tx = c > 0.001 ? (x - 24) / c : c < -0.001 ? (x - 776) / c : 4000, ty = s > 0.001 ? (y - 24) / s : s < -0.001 ? (y - 776) / s : 4000;
  return tx < ty ? tx : ty;
}
// Which way to turn that heading (1 or -1) so that the place it starts from comes nearer the middle of the board.
function dsaTurn(x, y, a) {
  var c = Math.cos(a), s = Math.sin(a);
  return (400 - (x - c * 250)) * s - (400 - (y - s * 250)) * c >= 0 ? 1 : -1;
}
function dsaInside(v) { return v < 84 ? 84 : v > 716 ? 716 : v; }
function dsaOn(px, py) { return px > 6 && px < 794 && py > 6 && py < 794 ? 1 : 0; }
/* The heading nearest to a in which a fan that reaches r units and opens by half to either side lies on
   the board: a itself where there is room ahead, otherwise turned 30 degrees at a time, first towards
   the middle of the board. A blow struck into the rim throws its shock back the way it came. */
function dsaAim(x, y, a, r, half) {
  var sgn = dsaTurn(x, y, a + Math.PI), i, t;
  for (i = 0; i <= 12; i++) {
    t = a + sgn * (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.5236;
    if (dsaOn(x + Math.cos(t) * r, y + Math.sin(t) * r) + dsaOn(x + Math.cos(t - half) * r, y + Math.sin(t - half) * r) + dsaOn(x + Math.cos(t + half) * r, y + Math.sin(t + half) * r) === 3) return t;
  }
  return a + Math.PI;
}
/* The heading, of the eight that lie 45 degrees apart starting with a, for a figure that reaches wide to
   either side and ahead in front: the first that has both its sides on the board, or failing that
   (a corner square) the one that has the most of it. */
function dsaFrame(x, y, a, wide, ahead) {
  var best = a, top = -1, i, t, c, s, n;
  for (i = 0; i < 8; i++) {
    t = a + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.7854;
    c = Math.cos(t); s = Math.sin(t);
    n = dsaOn(x - s * wide, y + c * wide) + dsaOn(x + s * wide, y - c * wide) + 0.5 * dsaOn(x + c * ahead, y + s * ahead);
    if (n > top + 0.01) { top = n; best = t; }
  }
  return best;
}

/* ---------- stone: chain, flail, axe, dust ---------- */
// One link of the chain, called by the ribbon brush along the stroke. Every other link is seen edge-on,
// which is what makes a row of ovals read as a chain.
var dsaLinkFade = 1;                    // how solid the chain being drawn is; dsaSwing sets it
function dsaLink(L, x, y, a, i) {
  var c = L.front, ga = c.globalAlpha;
  c.globalAlpha = ga * dsaLinkFade;
  if (i % 2) {
    c.fillStyle = DSA_STONE.ink; c.beginPath(); c.ellipse(x, y, 7.6, 2.7, a, 0, DSA_TAU); c.fill();
    c.fillStyle = DSA_IRON; c.beginPath(); c.ellipse(x, y, 6.2, 1.3, a, 0, DSA_TAU); c.fill();
  } else {
    c.fillStyle = DSA_STONE.ink; c.beginPath(); c.ellipse(x, y, 8.4, 5.4, a, 0, DSA_TAU); c.fill();
    c.fillStyle = DSA_IRON; c.beginPath(); c.ellipse(x, y, 7, 4, a, 0, DSA_TAU); c.fill();
    c.fillStyle = DSA_STONE.ink; c.beginPath(); c.ellipse(x, y, 3.8, 1.5, a, 0, DSA_TAU); c.fill();
  }
  c.globalAlpha = ga;
}
// The options of a stroke that draws nothing but its links.
function dsaChainO(seed) {
  return { w: 6, head: 1, tail: 0, ink: false, glow: false, core: false, flecks: 0, dry: false, motif: dsaLink, step: 13, seed: seed };
}
function dsaSpikes(c, x, y, r0, r1, rot, half) {
  var i, a;
  for (i = 0; i < 8; i++) {
    a = rot + i / 8 * DSA_TAU;
    c.moveTo(x + Math.cos(a - half) * r0, y + Math.sin(a - half) * r0);
    c.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
    c.lineTo(x + Math.cos(a + half) * r0, y + Math.sin(a + half) * r0);
    c.closePath();
  }
}
// The spiked iron ball of the flail, r to the ball's edge, turned by rot. Three flat tones under one ink
// line, lit from the upper left as the pieces are.
function dsaFlail(L, x, y, r, rot, alpha) {
  var c = L.front, ga = c.globalAlpha;
  if (!(alpha > 0.02) || !(r > 1)) return;
  c.globalAlpha = ga * alpha;
  c.fillStyle = DSA_STONE.ink;
  c.beginPath(); dsaSpikes(c, x, y, r * 0.8, r * 1.98, rot, 0.34); c.fill();
  c.beginPath(); c.arc(x, y, r + 2.6, 0, DSA_TAU); c.fill();
  c.fillStyle = DSA_IRON;
  c.beginPath(); dsaSpikes(c, x, y, r * 0.86, r * 1.7, rot, 0.22); c.fill();
  c.fillStyle = DSA_ROCK_DARK; c.beginPath(); c.arc(x, y, r, 0, DSA_TAU); c.fill();
  c.fillStyle = DSA_ROCK; c.beginPath(); c.arc(x - r * 0.14, y - r * 0.16, r * 0.76, 0, DSA_TAU); c.fill();
  c.fillStyle = DSA_ROCK_LIT; c.beginPath(); c.arc(x - r * 0.34, y - r * 0.38, r * 0.3, 0, DSA_TAU); c.fill();
  c.globalAlpha = ga;
}
// The axe head: a broad crescent blade leading with its edge, size from heel to toe, facing the angle a.
function dsaAxe(L, x, y, size, a, alpha) {
  var c = L.front, ga = c.globalAlpha, s = size / 2;
  if (!(alpha > 0.02) || !(size > 1)) return;
  c.save();
  c.translate(x, y); c.rotate(a);
  c.globalAlpha = ga * alpha;
  c.fillStyle = DSA_STONE.ink;
  c.beginPath();
  c.moveTo(s * 0.22, -s * 1.14); c.quadraticCurveTo(s * 1.3, 0, s * 0.22, s * 1.14);
  c.lineTo(-s * 0.1, s * 0.62); c.quadraticCurveTo(-s * 0.26, s * 0.3, -s * 0.74, s * 0.3);
  c.lineTo(-s * 0.74, -s * 0.3); c.quadraticCurveTo(-s * 0.26, -s * 0.3, -s * 0.1, -s * 0.62);
  c.closePath(); c.fill();
  c.fillStyle = DSA_ROCK;
  c.beginPath();
  c.moveTo(s * 0.26, -s * 0.96); c.quadraticCurveTo(s * 1.1, 0, s * 0.26, s * 0.96);
  c.lineTo(0, s * 0.5); c.quadraticCurveTo(-s * 0.18, s * 0.19, -s * 0.62, s * 0.19);
  c.lineTo(-s * 0.62, -s * 0.19); c.quadraticCurveTo(-s * 0.18, -s * 0.19, 0, -s * 0.5);
  c.closePath(); c.fill();
  // the ground edge of the blade, bright, and a darker cheek behind it
  c.fillStyle = DSA_ROCK_DARK;
  c.beginPath(); c.moveTo(0, -s * 0.5); c.quadraticCurveTo(s * 0.42, 0, 0, s * 0.5); c.quadraticCurveTo(-s * 0.18, s * 0.19, -s * 0.62, s * 0.19); c.lineTo(-s * 0.62, -s * 0.19); c.quadraticCurveTo(-s * 0.18, -s * 0.19, 0, -s * 0.5); c.closePath(); c.fill();
  c.fillStyle = DSA_JADE_LIT;
  c.beginPath(); c.moveTo(s * 0.26, -s * 0.96); c.quadraticCurveTo(s * 1.1, 0, s * 0.26, s * 0.96); c.quadraticCurveTo(s * 0.78, 0, s * 0.26, -s * 0.96); c.closePath(); c.fill();
  c.restore();
}
/* One swing of a weapon on its chain along a path: the smear of the swing, the chain from the hand
   (hx, hy) to the head, and the head itself where the stroke has got to. h is how far the head is, t how
   far the smear has faded from the back. link is the chain's own path, rewritten here: it is what makes
   the swing read as a weight on a chain and not as a sword. */
function dsaSwing(fx, path, sweep, chain, link, hx, hy, h, t, axe, turn, alpha) {
  var pt = dsaPt, n = (link.length >> 1) - 1, i, k, ex, ey, bow;
  sweep.head = h; sweep.tail = t;
  fx.ribbon(path, sweep);
  if (!(alpha > 0.02)) return;
  vfxPathPoint(path, h, pt);
  ex = pt[0] - hx; ey = pt[1] - hy;
  for (i = 0; i <= n; i++) {
    k = i / n; bow = Math.sin(Math.PI * k) * 0.07;          // it lags a little behind the head, as a chain does
    link[2 * i] = hx + ex * k - ey * bow * turn; link[2 * i + 1] = hy + ey * k + ex * bow * turn;
  }
  if (ex * ex + ey * ey > 900) { dsaLinkFade = alpha; fx.ribbon(link, chain); dsaLinkFade = 1; }
  if (axe) dsaAxe(fx.L, pt[0], pt[1], 36, pt[2], alpha); else dsaFlail(fx.L, pt[0], pt[1], 13, pt[2] * 3, alpha);
}
// A ring of cel dust puffs at radius r. Each puff keeps its own shape and its own place on the ring.
var dsaPuffO = { body: DSA_DUST, shade: DSA_DUST_SH, ink: "#3A3226", seed: 0, rot: 0, alpha: 1 };
function dsaDustRing(ctx, x, y, r, size, n, erode, turn) {
  var o = dsaPuffO, i, a, k;
  for (i = 0; i < n; i++) {
    k = ((i * 7 + 3) % 11) / 11;
    a = turn + (i + k * 0.6) / n * DSA_TAU;
    o.seed = i; o.rot = a;
    vfxCelPuff(ctx, x + Math.cos(a) * r * (0.92 + 0.16 * k), y + Math.sin(a) * r * (0.92 + 0.16 * k), size * (0.72 + 0.56 * k), erode, o);
  }
}

/* ---------- flame: sun, lotus ---------- */
function dsaRays(c, x, y, r, rot, ray, grow) {
  var i, a, r0 = r * 1.14 - grow, r1, w = 0.13 + grow / r;
  for (i = 0; i < 12; i++) {
    a = rot + i / 12 * DSA_TAU; r1 = r * 1.14 + ray * (i % 2 ? 0.52 : 1) + grow * 2.2;
    c.moveTo(x + Math.cos(a - w) * r0, y + Math.sin(a - w) * r0);
    c.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
    c.lineTo(x + Math.cos(a + w) * r0, y + Math.sin(a + w) * r0);
    c.closePath();
  }
}
/* The sun of the second flame form: a flat disc in three hot tones with twelve rays, drawn on the
   ground layer so the piece on the square stands in front of it. r is the disc, ray how far the long
   rays reach beyond it. */
function dsaSun(L, x, y, r, rot, ray, alpha) {
  var c = L.back, g = L.glow, ga = c.globalAlpha, op;
  if (!(alpha > 0.02) || !(r > 1.5)) return;
  c.globalAlpha = ga * alpha;
  c.fillStyle = DSA_FLAME.ink;
  if (ray > 1) { c.beginPath(); dsaRays(c, x, y, r, rot, ray, 2); c.fill(); }
  c.beginPath(); c.arc(x, y, r + 2.8, 0, DSA_TAU); c.fill();
  if (ray > 1) { c.fillStyle = DSA_FLAME.alt; c.beginPath(); dsaRays(c, x, y, r, rot, ray, 0); c.fill(); }
  c.fillStyle = DSA_FLAME.glow; c.beginPath(); c.arc(x, y, r, 0, DSA_TAU); c.fill();
  c.fillStyle = DSA_FLAME.hot; c.beginPath(); c.arc(x - r * 0.05, y - r * 0.06, r * 0.74, 0, DSA_TAU); c.fill();
  c.fillStyle = DSA_FLAME.core; c.beginPath(); c.arc(x - r * 0.16, y - r * 0.2, r * 0.26, 0, DSA_TAU); c.fill();
  c.globalAlpha = ga;
  ga = g.globalAlpha; op = g.globalCompositeOperation;
  g.globalCompositeOperation = "lighter";
  // little light over the disc itself: the piece standing on it has to stay readable
  g.globalAlpha = ga * alpha * 0.14; g.fillStyle = DSA_FLAME.glow; g.beginPath(); g.arc(x, y, r, 0, DSA_TAU); g.fill();
  if (ray > 1) { g.globalAlpha = ga * alpha * 0.3; g.fillStyle = DSA_FLAME.alt; g.beginPath(); dsaRays(g, x, y, r, rot, ray, 0); g.fill(); }
  g.globalAlpha = ga; g.globalCompositeOperation = op;
}
/* The petals of one ring of the fire lotus, added to the open path: n flame-shaped petals from radius
   r0 to r1, each as wide as its share of the circle times wide, its tip swept round by swirl so the
   ring seems to turn, and rising and sinking by wob as a wave runs round the ring. All are wound the
   same way, so neighbours that overlap fill solid. */
function dsaPetals(c, x, y, r0, r1, n, rot, swirl, wide, wob, phase) {
  var i, a, rt, rm, hb, hm, sector = DSA_TAU / n;
  if (!(r1 > r0) || !(wide > 0.01)) return;
  for (i = 0; i < n; i++) {
    a = rot + i * sector;
    rt = r1 + (r1 - r0) * wob * Math.sin(a * 3 + phase + i);
    rm = r0 + (rt - r0) * 0.46;
    hb = sector * 0.3 * wide; hm = sector * 0.62 * wide;
    c.moveTo(x + Math.cos(a - hb) * r0, y + Math.sin(a - hb) * r0);
    c.quadraticCurveTo(x + Math.cos(a - hm + swirl * 0.3) * rm, y + Math.sin(a - hm + swirl * 0.3) * rm, x + Math.cos(a + swirl) * rt, y + Math.sin(a + swirl) * rt);
    c.quadraticCurveTo(x + Math.cos(a + hm + swirl * 0.3) * rm, y + Math.sin(a + hm + swirl * 0.3) * rm, x + Math.cos(a + hb) * r0, y + Math.sin(a + hb) * r0);
    c.closePath();
  }
}
// One whole ring of the lotus in its four tones: ink, flame, the gold inside, the pale heart. grow is
// the width of the ink line.
function dsaLotus(L, back, x, y, r0, r1, n, rot, swirl, wide, wob, phase, alpha) {
  var c = back ? L.back : L.front, g = L.glow, d = r1 - r0, grow = 2.4, ga, op;
  if (!(alpha > 0.02) || !(d > 2) || !(wide > 0.03)) return;
  ga = c.globalAlpha; c.globalAlpha = ga * alpha;
  c.fillStyle = DSA_FLAME.ink; c.beginPath(); dsaPetals(c, x, y, r0 - grow, r1 + grow * 2, n, rot, swirl, wide + grow * n / (DSA_TAU * (r0 + d * 0.5)) * 1.6, wob, phase); c.fill();
  c.fillStyle = DSA_FLAME.glow; c.beginPath(); dsaPetals(c, x, y, r0, r1, n, rot, swirl, wide, wob, phase); c.fill();
  c.fillStyle = DSA_FLAME.hot; c.beginPath(); dsaPetals(c, x, y, r0 + d * 0.08, r0 + d * 0.72, n, rot, swirl * 0.72, wide * 0.6, wob, phase); c.fill();
  c.fillStyle = DSA_FLAME.core; c.beginPath(); dsaPetals(c, x, y, r0 + d * 0.14, r0 + d * 0.46, n, rot, swirl * 0.46, wide * 0.3, wob, phase); c.fill();
  c.globalAlpha = ga;
  ga = g.globalAlpha; op = g.globalCompositeOperation;
  g.globalCompositeOperation = "lighter";
  g.globalAlpha = ga * alpha * 0.34; g.fillStyle = DSA_FLAME.glow; g.beginPath(); dsaPetals(g, x, y, r0, r1, n, rot, swirl, wide, wob, phase); g.fill();
  g.globalAlpha = ga * alpha * 0.5; g.fillStyle = DSA_FLAME.hot; g.beginPath(); dsaPetals(g, x, y, r0 + d * 0.08, r0 + d * 0.72, n, rot, swirl * 0.72, wide * 0.6, wob, phase); g.fill();
  g.globalAlpha = ga; g.globalCompositeOperation = op;
}

if (typeof vfxAbilities === "function") {
  /* ---------- p: Mizunoto Slayer ---------- */
  vfxAbilities("demon-slayer", "p", [{
    name: "Standard Nichirin Slash",
    banner: "DEMON SLAYER CORPS \u00b7 STANDARD NICHIRIN SLASH",
    ms: 420,
    pal: DSA_STEEL,
    decal: null,                        // the cut has a direction, so the scar is stamped by hand at the hit
    dash: { ghosts: 3 },
    impact: { at: 0.42, power: 0.8 },
    /* A pawn takes often, so this is one crisp stroke and nothing more: a steel-blue crescent drawn
       across the square in a tenth of a second, a white line that flashes along it, a fan of needle
       sparks. It is over before the next move can be made. */
    run: function (fx) {
      var pal = fx.pal, x = fx.at.x, y = fx.at.y, dx = fx.dir.x, dy = fx.dir.y, s = fx.side === "w" ? 1 : -1, tx = -dy * s, ty = dx * s;
      var cut = vfxArc(x - dx * 54, y - dy * 54, 68, fx.ang - 1.3 * s, fx.ang + 1.02 * s, 18);
      var shine = vfxLine(x + dx * 10 - tx * 78, y + dy * 10 - ty * 78, x + dx * 10 + tx * 78, y + dy * 10 + ty * 78, 8);
      var blade = { w: 19, taper: "blade", head: 0, tail: 0, hot: pal.hot, coreW: 0.32, aura: 0.42, flecks: 4, seed: 11 };
      var line = { w: 4.6, taper: DSA_SLIVER, head: 0.5, tail: 0.5, glow: false, inkW: 1.1, flecks: 0, dry: false, alpha: 1, seed: 12 };
      // two of the four tones are dark enough to show on a pale square, two light enough for a dark one
      var steel = [pal.core, pal.hot, pal.glow, DSA_STEEL_DEEP];
      var fan = { dir: fx.ang, spread: 1.5, speed: [260, 700], life: [130, 270], size: [2.2, 3.8], color: steel, stretch: 1.9, glow: true };
      var follow = { dir: Math.atan2(ty, tx), spread: 0.5, speed: [340, 720], life: [110, 220], size: [2, 3.2], color: steel, stretch: 2.1, glow: true };
      var scar = { rot: Math.atan2(ty, tx), size: 86, alpha: 0.85, life: 1500 };
      fx.span(0.12, 0.7, function (u) {
        blade.head = dsaOut(u / 0.5); blade.tail = dsaSmooth((u - 0.62) / 0.38);
        fx.ribbon(cut, blade);
      });
      fx.span(0.42, 0.72, function (u) {
        var e = dsaOut(u);
        line.tail = 0.5 - 0.5 * e; line.head = 0.5 + 0.5 * e; line.alpha = 1 - u * u; line.w = 4.6 - 2 * u;
        fx.ribbon(shine, line);
        fx.light(x, y, 80, pal.glow, 0.3 * (1 - u));
      });
      fx.at2(0.42, function () {
        fx.emit("spark", x, y, 16, fan);
        fx.emit("spark", x + tx * 40, y + ty * 40, 7, follow);
        fx.decal("gouges", x, y, scar);
      });
    }
  }]);

  /* ---------- q: Gyomei Himejima, Stone Breathing ---------- */
  vfxAbilities("demon-slayer", "q", [{
    name: "First Form: Serpentinite Bipolar",
    banner: "STONE BREATHING \u00b7 1ST FORM: SERPENTINITE BIPOLAR",
    ms: 840,
    pal: DSA_STONE,
    decal: "cracks",
    dash: { ghosts: 4 },
    impact: { at: 0.52, power: 1 },
    /* Two beats. The flail swings through the square from one side in amber, and before its smear has
       gone the axe crosses it from the other side in jade: an X of two chains. The first crossing is
       a clang, the second is the hit. */
    run: function (fx) {
      var pal = fx.pal, x = fx.at.x, y = fx.at.y, dx = fx.dir.x, dy = fx.dir.y, s = fx.side === "w" ? 1 : -1, nx = -dy * s, ny = dx * s;
      var pa = vfxCurve([x - dx * 104 + nx * 122, y - dy * 104 + ny * 122, x + dx * 10, y + dy * 10, x + dx * 30 - nx * 124, y + dy * 30 - ny * 124], 24);
      var pb = vfxCurve([x - dx * 104 - nx * 122, y - dy * 104 - ny * 122, x + dx * 10, y + dy * 10, x + dx * 30 + nx * 124, y + dy * 30 + ny * 124], 24);
      // most of a stroke's width is its lit stripe, so that stripe is the amber and the body under it a deeper ochre
      var sweepA = { w: 30, taper: "blade", head: 0, tail: 0, glow: DSA_AMBER_DEEP, hot: DSA_OCHRE, coreW: 0.12, aura: 0.14, flecks: 6, seed: 31 };
      var sweepB = { w: 30, taper: "blade", head: 0, tail: 0, glow: pal.alt, hot: DSA_JADE_HOT, core: DSA_JADE_LIT, coreW: 0.13, aura: 0.18, flecks: 6, seed: 32 };
      var chainA = dsaChainO(33), chainB = dsaChainO(34), linkA = vfxLine(0, 0, 1, 1, 8), linkB = vfxLine(0, 0, 1, 1, 8);
      var hx = x - dx * 46, hy = y - dy * 46;
      var grey = [DSA_ROCK, DSA_ROCK_DARK, DSA_ROCK_LIT];
      var clang = { dir: fx.ang - 1.1 * s, spread: 1.3, speed: [240, 560], life: [120, 260], size: [1.8, 3.2], color: [pal.core, pal.hot, pal.glow], glow: true };
      var clash = { dir: fx.ang + 1.1 * s, spread: 1.6, speed: [260, 620], life: [140, 300], size: [1.8, 3.4], color: [pal.core, DSA_JADE_HOT, pal.alt, pal.hot], glow: true };
      var chips = { dir: fx.ang, spread: 2.6, speed: [110, 300], life: [520, 860], size: [4, 8], color: grey, color2: DSA_DUST, vz: [110, 230], bounce: 0.45, dust: true };
      var rocks = { dir: fx.ang, spread: 2, speed: [150, 330], life: [420, 640], size: [8, 12], color: grey, color2: DSA_DUST, vz: [150, 260], bounce: 0.4, dust: true, sub: DSA_GRIT, die: DSA_CHIPS };
      var puffs = { spread: DSA_TAU, speed: [30, 90], life: [320, 560], size: [12, 22], color: DSA_DUST, color2: DSA_DUST_SH, layer: "back" };
      // the amber smear is held until the jade one has crossed it, so the two are seen as an X
      fx.span(0.18, 0.76, function (u) {
        dsaSwing(fx, pa, sweepA, chainA, linkA, hx, hy, dsaSmooth(u / 0.45), dsaSmooth((u - 0.56) / 0.44), false, s, 1 - dsaSmooth((u - 0.46) / 0.22));
        fx.light(x, y, 110, pal.glow, 0.26 * dsaUnit(1 - Math.abs(u - 0.225) / 0.16));
      });
      fx.span(0.38, 0.9, function (u) {
        dsaSwing(fx, pb, sweepB, chainB, linkB, hx, hy, dsaSmooth(u / 0.56), dsaSmooth((u - 0.46) / 0.54), true, -s, 1 - dsaSmooth((u - 0.58) / 0.26));
        fx.light(x, y, 120, pal.alt, 0.24 * dsaUnit(1 - Math.abs(u - 0.27) / 0.2));
      });
      fx.at2(0.31, function () {
        fx.emit("spark", x, y, 14, clang);
        chips.spread = 1.8; fx.emit("shard", x, y, 5, chips);
        if (!fx.reduced) fx.shake(3);
      });
      fx.at2(0.52, function () {
        fx.emit("spark", x, y, 20, clash);
        chips.spread = 3.4; fx.emit("shard", x, y, 11, chips);
        fx.emit("shard", x, y, 4, rocks);
        fx.emit("dust", x, y + 10, 7, puffs);
      });
    }
  }, {
    name: "Second Form: Upper Smash",
    banner: "STONE BREATHING \u00b7 2ND FORM: UPPER SMASH",
    ms: 900,
    pal: DSA_STONE,
    decal: "cracks",
    dash: { ghosts: 4 },
    impact: { at: 0.6, power: 1.15 },
    /* A build and a drop. The flail climbs on its chain until it hangs high over the square, larger as
       it comes nearer the eye, its shadow spreading on the board; then it comes straight down. Where it
       lands, rock spikes are driven out of the floor in a cone ahead of the blow and three shock fronts
       run through them. */
    run: function (fx) {
      var pal = fx.pal, L = fx.L, x = fx.at.x, y = fx.at.y, dx = fx.dir.x, dy = fx.dir.y, top = 172, i, a, len;
      // the cone is thrown ahead of the blow; a blow struck towards the rim has no board ahead of it, and its cone turns
      var ang = dsaAim(x, y, fx.ang, 168, 0.62);
      var chainP = vfxLine(x, y, x, y - top, 9), chain = dsaChainO(41);
      var fall = vfxLine(x, y - top - 14, x, y + 6, 10);
      var smear = { w: 30, taper: "blade", head: 0, tail: 0, glow: DSA_AMBER_DEEP, hot: DSA_OCHRE, coreW: 0.16, aura: 0.16, flecks: 4, seed: 42 };
      var fronts = [vfxLine(0, 0, 1, 1, 14), vfxLine(0, 0, 1, 1, 14), vfxLine(0, 0, 1, 1, 14)];
      var front = { w: 12, taper: "crescent", head: 1, tail: 0, glow: DSA_AMBER_DEEP, hot: DSA_OCHRE, coreW: 0.18, aura: 0.16, flecks: 0, dry: false, alpha: 1, seed: 43 };
      var spikes = [], spike = { w: 20, taper: "spike", sharp: true, head: 0, tail: 0, glow: DSA_ROCK, hot: DSA_ROCK_LIT, core: false, aura: 0, flecks: 3, dry: false, seed: 44 };
      var grey = [DSA_ROCK, DSA_ROCK_DARK, DSA_ROCK_LIT];
      var cone = { dir: ang, spread: 1.1, speed: [190, 480], life: [560, 900], size: [4, 9], color: grey, color2: DSA_DUST, vz: [120, 270], bounce: 0.45, dust: true };
      var rocks = { dir: ang, spread: 0.9, speed: [200, 400], life: [440, 660], size: [9, 13], color: grey, color2: DSA_DUST, vz: [170, 280], bounce: 0.4, dust: true, sub: DSA_GRIT, die: DSA_CHIPS };
      var round = { spread: DSA_TAU, speed: [70, 200], life: [420, 700], size: [3, 6], color: grey, color2: DSA_DUST, vz: [90, 190], bounce: 0.4, dust: true };
      var sparks = { dir: ang, spread: 1.4, speed: [260, 640], life: [130, 280], size: [1.8, 3.4], color: [pal.core, pal.hot, pal.glow], glow: true };
      var puffs = { spread: DSA_TAU, speed: [40, 120], life: [340, 600], size: [12, 24], color: DSA_DUST, color2: DSA_DUST_SH, layer: "back" };
      var bx = x, by = y, bz = 0, hx = x - dx * 44, hy = y - dy * 44;
      for (i = 0; i < 5; i++) {
        a = ang + (i - 2) * 0.27 + (fx.rng() - 0.5) * 0.1; len = 158 - Math.abs(i - 2) * 26 + fx.rng() * 14;
        spikes.push(vfxJag(x + Math.cos(a) * 24, y + Math.sin(a) * 24, x + Math.cos(a) * len, y + Math.sin(a) * len, 7, 4, fx.rng));
      }
      // the ball, its chain back to the hand, and its shadow on the board; z is how high it is
      var ball = function (alpha, turn) {
        var c = L.back, ga = c.globalAlpha, k, t, r = 13 + bz * 0.062, sag;
        c.globalAlpha = ga * alpha * (0.4 - bz * 0.0012); c.fillStyle = "#07090C";
        c.beginPath(); c.ellipse(bx, by + 8, 15 + bz * 0.1, 9 + bz * 0.06, 0, 0, DSA_TAU); c.fill();
        c.globalAlpha = ga;
        if (alpha > 0.5) {
          for (k = 0; k <= 9; k++) {
            t = k / 9; sag = Math.sin(Math.PI * t) * (8 + bz * 0.09);
            chainP[2 * k] = hx + (bx - hx) * t; chainP[2 * k + 1] = hy - 16 + (by - bz - hy + 16) * t + sag;
          }
          chain.head = 1; chain.tail = 0;
          fx.ribbon(chainP, chain);
        }
        dsaFlail(L, bx, by - bz, r, turn, alpha);
      };
      fx.span(0.16, 0.5, function (u) {
        var e = dsaOut(u);
        bx = x - dx * 74 * (1 - e); by = y - dy * 74 * (1 - e); bz = top * e;
        ball(dsaUnit(u * 6), u * 5);
        fx.light(x, y - bz, 70, pal.glow, 0.16 * e);
      });
      fx.span(0.5, 0.6, function (u) {
        var f = dsaUnit((u - 0.22) / 0.78); f = f * f;
        bx = x; by = y; bz = top * (1 - f) + (u < 0.22 ? Math.sin(u * 28) * 2 : 0);
        smear.head = 0.08 + 0.92 * f; smear.tail = f * f * 0.7;
        if (f > 0.02) fx.ribbon(fall, smear);
        ball(1, 5 + f * 3);
      });
      fx.span(0.6, 0.8, function (u) {
        bx = x; by = y; bz = 0;
        ball(1 - dsaSmooth((u - 0.35) / 0.65), 8);
      });
      fx.at2(0.6, function () {
        fx.emit("shard", x, y, 14, cone);
        fx.emit("shard", x, y, 5, rocks);
        fx.emit("shard", x, y, 8, round);
        fx.emit("spark", x, y, 16, sparks);
        fx.emit("dust", x, y + 8, 9, puffs);
        if (!fx.reduced) fx.shake(5);
      });
      fx.span(0.6, 1.08, function (u) {
        var k, v, up;
        for (k = 0; k < 5; k++) {
          up = dsaOut((u - 0.025 * Math.abs(k - 2)) / 0.2) * (1 - dsaSmooth((u - 0.52) / 0.48));
          if (up < 0.03) continue;
          spike.head = up; spike.w = 20 - 3 * Math.abs(k - 2); spike.seed = 44 + k;
          fx.ribbon(spikes[k], spike);
        }
        for (k = 0; k < 3; k++) {
          v = (u - 0.1 * k) / (0.74 - 0.1 * k);
          if (v <= 0 || v >= 1) continue;
          dsaArcInto(fronts[k], x, y, 40 + 150 * dsaOut(v), ang - 0.66 + 0.12 * v, ang + 0.66 - 0.12 * v);
          front.w = 13 * (1 - v) + 2; front.alpha = Math.pow(1 - v, 1.3); front.seed = 43 + k * 5;
          fx.ribbon(fronts[k], front);
        }
        fx.light(x, y, 130, pal.glow, 0.3 * (1 - u) * (1 - u));
      });
    }
  }, {
    name: "Fourth Form: Volcanic Rock: Rapid Conquest",
    banner: "STONE BREATHING \u00b7 4TH FORM: VOLCANIC ROCK: RAPID CONQUEST",
    ms: 720,
    pal: DSA_STONE,
    decal: "cracks",
    dash: { ghosts: 3 },
    impact: { at: 0.44, power: 0.95 },
    /* The quick one. Flail and axe leave at the same instant from far out on either side, hook round
       in front of the square and close on it like pincers. Nothing passes through: the two heads meet,
       and what they squeezed out of the square leaves along the line of the capture as two jets of
       glowing rock. */
    run: function (fx) {
      var pal = fx.pal, x = fx.at.x, y = fx.at.y, s = fx.side === "w" ? 1 : -1;
      /* The pincers come from both sides of the line of the capture. On a rim file one of them would start
         off the board and the form would be half of itself: there the whole figure is turned until both
         arms are on the board. The hand that holds the chains stays where the piece came from. */
      var ang = dsaFrame(x, y, fx.ang, 192, 176), dx = Math.cos(ang), dy = Math.sin(ang), nx = -dy * s, ny = dx * s;
      var pa = vfxCurve([x - dx * 34 + nx * 192, y - dy * 34 + ny * 192, x + dx * 56 + nx * 108, y + dy * 56 + ny * 108, x + dx * 6 + nx * 9, y + dy * 6 + ny * 9], 24);
      var pb = vfxCurve([x - dx * 34 - nx * 192, y - dy * 34 - ny * 192, x + dx * 56 - nx * 108, y + dy * 56 - ny * 108, x + dx * 6 - nx * 9, y + dy * 6 - ny * 9], 24);
      var jetF = vfxLine(x + dx * 8, y + dy * 8, x + dx * 176, y + dy * 176, 10), jetB = vfxLine(x - dx * 8, y - dy * 8, x - dx * 122, y - dy * 122, 8);
      var sweepA = { w: 32, taper: "blade", head: 0, tail: 0, glow: DSA_AMBER_DEEP, hot: DSA_OCHRE, coreW: 0.12, aura: 0.14, flecks: 5, seed: 51 };
      var sweepB = { w: 32, taper: "blade", head: 0, tail: 0, glow: pal.alt, hot: DSA_JADE_HOT, core: DSA_JADE_LIT, coreW: 0.13, aura: 0.18, flecks: 5, seed: 52 };
      var chainA = dsaChainO(53), chainB = dsaChainO(54), linkA = vfxLine(0, 0, 1, 1, 8), linkB = vfxLine(0, 0, 1, 1, 8);
      var hx = x - fx.dir.x * 52, hy = y - fx.dir.y * 52;
      // molten rock: a dark orange body, brighter orange along its lit side, and only a thread of it gold
      var jet = { w: 30, taper: "spike", head: 0, tail: 0, glow: DSA_LAVA, hot: DSA_EMBER, core: DSA_LAVA_HOT, coreW: 0.14, aura: 0.16, flecks: 6, dry: false, seed: 55 };
      var grey = [DSA_ROCK, DSA_ROCK_DARK, DSA_ROCK_LIT];
      var lava = { dir: ang, spread: 0.7, speed: [200, 460], life: [420, 700], size: [3.5, 6], color: [pal.glow, pal.hot], color2: pal.core, vz: [90, 200], bounce: 0.55, glow: true };
      var chips = { dir: ang, spread: 0.9, speed: [160, 380], life: [460, 760], size: [4, 8], color: grey, color2: DSA_DUST, vz: [110, 230], bounce: 0.45, dust: true };
      var sparks = { dir: ang, spread: DSA_TAU, speed: [240, 600], life: [120, 260], size: [1.8, 3.2], color: [pal.core, pal.hot, DSA_JADE_HOT], glow: true };
      var puffs = { spread: DSA_TAU, speed: [30, 100], life: [300, 520], size: [11, 20], color: DSA_DUST, color2: DSA_DUST_SH, layer: "back" };
      fx.span(0.16, 0.7, function (u) {
        // the whole of each arc stays drawn until the heads have met: the pincer is the picture
        var v = u / 0.52, h = v < 1 ? Math.pow(v, 1.7) : 1, t = v < 1 ? Math.pow(dsaUnit((v - 0.6) / 0.4), 2) * 0.22 : 0.22 + 0.78 * dsaOut((u - 0.52) / 0.48);
        var alpha = 1 - dsaSmooth((u - 0.62) / 0.3);
        dsaSwing(fx, pa, sweepA, chainA, linkA, hx, hy, h, t, false, s, alpha);
        dsaSwing(fx, pb, sweepB, chainB, linkB, hx, hy, h, t, true, -s, alpha);
      });
      fx.at2(0.44, function () {
        fx.emit("spark", x, y, 22, sparks);
        fx.emit("bead", x, y, 9, lava);
        fx.emit("shard", x, y, 8, chips);
        lava.dir = ang + Math.PI; chips.dir = ang + Math.PI;
        fx.emit("bead", x, y, 5, lava);
        fx.emit("shard", x, y, 5, chips);
        fx.emit("dust", x, y + 8, 6, puffs);
      });
      fx.span(0.44, 0.86, function (u) {
        jet.head = dsaOut(u / 0.3); jet.tail = dsaSmooth((u - 0.26) / 0.74); jet.w = 30;
        fx.ribbon(jetF, jet);
        jet.w = 22;
        fx.ribbon(jetB, jet);
        fx.light(x, y, 130, pal.glow, 0.16 * (1 - u) * (1 - u));
      });
    }
  }, {
    name: "Stone Skin Shockwave",
    banner: "STONE BREATHING \u00b7 STONE SKIN SHOCKWAVE",
    ms: 950,
    pal: DSA_STONE,
    decal: "cracks",
    dash: { ghosts: 5 },
    impact: { at: 0.46, power: 1.25 },
    /* The finisher, and the only stone form with no weapon in it: the floor itself. Hairline cracks
       creep out from under the square while a glow gathers beneath it; then the pulse, and the cracks
       tear outwards all at once, lit from below, with a ring of dust rolling off the square along the
       floor and a second, smaller pulse behind the first. */
    run: function (fx) {
      var pal = fx.pal, L = fx.L, x = fx.at.x, y = fx.at.y, turn = fx.rng() * DSA_TAU, mains = [], twigs = [], i, a, len, b;
      // a crack is a dark split in the floor with the fire showing down inside it, so the body is near
      // black and only the thin core carries the heat. The core is written dark: a pale one, added to
      // again by the light layer, turns the crack into a bolt of lightning.
      var crack = { w: 11, taper: "spike", sharp: true, layer: "back", head: 0, tail: 0, glow: DSA_FISSURE, core: DSA_VEIN, coreW: 0.24, aura: 0.12, flecks: 2, dry: false, alpha: 1, seed: 61 };
      var pulse = { w: 14, u: 0, alpha: 1, seed: 62, layer: "back", segs: 6, glow: DSA_RING_A, core: DSA_RING_A2 };
      var grey = [DSA_ROCK, DSA_ROCK_DARK, DSA_ROCK_LIT];
      var pebbles = { spread: DSA_TAU, speed: [20, 70], life: [300, 480], size: [2.5, 4.5], color: grey, color2: DSA_DUST, vz: [80, 150], bounce: 0.4, dust: true };
      var slabs = { spread: DSA_TAU, speed: [110, 320], life: [520, 820], size: [5, 10], color: grey, color2: DSA_DUST, vz: [130, 280], bounce: 0.45, dust: true };
      var rocks = { spread: DSA_TAU, speed: [140, 300], life: [440, 640], size: [9, 13], color: grey, color2: DSA_DUST, vz: [170, 290], bounce: 0.4, dust: true, sub: DSA_GRIT, die: DSA_CHIPS };
      var sparks = { spread: DSA_TAU, speed: [200, 520], life: [140, 300], size: [1.8, 3.2], color: [pal.core, pal.hot, pal.glow], glow: true };
      for (i = 0; i < 6; i++) {
        a = turn + (i + (fx.rng() - 0.5) * 0.5) / 6 * DSA_TAU; len = 118 + fx.rng() * 44;
        mains.push(vfxJag(x + Math.cos(a) * 6, y + Math.sin(a) * 6, x + Math.cos(a) * len, y + Math.sin(a) * len, 13, 6, fx.rng));
        vfxPathPoint(mains[i], 0.42 + fx.rng() * 0.16, dsaPt);
        b = a + (fx.rng() < 0.5 ? -1 : 1) * (0.6 + fx.rng() * 0.4); len = 44 + fx.rng() * 30;
        twigs.push(vfxJag(dsaPt[0], dsaPt[1], dsaPt[0] + Math.cos(b) * len, dsaPt[1] + Math.sin(b) * len, 7, 3, fx.rng));
      }
      var web = function (head, twig, alpha, wide) {
        var k;
        crack.alpha = alpha;
        for (k = 0; k < 6; k++) {
          if (twig > 0.03) { crack.head = twig; crack.w = wide * 0.6; crack.seed = 71 + k; fx.ribbon(twigs[k], crack); }
          crack.head = head * (0.86 + 0.14 * ((k * 5) % 3) / 2); crack.w = wide; crack.seed = 61 + k;
          fx.ribbon(mains[k], crack);
        }
      };
      // the build: the floor gives a little, again and again, before it gives altogether
      fx.span(0.14, 0.46, function (u) {
        crack.core = DSA_VEIN; crack.coreW = 0.24;
        web(0.05 + 0.27 * u * u, 0, 1, 7);
        fx.light(x, y, 70 + 50 * u, pal.glow, 0.1 + 0.24 * u * u);
      });
      fx.at2(0.24, function () { fx.emit("shard", x, y, 3, pebbles); if (!fx.reduced) fx.shake(1.5); });
      fx.at2(0.33, function () { fx.emit("shard", x, y, 4, pebbles); if (!fx.reduced) fx.shake(2); });
      fx.at2(0.4, function () { fx.emit("shard", x, y, 5, pebbles); if (!fx.reduced) fx.shake(2.5); });
      fx.at2(0.46, function () {
        fx.emit("shard", x, y, 16, slabs);
        fx.emit("shard", x, y, 5, rocks);
        fx.emit("spark", x, y, 16, sparks);
      });
      fx.span(0.46, 1.12, function (u) {
        var v;
        // the cracks cool as they go: yellow-hot for the frames of the pulse, then amber, then the dull
        // red of the scar that stays
        crack.core = u < 0.1 ? DSA_VEIN_HOT : u < 0.46 ? DSA_VEIN : DSA_VEIN_COOL;
        crack.coreW = 0.32 - 0.12 * dsaSmooth((u - 0.05) / 0.3);
        web(0.32 + 0.68 * dsaOut(u / 0.14), dsaOut((u - 0.05) / 0.16), 1 - dsaSmooth((u - 0.55) / 0.45), 7 + 7 * dsaOut(u / 0.1));
        v = u / 0.5;
        if (v < 1) { pulse.glow = DSA_RING_A; pulse.core = DSA_RING_A2; pulse.u = v; pulse.alpha = Math.pow(1 - v, 1.2); pulse.w = 16 * (1 - v) + 3; pulse.seed = 62; fx.ring(x, y, 24 + 178 * dsaOut(v), pulse); }
        v = (u - 0.26) / 0.54;
        if (v > 0 && v < 1) { pulse.glow = DSA_RING_B; pulse.core = DSA_RING_B2; pulse.u = v; pulse.alpha = 0.8 * Math.pow(1 - v, 1.3); pulse.w = 11 * (1 - v) + 2; pulse.seed = 63; fx.ring(x, y, 20 + 128 * dsaOut(v), pulse); }
        // the dust rolls along the floor: it is drawn under the pieces, which stand in it
        v = u / 0.94;
        if (v < 1) dsaDustRing(L.back, x, y, 40 + 104 * dsaOut(v / 0.7), 13 + 11 * dsaOut(v / 0.5), 13, dsaSmooth((v - 0.28) / 0.72), turn);
        fx.light(x, y, 150, pal.glow, 0.4 * (1 - u) * (1 - u) * (1 - u));
      });
    }
  }]);

  /* ---------- r1: Kyojuro Rengoku, Flame Breathing ---------- */
  vfxAbilities("demon-slayer", "r1", [{
    name: "First Form: Unknowing Fire",
    banner: "FLAME BREATHING \u00b7 1ST FORM: UNKNOWING FIRE",
    ms: 740,
    pal: DSA_FLAME,
    decal: "scorch",
    dash: { ghosts: 5 },
    impact: { at: 0.38, power: 1 },
    /* The quick one: a single flat beam of fire along the line of the dash, there in a tenth of a
       second and through the square before the eye has caught up. Flames stand up along it where it
       passed and lean back the way it came; then it burns away from the far end, and the square is
       left in a burst of flame. */
    run: function (fx) {
      var pal = fx.pal, L = fx.L, x = fx.at.x, y = fx.at.y, dx = fx.dir.x, dy = fx.dir.y, ang = fx.ang, back = Math.max(170, Math.min(400, fx.dist + 20)), len = back + 92, step = 36, now = 0;
      var beamP = vfxLine(x - dx * back, y - dy * back, x + dx * 92, y + dy * 92, 20);
      var beam = { w: 44, taper: "blade", head: 0, tail: 0, hot: DSA_BLAZE, coreW: 0.18, aura: 0.2, flecks: 8, step: step, motif: null, seed: 81 };
      var lick = { ink: pal.ink, glow: DSA_FIRE.body, hot: DSA_FIRE.mid, core: DSA_FIRE.heart, alpha: 1, seed: 1 };
      var burst = { ink: pal.ink, glow: DSA_PYRE.body, hot: DSA_PYRE.mid, core: DSA_PYRE.heart, alpha: 1, seed: 1 };
      var hot = [pal.hot, pal.glow, pal.alt];
      var trail = { dir: ang + Math.PI, spread: 1.2, speed: [30, 140], life: [380, 700], size: [2.4, 4.4], color: hot, curl: 0.7, glow: true, trail: 6, die: DSA_SOOT };
      var embers = { dir: ang, spread: 2.4, speed: [120, 420], life: [420, 760], size: [2.6, 5], color: hot, vz: [30, 120], curl: 0.5, glow: true, trail: 6, sub: DSA_GLINT, die: DSA_SOOT };
      var sparks = { dir: ang, spread: 1.2, speed: [300, 700], life: [130, 280], size: [1.8, 3.4], color: [pal.core, pal.hot], glow: true, stretch: 1.4 };
      var fire = { dir: ang, spread: 3.2, speed: [60, 220], life: [300, 520], size: [16, 28], color: pal.glow, color2: pal.alt, ink: pal.ink, die: DSA_CINDER };
      // a flame for every stretch of the beam, lit as the head goes by and leaning back along the way it came
      beam.motif = function (M, mx, my, a, i) {
        var f = (i + 0.5) * step / len, lit = 0.34 * (1 - Math.pow(1 - (f < 1 ? f : 1), 0.3333)), u = (now - lit) / 0.5, side = i % 2 ? 1 : -1, k = ((i * 5 + 2) % 7) / 7;
        if (u <= 0 || u >= 1) return;
        lick.seed = 3 + i;
        vfxFlameTongue(M, mx - dy * side * 9, my + dx * side * 9, 40 + 22 * k, 19 + 5 * k, dsaLean(a + Math.PI + side * (0.75 + 0.3 * k)), u, lick);
      };
      fx.span(0.12, 0.84, function (u) {
        now = u;
        beam.head = dsaOut(u / 0.34); beam.tail = dsaSmooth((u - 0.4) / 0.6); beam.w = 44 - 12 * dsaSmooth((u - 0.4) / 0.6);
        fx.ribbon(beamP, beam);
      });
      fx.at2(0.2, function () { fx.emit("ember", x - dx * back * 0.7, y - dy * back * 0.7, 6, trail); });
      fx.at2(0.27, function () { fx.emit("ember", x - dx * back * 0.35, y - dy * back * 0.35, 6, trail); });
      fx.at2(0.38, function () {
        fx.emit("flame", x, y, 9, fire);
        fx.emit("ember", x, y, 20, embers);
        fx.emit("spark", x + dx * 30, y + dy * 30, 18, sparks);
        fx.emit("ember", x - dx * 60, y - dy * 60, 5, trail);
      });
      // the square goes up: five tongues of flame fanned round the far side of the hit
      fx.span(0.38, 1, function (u) {
        var k, a;
        for (k = 0; k < 5; k++) {
          a = ang + (k - 2) * 0.62;
          burst.seed = 20 + k;
          vfxFlameTongue(L, x + Math.cos(a) * 22, y + Math.sin(a) * 22, 84 - 10 * Math.abs(k - 2), 34, dsaLean(a), dsaUnit(u * 1.04 - 0.02 * Math.abs(k - 2)), burst);
        }
        fx.light(x, y, 150, pal.glow, 0.3 * (1 - u) * (1 - u));
      });
    }
  }, {
    name: "Second Form: Rising Scorching Sun",
    banner: "FLAME BREATHING \u00b7 2ND FORM: RISING SCORCHING SUN",
    ms: 880,
    pal: DSA_FLAME,
    decal: "scorch",
    dash: { ghosts: 4 },
    impact: { at: 0.58, power: 1.1 },
    /* The one that builds. The blade is drawn from low to high in one huge upright crescent that has
       the square in its belly, slowly at first; flames climb off its outer edge as it passes, all of
       them rising. At the top of the stroke a sun stands on the square behind the piece, and sets again. */
    run: function (fx) {
      var pal = fx.pal, L = fx.L, x = fx.at.x, y = fx.at.y, dx = fx.dir.x, R = 118, step = 40, now = 0, i, a, n;
      /* The crescent stands upright on the screen whichever way the capture ran, and is always drawn
         from low to high: that is what makes it a rising sun and not one more sideways cut. Its hollow
         faces the side the blow came from. After a capture straight up or down a file it faces the
         middle of the board, and on a rim file it stands a little further in, so the stroke is not
         drawn off the board. On the first and last ranks the whole arc is moved up or down until it
         fits; it still runs through the square. */
      var h = Math.abs(dx) > 0.3 ? (dx > 0 ? -1 : 1) : (x < 400 ? 1 : -1), over = x < 100 || x > 700 ? -6 : 14;
      var cx = x + h * (R - over), cy = Math.max(R + 8, Math.min(796 - R, y + 8)), mid = h > 0 ? Math.PI : 0;
      var arcP = vfxArc(cx, cy, R, mid - 1.45 * h, mid + 1.7 * h, 40), len = R * 3.15;
      var arc = { w: 56, taper: "crescent", head: 0, tail: 0, hot: DSA_BLAZE, coreW: 0.18, aura: 0.2, flecks: 9, step: step, motif: null, seed: 91 };
      var lick = { ink: pal.ink, glow: DSA_FIRE.body, hot: DSA_FIRE.mid, core: DSA_FIRE.heart, alpha: 1, seed: 1 };
      var hot = [pal.hot, pal.glow, pal.alt];
      var gather = { dir: 0, spread: 0.5, speed: [150, 300], life: [200, 320], size: [2.4, 4], color: hot, curl: 0.4, glow: true, trail: 6 };
      var rise = { dir: -Math.PI / 2, spread: 1.3, speed: [40, 150], life: [480, 820], size: [2.6, 5], color: hot, vz: [40, 120], curl: 0.8, glow: true, trail: 6, sub: DSA_GLINT, die: DSA_SOOT };
      var sparks = { dir: -Math.PI / 2, spread: 1.7, speed: [260, 640], life: [130, 280], size: [1.8, 3.4], color: [pal.core, pal.hot], glow: true };
      var fire = { dir: -Math.PI / 2, spread: 2.2, speed: [50, 170], life: [320, 540], size: [15, 26], color: pal.glow, color2: pal.alt, ink: pal.ink, die: DSA_CINDER };
      var sx = arcP[0], sy = arcP[1], out = x < 100 || x > 700 ? 0.12 : 0.7;      // on a rim file the flames climb straight up, not out over the rim
      arc.motif = function (M, mx, my, a2, i2) {
        var f = (i2 + 0.5) * step / len, lit = 0.12 + 0.36 * f, u = (now - lit) / 0.38, k = ((i2 * 3 + 1) % 5) / 5, ox = mx - cx, oy = my - cy, d = Math.sqrt(ox * ox + oy * oy) || 1;
        if (u <= 0 || u >= 1) return;
        ox /= d; oy /= d;
        lick.seed = 5 + i2;
        // out from the arc, and up: every flame of this form rises
        vfxFlameTongue(M, mx + ox * 15, my + oy * 15, 50 + 26 * k, 24 + 6 * k, Math.atan2(ox * out, -(oy * out - 0.75)), u, lick);
      };
      // the breath before: sparks drawn in to where the blade starts, low
      fx.at2(0.16, function () {
        n = fx.n(7);
        for (i = 0; i < n; i++) {
          a = fx.rng() * DSA_TAU; gather.dir = a + Math.PI;
          fx.emit("wisp", sx + Math.cos(a) * 62, sy + Math.sin(a) * 62, 1, gather);
        }
      });
      fx.span(0.16, 0.34, function (u) { fx.light(sx, sy, 60 + 40 * u, pal.glow, 0.3 * u); });
      fx.span(0.24, 1, function (u) {
        var e = u / 0.46;
        now = u;
        // it burns away from the foot, each stretch as its flame goes out, and thins as it goes: no stub is left hanging at the top
        arc.head = e < 1 ? e * e * (3 - 2 * e) * (0.4 + 0.6 * e) : 1; arc.tail = dsaUnit((u - 0.46) / 0.38);
        arc.w = 56 - 30 * dsaSmooth((u - 0.5) / 0.34);
        if (arc.tail < 1) fx.ribbon(arcP, arc);
      });
      fx.at2(0.42, function () { vfxPathPoint(arcP, 0.36, dsaPt); fx.emit("ember", dsaPt[0], dsaPt[1], 7, rise); });
      fx.at2(0.58, function () {
        fx.emit("ember", x, y, 16, rise);
        fx.emit("spark", x, y, 18, sparks);
        fx.emit("flame", x, y - 10, 7, fire);
      });
      fx.at2(0.74, function () { fx.emit("ember", x, y - 30, 8, rise); });
      // the sun: up in a few frames, turning slowly, then down to a point
      fx.span(0.56, 1.06, function (u) {
        var up = dsaPop(u / 0.2), down = 1 - dsaSmooth((u - 0.62) / 0.38);
        dsaSun(L, x, y, 37 * up * (0.35 + 0.65 * down), 0.5 + u * 0.9 * h, 46 * dsaSmooth((u - 0.04) / 0.16) * down, 1);
        fx.light(x, y, 150, pal.glow, 0.2 * down * dsaUnit(u * 8));
      });
    }
  }, {
    name: "Fourth Form: Blooming Flame Undulation",
    banner: "FLAME BREATHING \u00b7 4TH FORM: BLOOMING FLAME UNDULATION",
    ms: 900,
    pal: DSA_FLAME,
    decal: "scorch",
    dash: { ghosts: 4 },
    impact: { at: 0.56, power: 1 },
    /* The one in beats. A lotus of fire opens round the square one ring of petals at a time, each ring
       larger than the last and turning against it, while two arms of flame wind outwards through them;
       a wave runs round the petals so the whole shield heaves. On the fourth beat it bursts. */
    run: function (fx) {
      var pal = fx.pal, L = fx.L, x = fx.at.x, y = fx.at.y, s = fx.side === "w" ? 1 : -1, a0 = fx.ang + Math.PI;
      var armA = vfxSpiral(x, y, 14, 146, a0, 1.3 * s, 44), armB = vfxSpiral(x, y, 14, 146, a0 + Math.PI, 1.3 * s, 44);
      var arm = { w: 17, taper: "wave", head: 0, tail: 0, hot: pal.hot, coreW: 0.3, aura: 0.36, flecks: 5, seed: 101 };
      var hot = [pal.hot, pal.glow, pal.alt];
      var bud = { spread: DSA_TAU, speed: [40, 130], life: [300, 520], size: [2.2, 4], color: hot, curl: 0.9, glow: true, trail: 6 };
      var embers = { spread: DSA_TAU, speed: [140, 380], life: [460, 820], size: [2.6, 5], color: hot, vz: [20, 90], curl: 0.9, glow: true, trail: 7, sub: DSA_GLINT, die: DSA_SOOT };
      var fire = { spread: DSA_TAU, speed: [150, 330], life: [300, 500], size: [14, 24], color: pal.glow, color2: pal.alt, ink: pal.ink, drag: 2.6, die: DSA_CINDER };
      var sparks = { spread: DSA_TAU, speed: [260, 620], life: [130, 280], size: [1.8, 3.2], color: [pal.core, pal.hot], glow: true };
      // one ring: when it opens, between which radii, how many petals, which way it turns
      var ring = function (p, back, open, r0, r1, n, spin) {
        var up = dsaPop((p - open) / 0.11), v = (p - 0.56) / 0.26, out = v > 0 ? dsaOut(v) : 0;
        if (up <= 0 || v >= 1) return;
        dsaLotus(L, back, x, y, r0 + 30 * out, r0 + (r1 - r0) * up + 62 * out, n, a0 + spin * (p - open) * 3.4, spin * (0.2 + 0.5 * out), 1 - dsaSmooth(v), 0.1, p * 30, 1);
      };
      fx.span(0.18, 0.84, function () {
        var p = fx.p;
        ring(p, true, 0.2, 24, 62, 7, s);
        ring(p, false, 0.31, 56, 102, 10, -s);
        ring(p, false, 0.42, 92, 142, 13, s);
      });
      fx.span(0.2, 0.8, function (u) {
        arm.head = dsaSmooth(u / 0.58); arm.tail = dsaSmooth((u - 0.3) / 0.7); arm.seed = 101;
        fx.ribbon(armA, arm);
        arm.seed = 102;
        fx.ribbon(armB, arm);
        fx.light(x, y, 140, pal.glow, 0.22 * dsaSmooth(u / 0.3) * (1 - u));
      });
      fx.at2(0.2, function () { fx.emit("ember", x, y, 5, bud); });
      fx.at2(0.31, function () { fx.emit("ember", x, y, 6, bud); });
      fx.at2(0.42, function () { fx.emit("ember", x, y, 7, bud); });
      fx.at2(0.56, function () {
        fx.emit("flame", x, y, 12, fire);
        fx.emit("ember", x, y, 24, embers);
        fx.emit("spark", x, y, 18, sparks);
      });
    }
  }, {
    name: "Ninth Form: Rengoku",
    banner: "FLAME BREATHING \u00b7 9TH FORM: RENGOKU",
    ms: 950,
    pal: DSA_FLAME,
    decal: "scorch",
    dash: { ghosts: 5 },
    impact: { at: 0.62, power: 1.3 },
    /* The finisher. A dragon of flame comes down the line of the capture, winding from side to side,
       its jaws opening wider the nearer it gets; they shut on the square. What is left of it is a fire
       that swallows the square, and under the fire the crater. */
    run: function (fx) {
      var pal = fx.pal, L = fx.L, x = fx.at.x, y = fx.at.y, ang = fx.ang, s = fx.side === "w" ? 1 : -1, step = 34, hAt = 0, i;
      /* Where it comes from: down the line of the capture, from a little behind where the piece stood.
         A capture made with its back to the rim leaves no room there, and a dragon that ran in from
         off the board would not be seen until it struck: then the run-up is turned towards the middle
         of the board, a little at a time, until it has room. Its far end is also kept clear of the
         rim, so that along a rim file the winding body is not cut in half. */
      var back = Math.max(250, Math.min(390, fx.dist + 70)), appr = ang, room = dsaRoom(x, y, ang), turn = dsaTurn(x, y, ang);
      for (i = 1; i <= 5 && room < 210; i++) { appr = ang + turn * i * 0.3; room = dsaRoom(x, y, appr); }
      if (back > room) back = room;
      var ax = Math.cos(appr), ay = Math.sin(appr), sx = dsaInside(x - ax * back), sy = dsaInside(y - ay * back), ex = x - ax * 50, ey = y - ay * 50;
      var len = Math.sqrt((ex - sx) * (ex - sx) + (ey - sy) * (ey - sy)) || 1;
      var runP = vfxWave(sx, sy, ex, ey, 36 * s, Math.max(1.2, len / 190), 0.6, 44);
      var body = { w: 46, taper: DSA_NECK, head: 0, tail: 0, hot: DSA_BLAZE, coreW: 0.14, aura: 0.2, flecks: 8, step: step, motif: null, seed: 111 };
      var head = { kind: "dragon", size: 98, ink: pal.ink, glow: pal.glow, core: pal.core, alt: pal.hot, alpha: 1, seed: 7 };
      var lick = { ink: pal.ink, glow: DSA_FIRE.body, hot: DSA_FIRE.mid, core: DSA_FIRE.heart, alpha: 1, seed: 1 };
      var pyre = { ink: pal.ink, glow: DSA_PYRE.body, hot: DSA_PYRE.mid, core: DSA_PYRE.heart, alpha: 1, seed: 1 };
      var hot = [pal.hot, pal.glow, pal.alt];
      var wake = { dir: appr + Math.PI, spread: 1.4, speed: [30, 150], life: [380, 700], size: [2.4, 4.6], color: hot, curl: 0.8, glow: true, trail: 6, die: DSA_SOOT };
      var embers = { spread: DSA_TAU, speed: [120, 400], life: [460, 800], size: [2.6, 5.2], color: hot, vz: [40, 140], curl: 0.7, glow: true, trail: 7, sub: DSA_GLINT, die: DSA_SOOT };
      var fire = { spread: DSA_TAU, speed: [50, 200], life: [340, 560], size: [18, 32], color: pal.glow, color2: pal.alt, ink: pal.ink, die: DSA_CINDER };
      var smoke = { dir: -Math.PI / 2, spread: 1.6, speed: [14, 50], life: [480, 760], size: [16, 28], color: "#5B4741", color2: "#35241F", ink: "#1C0E0B", vz: [10, 28] };
      var sparks = { dir: appr, spread: 2.2, speed: [300, 720], life: [130, 300], size: [1.8, 3.6], color: [pal.core, pal.hot], glow: true, stretch: 1.3 };
      // the flames along its back: lit as the head passes, streaming behind
      body.motif = function (M, mx, my, a, i2) {
        var f = (i2 + 0.5) * step / len, u = (hAt - f) / 0.5, side = i2 % 2 ? 1 : -1, k = ((i2 * 5 + 1) % 7) / 7;
        if (u <= 0.02 || u >= 1 || f > hAt - 0.16) return;
        lick.seed = 9 + i2;
        vfxFlameTongue(M, mx - Math.sin(a) * side * 12, my + Math.cos(a) * side * 12, 38 + 20 * k, 20 + 5 * k, dsaLean(a + Math.PI + side * (0.6 + 0.3 * k)), 0.12 + 0.8 * u, lick);
      };
      fx.span(0.12, 0.86, function (u) {
        var v = u / 0.676, gone = dsaSmooth((u - 0.676) / 0.16);
        hAt = v < 1 ? Math.pow(v, 1.5) : 1;      // slow out of the dark, then faster and faster
        // once the jaws have shut, the body is drawn in after the head and is gone: no piece of it is left lying on the board
        body.head = hAt; body.tail = v < 1 ? Math.max(0, hAt - 0.66) : 0.34 + 0.66 * dsaOut((u - 0.676) / 0.3);
        body.w = 46 - 20 * gone;
        fx.ribbon(runP, body);
        if (gone < 1 && hAt > 0.04) {
          head.alpha = 1 - gone; head.size = 98 * (0.7 + 0.3 * dsaUnit(hAt * 4));
          vfxBeast(L, runP, hAt, head);
        }
      });
      fx.at2(0.26, function () { vfxPathPoint(runP, 0.2, dsaPt); fx.emit("ember", dsaPt[0], dsaPt[1], 6, wake); });
      fx.at2(0.4, function () { vfxPathPoint(runP, 0.45, dsaPt); fx.emit("ember", dsaPt[0], dsaPt[1], 6, wake); });
      fx.at2(0.52, function () { vfxPathPoint(runP, 0.72, dsaPt); fx.emit("ember", dsaPt[0], dsaPt[1], 7, wake); });
      fx.at2(0.62, function () {
        fx.emit("flame", x, y, 8, fire);
        fx.emit("ember", x, y, 26, embers);
        fx.emit("spark", x, y, 22, sparks);
        if (!fx.reduced) fx.shake(4);
      });
      fx.at2(0.8, function () { fx.emit("smoke", x, y - 6, 5, smoke); fx.emit("ember", x, y, 8, embers); });
      // the square is swallowed: a pyre of five tongues, the middle one tallest, the outer ones leaning away.
      // They stand apart at the foot: tongues that stand in one another add their light up to a white blot.
      fx.span(0.62, 1.12, function (u) {
        var k, side, far;
        for (k = 0; k < 5; k++) {
          side = k - 2; far = side < 0 ? -side : side; pyre.seed = 30 + k;
          vfxFlameTongue(L, x + side * 25, y + 36 - far * 7, 130 - 30 * far, 40 - 6 * far, side * 0.3, dsaUnit(u * 1.05 - 0.03 * far), pyre);
        }
        fx.light(x, y - 10, 170, pal.glow, 0.3 * (1 - u) * dsaUnit(u * 10));
      });
    }
  }]);
}
