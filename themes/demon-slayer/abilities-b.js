"use strict";
/* ---------- Demon Slayer Corps: the techniques of Tengen, Giyu and Zenitsu ----------
   Twelve capture techniques, four for each piece, in the order they come round:
     r2  Tengen Uzui       Sound Breathing     gold cleavers, magenta sparks, beads that bounce and burst, rings that hum
     b1  Giyu Tomioka      Water Breathing     royal blue water, cyan foam, white woodblock crests, droplets
     b2  Zenitsu Agatsuma  Thunder Breathing   gold lightning with a blue-white heart, arcs that crackle

   The engine (js/core/vfx-core.js) plays the dash, the hit and the scar of every technique by itself. A
   technique here only says what is drawn in between, and when its hit lands (impact.at).

   How every run() below is written, and why:
   - Shapes are laid out in the frame of the capture: "along" is the way the piece travelled and "side" is
     to its right, so a technique looks the same whichever way the piece came from.
   - Every path and every options object is made once, when the technique starts. The callbacks that run on
     each frame only change numbers in them: nothing is made while the picture moves, so the browser never
     has to stop and tidy memory in the middle of a hit.
   - The emitters a particle carries with it (what it trails, what it leaves when it dies) are made once
     for the whole file, below: each one holds a row of a small table in the particle engine while its
     particles live.
   - Light is kept moderate. The glow layer is shown about twice over, and light on a pale square has
     nowhere to go but white, so the dark edge of each stroke carries the shape.
   - A visitor who asked for less motion gets the same strokes without the shaking, the darkening and
     the flicker.
   The dot in a banner and the dash in three of Zenitsu's names are written as \u00b7 and \u2013: the
   same characters whatever the file is saved or served as. */

/* ---------- colours ---------- */
var DSB_SOUND = { ink: "#2A1030", glow: "#FFC21A", core: "#FFFBE8", hot: "#FFE98A", alt: "#FF2E9A" };
var DSB_WATER = { ink: "#081A3F", glow: "#1E56D8", core: "#FFFFFF", hot: "#BFEFFF", alt: "#27C8E8" };
var DSB_THUNDER = { ink: "#1B1530", glow: "#FFC400", core: "#EEF4FF", hot: "#FFF04A", alt: "#5B8CFF" };
// Tones the palettes have no name for: the lit side of deep water, the shadow side of gold, fire, and
// the hide of the dragon. A brush that lights its own shape adds the colour to itself, and gold added to
// gold is lemon yellow: the hide is given dark, and comes out gold.
var DSB_TIDE = "#3A84F2", DSB_AMBER = "#E88A00", DSB_FIRE = "#F0730E", DSB_HIDE = "#D85C00";

/* ---------- what a particle trails and leaves ---------- */
// A blast bead glints as it flies and goes off when its time is up.
var DSB_GLINT = { kind: "spark", every: 46, n: 1, o: { spread: 0.9, speed: [30, 110], life: [90, 170], size: [1.2, 2.2], color: ["#FF2E9A", "#FFE98A"], glow: true } };
var DSB_POP = { kind: "spark", n: 6, o: { spread: 6.2832, speed: [130, 360], life: [110, 230], size: [1.6, 3], color: ["#FF2E9A", "#FFC21A", "#FFFBE8"], glow: true } };
// Water thrown up leaves foam behind it.
var DSB_FOAM = { kind: "dust", every: 70, n: 1, o: { spread: 6.2832, speed: [4, 22], life: [200, 340], size: [5, 9], color: "#E4F7FF", color2: "#6FB4F2", layer: "front" } };
// A mote of plasma crackles on its way and ends in a small snap.
var DSB_CRACKLE = { kind: "arc", every: 52, n: 1, o: { spread: 6.2832, speed: [30, 150], life: [70, 130], size: [9, 18], color: "#FFF04A", color2: "#EEF4FF" } };
var DSB_SNAP = { kind: "spark", n: 4, o: { spread: 6.2832, speed: [120, 320], life: [90, 180], size: [1.4, 2.6], color: ["#FFF04A", "#EEF4FF"], glow: true } };

/* ---------- small things ---------- */
// How far v is on its way from a to b, held to 0..1.
function dsbSeg(v, a, b) { v = (v - a) / (b - a); return v < 0 ? 0 : v > 1 ? 1 : v; }
function dsbSmooth(t) { return t * t * (3 - 2 * t); }
// Fast at first, then settling.
function dsbOut(t) { t = 1 - t; return 1 - t * t * t; }
// Up and down again over 0..1, nothing outside.
function dsbBump(t) { return t > 0 && t < 1 ? Math.sin(Math.PI * t) : 0; }
// A point given in the frame of the capture: f along the way the piece travelled, s to its right.
function dsbX(fx, f, s) { return fx.at.x + fx.dir.x * f - fx.dir.y * s; }
function dsbY(fx, f, s) { return fx.at.y + fx.dir.y * f + fx.dir.x * s; }
// A smooth path through points given in that frame, as a flat list f0, s0, f1, s1 and so on.
function dsbLocal(fx, pts, n) {
  var out = [], i;
  for (i = 0; i + 1 < pts.length; i += 2) out.push(dsbX(fx, pts[i], pts[i + 1]), dsbY(fx, pts[i], pts[i + 1]));
  return vfxCurve(out, n);
}
// How far the edge of the board is from the hit, forwards (sign 1) or backwards (-1) along the capture.
function dsbReach(fx, sign) {
  var dx = fx.dir.x * sign, dy = fx.dir.y * sign, t = 1200, v;
  if (dx > 1e-6) v = (812 - fx.at.x) / dx; else if (dx < -1e-6) v = (-12 - fx.at.x) / dx; else v = t;
  if (v < t) t = v;
  if (dy > 1e-6) v = (812 - fx.at.y) / dy; else if (dy < -1e-6) v = (-12 - fx.at.y) / dy; else v = t;
  if (v < t) t = v;
  return t > 0 ? t : 0;
}
// A place off the board is brought to its rim, so that what would happen out of sight at an edge or in a
// corner happens where it can be seen. Anywhere else the number comes back as it was.
function dsbIn(v) { return v < 22 ? 22 : v > 778 ? 778 : v; }

/* One of Tengen's bombs at (bx, by), going off at progress p; k is its size (1 = a full one). A cel
   blast in gold with a magenta shadow, a gold ring that snaps open, the inked rays a comic draws round
   a bang, magenta sparks, and beads that bounce away and burst a moment later. */
function dsbBoom(fx, bx, by, p, k, seed) {
  var pal = fx.pal, ring = { w: 10 * k, u: 0, alpha: 1, segs: 5, echo: false, seed: seed, glow: pal.glow, core: pal.core };
  var rays = { n: 8, r0: 14 * k, r1: 58 * k, w: 3.6 * k, u: 0, alpha: 1, flick: 0, seed: seed + 400 };
  var puff = k < 1.15 ? k : 1.15;                // a big bomb throws more fire, not larger fire: one great puff is a white hole in the picture
  fx.at2(p, function () {
    fx.emit("flame", bx, by, 2 + Math.round(2 * k), { spread: 6.2832, speed: [8, 44 * k], life: [200, 350], size: [22 * puff, 36 * puff], color: pal.glow, color2: pal.alt, ink: pal.ink, vz: [0, 16] });
    fx.emit("spark", bx, by, Math.round(11 * k), { spread: 6.2832, speed: [160, 430 * k], life: [120, 260], size: [1.8, 3.4], color: [pal.alt, pal.alt, pal.hot], glow: true });
    fx.emit("bead", bx, by, Math.round(3 * k), { spread: 6.2832, speed: [90, 240], life: [300, 520], size: [3.4, 5.4], color: [pal.glow, pal.hot], vz: [120, 230], bounce: 0.6, sub: DSB_GLINT, die: DSB_POP });
  });
  fx.span(p, p + 0.17, function (u) {
    ring.u = u; ring.alpha = 1 - u * u;
    fx.ring(bx, by, (12 + 42 * dsbOut(u)) * k, ring);
    rays.u = u; rays.alpha = 1 - u;
    fx.speed(bx, by, rays);
    fx.light(bx, by, 74 * k, pal.glow, (k > 1.2 ? 0.22 : 0.3) * (1 - u));
  });
}

