"use strict";
/* ---------- Demon Slayer Corps: the techniques of the two knights and of the leader ----------
   Muichiro Tokito (slot n1, Mist Breathing), Obanai Iguro (slot n2, Serpent Breathing) and Kagaya
   Ubuyashiki (slot k, Corps Sovereign): four techniques each, played in this order, one for each capture.

   What the engine (js/core/vfx-core.js) does for every technique is not repeated here: the afterimages
   of the dash, the black-and-white flash of the hit, its rings and speed lines, the shake, the scar and
   the drifting motes. A run() below only draws the technique itself, and lands its peak on impact.at.

   A knight does not run at its target, it jumps: from and to are 2.24 squares apart on a slant. So the
   knights' forms come down on the square or follow the jump, and none needs a long straight run-up.

   Kept throughout, because each of these was once a fault found in review:
   - paths are built once, in run(), and only their visible part changes from frame to frame; option
     objects are made in run() too and only their fields change. The one exception is the Coil Choke,
     whose rings shrink: their points are written again each frame into arrays made once, in place.
   - the emitters a particle carries (sub, die) are made once, at the top of this file
   - light is kept low: the glow layer is added about twice over, and a pale square has no room for it.
     The dark ink edge carries every shape.
   - with reduced motion nothing shakes, flickers or strobes; the clean strokes stay.
   Every name of this file's own starts with dsc or DSC_. */

var DSC_TAU = 6.283185307179586;
// ink dark and a little tinted, glow saturated, core near white, hot and alt for accents
var DSC_MIST = { ink: "#14302E", glow: "#74E3C8", core: "#FFFFFF", hot: "#DDFFF3", alt: "#12B5A5" };      // pale mint, pearl white, and teal for the one lethal cut
var DSC_SNAKE = { ink: "#06120F", glow: "#10B98A", core: "#F1FFF8", hot: "#8CF0C5", alt: "#0A8F86" };     // emerald-teal on obsidian ink
var DSC_KING = { ink: "#22133A", glow: "#9D6BEB", core: "#FFF7E6", hot: "#F4C552", alt: "#D8C4FF" };      // wisteria purple, soft ivory, gold for the seals
// A snake is emerald with a lighter flank, and is not lit from inside: a white core, bloomed, turns it into a streak of cyan light.
var DSC_BELLY = "#4EDCA8";
// The three flat tones of a cel fog bank, and the same for loose blobs of haze (a little see-through, so a
// piece under a bank on the ground layer still shows its square).
var DSC_FOG_LIT = "#EDF9F4", DSC_FOG_SHADE = "#9DD6C3", DSC_FOG_LINE = "#35534F";
var DSC_HAZE = "rgba(240,251,246,0.9)", DSC_HAZE_SHADE = "rgba(150,212,194,0.72)";
// Ribbon shapes: a sliver pointed at both ends; a snake's body (thin tail, blunt where the head sits);
// the four ways a piece of a coil may end (square where it meets the next piece); and a band of mist as
// the old painters drew it, level and the same width all along, closed off short at both ends.
var DSC_SLIVER = [0.5, 0.5], DSC_BODY = [0.6, 0];
var DSC_T_TAIL = [0.35, 0], DSC_T_MID = [0, 0], DSC_T_HEAD = [0, 0.14], DSC_T_ALL = [0.3, 0.14];
var DSC_BAND = [0.1, 0.1];

/* Emitters that particles carry. Each distinct object takes one of the engine's 128 rows for as long as
   its particles live, so they are made here, once, and shared by every play. */
var DSC_WISP_PUFF = { kind: "mist", n: 1, o: { speed: [3, 14], life: [200, 320], size: [14, 24], color: DSC_HAZE, color2: DSC_HAZE_SHADE, layer: "back" } };      // where a wisp of mist gives out it leaves a small puff
var DSC_VENOM_FUME = { kind: "mist", n: 1, o: { speed: [3, 12], life: [200, 320], size: [11, 19], color: "rgba(126,232,184,0.55)", color2: "rgba(16,150,116,0.42)", layer: "back" } };      // venom hisses where it lands
var DSC_LAMP_SPARK = { kind: "spark", every: 120, n: 1, o: { spread: DSC_TAU, speed: [16, 56], life: [90, 170], size: [0.9, 1.7], color: "#FFE7A8", drag: 4 } };      // a lantern ember spits now and then
var DSC_LAMP_ASH = { kind: "dust", n: 1, o: { speed: [3, 12], life: [150, 250], size: [3, 5.5], color: "rgba(244,197,82,0.36)", color2: "rgba(150,96,40,0.26)", layer: "back" } };      // and goes out as a breath of ash

/* ---------- small things ---------- */
function dscClamp(t) { return t < 0 ? 0 : t > 1 ? 1 : t; }
function dscSmooth(t) { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }
// Fast at first, then settling: a blade that is already there.
function dscOut(t) { t = t < 0 ? 1 : t > 1 ? 0 : 1 - t; return 1 - t * t * t; }
// Slow at first, then away: a strike that gathers itself.
function dscIn(t) { t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * t; }
// A little past the mark and back: a snap, a stamp.
function dscBack(t) { if (!(t > 0)) return 0; if (t >= 1) return 1; t -= 1; return 1 + 2.70158 * t * t * t + 1.70158 * t * t; }
function dscLen(p) {
  var s = 0, i, dx, dy;
  for (i = 2; i < p.length; i += 2) { dx = p[i] - p[i - 2]; dy = p[i + 1] - p[i - 1]; s += Math.sqrt(dx * dx + dy * dy); }
  return s;
}
/* The clock of a fog bank drawn with vfxFog, which billows up over its first quarter, stands, and is eaten
   away from 0.62 on. p: the play's progress; the bank rises from p0 to p1, stands until p2, is gone by p3. */
function dscFogU(p, p0, p1, p2, p3) {
  if (p <= p0) return 0;
  if (p < p1) return 0.25 * (p - p0) / (p1 - p0);
  if (p < p2) return 0.25 + 0.37 * (p - p1) / (p2 - p1);
  if (p < p3) return 0.62 + 0.38 * (p - p2) / (p3 - p2);
  return 1;
}

/* A fog bank as flat paint only. The fog brush also lays every row of a bank on the light layer, and under
   the bloom that comes to plain white: the folds of the bank go, and so does any blade drawn across it.
   Handed a set of layers with no light layer in it, the brush leaves that pass out. */
var dscFlat = { back: null, front: null, glow: null };
function dscFog(L, x, y, w, h, u, o) {
  dscFlat.back = L.back; dscFlat.front = L.front;
  vfxFog(dscFlat, x, y, w, h, u, o);
}
/* A bank that swells out of its own middle. Left to itself the fog brush sets every lobe of a new bank in
   its place from the first frame, each no bigger than a pea: for a moment the bank is a string of beads.
   Here it begins as one small cloud with its lobes all but full, and grows. u as for vfxFog.
   k, 1 to 0, is how much of the bank is left when it goes: it goes by shrinking, with its ink line whole.
   A bank is never faded here, in or out: the brush lays ink under every lobe, and through half-clear
   paint that ink shows, so a fading bank turns charcoal before it is gone; and one eaten away by the
   brush's own holes ends as a scribble of rings. */
function dscBank(L, x, y, w, h, u, k, o) {
  var g;
  if (!(u > 0) || !(k > 0.1)) return;
  if (u < 0.25) { g = 0.15 + 0.85 * dscOut(u / 0.25); w *= g; h *= g; u = 0.1 + u * 0.6; }
  dscFog(L, x, y, w * k, h * k, u > 0.64 ? 0.64 : u, o);
}
// A snake's head, for the same reason: flat paint keeps its emerald, its eye and its fangs.
function dscHead(L, path, u, o) {
  dscFlat.back = L.back; dscFlat.front = L.front;
  vfxBeast(dscFlat, path, u, o);
}

/* The motes that drift up from the square when all is over. The engine has its own, but it gives them no
   second tone, and an ember draws its trail in that one: left to the default the trails are orange-red,
   over mint and emerald and wisteria alike. So every technique here turns the engine's off
   (after: { motes: false }) and sets its own adrift in its own colours: a handful where the engine's
   aftermath begins and a few more after. trail: the colour of their trails. Not with reduced motion. */
function dscAfter(fx, trail) {
  var A = fx.at, P = fx.pal, o;
  if (fx.reduced) return;
  o = { spread: DSC_TAU, speed: [8, 44], life: [600, 1300], size: [1.6, 4], color: [P.glow, P.hot, P.alt], color2: trail, curl: 0.8 };
  fx.at2(0.78, function () { fx.emit("ember", A.x, A.y, 7, o); });
  fx.at2(0.86, function () { fx.emit("ember", A.x + 22, A.y - 10, 2, o); });
  fx.at2(0.94, function () { fx.emit("ember", A.x - 18, A.y + 12, 2, o); });
}
/* How much of a step of d units from (x, y) along (vx, vy) stays on the board, m units in from the rim:
   1 when all of it does, less on an edge square. */
function dscRoom(x, y, vx, vy, d, m) {
  var k = 1, lim;
  vx *= d; vy *= d;
  if (vx > 0.001) { lim = (800 - m - x) / vx; if (lim < k) k = lim; } else if (vx < -0.001) { lim = (m - x) / vx; if (lim < k) k = lim; }
  if (vy > 0.001) { lim = (800 - m - y) / vy; if (lim < k) k = lim; } else if (vy < -0.001) { lim = (m - y) / vy; if (lim < k) k = lim; }
  return k < 0 ? 0 : k;
}
/* Where to lay a wide arc that has to pass through a square on the rim. Laid as in the middle of the
   board (its centre "back" units behind the square, its crown just past it, opening 1.06 to each side)
   half of it would be off the board. So it is turned about the square, as little as will do, until five
   points along it are all on the board; in a corner no turn will do, and there its centre is drawn in
   until the whole circle is on the board. out: [centre x, centre y, the angle of its crown]. */
