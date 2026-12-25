"use strict";
/* ---------- Twelve Kizuki: the techniques of Doma, Akaza and Gyutaro ----------
   Twelve capture techniques, four for each piece, in the order they come round:
     r1  Doma     Blood Demon Art     ice: pale cyan and frost white, a lotus pink at the heart, cold blue ink
     r2  Akaza    Destructive Death   bare fists: blue-white shock, magenta sparks, navy ink, cones and rings
     b1  Gyutaro  Blood Demon Art     blood sickles: thin dark crimson blades, near-black ink, venom green

   The engine (js/core/vfx-core.js) plays the dash, the hit and the scar of every technique by itself. A
   technique here only says what is drawn in between, and when its hit lands (impact.at).

   How every run() below is written, and why:
   - Shapes are laid out in the frame of the capture: "along" is the way the piece travelled and "side" is
     to its right, so a technique looks the same whichever way the piece came from.
   - Every path and every options object is made once, when the technique starts. The callbacks that run on
     each frame only change numbers in them: nothing is made while the picture moves.
   - The emitters a particle carries with it (what it trails, what it leaves when it dies) are made once
     for the whole file, below.
   - Light is kept low. The glow layer is shown about twice over, and ice is pale to begin with: on a light
     square it has nowhere to go but white, so the cold blue edge of each shape carries it. Blood is not
     lit at all to speak of: it is paint, and its black edge is what shows on a dark square.
   - A visitor who asked for less motion gets the same strokes without the shaking and the darkening.
   The dot in a banner is written as \u00b7: the same character whatever the file is saved or served as. */

/* ---------- colours ---------- */
var KZB_ICE = { ink: "#0B2646", glow: "#63C8EA", core: "#F4FDFF", hot: "#C9F1FF", alt: "#FF8FC0" };
var KZB_FIST = { ink: "#0C1242", glow: "#3C86FF", core: "#F1F9FF", hot: "#A9DCFF", alt: "#FF3C9E" };
var KZB_BLOOD = { ink: "#12050A", glow: "#A80F28", core: "#FFD6CE", hot: "#E23048", alt: "#86D63C" };
// Tones the palettes have no name for: the shadow side of ice and the line a frost crack is drawn in, the
// pale inside of a lotus petal and the red of its heart, the shadow side of a blue-white blast, the dark of blood that has stopped being wet, and the two tones of venom.
var KZB_DEEP = "#2C86C2", KZB_FROST = "#2E6C9E", KZB_BLUSH = "#FFD2E4", KZB_ROSE = "#E4508E", KZB_NAVY = "#2452C4", KZB_GORE = "#5C0816", KZB_BILE = "#4E9A22", KZB_SICK = "#C8F27A";
var KZB_TAU = 6.2832;
var KZB_PETAL = [0.4, 0.6], KZB_ICICLE = [0.1, 0.9], KZB_LANCE = [0.08, 0.92], KZB_STREAK = [0.86, 0.14];

/* ---------- what a particle trails and leaves ---------- */
// A chip of ice ends as a breath of frost on the board.
var KZB_RIME = { kind: "dust", n: 1, o: { spread: 6.2832, speed: [4, 20], life: [220, 380], size: [6, 11], color: "#E8F9FF", color2: "#8CC8E6", layer: "back" } };
// A mote of cold glints as it drifts.
var KZB_GLINT = { kind: "spark", every: 60, n: 1, o: { spread: 6.2832, speed: [10, 60], life: [80, 150], size: [1.2, 2], color: ["#F4FDFF", "#C9F1FF"], glow: true } };
// What is knocked loose by a fist snaps once more before it is gone.
var KZB_SNAP = { kind: "spark", n: 3, o: { spread: 6.2832, speed: [110, 300], life: [90, 170], size: [1.4, 2.4], color: ["#FF3C9E", "#A9DCFF"], glow: true } };
// A drop of blood leaves a blot where it falls.
var KZB_BLOT = { kind: "fleck", n: 1, o: { spread: 6.2832, speed: [0, 14], life: [320, 560], size: [4, 8], color: "#3A050E", layer: "back" } };
// A drop of venom goes up in a small green fume.
var KZB_FUME = { kind: "mist", n: 1, o: { spread: 6.2832, speed: [4, 18], life: [380, 620], size: [16, 26], color: "rgba(160,222,84,0.42)", color2: "rgba(78,154,34,0.3)", layer: "back" } };

/* ---------- small things ---------- */
// How far v is on its way from a to b, held to 0..1.
function kzbSeg(v, a, b) { v = (v - a) / (b - a); return v < 0 ? 0 : v > 1 ? 1 : v; }
function kzbSmooth(t) { return t * t * (3 - 2 * t); }
// Fast at first, then settling.
function kzbOut(t) { t = 1 - t; return 1 - t * t * t; }
// Up and down again over 0..1, nothing outside.
function kzbBump(t) { return t > 0 && t < 1 ? Math.sin(Math.PI * t) : 0; }
// A point given in the frame of the capture: f along the way the piece travelled, s to its right.
function kzbX(fx, f, s) { return fx.at.x + fx.dir.x * f - fx.dir.y * s; }
function kzbY(fx, f, s) { return fx.at.y + fx.dir.y * f + fx.dir.x * s; }
// A smooth path through points given in that frame, as a flat list f0, s0, f1, s1 and so on.
function kzbLocal(fx, pts, n) {
  var out = [], i;
  for (i = 0; i + 1 < pts.length; i += 2) out.push(kzbX(fx, pts[i], pts[i + 1]), kzbY(fx, pts[i], pts[i + 1]));
  return vfxCurve(out, n);
}
// A place off the board is brought to its rim, so that what would happen out of sight at an edge or in a
// corner happens where it can be seen.
function kzbIn(v) { return v < 22 ? 22 : v > 778 ? 778 : v; }
// A stroke through (cx, cy) at angle th, len long, bowed to one side by bow: one cut of a fan.
function kzbSlash(cx, cy, th, len, bow) {
  var c = Math.cos(th), s = Math.sin(th), h = len / 2;
  return vfxCurve([cx - c * h, cy - s * h, cx - c * h * 0.4 - s * bow * 0.8, cy - s * h * 0.4 + c * bow * 0.8,
    cx + c * h * 0.4 - s * bow * 0.8, cy + s * h * 0.4 + c * bow * 0.8, cx + c * h, cy + s * h], 16);
}

/* A crescent, added to the open path: the outer edge is an arc of radius r round (x, y) that faces ang
   and reaches half to either side; the inner edge is the arc through the same two horns that passes
   thick behind the middle of the outer one. */
function kzbLunePath(c, x, y, r, ang, half, thick) {
  var ch = Math.cos(half), c0, r2, phi;
  if (thick > r * (1 - ch) - 0.6) thick = r * (1 - ch) - 0.6;      // the belly must stay ahead of the line between the horns
  if (!(thick > 0.3)) return;
  c0 = ((r - thick) * (r - thick) - r * r) / (2 * ((r - thick) - r * ch));
  r2 = r - thick - c0;
  phi = Math.atan2(r * Math.sin(half), r * ch - c0);
  c.moveTo(x + Math.cos(ang - half) * r, y + Math.sin(ang - half) * r);
  c.arc(x, y, r, ang - half, ang + half, false);
  c.arc(x + Math.cos(ang) * c0, y + Math.sin(ang) * c0, r2, ang + phi, ang - phi, true);
  c.closePath();
}
/* One crescent in flat paint: an ink edge, the body, a pale stripe along the outer edge, and the body
   once more as light (light 0: none). It is drawn afresh wherever it is asked for, so it can fly and
   spin: a blood sickle thrown through the air, the bow of air ahead of a punch. */
function kzbLune(L, x, y, r, ang, half, thick, ink, body, core, alpha, light) {
  var c = L ? L.front : null, g = L ? L.glow : null, grow = r * 0.09 > 1.7 ? r * 0.09 : 1.7, ga, op;
  if (!c || !(alpha > 0.02) || !(r > 2)) return;
  ga = c.globalAlpha; c.globalAlpha = ga * alpha;
  if (ink) { c.fillStyle = ink; c.beginPath(); kzbLunePath(c, x, y, r + grow, ang, half + grow * 1.3 / r, thick + grow * 2.1); c.fill(); }
  c.fillStyle = body; c.beginPath(); kzbLunePath(c, x, y, r, ang, half, thick); c.fill();
  if (core) { c.fillStyle = core; c.beginPath(); kzbLunePath(c, x, y, r - thick * 0.12, ang, half * 0.74, thick * 0.3); c.fill(); }
  c.globalAlpha = ga;
  if (g && light > 0) {
    ga = g.globalAlpha; op = g.globalCompositeOperation;
    g.globalCompositeOperation = "lighter"; g.globalAlpha = ga * alpha * light;
    g.fillStyle = body; g.beginPath(); kzbLunePath(g, x, y, r, ang, half, thick); g.fill();
    g.globalAlpha = ga; g.globalCompositeOperation = op;
  }
}
// The shadow of something that hangs over the board, on the ground layer.
function kzbShadow(L, x, y, rx, ry, rot, alpha) {
  var c = L ? L.back : null, ga;
  if (!c || !(alpha > 0.01) || !(rx > 1) || !(ry > 1)) return;
  ga = c.globalAlpha; c.globalAlpha = ga * (alpha > 1 ? 1 : alpha);
  c.fillStyle = "#050A14"; c.beginPath(); c.ellipse(x, y, rx, ry, rot, 0, KZB_TAU); c.fill();
  c.globalAlpha = ga;
}

/* ---------- the palm of the Bodhisattva ---------- */
/* An open hand seen from above, fingers along +x, in units of about half its length: the outline as a
   closed row of points, and the line down the middle of the thumb and of each finger. */
