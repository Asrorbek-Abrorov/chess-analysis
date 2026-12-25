"use strict";
/* ---------- Twelve Kizuki: techniques, part A ----------
   The capture techniques of three pieces: the pawns (Lesser Demon, one quick rake of the claws), the
   king (Muzan Kibutsuji, four forms in black, arterial crimson and bone) and the queen (Kokushibo,
   Moon Breathing, four forms in deep violet with pale gold crescent moons). The engine in
   js/core/vfx-core.js plays the dash, the impact and the scar of every technique; what is written here
   is only the part in between.

   How each form is built, so the next one added keeps to it:
   - Paths and option objects are made once, when the technique starts. The callbacks that run on every
     frame only change numbers in them. The few shapes that really move (a bramble snapping shut, a
     crescent falling) are written again each frame into arrays made once, in place.
   - Every shape is laid out from the direction of the capture, so it reads the same for White and for
     Black, from any side, over one square or over seven.
   - The four forms of a piece differ in shape and in rhythm: one is quick, one builds, one comes in
     beats, one is the big finish. The engine's impact is set to the peak of each.
   - Demons are dark: the ink edge and a near-black body carry the shape, crimson and gold are the
     accents. Whatever a brush lays on the light layer is added about twice more by the bloom, so a
     stroke's share of light (aura) is kept low and only a thin core is pale.
   - With reduced motion nothing shakes, dims or flickers; the clean strokes stay.
   Every name of this file's own starts with kza or KZA_, because the ability files of two armies share
   one page. */
var KZA_TAU = Math.PI * 2;
// ink dark and a little tinted, glow saturated, core near white, hot and alt for the accents
var KZA_CLAW = { ink: "#1A0508", glow: "#A80F1C", core: "#FFD9CF", hot: "#E0352E", alt: "#5E0810" };
var KZA_KING = { ink: "#0B0406", glow: "#B40F20", core: "#F3EADB", hot: "#E23A36", alt: "#3A0611" };
var KZA_MOON = { ink: "#140A2C", glow: "#6436C8", core: "#EAF1FF", hot: "#EED98E", alt: "#A489F5" };
// Tones the palettes have no name for. Flesh and black blood are the bodies of Muzan's strokes; the
// ring and vein tones are written darker than they are meant to look, because rings and cores are
// also laid on the light layer.
var KZA_FLESH = "#74141F", KZA_BLACK = "#26060B", KZA_GORE = "#93101C", KZA_BLOOD = "#C21A28", KZA_THORN = "#7C0E18", KZA_BONE = "#EADFCB", KZA_CLOT = "#3C0409";
var KZA_RING_A = "#48080F", KZA_RING_A2 = "#5E0C14", KZA_RING_B = "#2E060B", KZA_RING_B2 = "#3E080E";
var KZA_VEIN_HOT = "#8E1620", KZA_VEIN = "#5C0C14", KZA_VEIN_COOL = "#36070C", KZA_FISSURE = "#120304";
var KZA_ROCK = "#4A3F44", KZA_ROCK_DARK = "#231A1E", KZA_ROCK_LIT = "#7C6E72", KZA_ASH = "#8D7F80", KZA_ASH_SH = "#5B4E50";
var KZA_GOLD = "#E6C766", KZA_GOLD_DEEP = "#8A7430", KZA_VIOLET = "#4A25AE", KZA_LILAC = "#7A54E0", KZA_NIGHT = "#2C1670", KZA_DUSK = "#1B0F33", KZA_MOONDUST = "#B9B0D6", KZA_MOONDUST_SH = "#7F76A4";
var KZA_RAKE = [0.16, 0.7];             // a claw: bites at once, then draws out to a long point
var KZA_WHIP = [0.08, 0.8];             // thick at the hand, thin all the way to the tip
var KZA_VINE = [0.1, 0.62];
var KZA_NEEDLE = [0.7, 0.25];
var KZA_SLIVER = [0.5, 0.5];
var kzaPt = [0, 0, 0];                  // where vfxPathPoint writes

/* What particles throw off in flight and leave when they die. Each of these objects holds one of the
   particle engine's 128 rows for as long as its particles live, so they are made once, here. */
var KZA_GRIT = { kind: "dust", every: 60, n: 1, o: { speed: [6, 24], life: [200, 340], size: [5, 9], color: KZA_ASH, color2: KZA_ASH_SH, spread: 1.2, layer: "back" } };
var KZA_CHIPS = { kind: "shard", n: 2, o: { speed: [50, 130], life: [300, 480], size: [3, 5.5], color: [KZA_ROCK, KZA_ROCK_DARK], color2: KZA_ASH, vz: [70, 150], spread: KZA_TAU, bounce: 0.35, dust: true } };

/* ---------- small things ---------- */
function kzaUnit(v) { return v > 0 ? (v < 1 ? v : 1) : 0; }
function kzaSmooth(v) { v = kzaUnit(v); return v * v * (3 - 2 * v); }
// Fast at first, then settling: a stroke of the arm.
function kzaOut(v) { v = 1 - kzaUnit(v); return 1 - v * v * v; }
// Slow at first, then away: a thing that gathers itself.
function kzaIn(v) { v = kzaUnit(v); return v * v * v; }
// Lands a little past the mark and comes back: a thing that pops open.
function kzaPop(v) { if (!(v > 0)) return 0; if (v >= 1) return 1; v -= 1; return 1 + 2.70158 * v * v * v + 1.70158 * v * v; }
// A point given in the frame of the capture: f along the way the piece travelled, s to its right.
function kzaX(fx, f, s) { return fx.at.x + fx.dir.x * f - fx.dir.y * s; }
function kzaY(fx, f, s) { return fx.at.y + fx.dir.y * f + fx.dir.x * s; }
// A smooth path through points given in that frame, as a flat list f0, s0, f1, s1 and so on.
function kzaLocal(fx, pts, n) {
  var out = [], i;
  for (i = 0; i + 1 < pts.length; i += 2) out.push(kzaX(fx, pts[i], pts[i + 1]), kzaY(fx, pts[i], pts[i + 1]));
  return vfxCurve(out, n);
}
function kzaLen(p) {
  var s = 0, i, dx, dy;
  for (i = 2; i < p.length; i += 2) { dx = p[i] - p[i - 2]; dy = p[i + 1] - p[i - 1]; s += Math.sqrt(dx * dx + dy * dy); }
  return s;
}
// A place off the board is brought to its rim.
function kzaInB(v) { return v < 20 ? 20 : v > 780 ? 780 : v; }
// How far behind x, y something heading the way a can start and still be on the board.
function kzaRoom(x, y, a) {
  var c = Math.cos(a), s = Math.sin(a), tx = c > 0.001 ? (x - 20) / c : c < -0.001 ? (x - 780) / c : 4000, ty = s > 0.001 ? (y - 20) / s : s < -0.001 ? (y - 780) / s : 4000;
  return tx < ty ? tx : ty;
}
// An arc and a straight line written into paths that already exist: for shapes that move from frame to frame.
function kzaArcInto(out, cx, cy, r, a0, a1) {
  var n = (out.length >> 1) - 1, i, a;
  for (i = 0; i <= n; i++) { a = a0 + (a1 - a0) * i / n; out[2 * i] = cx + Math.cos(a) * r; out[2 * i + 1] = cy + Math.sin(a) * r; }
  return out;
}
function kzaLineInto(out, ax, ay, bx, by) {
  var n = (out.length >> 1) - 1, i, t;
  for (i = 0; i <= n; i++) { t = i / n; out[2 * i] = ax + (bx - ax) * t; out[2 * i + 1] = ay + (by - ay) * t; }
  return out;
}
// One path between two others of the same length, k of the way from a to b (k may run a little past 1).
function kzaMix(out, a, b, k) {
  var i;
  for (i = 0; i < out.length; i++) out[i] = a[i] + (b[i] - a[i]) * k;
  return out;
}
// A smooth path through points given as radius and angle round x, y.
function kzaPolar(x, y, pts, n) {
  var out = [], i;
  for (i = 0; i + 1 < pts.length; i += 2) out.push(x + Math.cos(pts[i + 1]) * pts[i], y + Math.sin(pts[i + 1]) * pts[i]);
  return vfxCurve(out, n);
}