if (typeof vfxAbilities === "function") {

  /* ================= r2: Tengen Uzui, Sound Breathing ================= */
  vfxAbilities("demon-slayer", "r2", [{
    /* Both cleavers come over the top, one from behind each shoulder, and land together; the roar that
       follows is drawn the way a comic draws a shout: curved lines running out ahead of the blow. One
       heavy beat, early. */
    name: "First Form: Roar",
    banner: "SOUND BREATHING \u00b7 1ST FORM: ROAR",
    ms: 760,
    pal: DSB_SOUND,
    decal: null,                                   // the cuts are stamped by hand below, turned the way the blow went
    dash: { ghosts: 4 },
    impact: { at: 0.44, power: 1.15 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, a = fx.ang, pal = fx.pal, calm = fx.reduced, i;
      var left = dsbLocal(fx, [-118, -52, -74, -66, -22, -34, 22, 6, 52, 30], 22);
      var right = dsbLocal(fx, [-118, 52, -74, 66, -22, 34, 22, -6, 52, -30], 22);
      // a cleaver is gold with an amber back; it is lit only a little, because gold lit with gold is lemon yellow
      var blade = { w: 40, taper: "blade", head: 0, tail: 0, glow: DSB_AMBER, hot: pal.glow, coreW: 0.18, aura: 0.12, flecks: 7, seed: 3, alpha: 1 };
      var radii = [50, 76, 102, 128, 154, 180], fronts = [];
      var front = { w: 14, taper: "crescent", alpha: 1, flecks: 0, dry: false, glow: pal.alt, core: pal.core, coreW: 0.42, aura: 0.4, seed: 5 };
      var hum = { w: 4, u: 0, alpha: 1, segs: 9, echo: false, glow: pal.alt, core: pal.hot, seed: 77, layer: "back" };
      // the lines of the roar stand still; the blast is a swell that runs out through them
      for (i = 0; i < 6; i++) fronts.push(vfxArc(x, y, radii[i], a - 0.78 + 0.04 * i, a + 0.78 - 0.04 * i, 12 + 2 * i));
      fx.span(0.18, 0.68, function (u) {
        var p = 0.18 + 0.5 * u, t;
        t = dsbSeg(p, 0.18, 0.41); blade.head = t * Math.sqrt(t);          // a chop gathers speed all the way down
        blade.tail = dsbSmooth(dsbSeg(p, 0.46, 0.6)); blade.seed = 3; blade.alpha = 1 - 0.6 * dsbSeg(p, 0.46, 0.6);
        if (blade.head > blade.tail) fx.ribbon(left, blade);
        t = dsbSeg(p, 0.21, 0.44); blade.head = t * Math.sqrt(t);
        blade.tail = dsbSmooth(dsbSeg(p, 0.48, 0.62)); blade.seed = 4;
        if (blade.head > blade.tail) fx.ribbon(right, blade);
      });
      fx.at2(0.44, function () {
        fx.decal("gouges", x, y, { rot: a });
        fx.emit("spark", x, y, 26, { dir: a, spread: 2.3, speed: [240, 640], life: [130, 290], size: [2, 3.8], color: [pal.alt, pal.alt, pal.hot], glow: true });
        fx.emit("bead", x, y, 9, { dir: a, spread: 1.7, speed: [150, 380], life: [340, 600], size: [3.6, 6], color: [pal.glow, pal.hot], vz: [130, 250], bounce: 0.62, sub: DSB_GLINT, die: DSB_POP });
        fx.emit("dust", x, y + 14, 6, { spread: 6.2832, speed: [30, 90], life: [260, 440], size: [9, 16], color: "#E9D9B8", layer: "back" });
        if (!calm) fx.shake(5);
      });
      fx.span(0.44, 1.02, function (u) {
        var r = 28 + 190 * (0.45 * u + 0.55 * dsbOut(u)), r2 = 28 + 190 * dsbOut(dsbSeg(u, 0.26, 1)) * 0.9, b, k;
        for (k = 0; k < 6; k++) {
          b = 1 - Math.abs(r - radii[k]) / 44;
          if (u > 0.2) b = Math.max(b, 0.7 * (1 - Math.abs(r2 - radii[k]) / 38));      // a second, fainter swell: the echo
          if (b <= 0.04) continue;
          front.w = 5 + 19 * b; front.alpha = Math.min(1, b * 1.5) * (1 - 0.5 * u); front.seed = 5 + k;
          fx.ribbon(fronts[k], front);
        }
        // the floor hums: thin magenta rings running out under the pieces
        hum.u = u; hum.alpha = 0.9 * (1 - u); hum.seed = 77;
        fx.ring(x, y, 16 + 128 * dsbOut(u), hum);
        if (u > 0.16) { hum.u = u - 0.16; hum.alpha = 0.6 * (1 - u); hum.seed = 78; fx.ring(x, y, 16 + 128 * dsbOut(u - 0.16), hum); }
        fx.light(x, y, 120, pal.glow, 0.26 * (1 - u) * (1 - u));
      });
    }
  }, {
    /* The cleavers whirl on their chain: two blades chase each other round the square in a tightening
       ring, and each pass sets off a bomb. Five beats, the last one in the middle. */
    name: "Fourth Form: Constant Resounding Slashes",
    banner: "SOUND BREATHING \u00b7 4TH FORM: CONSTANT RESOUNDING SLASHES",
    ms: 900,
    pal: DSB_SOUND,
    decal: null,
    dash: { ghosts: 4 },
    impact: { at: 0.68, power: 1 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, a = fx.ang, pal = fx.pal, calm = fx.reduced, turn = fx.rng() < 0.5 ? -1 : 1, i, pt = [0, 0, 0];
      var haloA = vfxSpiral(x, y, 98, 60, a + Math.PI, 3.2 * turn, 104);
      var haloB = vfxSpiral(x, y, 98, 60, a, 3.2 * turn, 104);
      // each blade is a short crescent, so that the two are seen apart, one chasing the other
      var blade = { w: 34, taper: "blade", head: 0, tail: 0, glow: DSB_AMBER, hot: pal.glow, coreW: 0.16, aura: 0.12, flecks: 5, dry: false, seed: 21 };
      // what a blade leaves in the air behind it for a moment
      var wake = { w: 13, taper: [0.92, 0.04], head: 0, tail: 0, glow: pal.glow, core: false, flecks: 0, dry: true, aura: 0.2, alpha: 0.5, seed: 25, layer: "back" };
      // the chain is a row of beads that follows each blade round
      var link = function (L, mx, my) { if (L && L.front && typeof vfxStampDraw === "function") vfxStampDraw(L.front, "bead", mx, my, 10, 0, 1); };
      var chain = { w: 3.6, taper: [0.5, 0.2], head: 0, tail: 0, glow: pal.alt, core: false, flecks: 0, dry: false, aura: 0.3, seed: 23, step: 15, motif: link };
      var beats = [0.27, 0.37, 0.46, 0.54], sweep = function (p) { return Math.pow(dsbSeg(p, 0.18, 0.68), 1.25); };
      for (i = 0; i < 4; i++) {                    // a bomb where a blade is at each beat, on one blade and then the other
        vfxPathPoint(i % 2 ? haloB : haloA, sweep(beats[i]), pt);
        dsbBoom(fx, dsbIn(pt[0]), dsbIn(pt[1]), beats[i], 1.05 + 0.07 * i, 31 + i);
      }
      dsbBoom(fx, x, y, 0.68, 1.5, 37);
      fx.span(0.18, 0.84, function (u) {
        var p = 0.18 + 0.66 * u, h = sweep(p), out = dsbSmooth(dsbSeg(p, 0.68, 0.84)), t = Math.max(0, h - 0.078), c;
        wake.head = t; c = Math.max(0, h - 0.3); wake.tail = c + (t - c) * out; wake.alpha = 0.5 * (1 - out);
        if (wake.head > wake.tail) { wake.seed = 25; fx.ribbon(haloA, wake); wake.seed = 26; fx.ribbon(haloB, wake); }
        chain.head = Math.max(0, h - 0.07); c = Math.max(0, h - 0.24); chain.tail = c + (chain.head - c) * out; chain.alpha = 1 - out;
        if (chain.head > chain.tail) { fx.ribbon(haloA, chain); fx.ribbon(haloB, chain); }
        blade.head = h; blade.tail = t + (h - t) * out; blade.w = 34 - 8 * h;
        if (blade.head > blade.tail) { blade.seed = 21; fx.ribbon(haloA, blade); blade.seed = 22; fx.ribbon(haloB, blade); }
        fx.light(x, y, 130, pal.glow, 0.12 * (1 - out));
      });
      fx.at2(0.68, function () {
        fx.decal("gouges", x, y, { rot: a + 0.7 * turn });
        fx.emit("spark", x, y, 22, { spread: 6.2832, speed: [220, 560], life: [130, 280], size: [2, 3.6], color: [pal.alt, pal.hot, pal.core], glow: true });
        fx.emit("bead", x, y, 7, { spread: 6.2832, speed: [120, 300], life: [320, 560], size: [3.6, 5.8], color: [pal.glow, pal.hot], vz: [140, 250], bounce: 0.62, sub: DSB_GLINT, die: DSB_POP });
        if (!calm) fx.shake(5);
      });
    }
  }, {
    /* A barrage from every side: taut golden strings snap across the square one after another, faster
       and faster, each ending in a bead that bursts; then everything in the middle goes off at once. */
    name: "Fifth Form: String Performance",
    banner: "SOUND BREATHING \u00b7 5TH FORM: STRING PERFORMANCE",
    ms: 820,
    pal: DSB_SOUND,
    decal: "scorch",
    dash: { ghosts: 3 },
    impact: { at: 0.62, power: 1.05 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, a = fx.ang, pal = fx.pal, calm = fx.reduced, n = 8, i, th, off, cx, cy, l1, l2, pt = [0, 0, 0];
      var lines = [], ex = [], ey = [], ea = [], t0 = [0.19, 0.255, 0.315, 0.37, 0.42, 0.465, 0.505, 0.54];
      var string = { w: 6, taper: [0.8, 0.12], head: 0, tail: 0, glow: pal.alt, hot: pal.glow, coreW: 0.3, aura: 0.34, flecks: 3, dry: false, seed: 0, alpha: 1 };
      var hum = { w: 4, u: 0, alpha: 1, segs: 9, echo: false, glow: pal.alt, core: pal.hot, seed: 91, layer: "back" };
      var bead = { dir: 0, spread: 0.7, speed: [90, 230], life: [240, 420], size: [4.6, 7], color: [pal.glow, pal.hot], vz: [150, 240], bounce: 0.6, sub: DSB_GLINT, die: DSB_POP };
      var snap = { dir: 0, spread: 1.5, speed: [140, 380], life: [100, 210], size: [1.6, 3], color: [pal.alt, pal.hot], glow: true };
      var land = function (k) {
        return function () { bead.dir = ea[k]; snap.dir = ea[k]; fx.emit("bead", ex[k], ey[k], 3, bead); fx.emit("spark", ex[k], ey[k], 5, snap); };
      };
      for (i = 0; i < n; i++) {
        // each string comes from a new side (the golden angle never repeats itself) and misses the middle by a little
        th = a + 0.5 + i * 2.39996 + (fx.rng() - 0.5) * 0.5; off = (fx.rng() - 0.5) * 40;
        cx = x - Math.sin(th) * off; cy = y + Math.cos(th) * off;
        l1 = 112 + fx.rng() * 34; l2 = 66 + fx.rng() * 44;
        ex.push(dsbIn(cx + Math.cos(th) * l2)); ey.push(dsbIn(cy + Math.sin(th) * l2)); ea.push(th);      // an end that would be off the board lands on it
        lines.push(vfxLine(cx - Math.cos(th) * l1, cy - Math.sin(th) * l1, ex[i], ey[i], 6));
        fx.at2(t0[i] + 0.05, land(i));
        dsbBoom(fx, ex[i], ey[i], t0[i] + 0.05, 0.8 + 0.07 * (i % 3), 60 + i);
      }
      // the beads thrown ahead of the strings: they arc in, bounce, and go off round the square
      fx.at2(0.2, function () {
        var back = Math.min(fx.dist, 120);
        fx.emit("bead", x - fx.dir.x * back, y - fx.dir.y * back, 12, { dir: a, spread: 0.95, speed: [260, 520], life: [280, 500], size: [3.6, 5.6], color: [pal.glow, pal.hot], vz: [150, 270], bounce: 0.64, sub: DSB_GLINT, die: DSB_POP });
      });
      fx.span(0.18, 0.8, function (u) {
        var p = 0.18 + 0.62 * u, k, s;
        for (k = 0; k < n; k++) {
          s = p - t0[k];
          if (s <= 0 || s >= 0.24) continue;
          string.head = dsbOut(dsbSeg(s, 0, 0.05)); string.tail = dsbSmooth(dsbSeg(s, 0.06, 0.2));
          string.w = 6 - 3 * dsbSeg(s, 0.05, 0.2); string.seed = 50 + k;
          if (string.head > string.tail) fx.ribbon(lines[k], string);
          // the bead itself, at the front of its string until it goes off
          if (s < 0.05 && fx.L && fx.L.front && typeof vfxStampDraw === "function") {
            vfxPathPoint(lines[k], string.head, pt);
            vfxStampDraw(fx.L.front, "bead", pt[0], pt[1], 21, 0, 1);
          }
        }
      });
      dsbBoom(fx, x, y, 0.62, 1.45, 57);
      dsbBoom(fx, dsbX(fx, -8, 40), dsbY(fx, -8, 40), 0.66, 0.85, 58);
      dsbBoom(fx, dsbX(fx, 18, -36), dsbY(fx, 18, -36), 0.7, 0.9, 59);
      fx.at2(0.62, function () {
        fx.emit("bead", x, y, 10, { spread: 6.2832, speed: [130, 330], life: [320, 580], size: [3.6, 6], color: [pal.glow, pal.hot], vz: [150, 270], bounce: 0.64, sub: DSB_GLINT, die: DSB_POP });
        fx.emit("spark", x, y, 24, { spread: 6.2832, speed: [240, 600], life: [130, 280], size: [2, 3.6], color: [pal.alt, pal.alt, pal.core], glow: true });
        if (!calm) fx.shake(6);
      });
      fx.span(0.62, 1.04, function (u) {
        hum.u = u; hum.alpha = 0.9 * (1 - u); hum.seed = 91;
        fx.ring(x, y, 16 + 120 * dsbOut(u), hum);
        if (u > 0.2) { hum.u = u - 0.2; hum.alpha = 0.6 * (1 - u); hum.seed = 92; fx.ring(x, y, 16 + 120 * dsbOut(u - 0.2), hum); }
      });
    }
  }, {
    /* The score is written out along the way to the target, lit up once as it is read, and then played:
       three blasts, each larger than the last, the third on the square itself. The slow one of the
       four: a long build and a finish in three counts. */
    name: "Score Flash Detonation",
    banner: "SOUND BREATHING \u00b7 SCORE FLASH DETONATION",
    ms: 940,
    pal: DSB_SOUND,
    decal: "scorch",
    dash: { ghosts: 4 },
    impact: { at: 0.72, power: 1.25 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, a = fx.ang, pal = fx.pal, calm = fx.reduced;
      var back = Math.max(96, Math.min(fx.dist - 24, 196));
      var ax = dsbX(fx, -back, 0), ay = dsbY(fx, -back, 0), bx = dsbX(fx, 74, 0), by = dsbY(fx, 74, 0);
      var staff = { gap: 7.5, w: 2.3, notes: 6, alpha: 1, seed: 61 };
      var lit = { gap: 7.5, w: 3.4, notes: 6, alpha: 1, seed: 61, ink: false, glow: pal.core, core: pal.core };
      var hum = { w: 4.5, u: 0, alpha: 1, segs: 9, echo: false, glow: pal.alt, core: pal.hot, seed: 93, layer: "back" };
      fx.span(0.16, 0.84, function (u) {
        var p = 0.16 + 0.68 * u, s, f;
        // the staff's own clock: written out by 0.38, held while it is read, taken away after the second blast
        s = p < 0.38 ? 0.4 * dsbSeg(p, 0.16, 0.38) : p < 0.66 ? 0.4 + 0.35 * dsbSeg(p, 0.38, 0.66) : 0.75 + 0.25 * dsbSeg(p, 0.66, 0.84);
        vfxStaff(fx.L, ax, ay, bx, by, s, staff);
        f = dsbBump(dsbSeg(p, 0.4, 0.5));          // read once: the whole score lights up and goes dark again
        if (f > 0.02 && !calm) {
          lit.alpha = 0.85 * f;
          vfxStaff(fx.L, ax, ay, bx, by, s, lit);
          fx.light(x, y, 150, pal.hot, 0.3 * f);
          fx.light((ax + x) / 2, (ay + y) / 2, 130, pal.hot, 0.22 * f);
        }
      });
      // one, two, three
      dsbBoom(fx, dsbX(fx, -52, -14), dsbY(fx, -52, -14), 0.52, 1.05, 63);
      dsbBoom(fx, dsbX(fx, 40, 16), dsbY(fx, 40, 16), 0.62, 1.3, 64);
      dsbBoom(fx, x, y, 0.72, 1.75, 65);
      fx.at2(0.72, function () {
        fx.emit("bead", x, y, 12, { spread: 6.2832, speed: [140, 360], life: [340, 620], size: [3.8, 6.2], color: [pal.glow, pal.hot], vz: [160, 290], bounce: 0.64, sub: DSB_GLINT, die: DSB_POP });
        fx.emit("spark", x, y, 30, { spread: 6.2832, speed: [260, 660], life: [140, 300], size: [2, 4], color: [pal.alt, pal.alt, pal.core], glow: true });
        fx.emit("smoke", x, y, 5, { spread: 6.2832, speed: [20, 70], life: [420, 700], size: [22, 36], color: "#5A3A5E", color2: "#3A2140", ink: pal.ink, layer: "back" });
        if (!calm) fx.shake(8);
      });
      fx.span(0.72, 1.08, function (u) {
        hum.u = u; hum.alpha = 0.95 * (1 - u); hum.seed = 93;
        fx.ring(x, y, 18 + 150 * dsbOut(u), hum);
        if (u > 0.16) { hum.u = u - 0.16; hum.alpha = 0.7 * (1 - u); hum.seed = 94; fx.ring(x, y, 18 + 150 * dsbOut(u - 0.16), hum); }
        if (u > 0.32) { hum.u = u - 0.32; hum.alpha = 0.5 * (1 - u); hum.seed = 95; fx.ring(x, y, 18 + 150 * dsbOut(u - 0.32), hum); }
        fx.light(x, y, 150, pal.glow, 0.3 * (1 - u) * (1 - u));
      });
    }
  }]);

  /* ================= b1: Giyu Tomioka, Water Breathing ================= */
  vfxAbilities("demon-slayer", "b1", [{
    /* One level cut, as flat as the surface of a pond: it lies across the board however the bishop came,
       because water is level. Small waves rear off it where it passed and droplets jump up and fall
       back into it. The quick one: over before the others have begun. */
    name: "First Form: Water Surface Slash",
    banner: "WATER BREATHING \u00b7 1ST FORM: WATER SURFACE SLASH",
    ms: 720,
    pal: DSB_WATER,
    decal: "ripples",
    dash: { ghosts: 4 },
    impact: { at: 0.4, power: 1 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, pal = fx.pal, sx = fx.dir.x < 0 ? -1 : 1, calm = fx.reduced;
      var mx = x < 112 ? 112 : x > 688 ? 688 : x;      // on the two outer files the cut is moved in, or half of it would lie off the board
      var cut = vfxLine(mx - sx * 138, y, mx + sx * 138, y, 10);
      var foam = vfxLine(mx - sx * 120, y - 7.5, mx + sx * 126, y - 7.5, 8);
      var under = vfxLine(mx - sx * 112, y + 8, mx + sx * 112, y + 8, 8);
      var blade = { w: 19, taper: [0.66, 0.1], head: 0, tail: 0, hot: pal.alt, coreW: 0.34, aura: 0.4, flecks: 6, seed: 101 };
      var line = { w: 4.2, taper: [0.5, 0.5], head: 0, tail: 0, glow: pal.hot, core: pal.core, coreW: 0.5, aura: 0.3, flecks: 0, dry: false, seed: 102 };
      var shade = { w: 6, taper: [0.5, 0.5], head: 0, tail: 0, ink: false, core: false, aura: 0, flecks: 0, dry: false, alpha: 0.5, seed: 103, layer: "back" };
      var crest = { glow: pal.glow, core: pal.core, alt: pal.hot, ink: pal.ink, alpha: 1, flip: sx < 0, seed: 0 };
      var at = [-64, 4, 72], big = [25, 33, 23], when = [0.25, 0.3, 0.34];
      var jump = { dir: -Math.PI / 2, spread: 1.5, speed: [20, 110], life: [380, 640], size: [3, 5.6], color: [pal.alt, pal.hot, pal.core], vz: [110, 240], trail: 6 };
      var spray = function (k) { return function () { fx.emit("droplet", mx + sx * at[k], y - 2, 7, jump); }; };
      fx.span(0.19, 0.74, function (u) {
        var p = 0.19 + 0.55 * u, h = dsbOut(dsbSeg(p, 0.19, 0.34)), t = dsbSmooth(dsbSeg(p, 0.42, 0.72)), k, c;
        shade.head = h; shade.tail = t;
        if (h > t) fx.ribbon(under, shade);
        blade.head = h; blade.tail = t; blade.w = 19 - 7 * dsbSeg(p, 0.4, 0.72);
        if (h > t) fx.ribbon(cut, blade);
        line.head = dsbOut(dsbSeg(p, 0.21, 0.36)); line.tail = dsbSmooth(dsbSeg(p, 0.4, 0.66));
        if (line.head > line.tail) fx.ribbon(foam, line);
        for (k = 0; k < 3; k++) {
          c = dsbSeg(p, when[k], when[k] + 0.4);
          if (c <= 0 || c >= 1) continue;
          crest.seed = 110 + k;
          vfxWaveCrest(fx.L, mx + sx * at[k], y - big[k] * 0.62, big[k], 0, 0.1 + 0.9 * c, crest);
        }
        fx.light(x, y, 120, pal.glow, 0.2 * dsbBump(dsbSeg(p, 0.19, 0.6)));
      });
      fx.at2(0.25, spray(0)); fx.at2(0.3, spray(1)); fx.at2(0.34, spray(2));
      fx.at2(0.4, function () {
        fx.emit("spark", x, y, 14, { dir: sx > 0 ? 0 : Math.PI, spread: 0.7, speed: [260, 620], life: [110, 240], size: [1.8, 3.2], color: [pal.core, pal.hot], glow: true });
        fx.emit("droplet", x, y - 2, 10, { dir: -Math.PI / 2, spread: 2.2, speed: [40, 150], life: [400, 680], size: [3, 6], color: [pal.alt, pal.hot, pal.core], vz: [140, 280], trail: 6 });
        if (!calm) fx.shake(3);
      });
    }
  }, {
    /* Two tides come down the bishop's diagonal and weave through each other across the square, a thread
       of foam between them; where they cross on the target a wave breaks. It flows: nothing in it stops
       or snaps. */
    name: "Third Form: Flowing Dance",
    banner: "WATER BREATHING \u00b7 3RD FORM: FLOWING DANCE",
    ms: 880,
    pal: DSB_WATER,
    decal: "ripples",
    dash: { ghosts: 4 },
    impact: { at: 0.62, power: 0.95 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, a = fx.ang, pal = fx.pal, calm = fx.reduced;
      var back = Math.max(120, Math.min(fx.dist, 200)), len = back + 96;
      var sx0 = dsbX(fx, -back, 0), sy0 = dsbY(fx, -back, 0), ex0 = dsbX(fx, 96, 0), ey0 = dsbY(fx, 96, 0);
      // the same wave twice, one the mirror of the other: they cross where the swing is nought, and one such place is the target
      var cyc = len / 190, ph = -(back / len) * cyc * 6.2832;
      var tideA = vfxWave(sx0, sy0, ex0, ey0, 38, cyc, ph, 44);
      var tideB = vfxWave(sx0, sy0, ex0, ey0, -32, cyc, ph, 44);
      var thread = vfxWave(sx0, sy0, ex0, ey0, 15, cyc * 2, ph * 2 + 1.2, 56);
      var claw = { glow: pal.glow, core: pal.core, alt: pal.hot, ink: pal.ink, alpha: 1, flip: false, seed: 0 };
      var crests = function (L, mx, my, ang, i) {
        var side = i % 2 ? 1 : -1;
        claw.flip = side > 0; claw.seed = 130 + i;
        vfxWaveCrest(L, mx - Math.sin(ang) * side * 12, my + Math.cos(ang) * side * 12, 15, ang, 0.5, claw);
      };
      // deep blue water with a lighter back: the cyan and the white are kept for the foam, the crests and the heart of each stroke
      var one = { w: 26, taper: "wave", head: 0, tail: 0, hot: DSB_TIDE, coreW: 0.15, aura: 0.24, flecks: 6, seed: 121, step: 58, motif: crests };
      var two = { w: 19, taper: "wave", head: 0, tail: 0, hot: pal.alt, coreW: 0.17, aura: 0.24, flecks: 4, seed: 122 };
      var fine = { w: 5, taper: [0.3, 0.3], head: 0, tail: 0, glow: pal.hot, core: pal.core, coreW: 0.5, aura: 0.3, flecks: 0, dry: false, seed: 123 };
      var breakA = { glow: pal.glow, core: pal.core, alt: pal.hot, ink: pal.ink, alpha: 1, flip: false, seed: 141 };
      var breakB = { glow: pal.alt, core: pal.core, alt: pal.core, ink: pal.ink, alpha: 1, flip: true, seed: 142 };
      var shed = { dir: 0, spread: 1.6, speed: [50, 170], life: [320, 560], size: [2.6, 5], color: [pal.alt, pal.hot, pal.core], vz: [50, 140], curl: 0.5, trail: 6 };
      var pt = [0, 0, 0], clock = 0;
      fx.span(0.18, 0.9, function (u) {
        var p = 0.18 + 0.72 * u, h;
        // a tide comes on steadily from the first frame; only its end is eased
        h = dsbSeg(p, 0.24, 0.72); h = 0.65 * h + 0.35 * dsbSmooth(h); two.head = h; two.tail = dsbSmooth(dsbSeg(p, 0.5, 0.9));
        if (two.head > two.tail) fx.ribbon(tideB, two);
        h = dsbSeg(p, 0.18, 0.66); h = 0.65 * h + 0.35 * dsbSmooth(h); one.head = h; one.tail = dsbSmooth(dsbSeg(p, 0.44, 0.86));
        if (one.head > one.tail) fx.ribbon(tideA, one);
        fine.head = dsbSmooth(dsbSeg(p, 0.3, 0.78)); fine.tail = dsbSmooth(dsbSeg(p, 0.52, 0.9));
        if (fine.head > fine.tail) fx.ribbon(thread, fine);
        // droplets come off the front of the leading tide and curl away on the air
        clock += fx.dt;
        if (clock >= 44 && h > 0.04 && h < 0.98) {
          clock = 0;
          vfxPathPoint(tideA, h, pt); shed.dir = pt[2];
          fx.emit("droplet", pt[0], pt[1], 2, shed);
        }
        fx.light(x, y, 130, pal.glow, 0.18 * dsbBump(dsbSeg(p, 0.3, 0.9)));
      });
      fx.span(0.56, 1.02, function (u) {
        vfxWaveCrest(fx.L, dsbX(fx, 4, -10), dsbY(fx, 4, -10), 46, a + 0.5, u, breakA);
        if (u > 0.12) vfxWaveCrest(fx.L, dsbX(fx, -6, 22), dsbY(fx, -6, 22), 32, a - 0.4, u - 0.12, breakB);
      });
      fx.at2(0.62, function () {
        fx.emit("droplet", x, y, 16, { dir: a, spread: 2.4, speed: [90, 300], life: [380, 680], size: [3, 6], color: [pal.alt, pal.hot, pal.core], vz: [100, 240], curl: 0.3, trail: 6, sub: DSB_FOAM });
        fx.emit("spark", x, y, 10, { dir: a, spread: 1.4, speed: [200, 480], life: [110, 220], size: [1.6, 3], color: pal.core, glow: true });
        if (!calm) fx.shake(3);
      });
    }
  }, {
    /* A whirlpool closes on the square: three arms of water wind inwards, faster and tighter, droplets
       are dragged in from all round, and when it can wind no further it bursts upwards. Two parts: a
       long pull in, then the burst. */
    name: "Sixth Form: Whirlpool",
    banner: "WATER BREATHING \u00b7 6TH FORM: WHIRLPOOL",
    ms: 900,
    pal: DSB_WATER,
    decal: "ripples",
    dash: { ghosts: 3 },
    impact: { at: 0.66, power: 1.1 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, a = fx.ang, pal = fx.pal, calm = fx.reduced, spin = fx.rng() < 0.5 ? -1 : 1, i;
      var arms = [];
      var arm = { w: 20, taper: "blade", head: 0, tail: 0, hot: DSB_TIDE, coreW: 0.17, aura: 0.24, flecks: 3, dry: false, seed: 0, alpha: 1 };
      var eddy = { w: 5, u: 0.3, alpha: 1, segs: 7, rot: 0, echo: false, glow: pal.alt, core: pal.hot, seed: 151, layer: "back" };
      var suck = { dir: 0, spread: 0.22, speed: [330, 430], life: [300, 380], size: [3.6, 6.2], color: [pal.alt, pal.hot, pal.core], z: 0, vz: 0, grav: 0, drag: 0.3, curl: 0, trail: 8 };
      var crest = { glow: pal.glow, core: pal.core, alt: pal.hot, ink: pal.ink, alpha: 1, flip: spin < 0, seed: 0 };
      var clock = 0;
      for (i = 0; i < 3; i++) arms.push(vfxSpiral(x, y, 86, 7, a + i * 2.0944, 1.3 * spin, 40));
      fx.span(0.18, 0.7, function (u) {
        var p = 0.18 + 0.52 * u, pull = dsbSeg(p, 0.18, 0.66), grow = dsbSmooth(dsbSeg(p, 0.18, 0.28)), gone = dsbSeg(p, 0.66, 0.7), k, c, th, rr;
        // the floor of the pool: broken rings that turn against each other and close in
        eddy.alpha = 0.8 * grow * (1 - gone); eddy.w = 5;
        eddy.rot = spin * pull * pull * 11; eddy.seed = 151; fx.ring(x, y, 92 - 26 * pull, eddy);
        eddy.rot = -spin * pull * pull * 8; eddy.seed = 152; fx.ring(x, y, 60 - 26 * pull, eddy);
        for (k = 0; k < 3; k++) {
          // each arm is a stroke that runs down its spiral again and again, a little faster each time
          c = pull * pull * 1.4 + pull * 1.1 + k / 3; c -= Math.floor(c);
          arm.head = Math.min(1, c * 1.42); arm.tail = Math.max(0, c * 1.42 - 0.42);
          arm.w = (13 + 9 * pull) * grow; arm.alpha = 1 - gone; arm.seed = 160 + k;
          arm.hot = k === 1 ? pal.alt : DSB_TIDE;      // one arm in three is the pale one
          if (arm.head > arm.tail && arm.w > 1) fx.ribbon(arms[k], arm);
        }
        clock += fx.dt;
        if (clock >= 30 && p > 0.19 && p < 0.56) {
          clock = 0;
          th = fx.rng() * 6.2832; rr = 132 + fx.rng() * 30;
          suck.dir = th + Math.PI - 0.7 * spin;
          fx.emit("droplet", x + Math.cos(th) * rr, y + Math.sin(th) * rr, 3, suck);
        }
        fx.light(x, y, 110, pal.glow, 0.2 * pull * (1 - gone));
      });
      fx.at2(0.66, function () {
        fx.emit("droplet", x, y, 30, { spread: 6.2832, speed: [80, 300], life: [420, 760], size: [3, 6.4], color: [pal.alt, pal.hot, pal.core], vz: [170, 340], trail: 6, sub: DSB_FOAM });
        fx.emit("mist", x, y, 5, { spread: 6.2832, speed: [20, 70], life: [420, 680], size: [44, 70], color: "rgba(214,240,255,0.5)", color2: "rgba(86,150,226,0.36)", layer: "back" });
        fx.emit("spark", x, y, 16, { spread: 6.2832, speed: [220, 520], life: [110, 230], size: [1.6, 3], color: pal.core, glow: true });
        if (!calm) fx.shake(5);
      });
      fx.span(0.66, 1.06, function (u) {
        var k, th, d = 22 + 26 * dsbOut(u);
        for (k = 0; k < 4; k++) {                  // the burst: four waves thrown outwards, each breaking the way the pool turned
          th = a + 0.785 + k * 1.5708;
          crest.seed = 170 + k;
          vfxWaveCrest(fx.L, x + Math.cos(th) * d, y + Math.sin(th) * d, 24 + 16 * dsbOut(u), th + 1.5708, 0.16 + 0.84 * u, crest);
        }
        fx.light(x, y, 140, pal.hot, 0.24 * (1 - u) * (1 - u));
      });
    }
  }, {
    /* Everything stops. A dome of still water stands over the square at once, with no build at all; for
       a breath nothing moves but the rings on it; then the target is taken apart by dozens of small
       white cuts, and the drops that hung in the air fall. The quiet one. */
    name: "Eleventh Form: Dead Calm",
    banner: "WATER BREATHING \u00b7 11TH FORM: DEAD CALM",
    ms: 940,
    pal: DSB_WATER,
    decal: "ripples",
    dash: { ghosts: 3, intake: false },            // no breath is drawn in: the calm starts from nothing
    impact: { at: 0.7, power: 0.85 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, pal = fx.pal, calm = fx.reduced;
      var dome = { glow: pal.glow, core: pal.core, ink: pal.ink, tint: 0.24, alpha: 1 };
      var cuts = { len: 40, glow: pal.alt, core: pal.core, ink: pal.ink, alpha: 1, seed: 181 };
      var more = { len: 30, glow: pal.hot, core: pal.core, ink: pal.ink, alpha: 1, seed: 183 };
      var last = { len: 70, glow: pal.alt, core: pal.core, ink: pal.ink, alpha: 1, seed: 182 };
      fx.span(0.19, 1.08, function (u) {
        var p = 0.19 + 0.89 * u, s;
        // the dome's own clock: up in a blink, held, and released after the hit
        s = p < 0.25 ? 0.16 * dsbSeg(p, 0.19, 0.25) : p < 0.8 ? 0.16 + 0.6 * dsbSeg(p, 0.25, 0.8) : 0.76 + 0.24 * dsbSeg(p, 0.8, 1.08);
        vfxDome(fx.L, x, y, 112, s, dome);
        if (!calm) fx.dim(0.2 * dsbSmooth(dsbSeg(p, 0.19, 0.27)) * (1 - dsbSeg(p, 0.7, 0.86)));
        fx.light(x, y, 150, pal.glow, 0.12 * dsbBump(dsbSeg(p, 0.19, 1.0)));
      });
      // drops that hang in the stopped air, and fall when it is over
      fx.at2(0.22, function () {
        fx.emit("droplet", x, y, 12, { spread: 6.2832, speed: [70, 210], life: [600, 680], size: [2.6, 4.8], color: [pal.hot, pal.core, pal.alt], z: [18, 62], vz: 0, grav: 0, drag: 9, curl: 0, trail: 0 });
      });
      fx.span(0.36, 0.72, function (u) {
        // two flurries on top of each other, the second a beat behind: dozens of small cuts, never one big one
        vfxCuts(fx.L, x, y, 40, 60, u, cuts);
        if (u > 0.08) vfxCuts(fx.L, x, y, 34, 52, (u - 0.08) / 0.92, more);
        fx.light(x, y, 70, pal.core, 0.14 * dsbBump(u));
      });
      fx.span(0.62, 0.8, function (u) {            // the last few, longer, as the hit lands
        vfxCuts(fx.L, x, y, 26, 9, u, last);
      });
      fx.at2(0.7, function () {
        fx.emit("droplet", x, y, 14, { spread: 6.2832, speed: [10, 70], life: [520, 820], size: [2.6, 5], color: [pal.hot, pal.core, pal.alt], z: [24, 70], vz: [-10, 40], trail: 5 });
        fx.emit("spark", x, y, 12, { spread: 6.2832, speed: [160, 380], life: [100, 200], size: [1.4, 2.6], color: pal.core, glow: true });
      });
    }
  }]);

  /* ================= b2: Zenitsu Agatsuma, Thunder Breathing ================= */
  vfxAbilities("demon-slayer", "b2", [{
    /* One dash, dead level, through the middle of the square and out the other side before the eye has
       caught it: it is ruled straight across the board however the bishop came, so it cuts the square
       in two. What is left is the lightning along the line it took and the rings of the sound catching
       up. The fastest of all twelve: the hit lands a third of the way in. */
    name: "First Form: Thunderclap and Flash",
    banner: "THUNDER BREATHING \u00b7 1ST FORM: THUNDERCLAP AND FLASH",
    ms: 700,
    pal: DSB_THUNDER,
    decal: "bolt",
    dash: { ghosts: 5 },
    impact: { at: 0.3, power: 1.1 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, pal = fx.pal, calm = fx.reduced, i, j, t, R, cx, hx = fx.dir.x < 0 ? -1 : 1, a = hx > 0 ? 0 : Math.PI;
      var back = Math.max(150, Math.min(fx.dist, 250)), sx0 = x - hx * back, ex0 = x + hx * 132;
      var dashPath = vfxLine(sx0, y, ex0, y, 10);
      var streak = { w: 24, taper: [0.78, 0.06], head: 0, tail: 0, hot: pal.hot, coreW: 0.4, aura: 0.4, flecks: 8, dry: false, seed: 201, alpha: 1 };
      var bolt = { w: 8, jag: 15, branches: 4, u: 0, rejag: calm ? 1 : 6, head: 1, tail: 0, alpha: 1 };      // asked for less motion: it strikes once and stands
      // the rings of the sound: three hoops the dash has gone through, seen from the side, the largest furthest back
      var hoops = [], size = [36, 56, 80], place = [34, 4, -30], born = [0.3, 0.335, 0.37], p0, half;
      var hoop = { w: 9, taper: "crescent", alpha: 1, flecks: 0, dry: false, coreW: 0.3, aura: 0.36, seed: 0 };
      for (i = 0; i < 3; i++) {
        R = size[i]; cx = x + hx * place[i];
        for (half = 0; half < 2; half++) {
          p0 = [];
          for (j = 0; j <= 14; j++) {
            t = (half + j / 14) * Math.PI;
            p0.push(cx + hx * R * 0.3 * Math.sin(t), y + hx * R * Math.cos(t));
          }
          hoops.push(p0);
        }
      }
      fx.span(0.19, 0.66, function (u) {
        var p = 0.19 + 0.47 * u, k, s, b;
        streak.head = dsbSeg(p, 0.19, 0.27); streak.tail = dsbSmooth(dsbSeg(p, 0.3, 0.52)); streak.w = 24 - 12 * dsbSeg(p, 0.3, 0.52);
        if (streak.head > streak.tail) fx.ribbon(dashPath, streak);
        if (p >= 0.25) {
          // the lightning left standing in the line of the dash: it strikes again a few times as it dies
          bolt.u = dsbSeg(p, 0.25, 0.66); bolt.alpha = 1 - bolt.u * bolt.u; bolt.tail = dsbSmooth(dsbSeg(p, 0.42, 0.66)) * 0.9;
          fx.bolt(sx0, y, ex0, y, bolt);
        }
        for (k = 0; k < 3; k++) {
          s = dsbSeg(p, born[k], born[k] + 0.24);
          if (s <= 0 || s >= 1) continue;
          b = Math.sin(Math.PI * Math.sqrt(s));      // open at once, thin slowly
          hoop.w = 2 + 9 * b; hoop.alpha = b; hoop.seed = 210 + k;
          fx.ribbon(hoops[2 * k], hoop); hoop.seed = 220 + k; fx.ribbon(hoops[2 * k + 1], hoop);
        }
        fx.light(x, y, 130, pal.glow, 0.28 * dsbBump(dsbSeg(p, 0.19, 0.6)));
      });
      fx.at2(0.3, function () {
        fx.emit("arc", x, y, 9, { dir: a + 1.5708, spread: 1.3, speed: [160, 440], life: [110, 240], size: [14, 28], color: pal.hot, color2: pal.core });
        fx.emit("arc", x, y, 9, { dir: a - 1.5708, spread: 1.3, speed: [160, 440], life: [110, 240], size: [14, 28], color: pal.hot, color2: pal.core });
        fx.emit("spark", x, y, 26, { dir: a, spread: 0.9, speed: [320, 760], life: [120, 260], size: [2, 3.6], color: [pal.hot, pal.core, pal.glow], glow: true });
        fx.emit("ember", x, y, 8, { dir: a, spread: 2.6, speed: [40, 150], life: [360, 620], size: [2, 3.6], color: [pal.glow, pal.hot], color2: pal.glow, curl: 0.5, sub: DSB_CRACKLE, die: DSB_SNAP });
        if (!calm) fx.shake(5);
      });
      fx.at2(0.36, function () {
        fx.emit("arc", x - hx * back * 0.5, y, 6, { spread: 6.2832, speed: [80, 260], life: [100, 220], size: [12, 22], color: pal.hot, color2: pal.core });
        fx.emit("arc", x + hx * 84, y, 6, { spread: 6.2832, speed: [80, 260], life: [100, 220], size: [12, 22], color: pal.hot, color2: pal.core });
      });
    }
  }, {
    /* Six dashes in the time of one. Each streak leaves the last one's end, crosses the square and
       turns on the far side, and each leaves a gold line hanging where it went; the sixth goes through
       the middle. Six even beats and the hit on the last. */
    name: "First Form: Thunderclap and Flash \u2013 Sixfold",
    banner: "THUNDER BREATHING \u00b7 1ST FORM: THUNDERCLAP AND FLASH \u2013 SIXFOLD",
    ms: 860,
    pal: DSB_THUNDER,
    decal: "bolt",
    dash: { ghosts: 5 },
    impact: { at: 0.63, power: 1.1 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, a = fx.ang, pal = fx.pal, calm = fx.reduced, hand = fx.rng() < 0.5 ? -1 : 1, k, th, rr;
      var px = [], py = [], lines = [], t0 = [0.19, 0.265, 0.34, 0.415, 0.49, 0.565];
      var bolt = { w: 8, jag: 8, branches: 2, u: 0, rejag: calm ? 1 : 3, head: 1, tail: 0, alpha: 1 };
      var ghost = { w: 10, taper: [0.5, 0.5], head: 1, tail: 0, core: false, hot: pal.hot, aura: 0.34, flecks: 0, dry: false, alpha: 1, seed: 0 };
      var flash = { w: 12, taper: [0.5, 0.5], head: 1, tail: 0, glow: pal.hot, core: pal.core, coreW: 0.5, aura: 0.4, flecks: 0, dry: false, alpha: 1, seed: 0 };
      var snap = { dir: 0, spread: 1.6, speed: [160, 420], life: [100, 220], size: [1.8, 3.2], color: [pal.hot, pal.core], glow: true };
      var arcs = { dir: 0, spread: 2.4, speed: [90, 280], life: [100, 210], size: [11, 20], color: pal.hot, color2: pal.core };
      var turnAt = function (i) {
        return function () {
          snap.dir = Math.atan2(py[i + 1] - py[i], px[i + 1] - px[i]); arcs.dir = snap.dir + Math.PI;
          fx.emit("spark", px[i + 1], py[i + 1], 7, snap); fx.emit("arc", px[i + 1], py[i + 1], 3, arcs);
        };
      };
      for (k = 0; k <= 5; k++) {
        th = a + Math.PI + k * 2.55 * hand; rr = k % 2 ? 120 : 102;
        px.push(dsbIn(x + Math.cos(th) * rr)); py.push(dsbIn(y + Math.sin(th) * rr));      // at the rim a dash turns on the edge of the board
      }
      px.push(x - (px[5] - x) * 1.02); py.push(y - (py[5] - y) * 1.02);      // the sixth: straight through the middle
      for (k = 0; k < 6; k++) { lines.push(vfxLine(px[k], py[k], px[k + 1], py[k + 1], 6)); fx.at2(t0[k] + 0.045, turnAt(k)); }
      fx.span(0.19, 1.0, function (u) {
        var p = 0.19 + 0.81 * u, i, s, f;
        for (i = 0; i < 6; i++) {
          s = p - t0[i];
          if (s <= 0) continue;
          if (s > 0.03 && s < 0.44) {              // the gold line that hangs where a dash went
            f = dsbSeg(s, 0.1, 0.44);
            ghost.alpha = 0.9 * (1 - f) * (1 - f); ghost.w = 10 - 6 * f; ghost.head = dsbSeg(s, 0, 0.045); ghost.seed = 240 + i;
            fx.ribbon(lines[i], ghost);
          }
          if (s < 0.17) {
            bolt.head = dsbSeg(s, 0, 0.045); bolt.tail = dsbSmooth(dsbSeg(s, 0.07, 0.17)); bolt.u = s / 0.17; bolt.alpha = 1;
            bolt.w = i === 5 ? 11 : 8;
            if (bolt.head > bolt.tail) fx.bolt(px[i], py[i], px[i + 1], py[i + 1], bolt);
          }
        }
        f = 1 - dsbSeg(p, 0.63, 0.75);
        if (p >= 0.63 && f > 0 && !calm) {         // on the hit every line is lit once more, all six together
          for (i = 0; i < 6; i++) { flash.alpha = f * f; flash.w = 5 + 8 * f; flash.seed = 250 + i; fx.ribbon(lines[i], flash); }
        }
        fx.light(x, y, 130, pal.glow, 0.2 * dsbBump(dsbSeg(p, 0.19, 0.9)));
      });
      fx.at2(0.63, function () {
        fx.emit("spark", x, y, 26, { spread: 6.2832, speed: [260, 640], life: [120, 260], size: [2, 3.6], color: [pal.hot, pal.core, pal.glow], glow: true });
        fx.emit("arc", x, y, 12, { spread: 6.2832, speed: [140, 400], life: [110, 240], size: [14, 26], color: pal.hot, color2: pal.core });
        fx.emit("ember", x, y, 8, { spread: 6.2832, speed: [40, 140], life: [360, 620], size: [2, 3.6], color: [pal.glow, pal.hot], color2: pal.glow, curl: 0.5, sub: DSB_CRACKLE, die: DSB_SNAP });
        if (!calm) fx.shake(5);
      });
    }
  }, {
    /* Too fast to see: a white line from one edge of the board to the other, there all at once. Then
       nothing, for as long as it takes the thunder to arrive; then the line throws out its bolts and
       the clap goes over the whole board. Three parts: a blink, a wait, the storm. */
    name: "First Form: Thunderclap and Flash \u2013 Godspeed",
    banner: "THUNDER BREATHING \u00b7 1ST FORM: THUNDERCLAP AND FLASH \u2013 GODSPEED",
    ms: 920,
    pal: DSB_THUNDER,
    decal: "bolt",
    dash: { ghosts: 5 },
    impact: { at: 0.64, power: 1.5 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, a = fx.ang, pal = fx.pal, calm = fx.reduced, i, f, side, len, th;
      var rb = dsbReach(fx, -1), rf = dsbReach(fx, 1);
      var sx0 = dsbX(fx, -rb, 0), sy0 = dsbY(fx, -rb, 0), ex0 = dsbX(fx, rf, 0), ey0 = dsbY(fx, rf, 0);
      var line = vfxLine(sx0, sy0, ex0, ey0, 16);
      var streak = { w: 6, taper: [0.5, 0.5], head: 1, tail: 0, hot: pal.hot, coreW: 0.5, aura: 0.4, flecks: 10, dry: false, seed: 261, alpha: 1 };
      var thread = { w: 4, taper: [0.5, 0.5], head: 1, tail: 0, core: pal.hot, coreW: 0.4, aura: 0.3, flecks: 0, dry: false, seed: 262, alpha: 1 };
      // the bolts: each leaves the line at its own place, to one side and then the other, the nearest to the target first
      var along = [-28, 34, -92, 96, -160, 164], bx0 = [], by0 = [], bx1 = [], by1 = [], t0 = [];
      var bolt = { w: 10, jag: 13, branches: 3, u: 0, rejag: calm ? 1 : 4, head: 1, tail: 0, alpha: 1 };
      var clap = { w: 22, u: 0, alpha: 1, segs: 7, seed: 271 };
      var roll = { w: 10, u: 0, alpha: 1, segs: 9, glow: pal.alt, core: pal.core, seed: 272, echo: false };
      var crawl = { spread: 6.2832, speed: [40, 180], life: [90, 190], size: [10, 18], color: pal.hot, color2: pal.core };
      var clock = 0;
      for (i = 0; i < 6; i++) {
        f = Math.max(-rb + 20, Math.min(rf - 20, along[i])); side = i % 2 ? 1 : -1;
        len = 96 + fx.rng() * 52; th = a + side * (1.5708 - 0.5 + fx.rng() * 0.6);
        bx0.push(dsbX(fx, f, 0)); by0.push(dsbY(fx, f, 0));
        bx1.push(bx0[i] + Math.cos(th) * len); by1.push(by0[i] + Math.sin(th) * len);
        t0.push(0.44 + 0.032 * i);
      }
      fx.span(0.17, 1.0, function (u) {
        var p = 0.17 + 0.83 * u, k, s, w, al;
        if (p < 0.26) {                            // the blink: the whole line at once, swelling for three frames
          s = dsbSeg(p, 0.17, 0.215); streak.w = calm ? 9 : 7 + 21 * s - 14 * dsbSeg(p, 0.215, 0.26); streak.alpha = 1;   // asked for less motion: the line without the swell
          fx.ribbon(line, streak);
        } else if (p < 0.64) {                     // the wait: a thread of light hangs where it went, and creeps
          thread.w = 4.5; thread.alpha = 0.85;
          fx.ribbon(line, thread);
          clock += fx.dt;
          if (clock >= 60 && p < 0.44) { clock = 0; s = -rb + fx.rng() * (rb + rf); fx.emit("arc", dsbX(fx, s, 0), dsbY(fx, s, 0), 1, crawl); }
        } else if (p < 0.86) {                     // the clap: the line is white again and burns away
          s = dsbSeg(p, 0.64, 0.86); streak.w = (calm ? 11 : 30) * (1 - s) + 3; streak.alpha = 1 - s * s;
          fx.ribbon(line, streak);
        }
        for (k = 0; k < 6; k++) {
          s = p - t0[k];
          if (s <= 0 || s >= 0.3) continue;
          bolt.head = dsbOut(dsbSeg(s, 0, 0.06)); bolt.tail = dsbSmooth(dsbSeg(s, 0.17, 0.3)); bolt.u = s / 0.3; bolt.alpha = 1 - dsbSeg(s, 0.2, 0.3) * 0.5;
          if (bolt.head > bolt.tail) fx.bolt(bx0[k], by0[k], bx1[k], by1[k], bolt);
        }
        if (!calm) fx.dim(0.26 * dsbSmooth(dsbSeg(p, 0.2, 0.3)) * (1 - dsbSeg(p, 0.6, 0.7)));
        w = dsbSeg(p, 0.64, 1.0);
        if (p >= 0.64 && w < 1) {                  // the thunder itself: one heavy ring and a blue one rolling after it
          al = 1 - w;
          clap.u = w; clap.alpha = al; clap.w = 22 * (1 - w) + 3;
          fx.ring(x, y, 30 + 290 * dsbOut(w), clap);
          roll.u = w; roll.alpha = 0.8 * al;
          fx.ring(x, y, 20 + 200 * dsbOut(w), roll);
          fx.light(x, y, 220, pal.glow, 0.34 * al * al);
        }
        fx.light(x, y, 110, pal.hot, 0.3 * (1 - dsbSeg(p, 0.17, 0.3)));
      });
      fx.at2(0.44, function () {
        fx.emit("arc", x, y, 8, { spread: 6.2832, speed: [120, 340], life: [110, 230], size: [14, 26], color: pal.hot, color2: pal.core });
      });
      fx.at2(0.64, function () {
        fx.emit("spark", x, y, 40, { spread: 6.2832, speed: [300, 820], life: [140, 320], size: [2, 4], color: [pal.hot, pal.core, pal.glow], glow: true });
        fx.emit("arc", x, y, 18, { spread: 6.2832, speed: [180, 520], life: [120, 260], size: [16, 30], color: pal.hot, color2: pal.core });
        fx.emit("smoke", x, y, 6, { spread: 6.2832, speed: [50, 150], life: [380, 620], size: [24, 40], color: "#4B4470", color2: "#2C2748", ink: pal.ink, layer: "back" });
        fx.emit("ember", x, y, 12, { spread: 6.2832, speed: [60, 200], life: [400, 700], size: [2.2, 4], color: [pal.glow, pal.hot], color2: pal.glow, curl: 0.5, sub: DSB_CRACKLE, die: DSB_SNAP });
        if (!calm) fx.shake(9);
      });
    }
  }, {
    /* The Flaming Thunder God: a dragon of gold lightning comes down the diagonal with its jaws open,
       fire standing along its back, and closes them on the square; it goes on through and burns out
       beyond. The big one: the longest build and the heaviest hit of the four. */
    name: "Seventh Form: Honoikazuchi no Kami (Flaming Thunder God)",
    banner: "THUNDER BREATHING \u00b7 7TH FORM: HONOIKAZUCHI NO KAMI (FLAMING THUNDER GOD)",
    ms: 950,
    pal: DSB_THUNDER,
    decal: "bolt",
    dash: { ghosts: 4 },
    impact: { at: 0.58, power: 1.35 },
    run: function (fx) {
      var x = fx.at.x, y = fx.at.y, a = fx.ang, pal = fx.pal, calm = fx.reduced, i, f, side;
      var back = Math.max(150, Math.min(fx.dist + 20, 250)), len = back + 124, hit = (back + 14) / len;
      var sx0 = dsbX(fx, -back, 0), sy0 = dsbY(fx, -back, 0), ex0 = dsbX(fx, 124, 0), ey0 = dsbY(fx, 124, 0);
      var spine = vfxWave(sx0, sy0, ex0, ey0, 24, len / 250, 0.6, 46);
      var fin = { glow: DSB_FIRE, hot: pal.glow, core: pal.hot, ink: pal.ink, alpha: 1, seed: 0 };      // the fire is fire-coloured: orange with a gold heart
      var fins = function (L, mx, my, ang, n) {
        // fire along the back: each tongue leans away from the head and sways on its own count
        var s = n % 2 ? 1 : -1, t = fx.p * 2.4 + n * 0.37, vx, vy;
        t -= Math.floor(t); t = 0.3 + 0.3 * (t < 0.5 ? t * 2 : 2 - t * 2);
        vx = -Math.cos(ang) * 0.8 - Math.sin(ang) * s * 0.6; vy = -Math.sin(ang) * 0.8 + Math.cos(ang) * s * 0.6;
        fin.seed = 300 + n;
        vfxFlameTongue(L, mx - Math.sin(ang) * s * 11, my + Math.cos(ang) * s * 11, 30, 15, Math.atan2(vx, -vy), t, fin);
      };
      // gold with an amber shadow side; the lemon yellow is left to the bolts and the fire, so the body does not burn out to one pale shape
      var body = { w: 36, taper: [0.42, 0], head: 0, tail: 0, glow: DSB_AMBER, hot: pal.glow, coreW: 0.18, aura: 0.06, flecks: 9, seed: 281, step: 44, motif: fins, alpha: 1 };
      // the arc that runs down the middle of the body: white with a cobalt edge, so the gold has something cold in it
      var nerve = { w: 12, taper: [0.5, 0.06], head: 0, tail: 0, glow: pal.alt, hot: pal.alt, core: pal.core, coreW: 0.26, aura: 0.1, flecks: 0, dry: false, ink: false, seed: 283, alpha: 1 };
      var head = { kind: "dragon", size: 92, jaw: 0.5, glow: DSB_HIDE, core: pal.core, alt: pal.hot, ink: pal.ink, alpha: 1, seed: 7 };
      // lightning that jumps from the body to the ground as it passes
      var at = [0.3, 0.5, 0.72], gx0 = [], gy0 = [], gx1 = [], gy1 = [], pt = [0, 0, 0];
      var bolt = { w: 7, jag: 10, branches: 2, u: 0, rejag: calm ? 1 : 3, head: 1, tail: 0, alpha: 1 };
      var shed = { dir: 0, spread: 2.6, speed: [30, 130], life: [300, 520], size: [2, 3.8], color: [pal.glow, pal.hot], curl: 0.6, sub: DSB_CRACKLE, die: DSB_SNAP };
      var clock = 0;
      // where the head is along the spine: it gathers speed down to the square, then runs on out
      var reach = function (p) { return p < 0.58 ? hit * Math.pow(dsbSeg(p, 0.18, 0.58), 1.35) : hit + (1 - hit) * dsbOut(dsbSeg(p, 0.58, 0.82)); };
      for (i = 0; i < 3; i++) {
        vfxPathPoint(spine, at[i], pt); side = i % 2 ? 1 : -1; f = pt[2] + side * (1.2 + fx.rng() * 0.5);
        gx0.push(pt[0]); gy0.push(pt[1]); gx1.push(pt[0] + Math.cos(f) * (64 + fx.rng() * 30)); gy1.push(pt[1] + Math.sin(f) * (64 + fx.rng() * 30));
      }
      fx.span(0.18, 0.98, function (u) {
        var p = 0.18 + 0.8 * u, h = reach(p), gone = dsbSmooth(dsbSeg(p, 0.6, 0.98)), fade = 1 - dsbSeg(p, 0.8, 0.94), k, s;
        for (k = 0; k < 3; k++) {
          s = (h - at[k]) / 0.3;
          if (s <= 0 || s >= 1) continue;
          bolt.u = s; bolt.head = dsbOut(dsbSeg(s, 0, 0.25)); bolt.tail = dsbSmooth(dsbSeg(s, 0.5, 1)); bolt.alpha = 1;
          if (bolt.head > bolt.tail) fx.bolt(gx0[k], gy0[k], gx1[k], gy1[k], bolt);
        }
        body.head = h; body.tail = Math.max(0, h - 0.62) + (1 - Math.max(0, h - 0.62)) * gone; body.alpha = fade;
        if (body.head > body.tail + 0.01 && fade > 0.02) {
          fx.ribbon(spine, body);
          nerve.head = Math.max(0, h - 0.03); nerve.tail = body.tail + 0.08; nerve.alpha = fade;
          if (nerve.head > nerve.tail) fx.ribbon(spine, nerve);
          // the jaws open wider all the way in, shut on the square, and hang open again in the roar after it
          head.jaw = p < 0.56 ? 0.35 + 0.65 * dsbSeg(p, 0.2, 0.54) : p < 0.62 ? 1 - 0.9 * dsbSeg(p, 0.56, 0.6) : 0.1 + 0.6 * dsbSeg(p, 0.62, 0.74);
          head.alpha = fade;
          vfxBeast(fx.L, spine, h, head);
          vfxPathPoint(spine, h, pt);
          fx.light(pt[0], pt[1], 130, DSB_FIRE, 0.14 * fade);      // warm light, and little of it: yellow light on gold is white
          clock += fx.dt;
          if (clock >= 40 && p < 0.84) { clock = 0; shed.dir = pt[2] + Math.PI; fx.emit("ember", pt[0], pt[1], 1, shed); }
        }
      });
      fx.at2(0.58, function () {
        fx.emit("flame", x, y, 5, { spread: 6.2832, speed: [20, 90], life: [220, 420], size: [22, 36], color: pal.glow, color2: DSB_FIRE, ink: pal.ink, vz: [10, 40] });
        fx.emit("spark", x, y, 34, { dir: a, spread: 3.4, speed: [280, 760], life: [130, 300], size: [2, 4], color: [pal.hot, pal.core, pal.glow], glow: true });
        fx.emit("arc", x, y, 16, { spread: 6.2832, speed: [160, 460], life: [120, 260], size: [16, 30], color: pal.hot, color2: pal.core });
        fx.emit("ember", x, y, 12, { spread: 6.2832, speed: [50, 180], life: [400, 720], size: [2.2, 4], color: [pal.glow, pal.hot], curl: 0.6, sub: DSB_CRACKLE, die: DSB_SNAP });
        if (!calm) fx.shake(8);
      });
      fx.span(0.58, 0.96, function (u) {
        fx.light(x, y, 190, DSB_FIRE, 0.22 * (1 - u) * (1 - u));
      });
    }
  }]);
}