var DSC_SWEEP_AT = [-1.06, -0.53, 0, 0.53, 1.06];
function dscSweepFits(cx, cy, r, am) {
  var i, a, x, y, m;
  for (i = 0; i < 5; i++) {
    a = am + DSC_SWEEP_AT[i]; x = cx + Math.cos(a) * r; y = cy + Math.sin(a) * r; m = i === 0 || i === 4 ? 6 : 14;      // the ends are thin, the middle is not
    if (x < m || x > 800 - m || y < m || y > 800 - m) return false;
  }
  return true;
}
function dscSweep(x, y, ang, back, r, out) {
  var i, a, cx, cy, lo = r + 14, hi = 786 - r, dd;
  for (i = 0; i <= 32; i++) {
    a = ang + (i % 2 ? -1 : 1) * Math.floor((i + 1) / 2) * 0.2;
    cx = x - Math.cos(a) * back; cy = y - Math.sin(a) * back;
    if (dscSweepFits(cx, cy, r, a)) { out[0] = cx; out[1] = cy; out[2] = a; return; }
  }
  out[0] = x - Math.cos(ang) * back; out[1] = y - Math.sin(ang) * back; out[2] = ang;
  cx = out[0] < lo ? lo : out[0] > hi ? hi : out[0]; cy = out[1] < lo ? lo : out[1] > hi ? hi : out[1];
  dd = Math.sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy));
  if (dd > back * 0.8) { out[0] = cx; out[1] = cy; out[2] = Math.atan2(y - cy, x - cx); }
}

/* ---------- motifs and set pieces of these three ---------- */
/* Scales along a snake's body: small ink diamonds, one to the left and one to the right in turn. The
   brush calls this at even steps along the visible stroke and says only where; how the stroke is shaped
   there (so the scales shrink with it towards a tip) is left in dscSc by whoever draws the stroke.
   kind 0: a blade (fattest three quarters along), 1: a body (full up to its blunt head), 2: even: every
   scale full size between lo and hi of the stroke (a piece of a coil, which is as wide at its ends as
   in its middle unless it is the tail or the neck). */
var dscSc = { ink: "#06120F", size: 3.4, w: 16, step: 14, len: 1, tail: 0, head: 1, kind: 0, layer: "front", alpha: 1, lo: 0, hi: 1 };
function dscScale(L, x, y, a, i) {
  var S = dscSc, ctx = S.layer === "back" ? L.back : L.front, t = ((i + 0.5) * S.step / S.len - S.tail) / (S.head - S.tail), k = 1, c, s, q, r, ga;
  if (!ctx) return;
  if (S.kind === 2) { if (!(t > S.lo && t < S.hi)) return; }
  else if (!(t > 0.06 && t < 0.97)) return;
  if (S.kind === 0) k = t < 0.76 ? Math.pow(t / 0.76, 1.3) : 1 - Math.pow((t - 0.76) / 0.24, 1.8);
  else if (S.kind === 1) k = t < 0.6 ? Math.sin(t / 0.6 * 1.5708) : 1;
  r = S.size * k;
  if (r < 0.9) return;
  c = Math.cos(a); s = Math.sin(a); q = (i % 2 ? 1 : -1) * S.w * 0.2 * k;
  x -= s * q; y += c * q;
  ga = ctx.globalAlpha; ctx.globalAlpha = ga * S.alpha;
  ctx.fillStyle = S.ink;
  ctx.beginPath();
  ctx.moveTo(x + c * r * 1.5, y + s * r * 1.5); ctx.lineTo(x - s * r * 0.72, y + c * r * 0.72);
  ctx.lineTo(x - c * r * 1.1, y - s * r * 1.1); ctx.lineTo(x + s * r * 0.72, y - c * r * 0.72);
  ctx.closePath(); ctx.fill();
  ctx.globalAlpha = ga;
}

/* A coil of a snake wound round a square, seen a little from above: an oval. The half of it that lies
   behind the piece is drawn on the ground layer (the engine cuts the pieces out of that one) and the
   half in front on the front layer, so the coil really goes round. dscCoilLay cuts the coil into at
   most three runs, each wholly behind or wholly in front, and writes them into arrays made once: a run
   keeps its length (what is left over repeats its last point, which draws nothing). */
var DSC_COIL_N = 40;
function dscCoilMake() {
  var c = { run: [[], [], []], near: [0, 0, 0], runs: 0 }, r, i;
  for (r = 0; r < 3; r++) for (i = 0; i < (DSC_COIL_N + 3) * 2; i++) c.run[r].push(0);
  return c;
}
function dscCoilLay(c, cx, cy, rx, ry, a0, sweep) {
  var n = DSC_COIL_N, m = (n + 3) * 2, r = -1, at = 0, prev = -1, p = null, i, a, sn, side, ex, q;
  for (i = 0; i <= n; i++) {
    a = a0 + sweep * i / n; sn = Math.sin(a); side = sn >= 0 ? 1 : 0;
    if (side !== prev) {
      // The coil passes from behind to in front, or back: the two runs meet on the rim of the oval, at the height of its middle.
      ex = cx + (Math.cos(a) >= 0 ? rx : -rx);
      if (p) { p[at] = ex; p[at + 1] = cy; at += 2; for (q = at; q < m; q += 2) { p[q] = ex; p[q + 1] = cy; } }
      if (r >= 2) { p = null; break; }
      r++; p = c.run[r]; c.near[r] = side; at = 0;
      if (prev >= 0) { p[0] = ex; p[1] = cy; at = 2; }
      prev = side;
    }
    p[at] = cx + Math.cos(a) * rx; p[at + 1] = cy + sn * ry; at += 2;
  }
  if (p) for (q = at; q < m; q += 2) { p[q] = p[at - 2]; p[q + 1] = p[at - 1]; }
  c.runs = r + 1;
}

// One box of a seal, turned with it: middle (u, v) and half sizes (hu, hv) in the seal's own units, c and s its turn times its size.
function dscBox(ctx, x, y, c, s, u, v, hu, hv) {
  ctx.moveTo(x + (u - hu) * c - (v - hv) * s, y + (u - hu) * s + (v - hv) * c);
  ctx.lineTo(x + (u + hu) * c - (v - hv) * s, y + (u + hu) * s + (v - hv) * c);
  ctx.lineTo(x + (u + hu) * c - (v + hv) * s, y + (u + hu) * s + (v + hv) * c);
  ctx.lineTo(x + (u - hu) * c - (v + hv) * s, y + (u - hu) * s + (v + hv) * c);
  ctx.closePath();
}
/* A name seal, the kind pressed in gold or cinnabar under a decree: a square with a rim, and inside it
   three brush bars and an upright. s: half its side. Flat tones only, as everything on this board. */
function dscSeal(L, x, y, s, rot, alpha, pal) {
  var f = L.front, g = L.glow, c = Math.cos(rot) * s, sn = Math.sin(rot) * s, ga, op;
  if (!f || !(s > 1) || !(alpha > 0.01)) return;
  ga = f.globalAlpha; f.globalAlpha = ga * alpha;
  f.fillStyle = pal.ink; f.beginPath(); dscBox(f, x, y, c, sn, 0, 0, 1.13, 1.13); f.fill();
  f.fillStyle = pal.hot; f.beginPath(); dscBox(f, x, y, c, sn, 0, 0, 1, 1); f.fill();
  f.fillStyle = pal.ink; f.beginPath(); dscBox(f, x, y, c, sn, 0, 0, 0.76, 0.76); f.fill();
  f.fillStyle = pal.core; f.beginPath();
  dscBox(f, x, y, c, sn, 0, -0.44, 0.52, 0.1); dscBox(f, x, y, c, sn, 0, 0, 0.42, 0.1); dscBox(f, x, y, c, sn, 0, 0.44, 0.56, 0.1);
  dscBox(f, x, y, c, sn, 0, 0, 0.1, 0.5);
  f.fill();
  f.globalAlpha = ga;
  if (!g) return;
  ga = g.globalAlpha; op = g.globalCompositeOperation;
  g.globalCompositeOperation = "lighter"; g.globalAlpha = ga * alpha * 0.13;      // more, and the bloom bleaches the seal to a blank card
  g.fillStyle = pal.hot; g.beginPath(); dscBox(g, x, y, c, sn, 0, 0, 1, 1); g.fill();
  g.globalAlpha = ga; g.globalCompositeOperation = op;
}
// Short brush dabs lying along a circle, added to the current path: the border a crest is set in.
function dscDabs(ctx, x, y, r, n, rot, len, hw) {
  var i, a, ca, sa, mx, my;
  for (i = 0; i < n; i++) {
    a = rot + i / n * DSC_TAU; ca = Math.cos(a); sa = Math.sin(a); mx = x + ca * r; my = y + sa * r;
    ctx.moveTo(mx + sa * len, my - ca * len);
    ctx.quadraticCurveTo(mx + ca * hw * 2, my + sa * hw * 2, mx - sa * len, my + ca * len);
    ctx.quadraticCurveTo(mx - ca * hw * 2, my - sa * hw * 2, mx + sa * len, my - ca * len);
    ctx.closePath();
  }
}
function dscDabRing(L, x, y, r, n, rot, len, hw, alpha, pal) {
  var f = L.front, g = L.glow, ga, op;
  if (!f || !(len > 0.8) || !(hw > 0.3) || !(alpha > 0.01)) return;
  ga = f.globalAlpha; f.globalAlpha = ga * alpha;
  f.fillStyle = pal.ink; f.beginPath(); dscDabs(f, x, y, r, n, rot, len + 1.6, hw + 1.2); f.fill();
  f.fillStyle = pal.hot; f.beginPath(); dscDabs(f, x, y, r, n, rot, len, hw); f.fill();
  f.globalAlpha = ga;
  if (!g) return;
  ga = g.globalAlpha; op = g.globalCompositeOperation;
  g.globalCompositeOperation = "lighter"; g.globalAlpha = ga * alpha * 0.45;
  g.fillStyle = pal.hot; g.beginPath(); dscDabs(g, x, y, r, n, rot, len, hw); g.fill();
  g.globalAlpha = ga; g.globalCompositeOperation = op;
}
/* A paper lantern: a gold oval with a pale heart where the flame is, dark caps above and below, two
   ribs. s: half its height. It is a flat little shape; the bloom makes it a light. */