/* ---------- motifs: thorns and crescent moons ---------- */
/* What the brush is told about the stroke a motif sits on: the brush itself says only where each one
   goes. size: how long a thorn is (or the radius of a moon); w: the stroke's width; step, len, tail and
   head place the motif along the visible part, so thorns shrink towards the tip. */
var kzaMo = { size: 8, w: 14, step: 16, len: 1, tail: 0, head: 1, alpha: 1, ink: "#0B0406", body: "#93101C", lean: 0.5, every: 1 };
// A thorn: a small hooked triangle standing off the stroke, one to the left and one to the right in turn.
function kzaThorn(L, x, y, a, i) {
  var M = kzaMo, c = L.front, d = M.head - M.tail, t = d > 0.001 ? ((i + 0.5) * M.step / M.len - M.tail) / d : -1, k, side, ca, sa, nx, ny, bx, by, tx, ty, hw, ga;
  if (!c || !(t > 0.06 && t < 0.93)) return;
  k = (1 - 0.6 * t) * M.size;
  if (k < 1.6) return;
  side = i % 2 ? 1 : -1; ca = Math.cos(a); sa = Math.sin(a); nx = -sa * side; ny = ca * side;
  bx = x + nx * M.w * 0.26 * (1 - 0.6 * t); by = y + ny * M.w * 0.26 * (1 - 0.6 * t);
  tx = bx + nx * k + ca * k * M.lean; ty = by + ny * k + sa * k * M.lean; hw = k * 0.42;
  ga = c.globalAlpha; c.globalAlpha = ga * M.alpha;
  c.fillStyle = M.ink;
  c.beginPath(); c.moveTo(bx - ca * (hw + 1.6), by - sa * (hw + 1.6)); c.lineTo(tx + nx * 2.2 + ca * 1.2, ty + ny * 2.2 + sa * 1.2); c.lineTo(bx + ca * (hw + 1.6), by + sa * (hw + 1.6)); c.closePath(); c.fill();
  c.fillStyle = M.body;
  c.beginPath(); c.moveTo(bx - ca * hw, by - sa * hw); c.lineTo(tx, ty); c.lineTo(bx + ca * hw, by + sa * hw); c.closePath(); c.fill();
  c.globalAlpha = ga;
}
/* A crescent added to the open path: what is left of a disc of radius R at x, y when a disc of radius
   r2, set d towards the angle rot, is taken out of it. Its hollow faces rot, its back the other way. */
function kzaLune(c, x, y, R, d, r2, rot) {
  var k = (d * d + R * R - r2 * r2) / (2 * d), t1, t2;
  if (!(k > -R && k < R) || !(k - d > -r2 && k - d < r2)) return;
  t1 = Math.acos(k / R); t2 = Math.acos((k - d) / r2);
  c.moveTo(x + Math.cos(rot + t1) * R, y + Math.sin(rot + t1) * R);
  c.arc(x, y, R, rot + t1, rot + KZA_TAU - t1, false);
  c.arc(x + Math.cos(rot) * d, y + Math.sin(rot) * d, r2, rot - t2, rot + t2, true);
  c.closePath();
}
// A crescent-moon blade of pale gold with an ink line, r from horn to horn's circle, its back leading the way "rot + pi".
function kzaMoon(L, x, y, r, rot, alpha) {
  var c = L.front, g = L.glow, ga, op;
  if (!c || !(r > 1.4) || !(alpha > 0.02)) return;
  ga = c.globalAlpha; c.globalAlpha = ga * alpha;
  c.fillStyle = KZA_MOON.ink; c.beginPath(); kzaLune(c, x, y, r + 1.7, r * 0.4, r * 0.85 - 1.5, rot); c.fill();
  c.fillStyle = KZA_GOLD; c.beginPath(); kzaLune(c, x, y, r, r * 0.4, r * 0.85, rot); c.fill();
  c.fillStyle = KZA_MOON.hot; c.beginPath(); kzaLune(c, x, y, r * 0.96, r * 0.2, r * 0.93, rot); c.fill();
  c.globalAlpha = ga;
  if (!g) return;
  ga = g.globalAlpha; op = g.globalCompositeOperation;
  g.globalCompositeOperation = "lighter"; g.globalAlpha = ga * alpha * 0.3;
  g.fillStyle = KZA_GOLD_DEEP; g.beginPath(); kzaLune(g, x, y, r, r * 0.4, r * 0.85, rot); g.fill();
  g.globalAlpha = ga; g.globalCompositeOperation = op;
}
// Moons riding a slash: one every "every" steps, on alternate sides, backs to the front.
function kzaMoonMotif(L, x, y, a, i) {
  var M = kzaMo, d = M.head - M.tail, t = d > 0.001 ? ((i + 0.5) * M.step / M.len - M.tail) / d : -1, side, k;
  if (!(t > 0.1 && t < 0.9) || i % M.every) return;
  side = (i / M.every) % 2 ? 1 : -1; k = Math.sin(Math.PI * t);
  kzaMoon(L, x - Math.sin(a) * side * M.w * 0.46, y + Math.cos(a) * side * M.w * 0.46, M.size * (0.55 + 0.45 * k), a + Math.PI + side * 0.5, M.alpha);
}
/* The crescents a slash sheds: small moon blades that leave it, turn as they fly and thin away. They are
   not particles (no particle has this shape): a handful of numbers a technique fills in when it starts,
   and one loop that draws those whose moment it is. p0 and life are in shares of the play. */
function kzaShedMake() { return { n: 0, x: [], y: [], ux: [], uy: [], r: [], rot: [], spin: [], p0: [], life: [] }; }
function kzaShedAdd(S, x, y, ang, far, r, p0, life, spin) {
  S.x.push(x); S.y.push(y); S.ux.push(Math.cos(ang) * far); S.uy.push(Math.sin(ang) * far); S.r.push(r); S.rot.push(ang + Math.PI); S.spin.push(spin); S.p0.push(p0); S.life.push(life); S.n++;
}
function kzaShedDraw(L, S, p) {
  var i, d, e;
  for (i = 0; i < S.n; i++) {
    d = (p - S.p0[i]) / S.life[i];
    if (!(d > 0 && d < 1)) continue;
    e = 1 - (1 - d) * (1 - d);
    kzaMoon(L, S.x[i] + S.ux[i] * e, S.y[i] + S.uy[i] * e, S.r[i] * (0.5 + 0.5 * kzaUnit(d * 5)) * (d > 0.6 ? 1 - 0.5 * (d - 0.6) / 0.4 : 1), S.rot[i] + S.spin[i] * d, d > 0.6 ? (1 - d) / 0.4 : 1);
  }
}
// The shadow a thing in the air throws on the board: a dark oval on the ground layer.
function kzaShadow(L, x, y, rx, ry, alpha) {
  var c = L.back, ga;
  if (!c || !(alpha > 0.01) || !(rx > 0.5)) return;
  ga = c.globalAlpha; c.globalAlpha = ga * alpha; c.fillStyle = "#06030A";
  c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, KZA_TAU); c.fill();
  c.globalAlpha = ga;
}