var KZB_HAND = [-1.05, 0.38, -1.05, -0.38, -0.6, -0.5, -0.3, -0.62, -0.12, -0.86, 0, -1.04, 0.14, -1.02, 0.15, -0.84, 0.09, -0.62,
  0.22, -0.52, 0.6, -0.5, 0.96, -0.5, 1.03, -0.41, 0.96, -0.31, 0.6, -0.3, 0.36, -0.26,
  0.6, -0.14, 1.1, -0.13, 1.17, -0.03, 1.1, 0.07, 0.6, 0.07, 0.36, 0.1,
  0.6, 0.16, 0.98, 0.2, 1.04, 0.3, 0.96, 0.38, 0.58, 0.35, 0.32, 0.36,
  0.5, 0.46, 0.74, 0.56, 0.77, 0.65, 0.68, 0.7, 0.4, 0.62, 0.1, 0.6, -0.4, 0.58, -0.8, 0.48, -1.05, 0.38];
var KZB_BONES = [-0.2, -0.62, 0.06, -0.92, 0.3, -0.4, 0.92, -0.41, 0.34, -0.04, 1.06, -0.03, 0.32, 0.25, 0.94, 0.29, 0.24, 0.5, 0.68, 0.61];
var kzbHandPath = null;            // the outline rounded off, worked out the first time a palm is drawn
function kzbHandTrace(c, pts, x, y, ca, sa) {
  var i;
  c.moveTo(x + pts[0] * ca - pts[1] * sa, y + pts[0] * sa + pts[1] * ca);
  for (i = 2; i + 1 < pts.length; i += 2) c.lineTo(x + pts[i] * ca - pts[i + 1] * sa, y + pts[i] * sa + pts[i + 1] * ca);
  c.closePath();
}
// The lines down the fingers as slivers, shifted by (ox, oy) units of the hand and w wide at the knuckle.
function kzbHandBones(c, x, y, ca, sa, ox, oy, w) {
  var B = KZB_BONES, i, ax, ay, bx, by, nx, ny, d;
  for (i = 0; i + 3 < B.length; i += 4) {
    ax = B[i] + ox; ay = B[i + 1] + oy; bx = B[i + 2] + ox; by = B[i + 3] + oy;
    d = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay)); nx = -(by - ay) / d * w; ny = (bx - ax) / d * w;
    c.moveTo(x + (ax + nx) * ca - (ay + ny) * sa, y + (ax + nx) * sa + (ay + ny) * ca);
    c.lineTo(x + bx * ca - by * sa, y + bx * sa + by * ca);
    c.lineTo(x + (ax - nx) * ca - (ay - ny) * sa, y + (ax - nx) * sa + (ay - ny) * ca);
    c.closePath();
  }
}
/* The hand at (x, y), s units to one of its own, turned to rot: a cold blue edge, ice, the paler ice of
   its upper side, and a white line down each finger where the light catches. */
function kzbPalm(L, x, y, s, rot, alpha, light) {
  var c = L ? L.front : null, g = L ? L.glow : null, ca = Math.cos(rot) * s, sa = Math.sin(rot) * s, P, ga, op;
  if (!c || !(alpha > 0.02) || !(s > 2)) return;
  if (!kzbHandPath) kzbHandPath = vfxCurve(KZB_HAND, 144);
  P = kzbHandPath;
  ga = c.globalAlpha; c.globalAlpha = ga * alpha;
  c.lineJoin = "round"; c.lineWidth = s * 0.11 > 3.4 ? s * 0.11 : 3.4; c.strokeStyle = KZB_ICE.ink;
  c.beginPath(); kzbHandTrace(c, P, x, y, ca, sa); c.stroke();
  c.fillStyle = KZB_ICE.glow; c.beginPath(); kzbHandTrace(c, P, x, y, ca, sa); c.fill();
  c.fillStyle = KZB_DEEP; c.beginPath(); kzbHandBones(c, x, y, ca, sa, 0.03, 0.035, 0.085); c.fill();
  c.fillStyle = KZB_ICE.hot; c.beginPath(); kzbHandBones(c, x, y, ca, sa, 0, 0, 0.07);
  c.ellipse(x - 0.4 * ca, y - 0.4 * sa, s * 0.4, s * 0.27, rot, 0, KZB_TAU); c.fill();
  c.fillStyle = KZB_ICE.core; c.beginPath(); kzbHandBones(c, x, y, ca, sa, -0.012, -0.014, 0.026); c.fill();
  c.globalAlpha = ga;
  if (g && light > 0) {
    ga = g.globalAlpha; op = g.globalCompositeOperation;
    g.globalCompositeOperation = "lighter"; g.globalAlpha = ga * alpha * light;
    g.fillStyle = KZB_ICE.glow; g.beginPath(); kzbHandTrace(g, P, x, y, ca, sa); g.fill();
    g.globalAlpha = ga; g.globalCompositeOperation = op;
  }
}

/* One of Akaza's punches landing at (hx, hy) at progress p, thrown along th; k is its size (1 = a full
   one), tint the colour of its ring. A short straight streak that stops dead, the inked rays a comic
   draws round a blow, a ring that snaps open, a few sparks. */
function kzbHit(fx, hx, hy, p, k, th, tint, seed) {
  var pal = fx.pal, c = Math.cos(th), s = Math.sin(th);
  var jab = vfxLine(hx - c * 58 * k, hy - s * 58 * k, hx + c * 6 * k, hy + s * 6 * k, 5);
  var streak = { w: 11 * k, taper: KZB_STREAK, head: 0, tail: 0, glow: pal.glow, hot: pal.hot, coreW: 0.3, aura: 0.3, flecks: 0, dry: false, seed: seed, alpha: 1 };
  var ring = { w: 7 * k, u: 0, alpha: 1, segs: 5, echo: false, seed: seed + 1, glow: tint, core: pal.core };
  var rays = { n: 7, r0: 9 * k, r1: 40 * k, w: 3.4 * k, u: 0, alpha: 1, flick: 0, seed: seed + 2 };
  var chips = { dir: th, spread: 2.2, speed: [140, 380 * k], life: [100, 220], size: [1.6, 3], color: [pal.alt, pal.hot, pal.core], glow: true };
  fx.span(p - 0.045, p + 0.05, function (u) {
    streak.head = kzbOut(kzbSeg(u, 0, 0.47)); streak.tail = kzbSmooth(kzbSeg(u, 0.4, 1));
    if (streak.head > streak.tail) fx.ribbon(jab, streak);
  });
  fx.at2(p, function () { fx.emit("spark", hx, hy, Math.round(5 * k), chips); });
  fx.span(p, p + 0.14, function (u) {
    ring.u = u; ring.alpha = 1 - u * u;
    fx.ring(hx, hy, (8 + 30 * kzbOut(u)) * k, ring);
    rays.u = u; rays.alpha = 1 - u;
    fx.speed(hx, hy, rays);
    fx.light(hx, hy, 56 * k, tint, 0.22 * (1 - u));
  });
}