function dscLantern(L, x, y, s, alpha, pal) {
  var f = L.front, g = L.glow, ga, op;
  if (!f || !(s > 1.2) || !(alpha > 0.01)) return;
  ga = f.globalAlpha; f.globalAlpha = ga * alpha;
  f.fillStyle = pal.ink; f.beginPath();
  f.ellipse(x, y, s * 0.68 + 1.3, s + 1.3, 0, 0, DSC_TAU, false);
  f.rect(x - s * 0.36 - 0.8, y - s - 3.2, s * 0.72 + 1.6, 3.6); f.rect(x - s * 0.36 - 0.8, y + s - 0.4, s * 0.72 + 1.6, 3.6);
  f.fill();
  f.fillStyle = pal.hot; f.beginPath(); f.ellipse(x, y, s * 0.68, s, 0, 0, DSC_TAU, false); f.fill();
  f.fillStyle = "#E8962E"; f.beginPath(); f.ellipse(x, y + s * 0.3, s * 0.6, s * 0.62, 0, 0, Math.PI, false); f.fill();      // the lower half in shadow: amber
  f.fillStyle = "#FFEDB5"; f.beginPath(); f.ellipse(x - s * 0.06, y + s * 0.08, s * 0.26, s * 0.46, 0, 0, DSC_TAU, false); f.fill();
  f.fillStyle = pal.ink; f.globalAlpha = ga * alpha * 0.3; f.beginPath();
  f.rect(x - s * 0.6, y - s * 0.42, s * 1.2, 0.9); f.rect(x - s * 0.6, y + s * 0.36, s * 1.2, 0.9);
  f.fill();
  f.globalAlpha = ga;
  if (!g) return;
  ga = g.globalAlpha; op = g.globalCompositeOperation;
  g.globalCompositeOperation = "lighter"; g.globalAlpha = ga * alpha * 0.2;      // at half strength the bloom makes a white egg of it
  g.fillStyle = pal.hot; g.beginPath(); g.ellipse(x, y, s * 0.68, s, 0, 0, DSC_TAU, false); g.fill();
  g.globalAlpha = ga; g.globalCompositeOperation = op;
}