if (typeof vfxAbilities === "function") {
  /* ---------- p: Lesser Demon ---------- */
  vfxAbilities("kizuki", "p", [{
    name: "Rending Claws",
    banner: "TWELVE KIZUKI \u00b7 RENDING CLAWS",
    ms: 420,
    pal: KZA_CLAW,
    decal: null,                        // the rake has a direction, so the scar is stamped by hand at the hit
    dash: { ghosts: 3 },
    impact: { at: 0.42, power: 0.8 },
    /* A pawn takes often, so this is one swipe and nothing more: three claws drawn slantwise across the
       square a finger apart, the middle one a little ahead, each biting at once and drawing out to a
       point; a short fan of dark-red flecks off the far end. */
    run: function (fx) {
      var pal = fx.pal, x = fx.at.x, y = fx.at.y, s = fx.side === "w" ? 1 : -1, ra, rx, ry, nx, ny, rakes = [], i, off, lead;
      // on a rim square the rake is turned the other way, so that its long end is drawn on the board
      if (kzaRoom(x, y, fx.ang + 0.95 * s + Math.PI) < 74) s = -s;
      ra = fx.ang + 0.95 * s; rx = Math.cos(ra); ry = Math.sin(ra); nx = -ry; ny = rx;
      var claw = { w: 13, taper: KZA_RAKE, head: 0, tail: 0, hot: pal.hot, coreW: 0.13, aura: 0.2, flecks: 3, dry: false, seed: 11 };
      var blood = [pal.alt, pal.glow, KZA_CLOT];
      var fan = { dir: ra, spread: 0.9, speed: [150, 420], life: [240, 420], size: [3.5, 7.5], color: blood };
      var glint = { dir: ra, spread: 1.2, speed: [240, 600], life: [110, 230], size: [1.8, 3.2], color: [pal.core, pal.hot, pal.glow], stretch: 1.8, glow: true };
      var scar = { rot: ra, size: 86, alpha: 0.85, life: 1500 };
      for (i = 0; i < 3; i++) {
        off = (i - 1) * 25; lead = (1 - Math.abs(i - 1)) * 12;
        rakes.push(vfxCurve([x - rx * (58 + lead) + nx * off * 0.8 - nx * 6 * s, y - ry * (58 + lead) + ny * off * 0.8 - ny * 6 * s,
          x + rx * 4 + nx * (off + 5 * s), y + ry * 4 + ny * (off + 5 * s),
          x + rx * (64 + lead) + nx * off * 1.12 - nx * 4 * s, y + ry * (64 + lead) + ny * off * 1.12 - ny * 4 * s], 14));
      }
      fx.span(0.1, 0.86, function () {
        var p = fx.p, k;
        for (k = 0; k < 3; k++) {
          claw.head = kzaOut((p - 0.12 - 0.03 * k) / 0.27); claw.tail = kzaSmooth((p - 0.5 - 0.03 * k) / 0.3);
          claw.w = k === 1 ? 14 : 12; claw.seed = 11 + k;
          if (claw.head > claw.tail) fx.ribbon(rakes[k], claw);
        }
        fx.light(x, y, 80, pal.glow, 0.22 * kzaUnit(1 - Math.abs(p - 0.42) / 0.25));
      });
      fx.at2(0.42, function () {
        fx.emit("fleck", x + rx * 18, y + ry * 18, 9, fan);
        fx.emit("spark", x, y, 9, glint);
        fx.decal("gouges", x, y, scar);
      });
    }
  }]);

  /* ---------- k: Muzan Kibutsuji, Demon King ---------- */
  vfxAbilities("kizuki", "k", [{
    name: "Flesh Whip Lash",
    banner: "DEMON KING \u00b7 FLESH WHIP LASH",
    ms: 800,
    pal: KZA_KING,
    decal: null,
    dash: { ghosts: 4 },
    impact: { at: 0.5, power: 1 },
    /* Three beats. Two bladed whips of flesh come in from behind on either hand in long arcs and cross
       on the square, each cracking where its tip stops; the third comes straight down the middle
       between them and lands the hit. Then all three are drawn back into the dark. */
    run: function (fx) {
      var pal = fx.pal, x = fx.at.x, y = fx.at.y, s = fx.side === "w" ? 1 : -1, ang = fx.ang, M = kzaMo;
      var back = Math.max(130, Math.min(215, fx.dist + 14)), room = kzaRoom(x, y, ang), paths, lens = [], i;
      if (back > room) back = room > 70 ? room : 70;
      paths = [
        kzaLocal(fx, [-back, 30 * s, -back * 0.52, 96 * s, -12, 16 * s, 80, -56 * s], 30),
        kzaLocal(fx, [-back, -30 * s, -back * 0.52, -96 * s, -12, -16 * s, 80, 56 * s], 30),
        vfxWave(kzaX(fx, -back, 0), kzaY(fx, -back, 0), kzaX(fx, 92, 0), kzaY(fx, 92, 0), 20 * s, 1.5, 0.4, 34)
      ];
      for (i = 0; i < 3; i++) lens.push(kzaLen(paths[i]));
      var whip = { w: 17, taper: KZA_WHIP, head: 0, tail: 0, glow: KZA_FLESH, hot: KZA_BLOOD, core: KZA_BONE, coreW: 0.1, aura: 0.16, flecks: 4, dry: false, motif: kzaThorn, step: 17, seed: 21 };
      var snap = { w: 6, u: 0, alpha: 1, segs: 5, echo: false, glow: KZA_RING_A, core: KZA_RING_A2, seed: 25 };
      var start = [0.18, 0.25, 0.37], stop = [0.34, 0.41, 0.5], away = [0.54, 0.58, 0.64], wide = [16, 16, 20];
      var tx = [paths[0][paths[0].length - 2], paths[1][paths[1].length - 2], x], ty = [paths[0][paths[0].length - 1], paths[1][paths[1].length - 1], y];
      var crack = { dir: ang, spread: 1.6, speed: [220, 520], life: [110, 230], size: [1.8, 3.2], color: [pal.core, pal.hot, pal.glow], glow: true };
      var gore = { dir: ang, spread: 1.5, speed: [90, 280], life: [360, 620], size: [3, 5.6], color: [pal.glow, pal.hot, KZA_GORE], color2: KZA_CLOT, vz: [90, 210], trail: 5, glow: false };
      var flecks = { dir: ang, spread: 2, speed: [120, 340], life: [280, 480], size: [4, 8], color: [KZA_CLOT, pal.alt, pal.ink] };
      var scar = { rot: ang };
      var lash = function (k) {
        return function () { crack.dir = ang - (k === 0 ? 0.6 : -0.6) * s; fx.emit("spark", tx[k], ty[k], 8, crack); fx.emit("fleck", tx[k], ty[k], 3, flecks); if (!fx.reduced) fx.shake(2); };
      };
      fx.span(0.18, 0.94, function () {
        var p = fx.p, k, t, v;
        for (k = 0; k < 3; k++) {
          t = (p - start[k]) / (stop[k] - start[k]);
          if (t <= 0) continue;
          whip.head = t < 1 ? Math.pow(t, 1.7) : 1;        // a whip gathers speed all the way to the crack
          whip.tail = kzaSmooth((p - away[k]) / 0.26); whip.w = wide[k]; whip.seed = 21 + k;
          if (whip.head <= whip.tail) continue;
          M.size = k === 2 ? 9 : 7.5; M.w = wide[k]; M.step = 17; M.len = lens[k]; M.tail = whip.tail; M.head = whip.head; M.alpha = 1; M.ink = pal.ink; M.body = KZA_BONE; M.lean = -0.7;
          fx.ribbon(paths[k], whip);
          v = (p - stop[k]) / 0.14;
          if (v > 0 && v < 1) { snap.u = v; snap.alpha = 1 - v; snap.seed = 25 + k; fx.ring(tx[k], ty[k], (8 + 30 * kzaOut(v)) * (k === 2 ? 1.5 : 1), snap); }
        }
        fx.light(x, y, 120, pal.glow, 0.24 * kzaUnit(1 - Math.abs(p - 0.5) / 0.3));
      });
      fx.at2(0.34, lash(0));
      fx.at2(0.41, lash(1));
      fx.at2(0.5, function () {
        crack.dir = ang; crack.spread = 2.6;
        fx.emit("spark", x, y, 22, crack);
        fx.emit("droplet", x, y, 14, gore);
        fx.emit("fleck", x, y, 8, flecks);
        fx.decal("gouges", x, y, scar);
        if (!fx.reduced) fx.shake(5);
      });
    }
  }, {
    name: "Black Blood Brambles",
    banner: "DEMON KING \u00b7 BLACK BLOOD BRAMBLES",
    ms: 900,
    pal: KZA_KING,
    decal: "ink",
    dash: { ghosts: 4 },
    impact: { at: 0.62, power: 1.1 },
    /* The one that builds. Black blood spreads under the square; six thorned vines break out of the
       floor in a ring round it, one after another, and stand curled over it like the bars of a cage.
       For a breath they only sway. Then all six snap shut on the square at once. */
    run: function (fx) {
      var pal = fx.pal, L = fx.L, x = fx.at.x, y = fx.at.y, s = fx.side === "w" ? 1 : -1, turn = fx.ang + 0.52, n = 6, open = [], shut = [], live = [], rx = [], ry = [], len = [], i, a, c, M = kzaMo;
      var vine = { w: 15, taper: KZA_VINE, head: 0, tail: 0, glow: KZA_BLACK, hot: KZA_THORN, core: false, aura: 0.14, flecks: 2, dry: false, motif: kzaThorn, step: 15, seed: 31 };
      var pool = { u: 0, ink: KZA_FISSURE, alpha: 0.82, seed: 37, layer: "back" };
      var clamp = { w: 9, u: 0, alpha: 1, segs: 6, echo: false, glow: KZA_RING_A, core: KZA_RING_A2, seed: 38, layer: "back" };
      var soil = { spread: 1.6, dir: 0, speed: [60, 190], life: [260, 440], size: [4, 8], color: [KZA_CLOT, pal.ink, pal.alt] };
      var grit = { spread: KZA_TAU, speed: [40, 130], life: [320, 520], size: [3, 5.5], color: [KZA_ROCK, KZA_ROCK_DARK], color2: KZA_ASH, vz: [80, 170], bounce: 0.4, dust: true };
      var gore = { spread: KZA_TAU, speed: [90, 300], life: [380, 660], size: [3, 6], color: [pal.glow, pal.hot, KZA_GORE], color2: KZA_CLOT, vz: [110, 250], trail: 5, glow: false };
      var sparks = { spread: KZA_TAU, speed: [220, 540], life: [120, 260], size: [1.8, 3.2], color: [pal.core, pal.hot, pal.glow], glow: true };
      var flecks = { spread: KZA_TAU, speed: [130, 360], life: [300, 520], size: [4, 9], color: [KZA_CLOT, pal.ink, pal.alt] };
      for (i = 0; i < n; i++) {
        a = turn + (i + (fx.rng() - 0.5) * 0.3) / n * KZA_TAU; c = s;
        rx.push(x + Math.cos(a) * 84); ry.push(y + Math.sin(a) * 84);
        // open: out of the floor, bowing away from the square and curling over at the tip
        open.push(kzaPolar(x, y, [84, a, 116, a + 0.24 * c, 124, a + 0.62 * c, 100, a + 0.98 * c, 78, a + 1.12 * c], 20));
        // shut: the same root, the whole vine thrown across the square and hooked into its middle
        shut.push(kzaPolar(x, y, [84, a, 74, a + 0.34 * c, 46, a + 0.6 * c, 18, a + 0.74 * c, 5, a + 2.4 * c], 20));
        live.push(open[i].slice());
        len.push(kzaLen(open[i]));
      }
      var burst = function (k) {
        return function () { soil.dir = Math.atan2(ry[k] - y, rx[k] - x); fx.emit("fleck", rx[k], ry[k], 3, soil); fx.emit("shard", rx[k], ry[k], 2, grit); if (!fx.reduced) fx.shake(1.5); };
      };
      fx.span(0.14, 1.04, function () {
        var p = fx.p, k, up, close, sway, gone = kzaSmooth((p - 0.8) / 0.22);
        pool.u = kzaOut((p - 0.14) / 0.3); pool.alpha = 0.82 * (1 - gone);
        if (pool.alpha > 0.02) vfxInk(L, x, y, 96, 16, pool);
        close = p < 0.54 ? 0 : kzaPop((p - 0.54) / 0.085);
        for (k = 0; k < n; k++) {
          up = kzaPop((p - 0.18 - 0.036 * k) / 0.13);
          if (up <= 0) continue;
          sway = fx.reduced ? 0 : 0.05 * Math.sin(p * 46 + k * 1.9) * (1 - kzaUnit(close));
          kzaMix(live[k], open[k], shut[k], close + sway);
          vine.head = up > 1 ? 1 : up; vine.tail = gone; vine.w = 15 * (up > 1 ? up : 1) * (1 - 0.72 * gone); vine.seed = 31 + k;
          if (vine.head <= vine.tail) continue;
          M.size = 9.5; M.w = vine.w; M.step = 15; M.len = len[k]; M.tail = vine.tail; M.head = vine.head; M.alpha = 1; M.ink = pal.ink; M.body = KZA_BLOOD; M.lean = 0.55;
          fx.ribbon(live[k], vine);
        }
        if (p > 0.62 && p < 0.9) { k = (p - 0.62) / 0.28; clamp.u = k; clamp.alpha = 1 - k; fx.ring(x, y, 20 + 96 * kzaOut(k), clamp); }
        fx.light(x, y, 120, pal.glow, 0.1 * kzaSmooth((p - 0.2) / 0.3) * (1 - gone) + 0.22 * kzaUnit(1 - Math.abs(p - 0.64) / 0.14));
      });
      for (i = 0; i < n; i++) fx.at2(0.18 + 0.036 * i, burst(i));
      fx.at2(0.62, function () {
        fx.emit("droplet", x, y, 18, gore);
        fx.emit("spark", x, y, 18, sparks);
        fx.emit("fleck", x, y, 10, flecks);
        if (!fx.reduced) fx.shake(5);
      });
    }
  }, {
    name: "Thorned Tentacle Barrage",
    banner: "DEMON KING \u00b7 THORNED TENTACLE BARRAGE",
    ms: 780,
    pal: KZA_KING,
    decal: "gouges",
    dash: { ghosts: 3 },
    impact: { at: 0.62, power: 1 },
    /* The one in beats. Nine thin tentacles stab in from all round, faster and faster, each gone as
       soon as it has landed and each leaving a short red cut hanging where it struck; then three thick
       ones at once, down the line of the capture, and the cuts all open together. */
    run: function (fx) {
      var pal = fx.pal, x = fx.at.x, y = fx.at.y, ang = fx.ang, s = fx.side === "w" ? 1 : -1, n = 9, lines = [], cuts = [], ex = [], ey = [], ea = [], i, th, l1, ox, oy, ca, M = kzaMo;
      var t0 = [0.19, 0.25, 0.3, 0.345, 0.385, 0.42, 0.455, 0.485, 0.51];
      var stab = { w: 7.5, taper: KZA_NEEDLE, head: 0, tail: 0, glow: KZA_FLESH, hot: pal.hot, core: KZA_BONE, coreW: 0.26, aura: 0.2, flecks: 0, dry: false, seed: 41 };
      var cut = { w: 6, taper: KZA_SLIVER, head: 1, tail: 0, glow: pal.glow, hot: pal.hot, core: pal.core, coreW: 0.3, aura: 0.3, inkW: 1.5, flecks: 0, dry: false, alpha: 1, seed: 51 };
      var heavy = { w: 15, taper: KZA_WHIP, head: 0, tail: 0, glow: KZA_FLESH, hot: KZA_BLOOD, core: KZA_BONE, coreW: 0.1, aura: 0.16, flecks: 3, dry: false, motif: kzaThorn, step: 16, seed: 61 };
      var big = [], bigLen = [], back = Math.max(120, Math.min(190, fx.dist + 10));
      var nick = { dir: 0, spread: 1.3, speed: [160, 420], life: [100, 200], size: [1.6, 2.8], color: [pal.core, pal.hot, pal.glow], glow: true };
      var drop = { dir: 0, spread: 1.2, speed: [60, 170], life: [240, 400], size: [3.5, 6.5], color: [KZA_CLOT, pal.alt, pal.glow] };
      var gore = { dir: ang, spread: 2.2, speed: [100, 320], life: [360, 640], size: [3, 6], color: [pal.glow, pal.hot, KZA_GORE], color2: KZA_CLOT, vz: [100, 240], trail: 5, glow: false };
      var sparks = { dir: ang, spread: 2.4, speed: [240, 600], life: [120, 270], size: [1.8, 3.4], color: [pal.core, pal.hot, pal.glow], glow: true };
      var land = function (k) {
        return function () { if (fx.reduced && k % 2) return; nick.dir = ea[k]; drop.dir = ea[k]; fx.emit("spark", ex[k], ey[k], 4, nick); fx.emit("fleck", ex[k], ey[k], 1, drop); };
      };
      for (i = 0; i < n; i++) {
        // each comes from a new side (the golden angle never repeats itself) and lands a little off the middle
        th = ang + 0.7 * s + i * 2.39996 * s + (fx.rng() - 0.5) * 0.4; l1 = 150 + fx.rng() * 44;
        ox = (fx.rng() - 0.5) * 34; oy = (fx.rng() - 0.5) * 34;
        ex.push(x + ox + Math.cos(th) * 8); ey.push(y + oy + Math.sin(th) * 8); ea.push(th);
        lines.push(vfxLine(kzaInB(x + ox - Math.cos(th) * l1), kzaInB(y + oy - Math.sin(th) * l1), ex[i], ey[i], 6));
        ca = th + (fx.rng() - 0.5) * 0.9;
        cuts.push(vfxLine(ex[i] - Math.cos(ca) * 24, ey[i] - Math.sin(ca) * 24, ex[i] + Math.cos(ca) * 24, ey[i] + Math.sin(ca) * 24, 5));
        fx.at2(t0[i] + 0.04, land(i));
      }
      big.push(kzaLocal(fx, [-back, 0, -back * 0.5, 6 * s, 14, 0], 16));
      big.push(kzaLocal(fx, [-back * 0.9, 74 * s, -back * 0.42, 52 * s, 10, 5 * s], 16));
      big.push(kzaLocal(fx, [-back * 0.9, -74 * s, -back * 0.42, -52 * s, 10, -5 * s], 16));
      for (i = 0; i < 3; i++) bigLen.push(kzaLen(big[i]));
      fx.span(0.18, 0.98, function () {
        var p = fx.p, k, q, open = kzaPop((p - 0.62) / 0.08), fade = 1 - kzaSmooth((p - 0.72) / 0.24);
        for (k = 0; k < n; k++) {
          if (fx.reduced && k % 2) continue;
          q = p - t0[k];
          if (q <= 0) break;
          // the cut it left: thin while the barrage goes on, torn wide open on the hit
          if (q > 0.035 && fade > 0.02) {
            cut.w = 3.4 + 6.5 * open; cut.alpha = fade; cut.seed = 51 + k; cut.tail = 0.5 - 0.5 * kzaOut((q - 0.035) / 0.05); cut.head = 1 - cut.tail;
            fx.ribbon(cuts[k], cut);
          }
          if (q < 0.2) {
            stab.head = kzaOut(q / 0.045); stab.tail = kzaSmooth((q - 0.06) / 0.13); stab.seed = 41 + k;
            if (stab.head > stab.tail) fx.ribbon(lines[k], stab);
          }
        }
        for (k = 0; k < 3; k++) {
          q = (p - 0.54) / 0.08;
          if (q <= 0) break;
          heavy.head = q < 1 ? q * q : 1; heavy.tail = kzaSmooth((p - 0.7) / 0.22); heavy.w = k ? 13 : 17; heavy.seed = 61 + k;
          if (heavy.head <= heavy.tail) continue;
          M.size = 8.5; M.w = heavy.w; M.step = 16; M.len = bigLen[k]; M.tail = heavy.tail; M.head = heavy.head; M.alpha = 1; M.ink = pal.ink; M.body = KZA_GORE; M.lean = -0.6;
          fx.ribbon(big[k], heavy);
        }
        fx.light(x, y, 110, pal.glow, 0.12 * kzaSmooth((p - 0.2) / 0.3) * fade + 0.16 * kzaUnit(1 - Math.abs(p - 0.63) / 0.12));
      });
      fx.at2(0.62, function () {
        fx.emit("spark", x, y, 22, sparks);
        fx.emit("droplet", x, y, 16, gore);
        drop.dir = ang; drop.spread = 2.6; fx.emit("fleck", x, y, 7, drop);
        if (!fx.reduced) fx.shake(5);
      });
    }
  }, {
    name: "Demon King's Shockwave",
    banner: "DEMON KING \u00b7 DEMON KING'S SHOCKWAVE",
    ms: 950,
    pal: KZA_KING,
    decal: "ink",
    dash: { ghosts: 5 },
    impact: { at: 0.56, power: 1.35 },
    /* The finisher, and the only one with no limb in it. Everything is drawn towards the square: the
       light goes, lines and blood run inwards, a black ring closes. Nothing else moves. Then one
       black-red burst: three heavy rings, the floor torn open in cracks with the red showing down
       inside them, and stone thrown up that bounces where it lands. */
    run: function (fx) {
      var pal = fx.pal, x = fx.at.x, y = fx.at.y, turn = fx.rng() * KZA_TAU, mains = [], twigs = [], i, a, len, b, clock = 0;
      var pull = { n: 24, r0: 44, r1: 200, w: 4.4, u: 0, alpha: 1, flick: fx.reduced ? 0 : 3, core: KZA_VEIN_HOT, seed: 71 };
      var noose = { w: 7, u: 0, alpha: 1, segs: 7, rot: 0, echo: false, glow: KZA_BLACK, core: false, seed: 72, layer: "back" };
      var wave = { w: 22, u: 0, alpha: 1, segs: 6, glow: KZA_RING_A, core: KZA_RING_A2, seed: 73 };
      var crack = { w: 11, taper: "spike", sharp: true, layer: "back", head: 0, tail: 0, glow: KZA_FISSURE, core: KZA_VEIN, coreW: 0.26, aura: 0.12, flecks: 2, dry: false, alpha: 1, seed: 81 };
      var suck = { dir: 0, spread: 0.2, speed: [320, 420], life: [280, 360], size: [3.2, 5.6], color: [pal.glow, KZA_GORE, KZA_CLOT], color2: KZA_CLOT, z: 0, vz: 0, grav: 0, drag: 0.3, curl: 0, trail: 8, glow: false };
      var grey = [KZA_ROCK, KZA_ROCK_DARK, KZA_ROCK_LIT];
      var slabs = { spread: KZA_TAU, speed: [130, 360], life: [560, 900], size: [5, 10], color: grey, color2: KZA_ASH, vz: [150, 310], bounce: 0.5, dust: true };
      var rocks = { spread: KZA_TAU, speed: [150, 320], life: [460, 680], size: [9, 13], color: grey, color2: KZA_ASH, vz: [180, 300], bounce: 0.42, dust: true, sub: KZA_GRIT, die: KZA_CHIPS };
      var sparks = { spread: KZA_TAU, speed: [260, 640], life: [140, 300], size: [1.8, 3.4], color: [pal.core, pal.hot, pal.glow], glow: true };
      var gore = { spread: KZA_TAU, speed: [120, 340], life: [400, 700], size: [3, 6], color: [pal.glow, pal.hot, KZA_GORE], color2: KZA_CLOT, vz: [120, 260], trail: 5, glow: false };
      var murk = { spread: KZA_TAU, speed: [30, 100], life: [460, 760], size: [18, 32], color: "#4A2A30", color2: "#2A1418", ink: pal.ink, vz: [6, 20], layer: "back" };
      for (i = 0; i < 7; i++) {
        a = turn + (i + (fx.rng() - 0.5) * 0.5) / 7 * KZA_TAU; len = 120 + fx.rng() * 48;
        mains.push(vfxJag(x + Math.cos(a) * 6, y + Math.sin(a) * 6, x + Math.cos(a) * len, y + Math.sin(a) * len, 13, 6, fx.rng));
        vfxPathPoint(mains[i], 0.4 + fx.rng() * 0.18, kzaPt);
        b = a + (fx.rng() < 0.5 ? -1 : 1) * (0.6 + fx.rng() * 0.4); len = 42 + fx.rng() * 30;
        twigs.push(vfxJag(kzaPt[0], kzaPt[1], kzaPt[0] + Math.cos(b) * len, kzaPt[1] + Math.sin(b) * len, 7, 3, fx.rng));
      }
      // the pull: no shake, no spark, nothing that is not on its way to the square
      fx.span(0.12, 0.56, function (u) {
        var v = kzaSmooth(u / 0.3), th, rr;
        if (!fx.reduced) fx.dim(0.38 * v);
        pull.u = 0.82 - 0.74 * u; pull.alpha = v * (u > 0.94 ? (1 - u) / 0.06 : 1);
        fx.speed(x, y, pull);
        noose.u = 0.5 - 0.4 * u; noose.alpha = v; noose.rot = turn + u * u * 5; noose.w = 5 + 7 * u;
        fx.ring(x, y, 168 - 136 * kzaIn(u) - 14 * u, noose);
        clock += fx.dt;
        if (clock >= 34 && u > 0.04 && u < 0.84) {
          clock = 0;
          th = fx.rng() * KZA_TAU; rr = 128 + fx.rng() * 34;
          suck.dir = th + Math.PI;
          fx.emit("droplet", x + Math.cos(th) * rr, y + Math.sin(th) * rr, 2, suck);
        }
        fx.light(x, y, 60 + 30 * u, pal.glow, 0.06 + 0.2 * u * u);
      });
      fx.at2(0.56, function () {
        fx.emit("shard", x, y, 18, slabs);
        fx.emit("shard", x, y, 6, rocks);
        fx.emit("spark", x, y, 24, sparks);
        fx.emit("droplet", x, y, 12, gore);
        fx.emit("smoke", x, y, 5, murk);
        if (!fx.reduced) fx.shake(9);
      });
      fx.span(0.56, 1.1, function (u) {
        var k, v, alpha = 1 - kzaSmooth((u - 0.55) / 0.45), wide = 7 + 8 * kzaOut(u / 0.1);
        crack.alpha = alpha;
        crack.core = u < 0.1 ? KZA_VEIN_HOT : u < 0.46 ? KZA_VEIN : KZA_VEIN_COOL;
        for (k = 0; k < 7; k++) {
          v = kzaOut((u - 0.05) / 0.16);
          if (v > 0.03) { crack.head = v; crack.w = wide * 0.6; crack.seed = 91 + k; fx.ribbon(twigs[k], crack); }
          crack.head = kzaOut(u / 0.13) * (0.86 + 0.14 * ((k * 5) % 3) / 2); crack.w = wide; crack.seed = 81 + k;
          fx.ribbon(mains[k], crack);
        }
        v = u / 0.48;
        if (v < 1) { wave.glow = KZA_RING_A; wave.core = KZA_RING_A2; wave.u = v; wave.alpha = Math.pow(1 - v, 1.1); wave.w = 20 * (1 - v) + 4; wave.seed = 73; fx.ring(x, y, 34 + 178 * kzaOut(v), wave); }
        v = (u - 0.14) / 0.5;
        if (v > 0 && v < 1) { wave.glow = KZA_RING_B; wave.core = KZA_RING_B2; wave.u = v; wave.alpha = 0.9 * Math.pow(1 - v, 1.2); wave.w = 16 * (1 - v) + 3; wave.seed = 74; fx.ring(x, y, 28 + 140 * kzaOut(v), wave); }
        v = (u - 0.3) / 0.5;
        if (v > 0 && v < 1) { wave.glow = KZA_RING_B; wave.core = KZA_RING_B2; wave.u = v; wave.alpha = 0.75 * Math.pow(1 - v, 1.3); wave.w = 11 * (1 - v) + 2; wave.seed = 75; fx.ring(x, y, 22 + 102 * kzaOut(v), wave); }
        fx.light(x, y, 160, pal.glow, 0.3 * (1 - u) * (1 - u) * (1 - u));
      });
    }
  }]);

  /* ---------- q: Kokushibo, Moon Breathing ---------- */
  vfxAbilities("kizuki", "q", [{
    name: "First Form: Dark Moon, Evening Palace",
    banner: "MOON BREATHING \u00b7 1ST FORM: DARK MOON, EVENING PALACE",
    ms: 720,
    pal: KZA_MOON,
    decal: null,
    dash: { ghosts: 4 },
    impact: { at: 0.36, power: 1 },
    /* The quick one: a sword drawn and already through. One wide, shallow crescent laid across the line
       of the capture with the square in its crown, there in a tenth of a second; small moons ride its
       edge, and four of them are thrown on ahead as it fades. */
    run: function (fx) {
      var pal = fx.pal, L = fx.L, x = fx.at.x, y = fx.at.y, dx = fx.dir.x, dy = fx.dir.y, ang = fx.ang, s = fx.side === "w" ? 1 : -1, M = kzaMo, i, a;
      var R = 138, cx = x - dx * (R - 14), cy = y - dy * (R - 14);
      var cutP = vfxArc(cx, cy, R, ang - 0.98 * s, ang + 0.98 * s, 30), len = kzaLen(cutP);
      var echoP = vfxArc(cx, cy, R - 17, ang - 0.8 * s, ang + 0.86 * s, 24);
      var blade = { w: 34, taper: "crescent", head: 0, tail: 0, glow: KZA_VIOLET, hot: KZA_LILAC, coreW: 0.13, aura: 0.2, flecks: 6, motif: kzaMoonMotif, step: 30, seed: 101 };
      var echo = { w: 8, taper: "crescent", head: 0, tail: 0, glow: KZA_NIGHT, core: false, aura: 0.16, flecks: 0, dry: false, alpha: 0.85, seed: 102, layer: "back" };
      var shed = kzaShedMake();
      var sparks = { dir: ang, spread: 1.7, speed: [260, 660], life: [120, 270], size: [1.8, 3.4], color: [pal.core, pal.hot, pal.alt], stretch: 1.6, glow: true };
      var motes = { dir: ang, spread: 2.2, speed: [40, 150], life: [360, 640], size: [2.2, 4], color: [pal.alt, pal.glow, pal.hot], color2: pal.glow, curl: 0.7, glow: true };
      var scar = { rot: ang + Math.PI / 2 };
      for (i = 0; i < 4; i++) {
        a = ang + (i - 1.5) * 0.42 * s;
        kzaShedAdd(shed, cx + Math.cos(a) * R, cy + Math.sin(a) * R, a, 62 + 16 * (i % 2), 11 + 2 * (i % 2), 0.36 + 0.03 * i, 0.46, (i % 2 ? 1 : -1) * 1.4);
      }
      fx.span(0.14, 0.24, function (u) { fx.light(cutP[0], cutP[1], 50 + 30 * u, pal.alt, 0.3 * Math.sin(Math.PI * u)); });      // the glint of the blade leaving its sheath
      fx.span(0.2, 0.92, function () {
        var p = fx.p;
        echo.head = kzaOut((p - 0.24) / 0.2); echo.tail = kzaSmooth((p - 0.44) / 0.4);
        if (echo.head > echo.tail) fx.ribbon(echoP, echo);
        blade.head = kzaOut((p - 0.2) / 0.16); blade.tail = kzaSmooth((p - 0.42) / 0.34); blade.w = 34 - 12 * kzaSmooth((p - 0.42) / 0.34);
        M.size = 10; M.w = blade.w; M.step = 30; M.len = len; M.tail = blade.tail; M.head = blade.head; M.alpha = 1; M.every = 2;
        if (blade.head > blade.tail) fx.ribbon(cutP, blade);
        kzaShedDraw(L, shed, p);
        fx.light(x, y, 120, pal.glow, 0.24 * kzaUnit(1 - Math.abs(p - 0.36) / 0.26));
      });
      fx.at2(0.36, function () {
        fx.emit("spark", x, y, 18, sparks);
        fx.emit("ember", x, y, 7, motes);
        fx.decal("gouges", x, y, scar);
        if (!fx.reduced) fx.shake(3);
      });
    }
  }, {
    name: "Fifth Form: Moon Spirit Calamitous Eddy",
    banner: "MOON BREATHING \u00b7 5TH FORM: MOON SPIRIT CALAMITOUS EDDY",
    ms: 880,
    pal: KZA_MOON,
    decal: "gouges",
    dash: { ghosts: 4 },
    impact: { at: 0.6, power: 1.05 },
    /* The one that builds. Slashes are stacked one over the other round the square, each a ring seen
       from above and each wider than the one below, all turning the same way: a funnel of blades that
       climbs from the floor. Moons are thrown off every storey as it is laid. When the top one is up
       the whole stack is alight at once, and that is the hit. */
    run: function (fx) {
      var pal = fx.pal, L = fx.L, x = fx.at.x, y = fx.at.y, spin = fx.side === "w" ? 1 : -1, n = 5, rings = [], lens = [], hy = [], rr = [], i, j, a, rad, pts, M = kzaMo;
      var rise = Math.max(52, Math.min(124, y - 34)), a0 = fx.ang + Math.PI;
      var blade = { w: 15, taper: "blade", head: 0, tail: 0, glow: KZA_VIOLET, hot: KZA_LILAC, coreW: 0.14, aura: 0.2, flecks: 3, dry: false, motif: kzaMoonMotif, step: 36, seed: 111, alpha: 1 };
      var shed = kzaShedMake();
      var up = { dir: -Math.PI / 2, spread: 1.6, speed: [30, 120], life: [420, 760], size: [2.2, 4.2], color: [pal.alt, pal.glow, pal.hot], color2: pal.glow, vz: [50, 150], curl: 0.9, glow: true };
      var sparks = { spread: KZA_TAU, speed: [220, 560], life: [130, 280], size: [1.8, 3.4], color: [pal.core, pal.hot, pal.alt], glow: true };
      var dust = { spread: KZA_TAU, speed: [40, 120], life: [300, 520], size: [10, 18], color: KZA_MOONDUST, color2: KZA_MOONDUST_SH, layer: "back" };
      for (i = 0; i < n; i++) {
        rad = 44 + 13 * i; hy.push(y + 16 - rise * i / (n - 1)); rr.push(rad);
        pts = [];
        for (j = 0; j <= 60; j++) { a = a0 + i * 1.3 + spin * j / 60 * KZA_TAU * 1.9; pts.push(x + Math.cos(a) * rad, hy[i] + Math.sin(a) * rad * 0.34); }
        rings.push(pts); lens.push(kzaLen(pts));
        a = a0 + i * 2.1;
        kzaShedAdd(shed, x + Math.cos(a) * rad, hy[i] + Math.sin(a) * rad * 0.34, a - 0.5 * spin, 58, 9 + i, 0.3 + 0.055 * i, 0.4, spin * 2.2);
        kzaShedAdd(shed, x - Math.cos(a) * rad, hy[i] - Math.sin(a) * rad * 0.34, a + Math.PI - 0.5 * spin, 50, 8 + i, 0.36 + 0.055 * i, 0.4, spin * 2.2);
      }
      fx.span(0.17, 1.08, function () {
        var p = fx.p, k, q, lit = kzaUnit(1 - Math.abs(p - 0.62) / 0.1);
        kzaShadow(L, x, y + 16, 50 * kzaSmooth((p - 0.17) / 0.2) * (1 - kzaSmooth((p - 0.8) / 0.2)), 17, 0.28);
        for (k = 0; k < n; k++) {
          q = (p - 0.18 - 0.055 * k) * 2.2;
          if (q <= 0) break;
          // each storey is one stroke that runs round and round its ring
          blade.head = kzaUnit(q); blade.tail = kzaUnit(q - 0.44 + 0.1 * lit);
          if (blade.head <= blade.tail) continue;
          blade.w = 14 + 2.6 * k + 5 * lit; blade.seed = 111 + k; blade.hot = k === n - 1 ? KZA_GOLD : KZA_LILAC;
          M.size = 7 + k; M.w = blade.w; M.step = 36; M.len = lens[k]; M.tail = blade.tail; M.head = blade.head; M.alpha = 1; M.every = 2;
          fx.ribbon(rings[k], blade);
        }
        kzaShedDraw(L, shed, p);
        fx.light(x, y - rise * 0.4, 130, pal.glow, 0.1 * kzaSmooth((p - 0.2) / 0.3) * (1 - kzaSmooth((p - 0.75) / 0.25)) + 0.16 * lit);
      });
      fx.at2(0.24, function () { fx.emit("dust", x, y + 14, 5, dust); });
      fx.at2(0.4, function () { fx.emit("ember", x, y - rise * 0.3, 5, up); });
      fx.at2(0.6, function () {
        fx.emit("spark", x, y - rise * 0.3, 22, sparks);
        fx.emit("ember", x, y - rise * 0.5, 10, up);
        fx.emit("dust", x, y + 14, 6, dust);
        if (!fx.reduced) fx.shake(4);
      });
    }
  }, {
    name: "Seventh Form: Mirror of Misfortune, Moonlit",
    banner: "MOON BREATHING \u00b7 7TH FORM: MIRROR OF MISFORTUNE, MOONLIT",
    ms: 840,
    pal: KZA_MOON,
    decal: null,
    dash: { ghosts: 4 },
    impact: { at: 0.44, power: 1.1 },
    /* The one that travels. Five long slashes leave the sword together and rake forward along the
       capture in a fan, the middle one first and longest, tearing the floor as they go: each leaves a
       dark furrow behind it that stays after the light has gone. Moons run ahead off their tips. */
    run: function (fx) {
      var pal = fx.pal, L = fx.L, x = fx.at.x, y = fx.at.y, ang = fx.ang, s = fx.side === "w" ? 1 : -1, n = 5, paths = [], lens = [], i, a, far, ox, oy, ex, ey, o, M = kzaMo;
      // on a rim square there is no board ahead: the fan then starts further back and ends on the square
      var ahead = Math.max(46, Math.min(184, kzaRoom(x, y, ang + Math.PI) - 4)), back = Math.max(104, Math.min(Math.max(250 - ahead, 104), Math.max(fx.dist + 24, 104), 200));
      var slash = { w: 22, taper: "blade", head: 0, tail: 0, glow: KZA_VIOLET, hot: KZA_LILAC, coreW: 0.14, aura: 0.2, flecks: 5, motif: kzaMoonMotif, step: 34, seed: 121 };
      var furrow = { w: 6, taper: [0.1, 0.5], head: 0, tail: 0, ink: false, glow: KZA_DUSK, core: false, aura: 0, flecks: 0, dry: false, alpha: 1, seed: 131, layer: "back" };
      var shed = kzaShedMake();
      var sparks = { dir: ang, spread: 1.3, speed: [280, 700], life: [120, 280], size: [1.8, 3.4], color: [pal.core, pal.hot, pal.alt], stretch: 1.5, glow: true };
      var dust = { dir: ang, spread: 1.4, speed: [50, 150], life: [300, 520], size: [10, 18], color: KZA_MOONDUST, color2: KZA_MOONDUST_SH, layer: "back" };
      var chips = { dir: ang, spread: 1.2, speed: [140, 340], life: [420, 700], size: [3.5, 7], color: [KZA_ROCK, KZA_ROCK_LIT, KZA_NIGHT], color2: KZA_MOONDUST, vz: [100, 220], bounce: 0.4, dust: true };
      var scar = { rot: ang };
      ox = x - fx.dir.x * back; oy = y - fx.dir.y * back;
      for (i = 0; i < n; i++) {
        o = i - 2; a = ang + o * 0.2; far = back + ahead - 20 * Math.abs(o);
        ex = kzaInB(ox + Math.cos(a) * far); ey = kzaInB(oy + Math.sin(a) * far);
        paths.push(vfxCurve([ox - Math.sin(ang) * o * 7, oy + Math.cos(ang) * o * 7,
          ox + Math.cos(a + o * 0.05) * far * 0.5, oy + Math.sin(a + o * 0.05) * far * 0.5, ex, ey], 22));
        lens.push(kzaLen(paths[i]));
        kzaShedAdd(shed, ex, ey, a, 44, 10 - Math.abs(o), 0.5 + 0.03 * Math.abs(o), 0.4, o < 0 ? -1.6 : 1.6);
      }
      fx.span(0.18, 1.12, function () {
        var p = fx.p, k, o2, t, cool = 1 - kzaSmooth((p - 0.86) / 0.26);
        for (k = 0; k < n; k++) {
          o2 = k < 2 ? 2 - k : k - 2; t = (p - 0.2 - 0.035 * o2) / 0.26;
          if (t <= 0) continue;
          furrow.head = kzaUnit(Math.pow(kzaUnit(t), 1.5) - 0.04); furrow.alpha = 0.8 * cool; furrow.w = 6 - o2; furrow.seed = 131 + k;
          if (furrow.alpha > 0.02 && furrow.head > 0.02) fx.ribbon(paths[k], furrow);
          slash.head = Math.pow(kzaUnit(t), 1.5); slash.tail = kzaSmooth((p - 0.5 - 0.03 * o2) / 0.28);
          if (slash.head <= slash.tail) continue;
          slash.w = 23 - 3.5 * o2; slash.seed = 121 + k;
          M.size = 8.5 - o2; M.w = slash.w; M.step = 34; M.len = lens[k]; M.tail = slash.tail; M.head = slash.head; M.alpha = 1; M.every = k % 2 ? 3 : 2;
          fx.ribbon(paths[k], slash);
        }
        kzaShedDraw(L, shed, p);
        fx.light(x, y, 130, pal.glow, 0.24 * kzaUnit(1 - Math.abs(p - 0.44) / 0.24));
      });
      fx.at2(0.3, function () { fx.emit("dust", ox + fx.dir.x * back * 0.5, oy + fx.dir.y * back * 0.5, 4, dust); });
      fx.at2(0.44, function () {
        fx.emit("spark", x, y, 22, sparks);
        fx.emit("shard", x, y, 9, chips);
        fx.emit("dust", x, y + 8, 6, dust);
        fx.decal("gouges", x, y, scar);
        if (!fx.reduced) fx.shake(5);
      });
    }
  }, {
    name: "Sixteenth Form: Moonbow, Half Moon",
    banner: "MOON BREATHING \u00b7 16TH FORM: MOONBOW, HALF MOON",
    ms: 950,
    pal: KZA_MOON,
    decal: "gouges",
    dash: { ghosts: 5 },
    impact: { at: 0.66, power: 1.3 },
    /* The finisher, in five beats. Great crescents fall out of the air onto the square one after
       another, blade down, each with its shadow running in under it; each lands a little off the last,
       stands in the floor for a moment and throws up a ring of dust. The fifth is the largest and
       lands in the middle: that one is the hit, and the square is left cratered. */
    run: function (fx) {
      var pal = fx.pal, L = fx.L, x = fx.at.x, y = fx.at.y, n = 5, arcs = [], streaks = [], lx = [], ly = [], i, a, len, cracks = [];
      var offF = [-30, 26, -16, 24, 0], offS = [-26, 20, 30, -28, 0], tilt = [-0.42, 0.36, 0.22, -0.3, 0], rad = [50, 50, 54, 56, 74], land = [0.3, 0.39, 0.48, 0.57, 0.66], high = [], fall = 0.115;
      var moon = { w: 26, taper: "crescent", head: 1, tail: 0, glow: KZA_VIOLET, hot: KZA_GOLD, core: KZA_GOLD_DEEP, coreW: 0.12, aura: 0.1, flecks: 4, dry: false, alpha: 1, seed: 141 };
      var streak = { w: 9, taper: [0.9, 0.05], head: 1, tail: 0, ink: false, glow: KZA_VIOLET, core: false, aura: 0.2, flecks: 0, dry: false, alpha: 0.45, seed: 151 };
      var puff = { w: 8, u: 0, alpha: 1, segs: 6, squash: 0.42, echo: false, glow: KZA_MOONDUST_SH, core: false, seed: 161, layer: "back" };
      var crack = { w: 8, taper: "spike", sharp: true, layer: "back", head: 0, tail: 0, glow: KZA_DUSK, core: KZA_NIGHT, coreW: 0.22, aura: 0.1, flecks: 2, dry: false, alpha: 1, seed: 171 };
      var shed = kzaShedMake();
      var chips = { spread: KZA_TAU, speed: [70, 220], life: [420, 700], size: [3.5, 7], color: [KZA_ROCK, KZA_ROCK_LIT, KZA_NIGHT], color2: KZA_MOONDUST, vz: [110, 230], bounce: 0.42, dust: true };
      var rocks = { spread: KZA_TAU, speed: [130, 300], life: [460, 680], size: [8, 12], color: [KZA_ROCK, KZA_ROCK_DARK, KZA_ROCK_LIT], color2: KZA_MOONDUST, vz: [170, 290], bounce: 0.42, dust: true, sub: KZA_GRIT, die: KZA_CHIPS };
      var sparks = { dir: -Math.PI / 2, spread: 2.6, speed: [200, 520], life: [120, 260], size: [1.8, 3.2], color: [pal.core, pal.hot, pal.alt], glow: true };
      var dust = { spread: KZA_TAU, speed: [40, 130], life: [320, 560], size: [11, 20], color: KZA_MOONDUST, color2: KZA_MOONDUST_SH, layer: "back" };
      var hit = function (k) {
        return function () {
          fx.emit("shard", lx[k], ly[k], k === n - 1 ? 14 : 4, chips);
          fx.emit("spark", lx[k], ly[k], k === n - 1 ? 22 : 7, sparks);
          fx.emit("dust", lx[k], ly[k] + 8, k === n - 1 ? 8 : 3, dust);
          if (k === n - 1) fx.emit("shard", x, y, 5, rocks);
          if (!fx.reduced) fx.shake(k === n - 1 ? 8 : 2.5);
        };
      };
      for (i = 0; i < n; i++) {
        lx.push(kzaInB(kzaX(fx, offF[i], offS[i]))); ly.push(kzaInB(kzaY(fx, offF[i], offS[i])));
        arcs.push(vfxLine(0, 0, 1, 1, 16)); streaks.push(vfxLine(0, 0, 1, 1, 4));
        high.push(Math.max(104, Math.min(236, ly[i] + 24)));      // near the top of the board it starts lower, so that its fall is seen
        fx.at2(land[i], hit(i));
        kzaShedAdd(shed, lx[i] - 20, ly[i] - 12, -2.5, 52, i === n - 1 ? 13 : 9, land[i], 0.34, -1.8);
        kzaShedAdd(shed, lx[i] + 20, ly[i] - 12, -0.64, 52, i === n - 1 ? 13 : 9, land[i] + 0.01, 0.34, 1.8);
      }
      for (i = 0; i < 6; i++) {
        a = fx.ang + 0.4 + (i + (fx.rng() - 0.5) * 0.5) / 6 * KZA_TAU; len = 58 + fx.rng() * 26;
        cracks.push(vfxJag(x + Math.cos(a) * 8, y + Math.sin(a) * 8, x + Math.cos(a) * len, y + Math.sin(a) * len, 8, 4, fx.rng));
      }
      fx.span(0.17, 1.08, function () {
        var p = fx.p, k, q, f, z, mid, R, held, v;
        // the crater under the last one: short cracks and the rim thrown out
        v = (p - 0.66) / 0.42;
        if (v > 0) {
          crack.alpha = 1 - kzaSmooth((v - 0.5) / 0.5);
          for (k = 0; k < 6; k++) { crack.head = kzaOut(v / 0.16); crack.seed = 171 + k; fx.ribbon(cracks[k], crack); }
        }
        for (k = 0; k < n; k++) {
          q = (p - land[k] + fall) / fall;
          if (q <= 0) break;
          held = (p - land[k]) / (k === n - 1 ? 0.2 : 0.13);        // how long it has stood in the floor
          if (held >= 1) {
            v = (p - land[k]) / 0.24;
            if (v < 1) { puff.u = v; puff.alpha = 1 - v; puff.seed = 161 + k; puff.w = k === n - 1 ? 11 : 7; fx.ring(lx[k], ly[k] + 8, (14 + (k === n - 1 ? 92 : 54) * kzaOut(v)), puff); }
            continue;
          }
          f = q < 1 ? q * q : 1; z = high[k] * (1 - f); R = rad[k]; mid = Math.PI / 2 + tilt[k];
          kzaShadow(L, lx[k], ly[k] + 8, R * (0.3 + 0.5 * f), R * (0.12 + 0.16 * f), 0.34 * (held > 0 ? 1 - held : f));
          if (q < 1) {
            kzaLineInto(streaks[k], lx[k] - Math.cos(mid) * 150, ly[k] - z - Math.sin(mid) * 150, lx[k], ly[k] - z);
            streak.alpha = 0.45 * kzaUnit(q * 3); streak.seed = 151 + k;
            fx.ribbon(streaks[k], streak);
          } else {
            v = (p - land[k]) / 0.24;
            puff.u = v; puff.alpha = 1 - v; puff.seed = 161 + k; puff.w = k === n - 1 ? 11 : 7;
            fx.ring(lx[k], ly[k] + 8, (14 + (k === n - 1 ? 92 : 54) * kzaOut(v)), puff);
          }
          // the crescent itself, blade down: the lower arc of a circle that stands on its lowest point
          kzaArcInto(arcs[k], lx[k] - Math.cos(mid) * R, ly[k] - z - Math.sin(mid) * R + (held > 0 ? 7 * kzaOut(held * 3) : 0), R, mid - 1.02, mid + 1.02);
          moon.w = (k === n - 1 ? 36 : 26) * (held > 0 ? 1 - 0.5 * kzaSmooth(held) : 1); moon.alpha = held > 0 ? 1 - kzaSmooth((held - 0.35) / 0.65) : kzaUnit(q * 4); moon.seed = 141 + k;
          fx.ribbon(arcs[k], moon);
        }
        kzaShedDraw(L, shed, p);
        fx.light(x, y, 150, pal.glow, 0.1 * kzaSmooth((p - 0.2) / 0.2) * (1 - kzaSmooth((p - 0.7) / 0.2)) + 0.22 * kzaUnit(1 - Math.abs(p - 0.68) / 0.14));
      });
    }
  }]);
}