if (typeof vfxAbilities === "function") {

  /* ================= r1: Doma, Blood Demon Art (ice) ================= */
  vfxAbilities("kizuki", "r1", [{
    /* A lotus of ice opens on the square: frost runs out over the floor, eight petals unfold one after
       another round the ring, six pink-hearted ones inside them, and when it is whole it shatters. It
       grows from the middle outwards and nothing in it travels. */
    name: "Frozen Lotus",
    banner: "BLOOD DEMON ART \u00b7 FROZEN LOTUS",
    ms: 820,
    pal: KZB_ICE,
    decal: null,                                   // the frost is stamped by hand below, in a frost-blue line
    dash: { ghosts: 3 },
    impact: { at: 0.62, power: 1 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, a = fx.ang, pal = fx.pal, calm = fx.reduced, turn = fx.rng() < 0.5 ? -1 : 1, i, th;
      var outer = [], inner = [];
      var petal = { w: 30, taper: KZB_PETAL, head: 0, tail: 0, glow: KZB_DEEP, hot: pal.glow, core: pal.hot, coreW: 0.2, aura: 0.14, flecks: 0, dry: false, seed: 0, alpha: 1 };
      var heart = { w: 21, taper: KZB_PETAL, head: 0, tail: 0, glow: KZB_ROSE, hot: pal.alt, core: KZB_BLUSH, coreW: 0.2, aura: 0.12, flecks: 0, dry: false, seed: 0, alpha: 1 };
      var frost = { w: 5, u: 0.2, alpha: 1, segs: 9, rot: 0, echo: false, glow: pal.hot, core: pal.core, ink: KZB_FROST, seed: 11, layer: "back" };
      var chips = { spread: KZB_TAU, speed: [120, 330], life: [460, 780], size: [5, 10], color: [pal.glow, pal.hot, pal.core], color2: "#DDF6FF", vz: [110, 240], bounce: 0.4, dust: false, die: KZB_RIME };
      for (i = 0; i < 8; i++) {
        th = a + 0.39 + i * 0.7854 * turn;
        outer.push(vfxCurve([x + Math.cos(th) * 13, y + Math.sin(th) * 13, x + Math.cos(th + 0.2 * turn) * 44, y + Math.sin(th + 0.2 * turn) * 44,
          x + Math.cos(th + 0.26 * turn) * 76, y + Math.sin(th + 0.26 * turn) * 76], 10));
      }
      for (i = 0; i < 6; i++) {
        th = a + i * 1.0472 * turn;
        inner.push(vfxCurve([x + Math.cos(th) * 5, y + Math.sin(th) * 5, x + Math.cos(th - 0.16 * turn) * 27, y + Math.sin(th - 0.16 * turn) * 27,
          x + Math.cos(th - 0.2 * turn) * 47, y + Math.sin(th - 0.2 * turn) * 47], 8));
      }
      fx.at2(0.2, function () {
        fx.emit("mist", x, y, 4, { spread: KZB_TAU, speed: [20, 60], life: [420, 700], size: [40, 64], color: "rgba(226,247,255,0.46)", color2: "rgba(120,190,226,0.32)", layer: "back" });
      });
      fx.span(0.18, 0.86, function (u) {
        var p = 0.18 + 0.68 * u, gone = kzbSeg(p, 0.64, 0.82), k, h;
        // frost over the floor ahead of the petals
        frost.alpha = 0.85 * (1 - gone); frost.rot = 0.6 * p * turn; frost.seed = 11;
        fx.ring(x, y, 20 + 70 * kzbOut(kzbSeg(p, 0.18, 0.42)), frost);
        frost.rot = -0.9 * p * turn; frost.seed = 12;
        fx.ring(x, y, 12 + 40 * kzbOut(kzbSeg(p, 0.22, 0.46)), frost);
        for (k = 0; k < 8; k++) {                  // the outer petals, one after another round the ring
          h = kzbOut(kzbSeg(p, 0.21 + 0.022 * k, 0.37 + 0.022 * k));
          if (h <= 0.02) continue;
          petal.head = h; petal.tail = 0.9 * gone * gone; petal.w = 30 * (0.5 + 0.5 * h); petal.alpha = 1 - gone; petal.seed = 20 + k;
          if (petal.head > petal.tail) fx.ribbon(outer[k], petal);
        }
        for (k = 0; k < 6; k++) {                  // the heart, when the ring is nearly round
          h = kzbOut(kzbSeg(p, 0.38 + 0.02 * k, 0.52 + 0.02 * k));
          if (h <= 0.02) continue;
          heart.head = h; heart.tail = 0.9 * gone * gone; heart.w = 21 * (0.5 + 0.5 * h); heart.alpha = 1 - gone; heart.seed = 30 + k;
          if (heart.head > heart.tail) fx.ribbon(inner[k], heart);
        }
        fx.light(x, y, 110, pal.glow, 0.16 * kzbBump(kzbSeg(p, 0.2, 0.86)));
      });
      fx.at2(0.62, function () {
        fx.decal("cracks", x, y, { ink: KZB_FROST });
        fx.emit("shard", x, y, 16, chips);
        fx.emit("spark", x, y, 18, { spread: KZB_TAU, speed: [200, 520], life: [120, 260], size: [1.6, 3], color: [pal.core, pal.hot, pal.alt], glow: true });
        fx.emit("wisp", x, y, 6, { spread: KZB_TAU, speed: [40, 130], life: [380, 640], size: [2.4, 4], color: [pal.hot, pal.alt], color2: pal.core, sub: KZB_GLINT });
        if (!calm) fx.shake(4);
      });
      fx.span(0.62, 0.98, function (u) {
        frost.alpha = 0.9 * (1 - u); frost.rot = 0.4; frost.seed = 13; frost.u = 0.2 + 0.6 * u;
        fx.ring(x, y, 50 + 70 * kzbOut(u), frost);
        frost.u = 0.2;
      });
    }
  }, {
    /* Icicles come down out of the air over the square, four in quick succession round it and a fifth,
       the heaviest, on it. Each has a shadow that tightens under it as it falls, and stands where it
       struck until the cold lets go. Five separate beats, the last the hit. */
    name: "Wintry Icicles",
    banner: "BLOOD DEMON ART \u00b7 WINTRY ICICLES",
    ms: 780,
    pal: KZB_ICE,
    decal: null,
    dash: { ghosts: 3 },
    impact: { at: 0.64, power: 1.05 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, pal = fx.pal, calm = fx.reduced, i, hgt, lean;
      var of = [-34, 30, -20, 38, 0], os = [-28, -36, 32, 22, 0], t0 = [0.19, 0.27, 0.35, 0.43, 0.53], fall = [0.09, 0.09, 0.09, 0.09, 0.11];
      var len = [58, 64, 56, 62, 92], wid = [15, 16, 14, 16, 24], px = [], py = [], paths = [], part = [];
      var ice = { w: 15, taper: KZB_ICICLE, head: 0, tail: 0, glow: pal.glow, hot: pal.hot, coreW: 0.14, aura: 0.16, flecks: 0, dry: false, seed: 0, alpha: 1 };
      var frost = { w: 5, u: 0, alpha: 1, segs: 7, echo: false, squash: 0.5, glow: pal.hot, core: pal.core, ink: KZB_FROST, seed: 41, layer: "back" };
      var chips = { dir: -1.5708, spread: 3.6, speed: [70, 220], life: [360, 620], size: [4, 8], color: [pal.glow, pal.hot, pal.core], color2: "#DDF6FF", vz: [90, 200], bounce: 0.4, dust: false, die: KZB_RIME };
      var glints = { dir: -1.5708, spread: 2.6, speed: [140, 360], life: [100, 220], size: [1.4, 2.6], color: [pal.core, pal.hot], glow: true };
      var land = function (k) {
        return function () {
          fx.emit("shard", px[k], py[k], k === 4 ? 12 : 4, chips);
          fx.emit("spark", px[k], py[k], k === 4 ? 14 : 5, glints);
          if (!calm) fx.shake(k === 4 ? 5 : 1.5);
        };
      };
      for (i = 0; i < 5; i++) {
        px.push(kzbIn(kzbX(fx, of[i], os[i]))); py.push(kzbIn(kzbY(fx, of[i], os[i])));
        hgt = Math.max(96, Math.min(230, py[i] + 6)); lean = (fx.rng() - 0.5) * 0.3;      // near the top of the board there is less sky to fall through
        paths.push(vfxLine(px[i] + lean * (hgt + len[i]), py[i] - hgt - len[i], px[i], py[i] + 3, 12));
        part.push(len[i] / (hgt + len[i] + 3));
        fx.at2(t0[i] + fall[i], land(i));
      }
      fx.span(0.18, 1.0, function (u) {
        var p = 0.18 + 0.82 * u, k, s, f, h, v, out;
        for (k = 0; k < 5; k++) {
          s = (p - t0[k]) / fall[k];
          if (s <= 0) continue;
          f = s < 1 ? s * s : 1;                   // it falls faster all the way down
          out = k === 4 ? kzbSeg(p, 0.84, 1.0) : kzbSeg(p, t0[k] + 0.34, t0[k] + 0.48);
          if (out >= 1) continue;
          kzbShadow(fx.L, px[k], py[k] + 4, wid[k] * (1.5 - 0.6 * f), wid[k] * (0.7 - 0.28 * f), 0, 0.34 * f * (1 - out));
          h = part[k] + (1 - part[k]) * f;
          ice.head = h; ice.tail = h - part[k] * (1 - 0.5 * out); ice.w = wid[k]; ice.alpha = 1 - out * out; ice.seed = 50 + k;
          fx.ribbon(paths[k], ice);
          v = (s - 1) * fall[k] / 0.16;            // the ring of frost where it struck
          if (v > 0 && v < 1) {
            frost.u = v; frost.alpha = 1 - v; frost.seed = 41 + k; frost.w = k === 4 ? 8 : 5;
            fx.ring(px[k], py[k] + 3, (10 + (k === 4 ? 86 : 40) * kzbOut(v)), frost);
          }
        }
        fx.light(x, y, 120, pal.glow, 0.14 * kzbBump(kzbSeg(p, 0.2, 0.9)));
      });
      fx.at2(0.64, function () {
        fx.decal("cracks", x, y, { ink: KZB_FROST });
        fx.emit("mist", x, y, 4, { spread: KZB_TAU, speed: [24, 70], life: [380, 640], size: [38, 60], color: "rgba(226,247,255,0.46)", color2: "rgba(120,190,226,0.32)", layer: "back" });
      });
    }
  }, {
    /* The twin fans: eight cuts of ice in four quick pairs, each pair crossing on the square from a new
       side, and a last pair that crosses along the way he came. Thin, fast and gone: the stroke of each
       is over before the next pair starts, and what hangs in the air is the glitter of the cold. */
    name: "Barren Hanging Garden",
    banner: "BLOOD DEMON ART \u00b7 BARREN HANGING GARDEN",
    ms: 740,
    pal: KZB_ICE,
    decal: null,
    dash: { ghosts: 4 },
    impact: { at: 0.56, power: 1 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, a = fx.ang, pal = fx.pal, calm = fx.reduced, i, j, base, cx, cy, pt = [0, 0, 0];
      var cuts = [], t0 = [], n = 10;
      var blade = { w: 15, taper: "blade", head: 0, tail: 0, glow: KZB_DEEP, hot: pal.glow, coreW: 0.2, aura: 0.16, flecks: 3, dry: true, seed: 0, alpha: 1 };
      var rime = { len: 22, glow: pal.glow, core: pal.core, ink: KZB_FROST, alpha: 1, seed: 71 };
      var chips = { dir: 0, spread: 0.9, speed: [120, 300], life: [300, 520], size: [3.4, 6.4], color: [pal.glow, pal.hot, pal.core], color2: "#DDF6FF", vz: [60, 150], bounce: 0.35, dust: false, die: KZB_RIME };
      var shed = function (k) {
        return function () { vfxPathPoint(cuts[k], 1, pt); chips.dir = pt[2]; fx.emit("shard", kzbIn(pt[0]), kzbIn(pt[1]), k >= 8 ? 5 : 2, chips); };
      };
      for (j = 0; j < 4; j++) {
        base = a + 1.2 + j * 2.2 + (fx.rng() - 0.5) * 0.4;
        cx = x + (fx.rng() - 0.5) * 22; cy = y + (fx.rng() - 0.5) * 22;
        cuts.push(kzbSlash(cx, cy, base + 0.44, 124 + fx.rng() * 22, 22));
        cuts.push(kzbSlash(cx, cy, base - 0.44 + Math.PI, 124 + fx.rng() * 22, 22));
        t0.push(0.19 + 0.082 * j, 0.212 + 0.082 * j);
      }
      // the last pair: longer, and laid along the way he came
      cuts.push(kzbSlash(x, y, a + 0.5, 182, 26)); cuts.push(kzbSlash(x, y, a - 0.5, 182, -26));
      t0.push(0.505, 0.52);
      for (i = 0; i < n; i++) fx.at2(t0[i] + 0.045, shed(i));
      fx.span(0.18, 0.84, function (u) {
        var p = 0.18 + 0.66 * u, k, s, big;
        for (k = 0; k < n; k++) {
          s = p - t0[k]; big = k >= 8;
          if (s <= 0 || s >= (big ? 0.3 : 0.2)) continue;
          blade.head = kzbOut(kzbSeg(s, 0, 0.05)); blade.tail = kzbSmooth(kzbSeg(s, 0.06, big ? 0.3 : 0.2));
          blade.w = (big ? 21 : 15) * (1 - 0.4 * kzbSeg(s, 0.06, big ? 0.3 : 0.2)); blade.seed = 60 + k;
          if (blade.head > blade.tail) fx.ribbon(cuts[k], blade);
        }
        // the glitter: small white nicks all over the square while the fans are at work
        s = kzbSeg(p, 0.2, 0.7);
        if (s > 0 && s < 1) vfxCuts(fx.L, x, y, 52, 30, s, rime);
        fx.light(x, y, 110, pal.glow, 0.16 * kzbBump(kzbSeg(p, 0.18, 0.8)));
      });
      fx.at2(0.56, function () {
        fx.decal("cracks", x, y, { ink: KZB_FROST });
        fx.emit("spark", x, y, 20, { spread: KZB_TAU, speed: [220, 560], life: [110, 240], size: [1.6, 3], color: [pal.core, pal.hot, pal.alt], glow: true });
        fx.emit("mist", x, y, 3, { spread: KZB_TAU, speed: [20, 60], life: [360, 600], size: [36, 54], color: "rgba(226,247,255,0.44)", color2: "rgba(120,190,226,0.3)", layer: "back" });
        if (!calm) fx.shake(4);
      });
    }
  }, {
    /* The finisher. A halo opens over the square and the hand of a figure of ice far larger than the
       board hangs in it, pale and high; then the palm comes down flat. Frost runs out from under it
       over half the board, the cold rolls after it as mist, and the hand breaks up where it lies. The
       slow one: a long hush, one blow, a long settling. */
    name: "Rime: Water Lily Bodhisattva",
    banner: "BLOOD DEMON ART \u00b7 RIME: WATER LILY BODHISATTVA",
    ms: 950,
    pal: KZB_ICE,
    decal: null,
    dash: { ghosts: 3 },
    impact: { at: 0.66, power: 1.4 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, a = fx.ang, pal = fx.pal, calm = fx.reduced, S = 76;
      // the hand lies with its fingers along the way he came, its middle on the square
      var hx = x - fx.dir.x * 6, hy = y - fx.dir.y * 6;
      var halo = { w: 6, u: 0.12, alpha: 1, segs: 11, rot: 0, echo: false, glow: pal.hot, core: pal.core, ink: KZB_FROST, seed: 81, layer: "back" };
      var lily = { w: 4, u: 0.2, alpha: 1, segs: 8, rot: 0, echo: false, glow: pal.alt, core: KZB_BLUSH, ink: KZB_FROST, seed: 82, layer: "back" };
      var wave = { w: 20, u: 0, alpha: 1, segs: 7, glow: pal.glow, core: pal.core, seed: 83 };
      var roll = { w: 9, u: 0, alpha: 1, segs: 9, echo: false, glow: pal.hot, core: pal.core, ink: KZB_FROST, seed: 84, layer: "back" };
      var chips = { spread: KZB_TAU, speed: [130, 380], life: [480, 820], size: [5, 11], color: [pal.glow, pal.hot, pal.core], color2: "#DDF6FF", vz: [120, 270], bounce: 0.42, dust: false, die: KZB_RIME };
      var cold = { spread: KZB_TAU, speed: [50, 150], life: [520, 900], size: [46, 80], color: "rgba(226,247,255,0.5)", color2: "rgba(120,190,226,0.34)", layer: "back" };
      fx.span(0.16, 1.0, function (u) {
        var p = 0.16 + 0.84 * u, build = kzbSmooth(kzbSeg(p, 0.16, 0.36)), drop = kzbSeg(p, 0.5, 0.66), gone = kzbSeg(p, 0.8, 0.98), up, sc, al;
        drop = drop * drop * drop;                 // it hangs, and then it is simply down
        al = (1 - kzbSeg(p, 0.66, 0.8));
        halo.alpha = 0.8 * build * al; halo.rot = 0.5 * p; fx.ring(x, y, 122 - 10 * drop, halo);
        lily.alpha = 0.8 * build * al; lily.rot = -0.7 * p; fx.ring(x, y, 88 - 8 * drop, lily);
        if (!calm) fx.dim(0.3 * build * (1 - kzbSeg(p, 0.66, 0.84)));
        if (p >= 0.26 && gone < 1) {
          up = 150 * (1 - drop); sc = S * (1.7 - 0.7 * drop);
          al = p < 0.66 ? (0.3 + 0.7 * drop) * kzbSmooth(kzbSeg(p, 0.26, 0.42)) : 1 - gone * gone;
          kzbShadow(fx.L, hx, hy + 6, S * (0.9 + 0.5 * (1 - drop)), S * (0.7 + 0.4 * (1 - drop)), a, (0.16 + 0.3 * drop) * kzbSeg(p, 0.26, 0.42) * (1 - gone));
          kzbPalm(fx.L, hx, hy - up, sc, a, al, 0.12);
        }
        fx.light(x, y, 150, pal.glow, 0.12 * build * (1 - gone));
      });
      fx.at2(0.66, function () {
        fx.decal("cracks", x, y, { ink: KZB_FROST, size: 150 });
        fx.emit("shard", x, y, 22, chips);
        fx.emit("mist", x, y, 8, cold);
        fx.emit("spark", x, y, 26, { spread: KZB_TAU, speed: [260, 680], life: [130, 300], size: [1.8, 3.4], color: [pal.core, pal.hot, pal.alt], glow: true });
        fx.emit("wisp", x, y, 8, { spread: KZB_TAU, speed: [60, 170], life: [460, 800], size: [2.6, 4.4], color: [pal.hot, pal.alt], color2: pal.core, sub: KZB_GLINT });
        if (!calm) fx.shake(9);
      });
      fx.span(0.66, 1.1, function (u) {
        wave.u = u; wave.alpha = 1 - u; wave.w = 20 * (1 - u) + 3;
        fx.ring(x, y, 40 + 250 * kzbOut(u), wave);
        roll.u = u; roll.alpha = 0.9 * (1 - u);
        fx.ring(x, y, 30 + 170 * kzbOut(u), roll);
        if (u > 0.2) { roll.u = u - 0.2; roll.alpha = 0.6 * (1 - u); fx.ring(x, y, 30 + 170 * kzbOut(u - 0.2), roll); }
        fx.light(x, y, 190, pal.glow, 0.24 * (1 - u) * (1 - u));
      });
      // the hand breaks up: ice from the fingers first, then from the heel
      fx.at2(0.82, function () {
        chips.speed = [60, 200];
        fx.emit("shard", kzbIn(hx + fx.dir.x * 48), kzbIn(hy + fx.dir.y * 48), 8, chips);
        fx.emit("mist", x, y, 3, cold);
      });
      fx.at2(0.9, function () { fx.emit("shard", kzbIn(hx - fx.dir.x * 30), kzbIn(hy - fx.dir.y * 30), 7, chips); });
    }
  }]);

  /* ================= r2: Akaza, Destructive Death ================= */
  vfxAbilities("kizuki", "r2", [{
    /* The compass opens under the fight: a six-pointed seal like a snowflake, its needles out to every
       side. One thin line swings onto the target and holds; then a single straight blow goes down that
       line. Measured: a seal, a pause, one strike. */
    name: "Compass Needle",
    banner: "DESTRUCTIVE DEATH \u00b7 COMPASS NEEDLE",
    ms: 800,
    pal: KZB_FIST,
    decal: "cracks",
    dash: { ghosts: 3 },
    impact: { at: 0.62, power: 1.05 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, a = fx.ang, pal = fx.pal, calm = fx.reduced, i, th, c, s;
      var back = Math.max(110, Math.min(fx.dist, 240));
      var seal = { sides: 6, glow: pal.glow, core: pal.core, ink: pal.ink, alpha: 1, layer: "back" };
      var arms = [], barbs = [];
      var arm = { w: 7, taper: KZB_LANCE, head: 0, tail: 0, glow: pal.glow, core: pal.core, coreW: 0.3, aura: 0.3, flecks: 0, dry: false, seed: 0, alpha: 1, layer: "back" };
      var aim = vfxLine(kzbX(fx, -back, 0), kzbY(fx, -back, 0), kzbX(fx, 0, 0), kzbY(fx, 0, 0), 8);
      var blow = vfxLine(kzbX(fx, -back, 0), kzbY(fx, -back, 0), kzbX(fx, 70, 0), kzbY(fx, 70, 0), 10);
      var needle = { w: 3.4, taper: KZB_LANCE, head: 0, tail: 0, glow: pal.alt, core: pal.core, coreW: 0.4, aura: 0.4, flecks: 0, dry: false, seed: 5, alpha: 1 };
      var fist = { w: 19, taper: KZB_STREAK, head: 0, tail: 0, glow: pal.glow, hot: pal.hot, coreW: 0.32, aura: 0.3, flecks: 6, dry: true, seed: 6, alpha: 1 };
      var cone = { n: 12, r0: 16, r1: 150, w: 6, u: 0, alpha: 1, dir: a, spread: 1.1, flick: 0, seed: 7 };
      var ring = { w: 11, u: 0, alpha: 1, segs: 6, glow: pal.glow, core: pal.core, seed: 8 };
      for (i = 0; i < 6; i++) {                    // the flake's needles stand between the seal's corners
        th = a + i * 1.0472; c = Math.cos(th); s = Math.sin(th);
        arms.push(vfxLine(x + c * 84, y + s * 84, x + c * 134, y + s * 134, 4));
        barbs.push(vfxLine(x + c * 104, y + s * 104, x + Math.cos(th + 0.24) * 124, y + Math.sin(th + 0.24) * 124, 3));
        barbs.push(vfxLine(x + c * 104, y + s * 104, x + Math.cos(th - 0.24) * 124, y + Math.sin(th - 0.24) * 124, 3));
      }
      fx.span(0.14, 1.0, function (u) {
        var p = 0.14 + 0.86 * u, su, h, t, k;
        // the seal's own clock: down by 0.26, held, released after the blow
        su = p < 0.26 ? 0.16 * kzbSeg(p, 0.14, 0.26) : p < 0.72 ? 0.16 + 0.6 * kzbSeg(p, 0.26, 0.72) : 0.76 + 0.24 * kzbSeg(p, 0.72, 1.0);
        vfxCrest(fx.L, x, y, 82, a + 1.5708, su, seal);
        h = kzbOut(kzbSeg(p, 0.25, 0.36)); t = kzbSmooth(kzbSeg(p, 0.7, 0.92));
        if (h > t) {
          arm.head = h; arm.tail = t; arm.w = 7;
          for (k = 0; k < 6; k++) { arm.seed = 10 + k; fx.ribbon(arms[k], arm); }
          arm.w = 4.4; arm.head = kzbOut(kzbSeg(p, 0.3, 0.4));
          if (arm.head > t) for (k = 0; k < 12; k++) { arm.seed = 20 + k; fx.ribbon(barbs[k], arm); }
        }
        // the needle finds its mark, and stays on it until the blow has gone by
        needle.head = kzbSmooth(kzbSeg(p, 0.3, 0.48)); needle.tail = kzbSmooth(kzbSeg(p, 0.58, 0.64));
        if (needle.head > needle.tail) fx.ribbon(aim, needle);
        fist.head = kzbSeg(p, 0.55, 0.62); fist.tail = kzbSmooth(kzbSeg(p, 0.63, 0.8)); fist.w = 19 - 7 * kzbSeg(p, 0.63, 0.8);
        if (fist.head > fist.tail) fx.ribbon(blow, fist);
        fx.light(x, y, 120, pal.glow, 0.14 * kzbBump(kzbSeg(p, 0.16, 0.9)));
      });
      fx.at2(0.62, function () {
        fx.emit("spark", x, y, 24, { dir: a, spread: 1.3, speed: [260, 680], life: [120, 260], size: [1.8, 3.4], color: [pal.alt, pal.hot, pal.core], glow: true });
        fx.emit("shard", x, y, 6, { dir: a, spread: 1.6, speed: [120, 300], life: [380, 620], size: [3.6, 7], vz: [100, 200], bounce: 0.4 });
        if (!calm) fx.shake(6);
      });
      fx.span(0.62, 0.9, function (u) {
        cone.u = u; cone.alpha = 1 - u;
        fx.speed(x, y, cone);
        ring.u = u; ring.alpha = 1 - u * u;
        fx.ring(x, y, 18 + 96 * kzbOut(u), ring);
        kzbLune(fx.L, kzbX(fx, 20 + 90 * kzbOut(u), 0), kzbY(fx, 20 + 90 * kzbOut(u), 0), 26 + 34 * u, a, 1.0, (26 + 34 * u) * 0.3 * (1 - u), pal.ink, pal.hot, pal.core, 1 - u, 0.3);
        fx.light(x, y, 140, pal.glow, 0.24 * (1 - u) * (1 - u));
      });
    }
  }, {
    /* Punches thrown from where he stands: five, left and right by turns, each driving a bow of air
       down the line ahead of it, and each landing with a small ring. Even beats, like a drill; the
       fifth is the one that counts. */
    name: "Air Type",
    banner: "DESTRUCTIVE DEATH \u00b7 AIR TYPE",
    ms: 760,
    pal: KZB_FIST,
    decal: "cracks",
    dash: { ghosts: 4 },
    impact: { at: 0.64, power: 1 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, a = fx.ang, pal = fx.pal, calm = fx.reduced, pt = [0, 0, 0];
      var back = Math.max(130, Math.min(fx.dist, 300));
      var lanes = [vfxLine(kzbX(fx, -back, -15), kzbY(fx, -back, -15), kzbX(fx, 6, -12), kzbY(fx, 6, -12), 8),
        vfxLine(kzbX(fx, -back, 15), kzbY(fx, -back, 15), kzbX(fx, 6, 12), kzbY(fx, 6, 12), 8),
        vfxLine(kzbX(fx, -back, 0), kzbY(fx, -back, 0), kzbX(fx, 4, 0), kzbY(fx, 4, 0), 8)];
      var lane = [0, 1, 0, 1, 2], t0 = [0.19, 0.275, 0.36, 0.445, 0.53], big = [1, 1, 1, 1, 1.6];
      var wake = { w: 8, taper: KZB_STREAK, head: 0, tail: 0, glow: pal.glow, hot: pal.hot, coreW: 0.3, aura: 0.28, flecks: 0, dry: false, seed: 0, alpha: 1 };
      var pop = { w: 7, u: 0, alpha: 1, segs: 5, echo: false, glow: pal.glow, core: pal.core, seed: 0 };
      var rays = { n: 8, r0: 10, r1: 44, w: 3.4, u: 0, alpha: 1, flick: 0, seed: 0 };
      var chips = { dir: a, spread: 2, speed: [150, 400], life: [100, 220], size: [1.6, 3], color: [pal.alt, pal.hot, pal.core], glow: true };
      var land = function (k) {
        return function () {
          vfxPathPoint(lanes[lane[k]], 1, pt);
          fx.emit("spark", pt[0], pt[1], k === 4 ? 22 : 6, chips);
          if (!calm) fx.shake(k === 4 ? 6 : 1.5);
        };
      };
      var k;
      for (k = 0; k < 5; k++) fx.at2(t0[k] + 0.11, land(k));
      fx.span(0.18, 0.96, function (u) {
        var p = 0.18 + 0.78 * u, i, s, v, r, P;
        for (i = 0; i < 5; i++) {
          s = (p - t0[i]) / 0.11; P = lanes[lane[i]];
          if (s <= 0) continue;
          if (s < 1) {
            wake.head = s; wake.tail = Math.max(0, s - 0.36); wake.w = 8 * big[i]; wake.seed = 30 + i;
            fx.ribbon(P, wake);
            vfxPathPoint(P, s, pt);
            r = (16 + 13 * s) * big[i];
            kzbLune(fx.L, pt[0], pt[1], r, a, 1.05, r * 0.4, pal.ink, i % 2 ? pal.alt : pal.hot, pal.core, 1, 0.3);
            continue;
          }
          v = (s - 1) * 0.11 / (i === 4 ? 0.26 : 0.13);
          if (v >= 1) continue;
          vfxPathPoint(P, 1, pt);
          pop.u = v; pop.alpha = 1 - v * v; pop.w = 7 * big[i]; pop.seed = 40 + i; pop.glow = i % 2 ? pal.alt : pal.glow;
          fx.ring(pt[0], pt[1], (9 + 34 * kzbOut(v)) * big[i] * (i === 4 ? 1.5 : 1), pop);
          rays.u = v; rays.alpha = 1 - v; rays.seed = 50 + i; rays.r0 = 10 * big[i]; rays.r1 = 44 * big[i]; rays.w = 3.4 * big[i];
          fx.speed(pt[0], pt[1], rays);
          fx.light(pt[0], pt[1], 60 * big[i], pal.glow, 0.22 * (1 - v));
        }
      });
    }
  }, {
    /* A storm at arm's length: a dozen blows in under half a second, from the left, from the right,
       high, low, faster and faster, blue and magenta by turns; then one more, in the middle, with
       everything behind it. Nothing travels: it all happens on the one square. */
    name: "Disorder",
    banner: "DESTRUCTIVE DEATH \u00b7 DISORDER",
    ms: 780,
    pal: KZB_FIST,
    decal: "cracks",
    dash: { ghosts: 4 },
    impact: { at: 0.66, power: 1.1 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, a = fx.ang, pal = fx.pal, calm = fx.reduced, i, th, rr, t;
      var ring = { w: 13, u: 0, alpha: 1, segs: 6, glow: pal.glow, core: pal.core, seed: 99 };
      var echo = { w: 6, u: 0, alpha: 1, segs: 8, echo: false, glow: pal.alt, core: pal.hot, seed: 98, layer: "back" };
      for (i = 0; i < 12; i++) {
        // each blow lands somewhere new round the square (the golden angle never repeats itself)
        th = a + 0.6 + i * 2.39996; rr = 22 + fx.rng() * 30;
        t = 0.19 + 0.4 * Math.pow(i / 11, 0.82);
        kzbHit(fx, kzbIn(x + Math.cos(th) * rr), kzbIn(y + Math.sin(th) * rr), t, 0.82 + 0.26 * fx.rng(), a + (i % 2 ? 0.75 : -0.75) + (fx.rng() - 0.5) * 0.5, i % 2 ? pal.alt : pal.glow, 100 + 4 * i);
      }
      kzbHit(fx, x, y, 0.66, 1.9, a, pal.glow, 160);
      fx.at2(0.66, function () {
        fx.emit("spark", x, y, 26, { dir: a, spread: 2.6, speed: [240, 640], life: [120, 280], size: [1.8, 3.4], color: [pal.alt, pal.hot, pal.core], glow: true });
        fx.emit("bead", x, y, 6, { dir: a, spread: 2.4, speed: [120, 300], life: [280, 480], size: [3, 4.6], color: [pal.hot, pal.glow], vz: [110, 210], bounce: 0.55, die: KZB_SNAP });
        fx.emit("dust", x, y + 10, 6, { spread: KZB_TAU, speed: [30, 90], life: [260, 440], size: [9, 16], color: "#D9DCEA", layer: "back" });
        if (!calm) fx.shake(7);
      });
      fx.span(0.66, 1.0, function (u) {
        ring.u = u; ring.alpha = 1 - u * u;
        fx.ring(x, y, 24 + 104 * kzbOut(u), ring);
        echo.u = u; echo.alpha = 0.8 * (1 - u);
        fx.ring(x, y, 16 + 150 * kzbOut(u), echo);
        fx.light(x, y, 140, pal.glow, 0.22 * (1 - u) * (1 - u));
      });
    }
  }, {
    /* Everything he has, once. The air is drawn in to the fist behind the square, ring after ring,
       each quicker than the last, while the board goes dark; then the blow, and a cone of force that
       goes through the square and on across the board. The long one: two thirds of it is the wait. */
    name: "Annihilation Type",
    banner: "DESTRUCTIVE DEATH \u00b7 ANNIHILATION TYPE",
    ms: 950,
    pal: KZB_FIST,
    decal: null,
    dash: { ghosts: 3 },
    impact: { at: 0.7, power: 1.5 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, a = fx.ang, pal = fx.pal, calm = fx.reduced;
      var back = Math.max(44, Math.min(fx.dist * 0.6, 76)), cx = kzbX(fx, -back, 0), cy = kzbY(fx, -back, 0);
      var beat = [0.17, 0.36, 0.5, 0.6, 0.67, 0.7];
      var draw = { w: 7, u: 0.1, alpha: 1, segs: 7, rot: 0, echo: false, glow: pal.glow, core: pal.core, seed: 201 };
      var pull = { n: 14, r0: 22, r1: 130, w: 4, u: 0, alpha: 1, flick: 0, seed: 202 };
      var suck = { dir: 0, spread: 0.2, speed: [300, 400], life: [230, 300], size: [2.6, 4.2], color: [pal.hot, pal.alt, pal.core], color2: pal.core, curl: 0, drag: 0.4, trail: 7 };
      var lance = vfxLine(cx, cy, kzbX(fx, 300, 0), kzbY(fx, 300, 0), 12);
      var edgeA = vfxLine(cx, cy, cx + Math.cos(a - 0.46) * 320, cy + Math.sin(a - 0.46) * 320, 10);
      var edgeB = vfxLine(cx, cy, cx + Math.cos(a + 0.46) * 320, cy + Math.sin(a + 0.46) * 320, 10);
      var beam = { w: 46, taper: KZB_LANCE, head: 0, tail: 0, glow: KZB_NAVY, hot: pal.glow, core: pal.hot, coreW: 0.2, aura: 0.14, flecks: 10, dry: true, seed: 203, alpha: 1 };
      var edge = { w: 11, taper: KZB_LANCE, head: 0, tail: 0, glow: pal.alt, hot: pal.hot, core: false, aura: 0.3, flecks: 0, dry: false, seed: 204, alpha: 1 };
      var cone = { n: 20, r0: 30, r1: 330, w: 9, u: 0, alpha: 1, dir: a, spread: 1.0, flick: 3, seed: 205 };
      var ring = { w: 16, u: 0, alpha: 1, segs: 7, glow: pal.glow, core: pal.hot, seed: 206 };
      var echo = { w: 9, u: 0, alpha: 1, segs: 9, echo: false, glow: pal.alt, core: pal.hot, seed: 207, layer: "back" };
      var clock = 0;
      fx.span(0.16, 0.7, function (u) {
        var p = 0.16 + 0.54 * u, k, v, th, rr, grow = kzbSeg(p, 0.16, 0.7);
        for (k = 0; k < 5; k++) {
          if (p < beat[k] || p >= beat[k + 1]) continue;
          v = (p - beat[k]) / (beat[k + 1] - beat[k]);
          draw.alpha = 0.3 + 0.7 * v; draw.rot = 1.3 * k + v; draw.seed = 201 + k; draw.w = 5 + 4 * grow;
          fx.ring(cx, cy, 118 - 100 * v * v, draw);
          pull.u = 1 - v; pull.alpha = 0.25 + 0.6 * grow; pull.seed = 202 + k;
          fx.speed(cx, cy, pull);
        }
        clock += fx.dt;
        if (clock >= 36 - 16 * grow) {
          clock = 0;
          th = fx.rng() * KZB_TAU; rr = 96 + fx.rng() * 30;
          suck.dir = th + Math.PI;
          fx.emit("wisp", cx + Math.cos(th) * rr, cy + Math.sin(th) * rr, 2, suck);
        }
        if (!calm) fx.dim(0.34 * kzbSmooth(kzbSeg(p, 0.18, 0.5)));
        fx.light(cx, cy, 60 + 50 * grow, pal.glow, 0.1 + 0.3 * grow * grow);
        fx.light(cx, cy, 34, pal.alt, 0.3 * grow);
      });
      fx.at2(0.5, function () { if (!calm) fx.shake(1.5); });
      fx.at2(0.6, function () { if (!calm) fx.shake(2.5); });
      fx.at2(0.7, function () {
        fx.decal("cracks", x, y, { size: 140 });
        fx.emit("spark", cx, cy, 44, { dir: a, spread: 1.0, speed: [320, 900], life: [140, 320], size: [2, 4], color: [pal.alt, pal.hot, pal.core], glow: true });
        fx.emit("shard", x, y, 14, { dir: a, spread: 1.3, speed: [180, 460], life: [460, 800], size: [4.5, 10], vz: [120, 270], bounce: 0.42 });
        fx.emit("bead", x, y, 8, { dir: a, spread: 1.1, speed: [200, 460], life: [300, 520], size: [3, 4.8], color: [pal.hot, pal.glow], vz: [120, 230], bounce: 0.55, die: KZB_SNAP });
        fx.emit("dust", x, y + 10, 8, { dir: a, spread: 2.4, speed: [50, 160], life: [300, 520], size: [11, 20], color: "#D9DCEA", layer: "back" });
        if (!calm) fx.shake(11);
      });
      fx.span(0.7, 1.08, function (u) {
        var k, v, f, r;
        if (!calm) fx.dim(0.34 * (1 - kzbSeg(u, 0, 0.4)));
        cone.u = u; cone.alpha = 1 - u * u;
        fx.speed(cx, cy, cone);
        edge.head = kzbOut(kzbSeg(u, 0, 0.2)); edge.tail = kzbSmooth(kzbSeg(u, 0.16, 0.8));
        if (edge.head > edge.tail) { edge.seed = 204; fx.ribbon(edgeA, edge); edge.seed = 214; fx.ribbon(edgeB, edge); }
        beam.head = kzbOut(kzbSeg(u, 0, 0.16)); beam.tail = kzbSmooth(kzbSeg(u, 0.14, 0.7)); beam.w = 46 - 20 * kzbSeg(u, 0.14, 0.7);
        if (beam.head > beam.tail) fx.ribbon(lance, beam);
        for (k = 0; k < 3; k++) {                  // the air itself, pushed ahead in three bows that widen as they go
          v = kzbSeg(u, 0.07 * k, 0.5 + 0.1 * k);
          if (v <= 0 || v >= 1) continue;
          f = 30 + (250 - 30 * k) * kzbOut(v); r = 34 + (86 - 12 * k) * kzbOut(v);
          kzbLune(fx.L, cx + fx.dir.x * (f - r), cy + fx.dir.y * (f - r), r, a, 0.62, r * 0.14 * (1 - v) + 1.2, pal.ink, k === 1 ? pal.alt : pal.glow, pal.hot, 1 - v * v, 0.2);
        }
        ring.u = u; ring.alpha = 1 - u; ring.w = 16 * (1 - u) + 3;
        fx.ring(x, y, 34 + 240 * kzbOut(u), ring);
        echo.u = u; echo.alpha = 0.8 * (1 - u);
        fx.ring(x, y, 24 + 170 * kzbOut(u), echo);
        fx.light(x, y, 200, pal.glow, 0.2 * (1 - u) * (1 - u));
      });
    }
  }]);

  /* ================= b1: Gyutaro, Blood Demon Art (blood sickles) ================= */
  vfxAbilities("kizuki", "b1", [{
    /* Three thin crescents of blood, thrown one after another. They spin as they fly and they do not
       fly straight: each swings wide of the line and bends back in to find the square. They arrive a
       beat apart, and the third is the hit. */
    name: "Flying Blood Sickles",
    banner: "BLOOD DEMON ART \u00b7 FLYING BLOOD SICKLES",
    ms: 780,
    pal: KZB_BLOOD,
    decal: null,                                   // the cuts are stamped by hand below, turned the way the blades came
    dash: { ghosts: 4 },
    impact: { at: 0.64, power: 1 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, a = fx.ang, pal = fx.pal, calm = fx.reduced, hand = fx.rng() < 0.5 ? -1 : 1, pt = [0, 0, 0];
      var back = Math.max(140, Math.min(fx.dist + 30, 270));
      var ways = [kzbLocal(fx, [-back, -16 * hand, -back * 0.62, -78 * hand, -back * 0.22, -50 * hand, 0, -4 * hand, 16, 8 * hand], 30),
        kzbLocal(fx, [-back, 18 * hand, -back * 0.6, 70 * hand, -back * 0.2, 54 * hand, 0, 6 * hand, 16, -10 * hand], 30),
        kzbLocal(fx, [-back, 0, -back * 0.66, 34 * hand, -back * 0.3, -32 * hand, -4, -6 * hand, 18, 6 * hand], 30)];
      var t0 = [0.19, 0.26, 0.33], fly = 0.31;
      var wake = { w: 7, taper: KZB_STREAK, head: 0, tail: 0, glow: KZB_GORE, hot: pal.glow, core: false, aura: 0.1, flecks: 4, dry: true, seed: 0, alpha: 1 };
      var blot = { u: 0, alpha: 1, dir: a, spread: 2.2, ink: KZB_GORE, seed: 303, blot: true, layer: "back" };
      var drops = { dir: 0, spread: 1.2, speed: [120, 320], life: [320, 560], size: [3, 5.6], color: [pal.glow, pal.hot, KZB_GORE], color2: pal.hot, vz: [60, 160], trail: 5, die: KZB_BLOT };
      var land = function (k) {
        return function () {
          vfxPathPoint(ways[k], 1, pt); drops.dir = pt[2];
          fx.emit("droplet", x, y, k === 2 ? 14 : 6, drops);
          fx.emit("spark", x, y, k === 2 ? 10 : 4, { dir: pt[2], spread: 1.6, speed: [200, 480], life: [90, 190], size: [1.4, 2.6], color: [pal.core, pal.hot], glow: true });
          if (!calm) fx.shake(k === 2 ? 5 : 2);
        };
      };
      var k;
      for (k = 0; k < 3; k++) fx.at2(t0[k] + fly, land(k));
      fx.span(0.18, 0.92, function (u) {
        var p = 0.18 + 0.74 * u, i, s, h, r;
        for (i = 0; i < 3; i++) {
          s = (p - t0[i]) / fly;
          if (s <= 0 || s >= 1.5) continue;
          h = s < 1 ? 0.55 * s + 0.45 * s * s : 1;      // it gathers speed as it comes round
          wake.head = h; wake.tail = Math.max(0, h - 0.34) + (s > 1 ? (1 - Math.max(0, h - 0.34)) * kzbSmooth((s - 1) / 0.5) : 0); wake.seed = 310 + i;
          if (wake.head > wake.tail) fx.ribbon(ways[i], wake);
          if (s < 1.12) {
            vfxPathPoint(ways[i], h, pt);
            r = 21 + 3 * i;
            kzbLune(fx.L, pt[0], pt[1], r, (s * 15 + i * 2.1) * hand, 1.42, r * 0.5, pal.ink, pal.glow, pal.hot, s < 1 ? 1 : 1 - (s - 1) / 0.12, 0.12);
          }
        }
        fx.light(x, y, 100, pal.hot, 0.1 * kzbBump(kzbSeg(p, 0.4, 0.9)));
      });
      fx.at2(0.64, function () { fx.decal("gouges", x, y, { rot: a + 0.3 * hand }); });
      fx.span(0.64, 1.06, function (u) {
        blot.u = kzbOut(kzbSeg(u, 0, 0.5)); blot.alpha = 1 - kzbSeg(u, 0.5, 1);
        vfxInk(fx.L, x, y, 66, 11, blot);
      });
    }
  }, {
    /* No order in it at all: ten arcs of blood from ten sides, each a long hooked sweep over the
       square, over each other, quicker than they can be counted; and then three at once. Wild where
       the wheel is regular and the sickles are aimed. */
    name: "Rampant Arc Rampage",
    banner: "BLOOD DEMON ART \u00b7 RAMPANT ARC RAMPAGE",
    ms: 820,
    pal: KZB_BLOOD,
    decal: null,
    dash: { ghosts: 4 },
    impact: { at: 0.63, power: 1.1 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, a = fx.ang, pal = fx.pal, calm = fx.reduced, n = 13, i, ph, R, sw, d, sg, pt = [0, 0, 0];
      var arcs = [], t0 = [], wide = [];
      var blade = { w: 12, taper: "blade", head: 0, tail: 0, glow: pal.glow, hot: pal.hot, core: pal.core, coreW: 0.1, aura: 0.1, flecks: 5, dry: true, seed: 0, alpha: 1 };
      var stain = { w: 6, taper: "crescent", head: 1, tail: 0, glow: KZB_GORE, ink: false, core: false, aura: 0, flecks: 0, dry: false, seed: 0, alpha: 1, layer: "back" };
      var drops = { dir: 0, spread: 0.7, speed: [150, 360], life: [300, 520], size: [2.8, 5.2], color: [pal.glow, pal.hot, KZB_GORE], color2: pal.hot, vz: [50, 140], trail: 5, die: KZB_BLOT };
      var fling = function (k) {
        return function () { vfxPathPoint(arcs[k], 1, pt); drops.dir = pt[2]; fx.emit("droplet", kzbIn(pt[0]), kzbIn(pt[1]), k >= 10 ? 6 : 3, drops); };
      };
      for (i = 0; i < n; i++) {
        if (i < 10) {
          ph = a + 0.9 + i * 2.39996 + (fx.rng() - 0.5) * 0.5; R = 58 + fx.rng() * 46; sw = 1.5 + fx.rng() * 0.7; d = R * (0.62 + fx.rng() * 0.3);
          t0.push(0.19 + 0.041 * i); wide.push(11 + fx.rng() * 4);
        } else {                                   // the last three: larger, a third of a turn apart, together
          ph = a + 0.5236 + (i - 10) * 2.0944; R = 118; sw = 1.5; d = R * 0.84;
          t0.push(0.585 + 0.012 * (i - 10)); wide.push(18);
        }
        sg = i % 2 ? 1 : -1;
        arcs.push(vfxArc(x + Math.cos(ph) * d, y + Math.sin(ph) * d, R, ph + Math.PI - sg * sw / 2, ph + Math.PI + sg * sw / 2, 18));
        fx.at2(t0[i] + 0.05, fling(i));
      }
      fx.span(0.18, 0.96, function (u) {
        var p = 0.18 + 0.78 * u, k, s, f;
        for (k = 0; k < n; k++) {
          s = p - t0[k];
          if (s <= 0 || s >= 0.34) continue;
          if (s > 0.04) {                          // what a blade leaves on the floor for a moment: a dark smear
            f = kzbSeg(s, 0.04, 0.34);
            stain.alpha = 0.55 * (1 - f); stain.w = wide[k] * 0.5; stain.seed = 340 + k;
            fx.ribbon(arcs[k], stain);
          }
          if (s < 0.2) {
            blade.head = kzbOut(kzbSeg(s, 0, 0.055)); blade.tail = kzbSmooth(kzbSeg(s, 0.06, 0.2));
            blade.w = wide[k] * (1 - 0.35 * kzbSeg(s, 0.06, 0.2)); blade.seed = 320 + k;
            if (blade.head > blade.tail) fx.ribbon(arcs[k], blade);
          }
        }
        fx.light(x, y, 110, pal.hot, 0.1 * kzbBump(kzbSeg(p, 0.2, 0.9)));
      });
      fx.at2(0.63, function () {
        fx.decal("gouges", x, y, { rot: a + 0.5236 });
        fx.emit("droplet", x, y, 16, { spread: KZB_TAU, speed: [100, 300], life: [340, 600], size: [3, 6], color: [pal.glow, pal.hot, KZB_GORE], color2: pal.hot, vz: [80, 200], trail: 5, die: KZB_BLOT });
        fx.emit("spark", x, y, 14, { spread: KZB_TAU, speed: [220, 520], life: [100, 220], size: [1.6, 3], color: [pal.core, pal.hot], glow: true });
        fx.emit("fleck", x, y, 10, { spread: KZB_TAU, speed: [140, 380], life: [300, 520], size: [4, 8], color: KZB_GORE });
        if (!calm) fx.shake(6);
      });
    }
  }, {
    /* A wheel: six blades of blood chasing each other round the square, a smaller wheel of three
       turning the other way inside it, both winding tighter and faster and throwing blood off their
       rims as they grind; then the wheel flies apart. One long steady spin and a burst. */
    name: "Rotating Circular Slashes",
    banner: "BLOOD DEMON ART \u00b7 ROTATING CIRCULAR SLASHES",
    ms: 860,
    pal: KZB_BLOOD,
    decal: null,
    dash: { ghosts: 3 },
    impact: { at: 0.68, power: 1.05 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, a = fx.ang, pal = fx.pal, calm = fx.reduced, turn = fx.rng() < 0.5 ? -1 : 1, i, th, pt = [0, 0, 0];
      var rim = vfxSpiral(x, y, 80, 50, a, 3.4 * turn, 170), hub = vfxSpiral(x, y, 33, 24, a + 1, -2.8 * turn, 90);
      var gapR = 1 / (6 * 3.4), gapH = 1 / (3 * 2.8), outs = [];
      var blade = { w: 17, taper: "blade", head: 0, tail: 0, glow: pal.glow, hot: pal.hot, core: pal.core, coreW: 0.1, aura: 0.1, flecks: 0, dry: false, seed: 0, alpha: 1 };
      var smear = { w: 7, taper: KZB_STREAK, head: 0, tail: 0, glow: KZB_GORE, ink: false, core: false, aura: 0, flecks: 0, dry: false, seed: 0, alpha: 0.5, layer: "back" };
      var axle = { w: 5, u: 0.1, alpha: 1, segs: 5, rot: 0, echo: false, glow: pal.hot, core: false, seed: 351 };
      var ring = { w: 12, u: 0, alpha: 1, segs: 6, glow: pal.glow, core: pal.hot, seed: 352 };
      var shed = { dir: 0, spread: 0.5, speed: [170, 360], life: [280, 480], size: [2.6, 5], color: [pal.glow, pal.hot, KZB_GORE], color2: pal.hot, vz: [40, 120], trail: 5, die: KZB_BLOT };
      var grit = { dir: 0, spread: 0.6, speed: [200, 460], life: [90, 180], size: [1.4, 2.4], color: [pal.core, pal.hot], glow: true };
      var clock = 0;
      for (i = 0; i < 6; i++) {
        th = a + i * 1.0472;
        outs.push(vfxCurve([x + Math.cos(th) * 44, y + Math.sin(th) * 44, x + Math.cos(th + 0.5 * turn) * 92, y + Math.sin(th + 0.5 * turn) * 92,
          kzbIn(x + Math.cos(th + 0.8 * turn) * 150), kzbIn(y + Math.sin(th + 0.8 * turn) * 150)], 12));
      }
      fx.span(0.17, 0.7, function (u) {
        var p = 0.17 + 0.53 * u, grow = kzbSmooth(kzbSeg(p, 0.17, 0.27)), sp = kzbSeg(p, 0.17, 0.68), k, h, hr, hh;
        sp = 0.4 * sp + 0.6 * sp * sp;             // it is already turning when it appears, and never stops gathering speed
        hr = 6 * gapR + (1 - 6 * gapR) * sp; hh = 3 * gapH + (1 - 3 * gapH) * sp;
        for (k = 0; k < 6; k++) {
          h = hr - k * gapR;
          smear.head = h - gapR * 0.5; smear.tail = h - gapR * 1.5; smear.w = 7 * grow; smear.seed = 360 + k;
          if (smear.tail > 0 && smear.w > 1) fx.ribbon(rim, smear);
          blade.head = h; blade.tail = h - gapR * 0.8; blade.w = 17 * grow; blade.seed = 370 + k;
          if (blade.w > 1.5) fx.ribbon(rim, blade);
        }
        for (k = 0; k < 3; k++) {
          h = hh - k * gapH;
          blade.head = h; blade.tail = h - gapH * 0.74; blade.w = 11 * grow; blade.seed = 380 + k;
          if (blade.w > 1.5) fx.ribbon(hub, blade);
        }
        axle.rot = -9 * sp * turn; axle.alpha = grow;
        fx.ring(x, y, 9, axle);
        clock += fx.dt;
        if (clock >= 44 && p > 0.26) {             // blood off the rim, the way the rim is going
          clock = 0;
          vfxPathPoint(rim, hr - gapR * (fx.rng() * 6 | 0), pt);
          shed.dir = pt[2]; grit.dir = pt[2];
          fx.emit("droplet", pt[0], pt[1], 2, shed);
          fx.emit("spark", pt[0], pt[1], 2, grit);
        }
        fx.light(x, y, 110, pal.hot, 0.1 * grow);
      });
      fx.at2(0.4, function () { if (!calm) fx.shake(1.5); });
      fx.at2(0.54, function () { if (!calm) fx.shake(2); });
      fx.at2(0.68, function () {
        fx.decal("gouges", x, y, { rot: a + 0.9 * turn });
        fx.emit("droplet", x, y, 16, { spread: KZB_TAU, speed: [120, 340], life: [340, 600], size: [3, 6], color: [pal.glow, pal.hot, KZB_GORE], color2: pal.hot, vz: [80, 200], trail: 5, die: KZB_BLOT });
        fx.emit("spark", x, y, 16, { spread: KZB_TAU, speed: [240, 560], life: [100, 230], size: [1.6, 3], color: [pal.core, pal.hot], glow: true });
        fx.emit("fleck", x, y, 8, { spread: KZB_TAU, speed: [140, 360], life: [300, 520], size: [4, 8], color: KZB_GORE });
        if (!calm) fx.shake(6);
      });
      fx.span(0.68, 0.98, function (u) {
        var k;
        // the blades leave the wheel and fly off the way they were turning
        blade.head = kzbOut(kzbSeg(u, 0, 0.5)); blade.tail = kzbSmooth(kzbSeg(u, 0.12, 0.9)); blade.w = 15 * (1 - 0.5 * u);
        if (blade.head > blade.tail) for (k = 0; k < 6; k++) { blade.seed = 390 + k; fx.ribbon(outs[k], blade); }
        ring.u = u; ring.alpha = 1 - u * u;
        fx.ring(x, y, 30 + 90 * kzbOut(u), ring);
      });
    }
  }, {
    /* Two sickles, one from each flank. They come round the square slowly and set their points behind
       it; they hold there for a breath, dripping; and then both are pulled through and back the way he
       came. What they leave is the poison: a green haze that stays on the square after everything else
       has gone. The slow one, and the only one with a wait in the middle. */
    name: "Poisoned Sickle Reap",
    banner: "BLOOD DEMON ART \u00b7 POISONED SICKLE REAP",
    ms: 900,
    pal: KZB_BLOOD,
    decal: null,
    dash: { ghosts: 3 },
    impact: { at: 0.66, power: 1.2 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, a = fx.ang, pal = fx.pal, calm = fx.reduced, pt = [0, 0, 0];
      var hookR = kzbLocal(fx, [-10, 150, 58, 124, 78, 62, 52, 16, 4, 4, -64, 14, -132, 40], 40);
      var hookL = kzbLocal(fx, [-10, -150, 58, -124, 78, -62, 52, -16, 4, -4, -64, -14, -132, -40], 40);
      // blood with poison in it: a green line runs down the blade where another would have its shine
      var blade = { w: 25, taper: "blade", head: 0, tail: 0, glow: pal.glow, hot: pal.hot, core: pal.alt, coreW: 0.17, aura: 0.1, flecks: 5, dry: true, seed: 0, alpha: 1 };
      var smear = { w: 9, taper: KZB_STREAK, head: 0, tail: 0, glow: KZB_GORE, ink: false, core: false, aura: 0, flecks: 0, dry: false, seed: 0, alpha: 0.5, layer: "back" };
      var pool = { w: 5, u: 0.3, alpha: 1, segs: 7, rot: 0, echo: false, glow: KZB_BILE, core: pal.alt, ink: false, seed: 401, layer: "back" };
      var blot = { u: 0, alpha: 1, dir: a + Math.PI, spread: 2.4, ink: KZB_GORE, seed: 403, blot: true, layer: "back" };
      var drip = { dir: 1.5708, spread: 1.2, speed: [6, 40], life: [260, 440], size: [2.6, 4.6], color: [pal.alt, KZB_SICK], color2: KZB_SICK, vz: [10, 50], trail: 5, die: KZB_FUME };
      var haze = { spread: KZB_TAU, speed: [8, 40], life: [800, 1300], size: [44, 76], color: "rgba(160,222,84,0.42)", color2: "rgba(78,154,34,0.3)", layer: "back" };
      var motes = { dir: -1.5708, spread: 2.4, speed: [10, 50], life: [600, 1100], size: [2, 3.8], color: [pal.alt, KZB_SICK], color2: KZB_BILE, curl: 0.8 };
      var set = 0.6, clock = 0;                   // how far along its path a sickle is when its point is set behind the square
      fx.span(0.18, 0.9, function (u) {
        var p = 0.18 + 0.72 * u, h, t, gone = kzbSeg(p, 0.74, 0.9);
        // round and in by 0.46, held, pulled through between 0.6 and 0.72
        h = p < 0.6 ? set * kzbOut(kzbSeg(p, 0.18, 0.46)) : set + (1 - set) * Math.pow(kzbSeg(p, 0.6, 0.72), 1.6);
        t = Math.max(0, h - 0.4) + (1 - Math.max(0, h - 0.4)) * gone;
        if (h > t) {
          if (p > 0.6) {
            smear.head = h - 0.1; smear.tail = Math.max(set - 0.1, t); smear.alpha = 0.5 * (1 - gone);
            if (smear.head > smear.tail) { smear.seed = 410; fx.ribbon(hookR, smear); smear.seed = 411; fx.ribbon(hookL, smear); }
          }
          blade.head = h; blade.tail = t; blade.w = 25 - 6 * gone;
          blade.seed = 420; fx.ribbon(hookR, blade);
          blade.seed = 421; fx.ribbon(hookL, blade);
        }
        clock += fx.dt;
        if (clock >= 54 && p > 0.3 && p < 0.62) {  // poison off the points while they hang there
          clock = 0;
          vfxPathPoint(fx.rng() < 0.5 ? hookR : hookL, h, pt);
          fx.emit("droplet", pt[0], pt[1], 1, drip);
        }
        fx.light(x, y, 110, pal.alt, 0.08 * kzbBump(kzbSeg(p, 0.3, 0.9)));
      });
      fx.at2(0.66, function () {
        fx.decal("gouges", x, y, { rot: a });
        fx.emit("droplet", x, y, 16, { dir: a + Math.PI, spread: 2.2, speed: [120, 340], life: [340, 600], size: [3, 6], color: [pal.glow, pal.hot, KZB_GORE], color2: pal.hot, vz: [80, 200], trail: 5, die: KZB_BLOT });
        fx.emit("spark", x, y, 14, { dir: a + Math.PI, spread: 2.2, speed: [220, 520], life: [100, 220], size: [1.6, 3], color: [pal.core, KZB_SICK], glow: true });
        fx.emit("mist", x, y, 5, haze);
        fx.emit("ember", x, y, 7, motes);
        if (!calm) fx.shake(7);
      });
      fx.at2(0.78, function () { fx.emit("mist", kzbX(fx, -30, 0), kzbY(fx, -30, 0), 3, haze); fx.emit("ember", x, y, 4, motes); });
      fx.at2(0.92, function () { fx.emit("mist", x, y, 2, haze); });
      fx.span(0.66, 1.12, function (u) {
        blot.u = kzbOut(kzbSeg(u, 0, 0.3)); blot.alpha = 1 - kzbSeg(u, 0.4, 0.8);
        if (blot.alpha > 0) vfxInk(fx.L, x, y, 64, 11, blot);
        // the poison stands on the square in slow rings
        pool.alpha = 0.7 * kzbBump(u); pool.rot = 0.8 * u; pool.seed = 401;
        fx.ring(x, y, 22 + 30 * u, pool);
        pool.rot = -1.1 * u; pool.seed = 402;
        fx.ring(x, y, 40 + 34 * u, pool);
        fx.light(x, y, 90, pal.alt, 0.1 * kzbBump(u));
      });
    }
  }]);
}