if (typeof vfxAbilities === "function") {

  /* ================= n1: Muichiro Tokito, Mist Breathing ================= */
  vfxAbilities("demon-slayer", "n1", [{
    /* Eight crescents, one in front of the other up the diagonal of the board that the jump follows,
       laid down in eight quick beats, each a little larger and set a little to the other side, and all
       eight standing at once on the hit: a flight of steps cut out of mist. Several beats. */
    name: "Second Form: Eight-Layered Mist",
    banner: "MIST BREATHING \u00b7 2ND FORM: EIGHT-LAYERED MIST",
    ms: 900, pal: DSC_MIST, decal: null, dash: { ghosts: 4 }, impact: { at: 0.64, power: 1 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, dx = fx.dir.x, dy = fx.dir.y;
      var qx = dx >= 0 ? 0.7071 : -0.7071, qy = dy >= 0 ? 0.7071 : -0.7071, qa = Math.atan2(qy, qx), nx = -qy, ny = qx;
      var cuts = [], mx = [], my = [], fired = [0, 0, 0, 0, 0, 0, 0, 0], i, s, r, side, x, y;
      var cutO = { w: 14, taper: "crescent", head: 0, tail: 0, seed: 1, alpha: 1, aura: 0.26, coreW: 0.3, flecks: 2, dry: false, hot: P.hot };
      var tipO = { dir: 0, spread: 0.7, speed: [150, 380], life: [120, 240], size: [1.6, 3], color: [P.core, P.hot, P.glow] };
      var layerO = { dir: qa, spread: 1.4, speed: [10, 44], life: [520, 860], size: [40, 66], color: DSC_HAZE, color2: DSC_HAZE_SHADE, curl: 0.6, layer: "back" };
      var burstO = { dir: qa, spread: 2.6, speed: [200, 520], life: [140, 300], size: [1.8, 3.4], color: [P.core, P.hot, P.glow] };
      var wispO = { dir: qa, spread: 2.8, speed: [70, 200], life: [380, 700], size: [3, 5], color: [P.glow, P.hot], curl: 0.9, die: DSC_WISP_PUFF };
      var scar = { rot: qa + Math.PI / 2 };
      for (i = 0; i < 8; i++) {
        s = -128 + i * 23.5; r = 58 + i * 3.4; side = i % 2 ? 1 : -1;
        x = A.x + qx * s + nx * side * 10; y = A.y + qy * s + ny * side * 10;      // the crown of this crescent
        mx.push(x); my.push(y);
        cuts.push(vfxArc(x - qx * r, y - qy * r, r, qa - side * 0.98, qa + side * 0.98, 18));
      }
      fx.span(0.19, 1.04, function (u) {
        var p = 0.19 + u * 0.85, k, t, c, n;
        for (k = 0; k < 8; k++) {
          t = p - 0.2 - k * 0.054;
          if (t <= 0) break;
          cutO.tail = dscSmooth((p - 0.7 - k * 0.024) / 0.15);      // they stand together through the hit, then go in the order they came
          if (cutO.tail >= 1) continue;
          cutO.head = dscOut(t / 0.065); cutO.w = 13 + k * 1.15; cutO.seed = 31 + k * 7;
          fx.ribbon(cuts[k], cutO);
          if (!fired[k] && t > 0.04) {
            fired[k] = 1; c = cuts[k]; n = c.length;
            tipO.dir = qa + (k % 2 ? 1 : -1) * 1.9;      // off the end of the cut, the way the blade left it
            fx.emit("spark", c[n - 2], c[n - 1], 3, tipO);
            fx.emit("mist", mx[k] - qx * 16, my[k] - qy * 16 + 8, 1, layerO);      // each cut leaves its layer of mist lying under it
          }
        }
        fx.light(A.x - qx * 40, A.y - qy * 40, 130, P.glow, 0.15 * dscSmooth((p - 0.2) / 0.4) * (1 - dscSmooth((p - 0.7) / 0.2)));
      });
      fx.at2(0.64, function () {
        fx.decal("gouges", A.x, A.y, scar);
        fx.emit("spark", A.x, A.y, 16, burstO);
        fx.emit("wisp", A.x, A.y, 6, wispO);
      });
      dscAfter(fx, P.glow);
    }
  }, {
    /* He is gone into a bank of fog half-way along the jump, and out of it comes one low, level cut
       across the foot of the square. Fast and flat: the hit lands at half time. */
    name: "Fourth Form: Shifting Flow Slash",
    banner: "MIST BREATHING \u00b7 4TH FORM: SHIFTING FLOW SLASH",
    ms: 720, pal: DSC_MIST, decal: null, dash: { ghosts: 3 }, impact: { at: 0.5, power: 0.9 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, L = fx.L, dx = fx.dir.x, dy = fx.dir.y;
      var hx = dx > 0.15 ? 1 : dx < -0.15 ? -1 : fx.side === "w" ? 1 : -1;      // the cut runs across the screen the way the knight was going
      var back = Math.min(fx.dist * 0.52, 125), bx = A.x - dx * back, by = A.y - dy * back - 4, y = A.y + 24;
      var mx = A.x < 150 ? 150 : A.x > 650 ? 650 : A.x, sx = mx - hx * 138, ex = mx + hx * 138;      // on the a and h files the cut is laid a square further in: both its ends are on the board, and so is the place where he vanishes
      var cut = vfxCurve([sx, y + 2, mx - hx * 46, y - 2, mx + hx * 46, y - 2, ex, y + 2], 22);
      var dart = vfxCurve([bx, by, (bx + sx) / 2 - hx * 16, (by + y) / 2 + 10, sx, y + 2], 14);
      var flow = hx > 0 ? 0 : Math.PI, j;
      var fogO = { core: DSC_FOG_LIT, glow: DSC_FOG_SHADE, ink: DSC_FOG_LINE, layers: 3, alpha: 0.94, seed: 137, layer: "front" };
      var dartO = { w: 9, taper: "blade", head: 0, tail: 0, seed: 5, aura: 0.3, coreW: 0.4, flecks: 0, dry: false };
      var cutO = { w: 26, taper: "blade", head: 0, tail: 0, seed: 9, aura: 0.28, coreW: 0.3, flecks: 6, hot: P.hot };
      var sparkO = { dir: flow, spread: 0.9, speed: [240, 600], life: [130, 280], size: [1.8, 3.4], color: [P.core, P.hot, P.glow] };
      var hazeO = { dir: flow, spread: 0.5, speed: [30, 95], life: [420, 760], size: [30, 54], color: DSC_HAZE, color2: DSC_HAZE_SHADE, curl: 0.4, layer: "back" };
      var goneO = { spread: DSC_TAU, speed: [8, 36], life: [300, 520], size: [20, 34], color: DSC_FOG_LIT, color2: DSC_FOG_SHADE, ink: DSC_FOG_LINE, layer: "front" };
      var wispO = { dir: flow, spread: 0.6, speed: [90, 240], life: [360, 640], size: [3, 5], color: [P.glow, P.hot], curl: 0.8, die: DSC_WISP_PUFF };
      var scar = { rot: 0 };
      // the bank is there until he has come out of it, and has shrunk away a little after the hit
      fx.span(0.04, 0.62, function (u) {
        var p = 0.04 + u * 0.58;
        dscBank(L, bx, by, 172, 96, dscFogU(p, 0.04, 0.2, 0.4, 0.7), 1 - dscSmooth((p - 0.46) / 0.15), fogO);
      });
      fx.span(0.3, 0.98, function (u) {
        var p = 0.3 + u * 0.68, e;
        if (p < 0.54) { dartO.head = dscOut((p - 0.3) / 0.13); dartO.tail = dscSmooth((p - 0.37) / 0.15); fx.ribbon(dart, dartO); }
        if (p >= 0.42) {
          e = dscSmooth((p - 0.56) / 0.4);
          cutO.head = dscOut((p - 0.42) / 0.075); cutO.tail = e * 0.96; cutO.w = 26 - 12 * e;
          fx.ribbon(cut, cutO);
          fx.light(A.x, y, 130, P.glow, 0.18 * (1 - e) * cutO.head);
        }
      });
      fx.at2(0.5, function () {
        fx.decal("gouges", A.x, A.y + 6, scar);
        fx.emit("spark", A.x, y, 14, sparkO);
        for (j = -2; j <= 2; j++) fx.emit("mist", mx + j * 54, y + 5, 1, hazeO);
        fx.emit("smoke", ex, y - 4, 3, goneO);      // and at the far end of the cut he is gone again
      });
      fx.at2(0.54, function () { fx.emit("wisp", A.x - hx * 30, y, 7, wispO); });
      dscAfter(fx, P.glow);
    }
  }, {
    /* A cloud swells over the square until nothing of it can be seen, and across the cloud the blade
       is everywhere at once: five long cuts, each there for a blink and gone, and a flurry of small
       ones between them. The last cut lands the hit and the cloud is blown open. It builds, and lands late. */
    name: "Fifth Form: Sea of Clouds and Haze",
    banner: "MIST BREATHING \u00b7 5TH FORM: SEA OF CLOUDS AND HAZE",
    ms: 940, pal: DSC_MIST, decal: "ink", dash: { ghosts: 4 }, impact: { at: 0.74, power: 1 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, L = fx.L, ang = fx.ang, red = fx.reduced;
      var turn = [0.55, 2.45, -1.15, 1.6, -0.2], when = [0.38, 0.455, 0.53, 0.6, 0.66], slashes = [], i, j, a, kill;
      var slashO = { w: 15, taper: "blade", head: 1, tail: 0, seed: 1, glow: P.alt, hot: P.glow, aura: 0.3, coreW: 0.34, flecks: 0, dry: false };
      var killO = { w: 22, taper: "blade", head: 0, tail: 0, seed: 77, glow: P.alt, hot: P.glow, aura: 0.32, coreW: 0.36, flecks: 6 };
      // three banks one before the other, the far one the mintiest and the near one pearl: where they overlap, the ink of each draws the cloud's folds
      var fogB = { core: "#D2EFE4", glow: "#86C8B3", ink: DSC_FOG_LINE, layers: 3, alpha: 0.96, seed: 61, layer: "front" };
      var fogO = { core: DSC_FOG_LIT, glow: DSC_FOG_SHADE, ink: DSC_FOG_LINE, layers: 3, alpha: 0.96, seed: 23, layer: "front" };
      var fogF = { core: "#FAFEFC", glow: "#B9E5D7", ink: DSC_FOG_LINE, layers: 2, alpha: 0.96, seed: 97, layer: "front" };
      var cutsO = { len: 76, core: P.alt, glow: P.glow, ink: P.ink, alpha: 1, seed: 913 };
      var billowO = { spread: DSC_TAU, speed: [26, 80], life: [520, 860], size: [50, 90], color: DSC_HAZE, color2: DSC_HAZE_SHADE, curl: 0.4, layer: "back" };
      var blownO = { dir: 0, spread: 0.5, speed: [170, 330], life: [300, 500], size: [30, 52], color: DSC_HAZE, color2: DSC_HAZE_SHADE, curl: 0.3, drag: 2.6, layer: "front" };
      var sparkO = { spread: DSC_TAU, speed: [200, 520], life: [140, 300], size: [1.8, 3.4], color: [P.core, P.hot, P.glow] };
      var wispO = { spread: DSC_TAU, speed: [80, 220], life: [320, 560], size: [3, 5], color: [P.glow, P.hot], curl: 0.9, die: DSC_WISP_PUFF };
      for (i = 0; i < 5; i++) {
        a = ang + turn[i];
        slashes.push(vfxArc(A.x + Math.cos(a) * 190, A.y + 4 + Math.sin(a) * 190, 190, a + Math.PI - 0.62, a + Math.PI + 0.62, 16));
      }
      a = ang + 1.9;
      kill = vfxArc(A.x + Math.cos(a) * 180, A.y + Math.sin(a) * 180, 180, a + Math.PI - 0.72, a + Math.PI + 0.72, 18);
      // On the hit the three banks are thrown apart, each the way it lies from the square, and shrink away within a
      // fifth of the play. They are not left to be eaten away where they stand: three banks full of holes, one
      // over the other, are a grey scribble over the piece that has just taken the square.
      fx.span(0.08, 0.95, function (u) {
        var p = 0.08 + u * 0.87, blow = dscOut((p - 0.74) / 0.2), left = 1 - dscSmooth((p - 0.75) / 0.19);
        dscBank(L, A.x + 16 + 34 * blow, A.y - 26 - 56 * blow, 240, 124, dscFogU(p, 0.08, 0.3, 0.74, 1.3), left, fogB);
        dscBank(L, A.x - 12 - 70 * blow, A.y + 10 + 6 * blow, 216, 116, dscFogU(p, 0.13, 0.34, 0.74, 1.3), left, fogO);
        dscBank(L, A.x + 10 + 52 * blow, A.y + 44 + 44 * blow, 172, 80, dscFogU(p, 0.19, 0.39, 0.74, 1.3), left, fogF);
      });
      // The cuts are drawn over the cloud, in the one colour that shows on it: the piece under the cloud is never seen, only the blade.
      fx.span(0.36, 0.74, function (u) {
        var p = 0.36 + u * 0.38, k, t;
        if (!red) vfxCuts(L, A.x, A.y, 62, 26, u, cutsO);
        for (k = 0; k < 5; k++) {
          if (red && k !== 1) continue;      // reduced motion: one calm stroke in place of the flicker of five
          t = (p - when[k]) / (red ? 0.2 : 0.07);
          if (t < 0 || t >= 1) continue;
          slashO.head = dscOut(t / 0.3); slashO.tail = dscSmooth((t - 0.4) / 0.6) * 0.92; slashO.seed = 50 + k; slashO.w = 15 * (1 - 0.4 * dscSmooth((t - 0.4) / 0.6));
          fx.ribbon(slashes[k], slashO);
          if (!red) fx.light(A.x, A.y, 150, P.glow, 0.16 * (1 - t));
        }
      });
      fx.span(0.7, 1, function (u) {
        var p = 0.7 + u * 0.3;
        killO.head = dscOut((p - 0.7) / 0.04); killO.tail = dscSmooth((p - 0.8) / 0.2) * 0.96; killO.w = 22 - 9 * dscSmooth((p - 0.78) / 0.22);
        fx.ribbon(kill, killO);
      });
      fx.at2(0.12, function () { fx.emit("mist", A.x, A.y + 4, 5, billowO); });
      fx.at2(0.24, function () { fx.emit("mist", A.x, A.y, 5, billowO); });
      fx.at2(0.74, function () {
        for (j = 0; j < 8; j++) {      // the cloud is blown open from the square outwards: puffs leave it on all sides and the square itself is left clear
          blownO.dir = 0.3 + j * 0.7854;
          fx.emit("mist", A.x + Math.cos(blownO.dir) * 48, A.y + Math.sin(blownO.dir) * 42, 1, blownO);
        }
        fx.emit("spark", A.x, A.y, 18, sparkO);
        fx.emit("wisp", A.x, A.y, 6, wispO);
      });
      dscAfter(fx, P.glow);
    }
  }, {
    /* Fog all over the board, here and gone and somewhere else, faster and thicker, until for a moment
       it stands still. Then one teal line through the square from edge to edge, and no fog at all.
       The finisher: this is the one form of his that may cover the board. */
    name: "Seventh Form: Obscuring Clouds",
    banner: "MIST BREATHING \u00b7 7TH FORM: OBSCURING CLOUDS",
    ms: 950, pal: DSC_MIST, decal: null, dash: { ghosts: 5 }, impact: { at: 0.7, power: 1.2 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, L = fx.L, red = fx.reduced, th = fx.ang - 0.5, cx = Math.cos(th), cy = Math.sin(th);
      var off = [20, -62, -235, -115, 210, -175, -150, 170, 255, 95, -30, -275, -305, 40, 110, 255], bx = [], by = [], bw = [], bh = [], bs = [], i, j, x, y;
      var cut = vfxLine(A.x - cx * 350, A.y - cy * 350, A.x + cx * 350, A.y + cy * 350, 18);
      var fogO = { core: DSC_FOG_LIT, glow: DSC_FOG_SHADE, ink: DSC_FOG_LINE, layers: 3, alpha: 0.92, seed: 300, layer: "front" };
      var cutO = { w: 17, taper: DSC_SLIVER, head: 0, tail: 0, seed: 21, glow: P.alt, aura: 0.5, coreW: 0.34, flecks: 10, dry: false };
      var creepO = { spread: DSC_TAU, speed: [10, 44], life: [520, 880], size: [50, 96], color: DSC_HAZE, color2: DSC_HAZE_SHADE, curl: 0.6, layer: "back" };
      var edgeO = { dir: 0, spread: 0.5, speed: [160, 460], life: [130, 280], size: [1.8, 3.4], color: [P.core, P.alt, P.glow] };
      var blownO = { dir: 0, spread: 0.9, speed: [90, 230], life: [360, 620], size: [36, 66], color: DSC_HAZE, color2: DSC_HAZE_SHADE, curl: 0.3, drag: 2.4, layer: "back" };
      var wispO = { dir: th, spread: 0.3, speed: [140, 360], life: [340, 620], size: [3, 5], color: [P.alt, P.glow], curl: 0.5 };
      var scar = { rot: th };
      for (i = 0; i < 8; i++) {
        x = A.x + off[2 * i]; y = A.y + off[2 * i + 1];
        bx.push(x < 70 ? 70 : x > 730 ? 730 : x); by.push(y < 50 ? 50 : y > 750 ? 750 : y);
        bw.push(206 + (i * 37) % 60); bh.push(92 + (i * 23) % 30);
        bs.push((bx[i] - A.x) * -cy + (by[i] - A.y) * cx < 0 ? -1 : 1);      // which side of the cut this bank lies on
      }
      fx.span(0.05, 0.665, function (u) {
        var p = 0.05 + u * 0.615, tick = Math.floor(fx.t / 52), need = 3 + Math.floor(5 * dscSmooth((p - 0.28) / 0.3)), k;
        fogO.alpha = 0.92;
        if (red) {      // reduced motion: four banks that lie still on the ground, and no dimming
          fogO.layer = "back";
          for (k = 0; k < 4; k++) { fogO.seed = 300 + k * 31; dscBank(L, bx[k], by[k], bw[k], bh[k], dscFogU(p, 0.05, 0.3, 0.9, 1.2), 1, fogO); }
          return;
        }
        fx.dim(0.3 * dscSmooth((p - 0.08) / 0.3));
        for (k = 0; k < 8; k++) {
          // each bank shows on some ticks and not on others, more of them as it goes on; in the last hush all eight stand
          if (p < 0.6 && (tick * 7 + k * 13) % 11 >= need) continue;
          fogO.seed = p < 0.6 ? 300 + k * 31 + (tick % 5) * 17 : 300 + k * 31;
          dscFog(L, bx[k], by[k], bw[k], bh[k], Math.min(0.5, 0.1 + (p - 0.05) * 2.2 + 0.05 * ((tick + k) % 3)), fogO);
        }
      });
      // The cut clears the board: every bank is thrown back from the line, to its own side, and shrinks away as it goes.
      // (They were eaten away where they stood before, and eight banks full of holes are a board full of bubbles.)
      fx.span(0.665, 0.82, function (u) {
        var k, push = red ? 0 : 46 * dscOut(u), left = 1 - dscSmooth((u - 0.12) / 0.8);
        fogO.alpha = 0.92; fogO.layer = red ? "back" : "front";
        for (k = 0; k < (red ? 4 : 8); k++) { fogO.seed = 300 + k * 31; dscBank(L, bx[k] - cy * bs[k] * push, by[k] + cx * bs[k] * push, bw[k], bh[k], 0.5, left, fogO); }
      });
      fx.span(0.665, 1.06, function (u) {
        var p = 0.665 + u * 0.395, close = dscSmooth((p - 0.76) / 0.3);
        cutO.head = dscOut((p - 0.665) / 0.03) * (1 - 0.47 * close); cutO.tail = 0.47 * close; cutO.w = 17 - 10 * close;
        fx.ribbon(cut, cutO);
        fx.light(A.x, A.y, 170, P.alt, 0.26 * (1 - close));
      });
      fx.at2(0.08, function () { for (j = 0; j < 6; j++) fx.emit("mist", bx[j], by[j] + 10, 2, creepO); });
      fx.at2(0.7, function () {
        fx.decal("gouges", A.x, A.y, scar);
        for (j = -3; j <= 3; j++) {      // sparks leave the line to both sides, all along it
          edgeO.dir = th + (j % 2 ? 1 : -1) * 1.5708;
          fx.emit("spark", A.x + cx * j * 92, A.y + cy * j * 92, 3, edgeO);
        }
        blownO.dir = th + 1.5708; fx.emit("mist", A.x, A.y, 4, blownO);
        blownO.dir = th - 1.5708; fx.emit("mist", A.x, A.y, 4, blownO);
        fx.emit("wisp", A.x, A.y, 4, wispO); wispO.dir = th + Math.PI; fx.emit("wisp", A.x, A.y, 4, wispO);
      });
      dscAfter(fx, P.alt);
    }
  }]);

  /* ================= n2: Obanai Iguro, Serpent Breathing ================= */
  vfxAbilities("demon-slayer", "n2", [{
    /* One blade that winds like a snake: a tight S laid along the jump and through the square, green
       with a white edge to it, scaled. Fast and flat. */
    name: "First Form: Winding Serpent Slash",
    banner: "SERPENT BREATHING \u00b7 1ST FORM: WINDING SERPENT SLASH",
    ms: 720, pal: DSC_SNAKE, decal: null, dash: { ghosts: 4 }, impact: { at: 0.5, power: 1 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, dx = fx.dir.x, dy = fx.dir.y, ang = fx.ang;
      var back = Math.min(Math.max(fx.dist * 0.78, 120), 175), path = vfxWave(A.x - dx * back, A.y - dy * back, A.x + dx * 88, A.y + dy * 88, 25, 1.6, 0.6, 44), len = dscLen(path);
      var bladeO = { w: 27, taper: "blade", head: 0, tail: 0, seed: 3, aura: 0.1, coreW: 0.15, flecks: 8, hot: DSC_BELLY, motif: dscScale, step: 15 };
      var echoO = { w: 8, taper: "blade", head: 0, tail: 0, seed: 4, glow: P.alt, core: false, aura: 0.2, flecks: 0, dry: false, alpha: 0.85 };
      var sparkO = { dir: ang, spread: 1.5, speed: [220, 560], life: [130, 280], size: [1.8, 3.4], color: [P.core, P.hot, P.glow] };
      var fleckO = { dir: ang, spread: 1.8, speed: [120, 320], life: [300, 520], size: [4, 8], color: P.ink };
      var wispO = { dir: ang + Math.PI, spread: 1.2, speed: [50, 150], life: [340, 600], size: [3, 4.6], color: [P.glow, P.hot], curl: 0.9 };
      var scar = { rot: ang };
      fx.span(0.17, 0.99, function (u) {
        var p = 0.17 + u * 0.82, S = dscSc;
        echoO.head = dscOut((p - 0.25) / 0.38); echoO.tail = dscSmooth((p - 0.5) / 0.46);
        if (echoO.head > echoO.tail) fx.ribbon(path, echoO);      // what the wavy blade leaves in the air behind it
        bladeO.head = dscOut((p - 0.17) / 0.32); bladeO.tail = dscSmooth((p - 0.48) / 0.44); bladeO.w = 27 - 9 * dscSmooth((p - 0.56) / 0.4);
        S.ink = P.ink; S.size = 3.6; S.w = bladeO.w; S.step = 15; S.len = len; S.tail = bladeO.tail; S.head = bladeO.head; S.kind = 0; S.layer = "front"; S.alpha = 1;
        if (bladeO.head > bladeO.tail) fx.ribbon(path, bladeO);
      });
      fx.at2(0.3, function () { fx.emit("wisp", A.x - dx * back * 0.6, A.y - dy * back * 0.6, 5, wispO); });
      fx.at2(0.5, function () {
        fx.decal("gouges", A.x, A.y, scar);
        fx.emit("spark", A.x, A.y, 18, sparkO);
        fx.emit("fleck", A.x, A.y, 5, fleckO);
      });
      dscAfter(fx, P.glow);
    }
  }, {
    /* The snake goes wide round the flank of the square, turns behind it and strikes back in from
       there, jaws open. It slides, gathers itself, and then it is very fast. It builds. */
    name: "Second Form: Venom Fangs of the Narrow Head",
    banner: "SERPENT BREATHING \u00b7 2ND FORM: VENOM FANGS OF THE NARROW HEAD",
    ms: 880, pal: DSC_SNAKE, decal: null, dash: { ghosts: 3 }, impact: { at: 0.7, power: 1 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, L = fx.L, dx = fx.dir.x, dy = fx.dir.y, nx = -dy, ny = dx, ang = fx.ang;
      // On an edge square there is little board behind the target. The loop is then drawn smaller, by as much as
      // the room there is past the square (f) and on the roomier flank (g), so that it is still a loop and the
      // bite still ends inside the square, where before it was pressed flat against the rim and bit the corner.
      var f = Math.max(0.34, dscRoom(A.x, A.y, dx, dy, 106, 32)), hx = A.x + dx * 18 * f, hy = A.y + dy * 18 * f;
      var g1 = dscRoom(hx, hy, nx, ny, 98, 32), g2 = dscRoom(hx, hy, -nx, -ny, 98, 32), s = g2 > g1 ? -1 : 1, g = Math.max(0.5, s > 0 ? g1 : g2);
      var back = Math.min(Math.max(fx.dist * 0.7, 110), 150);
      var path = vfxCurve([A.x - dx * back, A.y - dy * back,
        A.x - dx * 70 + nx * s * 66 * g, A.y - dy * 70 + ny * s * 66 * g,
        A.x + dx * 18 * f + nx * s * 98 * g, A.y + dy * 18 * f + ny * s * 98 * g,
        A.x + dx * 92 * f + nx * s * 62 * g, A.y + dy * 92 * f + ny * s * 62 * g,
        A.x + dx * 106 * f - nx * s * 2, A.y + dy * 106 * f - ny * s * 2,
        A.x + dx * 54 * f - nx * s * 5, A.y + dy * 54 * f - ny * s * 5], 54), len, i;
      var drip1 = vfxLine(A.x - 7, A.y + 4, A.x - 9, A.y + 38, 6), drip2 = vfxLine(A.x + 8, A.y + 2, A.x + 9, A.y + 30, 6);
      var bodyO = { w: 19, taper: DSC_BODY, head: 0, tail: 0, seed: 12, alpha: 1, aura: 0.07, core: false, flecks: 3, dry: false, hot: DSC_BELLY, motif: dscScale, step: 13 };
      var headO = { kind: "serpent", size: 52, jaw: 0.3, glow: P.glow, core: P.core, alt: "#E8476A", ink: P.ink, alpha: 1, seed: 7 };
      var dripO = { w: 5, taper: "spike", head: 0, tail: 0, seed: 2, glow: P.hot, core: P.core, coreW: 0.4, aura: 0.3, flecks: 0, dry: false };
      var venomO = { dir: ang + Math.PI, spread: 2.4, speed: [40, 150], life: [340, 600], size: [3, 5.5], color: [P.hot, P.glow], color2: P.core, vz: [60, 150], die: DSC_VENOM_FUME };
      var sparkO = { dir: ang + Math.PI, spread: 1.7, speed: [200, 520], life: [130, 280], size: [1.8, 3.4], color: [P.core, P.hot, P.glow] };
      var fleckO = { dir: ang + Math.PI, spread: 2.2, speed: [110, 300], life: [300, 520], size: [4, 8], color: P.ink };
      var scar = { rot: ang, size: 78 };
      // and whatever of it is still too near the rim for a head to show is brought back in (not its first point: that is where the knight stood)
      for (i = 2; i < path.length; i++) path[i] = path[i] < 28 ? 28 : path[i] > 772 ? 772 : path[i];
      len = dscLen(path);
      fx.span(0.17, 0.97, function (u) {
        var p = 0.17 + u * 0.8, S = dscSc, h, t, gone;
        // where the head is: a slide round the flank, a small drawing back behind the square, then the strike
        if (p < 0.5) h = 0.56 * dscSmooth((p - 0.17) / 0.33);
        else if (p < 0.59) h = 0.56 - 0.035 * Math.sin((p - 0.5) / 0.09 * Math.PI);
        else h = 0.56 + 0.44 * dscIn((p - 0.59) / 0.11) * 0.55 + 0.44 * 0.45 * dscClamp((p - 0.59) / 0.11);
        gone = dscSmooth((p - 0.78) / 0.18);
        t = h - 0.44 - 0.1 * dscClamp((p - 0.59) / 0.11); if (t < 0) t = 0;
        t += (h - t) * gone;                                  // after the bite the body runs up into the head and is gone
        bodyO.head = h; bodyO.tail = t; bodyO.alpha = 1 - gone * gone;
        S.ink = P.ink; S.size = 3.2; S.w = 19; S.step = 13; S.len = len; S.tail = t; S.head = h; S.kind = 1; S.layer = "front"; S.alpha = bodyO.alpha;
        if (h - t > 0.01) fx.ribbon(path, bodyO);
        headO.jaw = p < 0.59 ? 0.12 + 0.3 * dscSmooth((p - 0.2) / 0.3) : p < 0.69 ? 0.42 + 0.58 * dscOut((p - 0.59) / 0.07) : 1 - dscOut((p - 0.69) / 0.035);
        headO.alpha = 1 - dscSmooth((p - 0.8) / 0.14);
        if (headO.alpha > 0.01) dscHead(L, path, h, headO);
      });
      // two threads of venom run down from where the fangs went in
      fx.span(0.71, 1.05, function (u) {
        dripO.head = dscOut(u / 0.5); dripO.tail = dscSmooth((u - 0.5) / 0.5) * 0.9;
        fx.ribbon(drip1, dripO); fx.ribbon(drip2, dripO);
      });
      fx.at2(0.7, function () {
        fx.decal("gouges", A.x, A.y, scar);
        fx.emit("spark", A.x, A.y, 16, sparkO);
        fx.emit("fleck", A.x, A.y, 4, fleckO);
        fx.emit("droplet", A.x, A.y, 9, venomO);
      });
      dscAfter(fx, P.glow);
    }
  }, {
    /* Three coils lie round the square and draw tight in three snaps, the last one on the hit. They go
       round the piece: behind it at the back, over it in front. Several beats. */
    name: "Third Form: Coil Choke",
    banner: "SERPENT BREATHING \u00b7 3RD FORM: COIL CHOKE",
    ms: 900, pal: DSC_SNAKE, decal: null, dash: { ghosts: 4 }, impact: { at: 0.7, power: 1 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, L = fx.L, red = fx.reduced;
      var coil = dscCoilMake(), yo = [-21, 2, 25], rs = [0.86, 1, 0.92], a0 = [0.6, 2.9, 4.7], sp = [1, 1.25, 0.9];
      var bodyO = { w: 14, taper: DSC_T_MID, seed: 1, alpha: 1, aura: 0.07, core: false, flecks: 0, dry: false, hot: DSC_BELLY, layer: "front", motif: dscScale, step: 13 };
      var ringO = { w: 8, u: 0, alpha: 1, seed: 1, squash: 0.42, echo: false, segs: 6 };
      var inkO = { u: 0, alpha: 1, seed: 4411, ink: P.ink };
      var squeezeO = { spread: DSC_TAU, speed: [90, 240], life: [120, 240], size: [1.6, 3], color: [P.core, P.hot, P.glow] };
      var sparkO = { spread: DSC_TAU, speed: [200, 540], life: [140, 300], size: [1.8, 3.4], color: [P.core, P.hot, P.glow] };
      var scaleO = { spread: DSC_TAU, speed: [120, 300], life: [460, 760], size: [4, 7], color: P.alt, color2: P.hot, vz: [110, 220], bounce: 0.4, dust: false };
      var fleckO = { spread: DSC_TAU, speed: [110, 300], life: [300, 520], size: [4, 8], color: P.ink };
      var scar = { rot: 0.2 };
      fx.span(0.18, 0.92, function (u) {
        var p = 0.18 + u * 0.74, S = dscSc, R, sweep, spin, out, k, r, n;
        // how wide the coils lie: they settle, and three times they snap tighter (a little too tight, then easing)
        R = 108 - 6 * dscClamp((p - 0.26) / 0.14);
        R -= 24 * dscBack((p - 0.4) / 0.045) + 4 * dscClamp((p - 0.445) / 0.095);
        R -= 22 * dscBack((p - 0.54) / 0.045) + 3 * dscClamp((p - 0.585) / 0.1);
        R -= 31 * dscBack((p - 0.685) / 0.03);
        spin = p * 3.4 + 1.2 * (dscSmooth((p - 0.4) / 0.05) + dscSmooth((p - 0.54) / 0.05) + dscSmooth((p - 0.685) / 0.03));      // the body slides round all the while, and lurches with each snap
        if (p >= 0.72) {
          // the choke is done: the coils fly apart as broken rings
          out = dscClamp((p - 0.72) / 0.2);
          for (k = 0; k < 3; k++) {
            ringO.u = out; ringO.alpha = 1 - out * out; ringO.w = 9 - 5 * out; ringO.seed = 90 + k; ringO.rot = a0[k] + spin;
            fx.ring(A.x, A.y + yo[k] * (1 + out), 20 + 62 * dscOut(out) * rs[k], ringO);
          }
          return;
        }
        sweep = 5.5 * dscOut((p - 0.18) / 0.1);
        bodyO.w = 10 + R * 0.06;
        S.ink = P.ink; S.size = 2.8; S.w = bodyO.w; S.step = 13; S.kind = 2; S.tail = 0; S.head = 1; S.alpha = 1;
        for (k = 0; k < 3; k++) {
          dscCoilLay(coil, A.x, A.y + yo[k], R * rs[k], R * rs[k] * 0.42, a0[k] + spin * sp[k], sweep);
          n = coil.runs;
          for (r = 0; r < n; r++) {
            bodyO.layer = coil.near[r] ? "front" : "back";
            bodyO.taper = n === 1 ? DSC_T_ALL : r === 0 ? DSC_T_TAIL : r === n - 1 ? DSC_T_HEAD : DSC_T_MID;
            bodyO.seed = 500 + k * 10 + r;
            // scales all along the piece, but not on the thin of the tail nor on the neck where it narrows
            S.layer = bodyO.layer; S.len = dscLen(coil.run[r]); S.lo = bodyO.taper[0] > 0 ? 0.42 : 0; S.hi = bodyO.taper[1] > 0 ? 0.84 : 1;
            if (!(S.len > 1)) continue;
            fx.ribbon(coil.run[r], bodyO);
          }
        }
      });
      fx.span(0.7, 0.96, function (u) { inkO.u = u; inkO.alpha = 1 - u * u; vfxInk(L, A.x, A.y, 74, 12, inkO); });
      fx.at2(0.41, function () { if (!red) fx.shake(1.6); fx.emit("spark", A.x, A.y, 7, squeezeO); });
      fx.at2(0.55, function () { if (!red) fx.shake(2.2); fx.emit("spark", A.x, A.y, 9, squeezeO); });
      fx.at2(0.7, function () {
        fx.decal("gouges", A.x, A.y, scar);
        fx.emit("spark", A.x, A.y, 20, sparkO);
        fx.emit("shard", A.x, A.y, 6, scaleO);      // scales struck off
        fx.emit("fleck", A.x, A.y, 5, fleckO);
      });
      dscAfter(fx, P.glow);
    }
  }, {
    /* Two snakes side by side, wound round each other. They rear where the knight stood, tongues out,
       and then dart along the jump and through the square and are gone past it before the eye has
       caught up. The finisher. */
    name: "Fifth Form: Slithering Serpent",
    banner: "SERPENT BREATHING \u00b7 5TH FORM: SLITHERING SERPENT",
    ms: 860, pal: DSC_SNAKE, decal: null, dash: { ghosts: 5 }, impact: { at: 0.56, power: 1.15 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, L = fx.L, dx = fx.dir.x, dy = fx.dir.y, nx = -dy, ny = dx, ang = fx.ang;
      var back = Math.min(Math.max(fx.dist, 150), 240), sx = A.x - dx * back, sy = A.y - dy * back, ex = A.x + dx * 132, ey = A.y + dy * 132;
      var paths = [vfxWave(sx + nx * 8, sy + ny * 8, ex + nx * 8, ey + ny * 8, 22, 2, 0, 50), vfxWave(sx - nx * 8, sy - ny * 8, ex - nx * 8, ey - ny * 8, 22, 2, Math.PI, 50)];
      var len = dscLen(paths[0]), ft = back / (back + 132) + 0.05, j;      // how far along its path a head is when it is over the square
      var bodyO = { w: 15, taper: DSC_BODY, head: 0, tail: 0, seed: 12, alpha: 1, aura: 0.07, core: false, flecks: 2, dry: false, hot: DSC_BELLY, motif: dscScale, step: 12 };
      var echoO = { w: 7, taper: DSC_SLIVER, head: 0, tail: 0, seed: 14, glow: P.hot, core: false, ink: P.alt, aura: 0.16, flecks: 0, dry: false, alpha: 0.6 };
      var headO = { kind: "serpent", size: 44, jaw: 0.6, glow: P.glow, core: P.core, alt: "#E8476A", ink: P.ink, alpha: 1, seed: 7 };
      var sparkO = { dir: ang, spread: 1.3, speed: [240, 620], life: [130, 300], size: [1.8, 3.6], color: [P.core, P.hot, P.glow] };
      var fleckO = { dir: ang, spread: 1.6, speed: [120, 340], life: [300, 520], size: [4, 8], color: P.ink };
      var venomO = { dir: ang, spread: 2.2, speed: [50, 170], life: [340, 600], size: [3, 5.5], color: [P.hot, P.glow], color2: P.core, vz: [60, 150], die: DSC_VENOM_FUME };
      var wispO = { dir: ang, spread: 0.8, speed: [60, 180], life: [340, 620], size: [3, 4.6], color: [P.glow, P.hot], curl: 0.9 };
      var scar = { rot: ang };
      fx.span(0.15, 0.98, function (u) {
        var p = 0.15 + u * 0.83, S = dscSc, k, q, h, t, gone;
        for (k = 0; k < 2; k++) {
          q = p - k * 0.025;      // the second is half a beat behind the first
          if (q < 0.32) h = ft * 0.16 * dscOut((q - 0.15) / 0.15);
          else if (q < 0.56) h = ft * (0.16 + 0.84 * Math.pow((q - 0.32) / 0.24, 1.7));
          else h = ft + (1 - ft) * dscOut((q - 0.56) / 0.15);
          gone = dscSmooth((q - 0.66) / 0.28);
          t = h - 0.58; if (t < 0) t = 0; t += (h - t) * gone;
          // the pale wave each leaves behind it, a moment later and already thinning
          echoO.head = h - 0.08; echoO.tail = Math.max(0, h - 0.7 + 0.5 * gone); echoO.alpha = 0.6 * (1 - dscSmooth((q - 0.7) / 0.28));
          if (echoO.head - echoO.tail > 0.02 && echoO.alpha > 0.02) fx.ribbon(paths[1 - k], echoO);
          bodyO.head = h; bodyO.tail = t; bodyO.seed = 12 + k;
          S.ink = P.ink; S.size = 2.8; S.w = 15; S.step = 12; S.len = len; S.tail = t; S.head = h; S.kind = 1; S.layer = "front"; S.alpha = 1;
          if (h - t > 0.01) fx.ribbon(paths[k], bodyO);
          headO.jaw = q < 0.32 ? 0.22 : q < 0.53 ? 0.22 + 0.48 * dscSmooth((q - 0.32) / 0.1) : 0.7 * (1 - dscOut((q - 0.53) / 0.04));      // all but shut while they rear, open on the way in, shut on the square
          headO.alpha = 1 - dscSmooth((q - 0.66) / 0.16); headO.seed = 7 + k;
          if (h > 0.005 && headO.alpha > 0.01) dscHead(L, paths[k], h, headO);
        }
      });
      fx.at2(0.56, function () {
        fx.decal("gouges", A.x, A.y, scar);
        fx.emit("spark", A.x, A.y, 24, sparkO);
        fx.emit("fleck", A.x, A.y, 6, fleckO);
        fx.emit("droplet", A.x, A.y, 8, venomO);
      });
      fx.at2(0.66, function () { for (j = 1; j <= 3; j++) fx.emit("wisp", A.x - dx * back * j / 4, A.y - dy * back * j / 4, 2, wispO); });
      dscAfter(fx, P.glow);
    }
  }]);

  /* ================= k: Kagaya Ubuyashiki, Corps Sovereign ================= */
  /* The leader of the corps does not fight. Nothing of his strains: the strokes are few and slow, the
     hit is given at less than half strength (no pause, the lightest shake), and nothing is struck off
     the square: no sparks of steel, no flecks, no shards. Petals, mist and lantern embers only. */
  vfxAbilities("demon-slayer", "k", [{
    /* Wisteria blossom wheels in round the square, thicker and thicker, and when nothing can be seen
       for petals one thin white line goes through them. Then they fall. */
    name: "Wisteria Petal Storm",
    banner: "CORPS SOVEREIGN \u00b7 WISTERIA PETAL STORM",
    ms: 900, pal: DSC_KING, decal: "petals", dash: { ghosts: 3 }, impact: { at: 0.64, power: 0.35 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, th = fx.ang + 1, cx = Math.cos(th), cy = Math.sin(th), acc = 0, turn = fx.rng() * DSC_TAU, winds = [], i;
      var cut = vfxLine(A.x - cx * 112, A.y - cy * 112, A.x + cx * 112, A.y + cy * 112, 12);
      var windO = { w: 6.5, taper: DSC_SLIVER, head: 0, tail: 0, seed: 1, glow: P.glow, hot: P.alt, core: false, ink: "#3A2266", inkW: 1.4, aura: 0.1, flecks: 0, dry: false, alpha: 0.8 };      // the wind is thin: it is the blossom that is to be seen
      var cutO = { w: 11, taper: DSC_SLIVER, head: 0, tail: 0, seed: 33, glow: P.core, core: "#FFFFFF", coreW: 0.5, aura: 0.3, flecks: 0, dry: false };
      var petalO = { dir: 0, spread: 0.5, speed: [150, 260], life: [560, 980], size: [11, 19], color: [P.glow, P.alt, "#B58CF2", "#7E52D6", "#8A55E0"], z: [8, 34], vz: [0, 36], curl: 0.5, drag: 1.3, spin: 5 };
      var nearO = { dir: 0, spread: 0.9, speed: [90, 170], life: [380, 700], size: [13, 21], color: [P.glow, "#B58CF2", "#7E52D6"], z: [14, 40], vz: [0, 30], curl: 0.6, drag: 1.6, spin: 6 };
      var partO = { dir: 0, spread: 1.1, speed: [110, 300], life: [560, 940], size: [10, 17], color: [P.glow, P.alt, "#B58CF2", P.core], z: [10, 30], vz: [20, 70], curl: 0.6, drag: 1.5, spin: 6 };
      var every = fx.reduced ? 36 : 15;      // reduced motion: a drift of blossom, not a storm of it
      for (i = 0; i < 3; i++) winds.push(vfxSpiral(A.x, A.y, 128, 34, turn + i * 2.094, 1.1, 34));
      fx.span(0.1, 0.9, function (u) {
        var p = 0.1 + u * 0.8, k;
        for (k = 0; k < 3; k++) {
          windO.head = dscSmooth((p - 0.1 - k * 0.05) / 0.4); windO.tail = dscSmooth((p - 0.3 - k * 0.05) / 0.42); windO.seed = 60 + k;
          if (windO.head > windO.tail) fx.ribbon(winds[k], windO);
        }
        fx.light(A.x, A.y, 130, P.glow, 0.14 * dscSmooth((p - 0.1) / 0.3) * (1 - dscSmooth((p - 0.64) / 0.2)));
      });
      fx.span(0.1, 0.62, function (u) {
        var r;
        acc += fx.dt;
        while (acc >= every) {
          acc -= every; turn += 0.62;      // each lot of blossom starts further round the ring, heading along it and a little inwards: together they wheel
          r = 114 - 50 * u;
          petalO.dir = turn + 1.95;
          fx.emit("petal", A.x + Math.cos(turn) * r, A.y + Math.sin(turn) * r * 0.86, 3, petalO);
          if (u > 0.16) {      // and as the wheel closes, blossom crosses the square itself until it cannot be seen
            nearO.dir = turn + 2.5;
            fx.emit("petal", A.x + Math.cos(turn) * r * 0.42, A.y + Math.sin(turn) * r * 0.36, u > 0.5 ? 2 : 1, nearO);
          }
        }
      });
      fx.span(0.585, 1, function (u) {
        var p = 0.585 + u * 0.415, close = dscSmooth((p - 0.7) / 0.3);
        cutO.head = dscOut((p - 0.585) / 0.05) * (1 - 0.45 * close); cutO.tail = 0.45 * close; cutO.w = 11 - 6 * close;
        fx.ribbon(cut, cutO);
        fx.light(A.x, A.y, 110, P.core, 0.22 * (1 - close) * dscClamp((p - 0.585) / 0.05));
      });
      fx.at2(0.64, function () {      // the petals part to both sides of the cut
        partO.dir = th + 1.5708; fx.emit("petal", A.x, A.y, 10, partO);
        partO.dir = th - 1.5708; fx.emit("petal", A.x, A.y, 10, partO);
      });
      dscAfter(fx, "#B58CF2");
    }
  }, {
    /* The crest of the house comes down on the square like a seal on a letter: one stroke of gold from
       above, the stamp, a border of brush dabs round it. The quick one: it lands before half time. */
    name: "Ubuyashiki Seal Flash",
    banner: "CORPS SOVEREIGN \u00b7 UBUYASHIKI SEAL FLASH",
    ms: 760, pal: DSC_KING, decal: "ink", dash: { ghosts: 3 }, impact: { at: 0.46, power: 0.4 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, L = fx.L, j;
      var fall = vfxLine(A.x, A.y - 190, A.x, A.y - 4, 10);
      var fallO = { w: 7, taper: "blade", head: 0, tail: 0, seed: 8, glow: P.hot, aura: 0.4, coreW: 0.4, flecks: 0, dry: false };
      var crestO = { sides: 6, glow: P.hot, core: P.core, ink: P.ink, alpha: 1 };
      var ringO = { w: 5, u: 0, alpha: 1, seed: 5, glow: P.hot, echo: false, segs: 7 };
      var moteO = { dir: -1.5708, spread: 1.4, speed: [14, 60], life: [520, 900], size: [2.4, 4.4], color: [P.hot, P.core, "#FFDF8C"], color2: "#E8A93A", curl: 0.5, sub: DSC_LAMP_SPARK };
      fx.span(0.08, 0.5, function (u) {
        var p = 0.08 + u * 0.42;
        fallO.head = dscIn((p - 0.08) / 0.36); fallO.tail = dscSmooth((p - 0.3) / 0.18);
        if (fallO.head > fallO.tail) fx.ribbon(fall, fallO);
      });
      // vfxCrest lands at 0.16 of its own time: this span is laid so that this is the moment of the hit
      fx.span(0.3, 1.3, function (u) {
        vfxCrest(L, A.x, A.y, 56, 0, u, crestO);
        fx.light(A.x, A.y, 120, P.hot, 0.2 * dscSmooth(u / 0.16) * (1 - dscSmooth((u - 0.16) / 0.3)));
      });
      fx.span(0.46, 0.92, function (u) {
        ringO.u = u * 0.7; ringO.alpha = 1 - u; ringO.w = 5 * (1 - u) + 1.5;
        fx.ring(A.x, A.y, 60 + 66 * dscOut(u), ringO);
      });
      fx.span(0.44, 1.12, function (u) {
        var p = 0.44 + u * 0.68, pop = dscBack((p - 0.44) / 0.1), fade = 1 - dscSmooth((p - 0.86) / 0.26);
        dscDabRing(L, A.x, A.y, 78 + 5 * u, 12, 0.5 * p, 9 * pop * fade, 2.5 * pop * fade, 1, P);
      });
      fx.at2(0.46, function () {
        for (j = 0; j < 6; j++) fx.emit("ember", A.x + Math.cos(j * 1.0472 + 0.5) * 52, A.y + Math.sin(j * 1.0472 + 0.5) * 52, 2, moteO);
      });
      dscAfter(fx, "#E8A93A");
    }
  }, {
    /* A word, spoken once: bands of purple mist, the level bands of an old screen painting, open out
       from the square to left and right, slow ripples go out under them, and a gold seal is set on the
       place. The slow one. */
    name: "Purple Mist Decree",
    banner: "CORPS SOVEREIGN \u00b7 PURPLE MIST DECREE",
    ms: 950, pal: DSC_KING, decal: "ink", dash: { ghosts: 3 }, impact: { at: 0.6, power: 0.25 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, L = fx.L, bands = [], bf = [], i, x0, x1;
      var by = [-25, 3, 29], bl = [150, 205, 170], bo = [22, -12, 6], bw = [15, 20, 14], bt = [0.07, 0, 0.12];
      var bandO = { w: 16, taper: DSC_BAND, head: 0.5, tail: 0.5, seed: 1, glow: "#B598F0", hot: P.alt, core: false, ink: "#3A2266", inkW: 1.7, aura: 0.1, flecks: 0, dry: false, alpha: 0.94, layer: "front" };
      var ringO = { w: 5, u: 0, alpha: 1, seed: 3, squash: 0.3, echo: false, segs: 6, layer: "back" };
      var mistO = { dir: 0, spread: 0.5, speed: [40, 110], life: [640, 1050], size: [56, 96], color: "rgba(196,170,244,0.74)", color2: "rgba(126,96,190,0.6)", curl: 0.4, drag: 1, layer: "back" };
      var riseO = { dir: -1.5708, spread: 0.7, speed: [70, 160], life: [480, 860], size: [3, 5], color: [P.core, P.alt], curl: 0.5 };
      // each band is one level line with the faintest swell in it, a little off-centre, so that the three do not end together
      // Near the a or the h file a band stops short of the rim, with its own closed end, and is the longer to the other
      // side for it: bf is where along the band the square is, and the band opens from there.
      for (i = 0; i < 3; i++) {
        x0 = A.x + bo[i] - bl[i]; x1 = A.x + bo[i] + bl[i];
        if (x0 < 8) { x1 = Math.min(x1 + (8 - x0) * 0.5, 792); x0 = 8; }
        if (x1 > 792) { x0 = Math.max(x0 - (x1 - 792) * 0.5, 8); x1 = 792; }
        bf.push(dscClamp((A.x + bo[i] - x0) / (x1 - x0)));
        bands.push(vfxCurve([x0, A.y + by[i] + 2, x0 + (x1 - x0) * 0.3, A.y + by[i] - 2.5, x0 + (x1 - x0) * 0.7, A.y + by[i] + 2.5, x1, A.y + by[i] - 2], 24));
      }
      fx.span(0.16, 1.04, function (u) {
        var v = dscClamp((u - 0.3) / 0.7);
        ringO.u = u * 0.6; ringO.alpha = 0.85 * (1 - u); ringO.w = 5 * (1 - u) + 1.5; ringO.seed = 3;
        fx.ring(A.x, A.y + 14, 26 + 130 * dscOut(u), ringO);
        if (u > 0.3) { ringO.u = v * 0.6; ringO.alpha = 0.75 * (1 - v); ringO.w = 4 * (1 - v) + 1.2; ringO.seed = 4; fx.ring(A.x, A.y + 14, 26 + 112 * dscOut(v), ringO); }
      });
      fx.span(0.14, 1.12, function (u) {
        var p = 0.14 + u * 0.98, k, g, e;
        for (k = 0; k < 3; k++) {
          g = dscOut((p - 0.15 - bt[k]) / 0.44);      // how far the band has opened, from its middle to both ends
          e = dscSmooth((p - 0.66 - bt[k]) / 0.42);    // and how far it has thinned away again
          if (g <= 0 || e >= 1) continue;
          bandO.tail = bf[k] * (1 - g); bandO.head = bf[k] + (1 - bf[k]) * g;
          bandO.w = bw[k] * (0.45 + 0.55 * g) * (1 - 0.85 * e); bandO.alpha = 0.94 * (1 - e * e); bandO.seed = 20 + k;
          bandO.layer = k === 1 ? "front" : "back";      // the middle band passes in front of the piece, the other two behind it
          fx.ribbon(bands[k], bandO);
        }
        fx.light(A.x, A.y, 150, P.glow, 0.15 * dscSmooth((p - 0.16) / 0.3) * (1 - dscSmooth((p - 0.7) / 0.3)));
      });
      // the seal on the decree: it comes down large, lands on the hit, and lifts away
      fx.span(0.5, 1.06, function (u) {
        var p = 0.5 + u * 0.56, land = dscBack((p - 0.5) / 0.1), lift = dscSmooth((p - 0.74) / 0.32);
        dscSeal(L, A.x, A.y - 2 - 30 * lift, 16 * (2.1 - 1.1 * land), 0.5 * (1 - land), dscClamp((p - 0.5) / 0.04) * (1 - dscSmooth((p - 0.86) / 0.2)), P);
      });
      fx.at2(0.17, function () { for (i = 0; i < 2; i++) { mistO.dir = i * Math.PI; fx.emit("mist", A.x + (i ? -20 : 20), A.y + 10, 4, mistO); } });
      fx.at2(0.6, function () { fx.emit("wisp", A.x, A.y, 7, riseO); });
      dscAfter(fx, "#B58CF2");
    }
  }, {
    /* One wide arc of ivory, swept across the square as a sleeve is swept, and behind it the warm
       embers of the lanterns it passed, and the lanterns themselves, rising. The last and the largest,
       and still no effort in it. */
    name: "Golden Lantern Sweep",
    banner: "CORPS SOVEREIGN \u00b7 GOLDEN LANTERN SWEEP",
    ms: 920, pal: DSC_KING, decal: "petals", dash: { ghosts: 3 }, impact: { at: 0.66, power: 0.35 }, after: { motes: false },
    run: function (fx) {
      var A = fx.at, P = fx.pal, L = fx.L, dx = fx.dir.x, dy = fx.dir.y, ang = fx.ang, acc = 0, pt = [0, 0, 0], lx = [], ly = [], lp = [], i, at;
      var side = fx.side === "w" ? 1 : -1, sw = [0, 0, 0], arc;
      var arcO = { w: 26, taper: "crescent", head: 0, tail: 0, seed: 41, glow: P.hot, hot: P.core, core: "#FFFFFF", coreW: 0.3, aura: 0.28, flecks: 3, dry: false };
      var emberO = { dir: 0, spread: 1.3, speed: [18, 72], life: [480, 840], size: [3.2, 6], color: [P.hot, "#FFA94D", "#FFDF8C"], color2: "#E8742A", curl: 0.7, sub: DSC_LAMP_SPARK, die: DSC_LAMP_ASH };
      var lastO = { spread: DSC_TAU, speed: [24, 90], life: [480, 840], size: [2.8, 5.2], color: [P.hot, "#FFA94D", P.core], color2: "#E8742A", curl: 0.8, die: DSC_LAMP_ASH };
      var every = fx.reduced ? 40 : 15;      // reduced motion: fewer embers adrift
      dscSweep(A.x, A.y, ang, 118, 132, sw);      // on the rim the arc is turned until all of it is on the board
      arc = vfxArc(sw[0], sw[1], 132, sw[2] - side * 1.06, sw[2] + side * 1.06, 30);
      // Four lanterns hang along the arc, and each lights as the stroke passes it. The stroke eases in and out
      // (a smooth step over 0.2 to 0.64), so the moment it passes a given share of the arc is that step turned round.
      for (i = 0; i < 4; i++) {
        at = 0.18 + 0.2 * i;
        vfxPathPoint(arc, at, pt);
        lx.push(pt[0]); ly.push(pt[1]);
        lp.push(0.2 + 0.44 * (0.5 - Math.sin(Math.asin(1 - 2 * at) / 3)));
      }
      fx.span(0.2, 1.04, function (u) {
        var p = 0.2 + u * 0.84, h = dscSmooth((p - 0.2) / 0.44), k, t, pop;
        arcO.head = h; arcO.tail = dscSmooth((p - 0.52) / 0.46); arcO.w = 26 - 8 * dscSmooth((p - 0.7) / 0.3);
        if (h > arcO.tail) fx.ribbon(arc, arcO);
        if (p < 0.66) {
          acc += fx.dt;
          vfxPathPoint(arc, h, pt);
          while (acc >= every) { acc -= every; emberO.dir = pt[2] + Math.PI; fx.emit("ember", pt[0], pt[1], 1, emberO); }      // left behind the stroke as it goes
        }
        for (k = 0; k < 4; k++) {
          t = (p - lp[k]) / 0.54;
          if (t <= 0 || t >= 1) continue;
          pop = dscBack(t / 0.18) * (1 - dscSmooth((t - 0.72) / 0.28));
          dscLantern(L, lx[k] + 5 * Math.sin(t * 5 + k), ly[k] - 30 - 30 * dscSmooth(t), 14 * pop, 1, P);      // above the stroke, clear of it: set on its back they are bumps
        }
        fx.light(A.x, A.y, 150, P.hot, 0.14 * dscSmooth((p - 0.2) / 0.3) * (1 - dscSmooth((p - 0.7) / 0.3)));
      });
      fx.at2(0.66, function () { fx.emit("ember", A.x, A.y, 12, lastO); });
      dscAfter(fx, "#E8A93A");
    }
  }]);
}
