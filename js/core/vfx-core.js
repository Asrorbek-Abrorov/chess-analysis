"use strict";
/* ---------- capture effects: the engine ----------
   When a piece of a themed army takes another, the board calls captureDispatch() and this file plays that
   piece's next technique on one canvas laid over the board. It owns the clock, the canvas and the camera;
   the particles (vfx-particles.js) and the brush work (vfx-brush.js) only draw what they are handed.

   Every technique goes through the same four stages, so a theme only has to describe the second one:
     1. dash       0 to 18%    afterimages of the piece along its path, breath drawn in, the board dims
     2. signature  18 to 65%   whatever the ability's run() scheduled
     3. impact     at 66%      time stops for a moment, a black-and-white flash, speed lines, two rings,
                               split colours, the board is punched and shaken, the squares around light up
     4. aftermath  from 78%    a scar on the square that fades over 2.5 s, film grain, drifting motes

   Everything is measured in board units: the board is 800 wide, a square is 100, the origin is the top
   left corner as the visitor sees it. Three layers are drawn each frame and put together here: "back"
   (under the pieces), "front" (over them) and "glow" (light: it is blurred twice and added on top).

   Nothing is registered here. A theme folder describes its abilities in a script named in its manifest.
   An example, for the piece in slot r1 of the army "my-army":

     vfxAbilities("my-army", "r1", [{
       name: "First Form: Rising Tide",
       banner: "TIDE STYLE · FIRST FORM: RISING TIDE",
       ms: 820,                                             // pawns 380 to 450, the others 700 to 950
       pal: { ink: "#0B1B3A", glow: "#2F7BFF", core: "#FFFFFF", hot: "#BFE9FF", alt: "#19C7D6" },
       decal: "ripples", dash: { ghosts: 4 },               // the scar left on the square (or null); how many afterimages
       impact: { at: 0.64, power: 1 },                      // power 0: the hit lands without the show
       run: function (fx) {
         var cut = vfxArc(fx.at.x, fx.at.y, 120, fx.ang - 2.2, fx.ang + 0.9, 24);      // the blade's path
         fx.span(0.18, 0.62, function (u) {                 // called every frame; u runs from 0 to 1
           var e = 1 - Math.pow(1 - u, 3);                  // fast at first, then settling
           fx.ribbon(cut, { w: 30, taper: "blade", head: e, tail: Math.max(0, e - 0.55), flecks: 5 });
           fx.light(fx.at.x, fx.at.y, 150, fx.pal.glow, 0.35 * (1 - u));
         });
         fx.at2(0.3, function () {                          // called once, when the stroke is under way
           fx.emit("droplet", fx.at.x, fx.at.y, 18, { dir: fx.ang, spread: 1.2, speed: [140, 380],
             life: [300, 620], size: [3, 7], color: [fx.pal.alt, fx.pal.hot], vz: [60, 160], trail: 6 });
         });
         fx.at2(0.64, function () {                         // the hit: sparks on top of the engine's own impact
           fx.emit("spark", fx.at.x, fx.at.y, 26, { dir: fx.ang, spread: 1.6, speed: [260, 620],
             life: [140, 300], size: [2, 4], color: fx.pal.core, glow: true });
         });
         fx.span(0.66, 1, function (u) { fx.sheet("splash", fx.at.x, fx.at.y, 220, u); });      // a painted sprite sheet, if the theme has one
       }
     }]);

   The file must load anywhere, also where there is no screen (the tests): nothing below runs until a
   capture is played, every touch of the page is guarded, and vfxStep(now) can be driven by hand. */
var VFXC_DASH = 0.18;              // where stage 1 ends, as a share of the ability's time
var VFXC_IMPACT = 0.66;            // the hit, unless the ability names its own moment
var VFXC_AFTER = 0.78;             // where the aftermath starts
var VFXC_END = 2.5;                // an ability may schedule this far past its own length, and no further
var VFXC_DECAL_MS = 2500;          // how long a scar takes to fade once its ability is over
var VFXC_BANNER_MS = 650;       // how long the name of a technique stays up
var VFXC_STALE = 1000;          // ms without a frame after which whatever was playing is dropped, not resumed
var VFXC_PIXELS = 1200 * 1200;     // the most pixels the canvas may have, so a huge screen costs no more than a big one
var VFXC_DIM_R = 820;              // half the side of the picture that darkens the board: wherever it is centred, it covers the board
var VFXC_MOMENTS = 256;            // how many one-off moments one play may schedule, and half as many spans: a slip that schedules without end stops here
var VFXC_LAYERS = ["back", "front", "glow"];
var VFXC_PAL = { ink: "#15171E", glow: "#6FB7FF", core: "#FFFFFF", hot: "#EAF6FF", alt: "#9AD0FF" };      // for an ability that names no colours

var vfxCore = {
  abil: {},                        // army id -> { slot or role: [abilities] }
  turn: {},                        // "w:r1" -> how many captures that piece has played
  fx: [], decals: [], hits: [], banners: [], pieces: [],
  L: { back: null, front: null, glow: null },
  buf: {}, view: null, nul: null, real: false,
  svg: null, wrap: null, flip: "0", path: "", placed: false, left: 0, top: 0, cssW: 800, cssH: 800, wrapH: 800, bw: 0, bh: 0, k: 1, tile: 128,
  raf: 0, running: false, dirty: false, upper: false, last: 0, frame: 0, measuredAt: 0, piecesAt: -1e9,
  q: 1, times: new Float32Array(24), timeAt: 0, timeN: 0, cool: 0, avg: 0, work: 0, skip: true,
  frozen: false, dim: 0, dimX: 400, dimY: 400, grain: 0, grainOn: false, grainX: 400, grainY: 400,
  box: [0, 0, 0, 0],               // the part of the board the scars cover, when they are all that is left
  cam: { on: false, live: false, ox: 400, oy: 400, dx: 1, dy: 0, shakeAt: 0, shake: 0, zoomAt: 0, zoom: 0, x: 0, y: 0, s: 1 },
  sil: [], lights: {}, lightN: 0, rgb: {}, rgbN: 0, sheets: {},
  ringO: { w: 0, alpha: 1, u: 0, seed: 0, ink: "", glow: "", core: "" },
  lineO: { r0: 0, r1: 0, n: 0, w: 0, alpha: 1, u: 0, ang: 0, seed: 0, ink: "", glow: "", core: "" },
  dice: null,
  stat: { plays: 0, impacts: 0, juiced: 0, decals: 0 },
  lastName: "", error: ""
};

/* ---------- small things ---------- */
function vfxcClamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function vfxcSmooth(u) { u = u < 0 ? 0 : u > 1 ? 1 : u; return u * u * (3 - 2 * u); }
// A number, or the fallback. Where there is no screen the page answers every question with an object, not a number.
function vfxcNum(v, fallback) { v = typeof v === "number" || typeof v === "string" ? +v : NaN; return isFinite(v) ? v : fallback; }
function vfxcNow() { try { return window.performance && window.performance.now ? window.performance.now() : Date.now(); } catch (e) { return Date.now(); } }
function vfxcHas(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
function vfxcHash(text) { var h = 2166136261, i; text = String(text); for (i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619); return h >>> 0; }
// Dice that can be wound back: the same seed gives the same throws, so the breaks in a ring stay where
// they are from one frame to the next instead of crawling.
function vfxcDice(seed) {
  var s = seed >>> 0;
  var f = function () { s = (s + 0x6D2B79F5) >>> 0; var t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  f.reset = function (n) { s = n >>> 0; return f; };
  return f;
}
// "r,g,b" of a colour written as #rgb, #rrggbb or rgb(...): white for anything else.
function vfxcRgb(color) {
  var S = vfxCore, hit = vfxcHas(S.rgb, color) ? S.rgb[color] : "", h, m;
  if (hit) return hit;
  hit = "255,255,255";
  if (typeof color === "string") {
    h = color.charAt(0) === "#" ? color.slice(1) : "";
    if (/^[0-9a-f]{3}$/i.test(h)) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
    if (/^[0-9a-f]{6}/i.test(h)) hit = parseInt(h.slice(0, 2), 16) + "," + parseInt(h.slice(2, 4), 16) + "," + parseInt(h.slice(4, 6), 16);
    else if ((m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i.exec(color))) hit = Math.round(+m[1]) + "," + Math.round(+m[2]) + "," + Math.round(+m[3]);
    if (S.rgbN >= 256) { S.rgb = {}; S.rgbN = 0; }      // an ability that makes up a new colour text on every frame must not fill the memory
    S.rgb[color] = hit; S.rgbN++;
  }
  return hit;
}
// The ability's colours, with every one of the five filled in, so no effect has to ask whether a colour is there.
function vfxcPal(p) {
  var out = {}, k;
  p = p && typeof p === "object" ? p : {};
  for (k in p) if (vfxcHas(p, k) && typeof p[k] === "string" && p[k]) out[k] = p[k];
  out.ink = out.ink || VFXC_PAL.ink; out.glow = out.glow || VFXC_PAL.glow; out.core = out.core || VFXC_PAL.core;
  out.hot = out.hot || out.core; out.alt = out.alt || out.glow;
  return out;
}
function vfxcArmyId(white) { try { return typeof armyId === "function" ? armyId(white) : "classic"; } catch (e) { return "classic"; } }
// How the canvas draws a piece: { img, x, y, w, h, mirror } from army.js, or null while its picture is not there.
function vfxcDrawable(white, t, slot) {
  try {
    var d = typeof armyDrawable === "function" ? armyDrawable(white, t, slot || t) : null;
    return d && d.img && d.w > 0 && d.h > 0 ? d : null;
  } catch (e) { return null; }
}
function vfxcAlive() { return typeof vfxParticlesAlive === "function" ? vfxcNum(vfxParticlesAlive(), 0) : 0; }
function vfxcRng(seed) { return typeof vfxRng === "function" ? vfxRng(seed) : vfxcDice(seed); }
// An ability is somebody else's code: a slip in it must not take the board down with it.
function vfxcCall(e, fn, a, b) {
  try { fn(a, b); return true; } catch (err) { vfxCore.error = e.name + ": " + (err && err.message ? err.message : String(err)); return false; }
}
/* The options a brush or a burst of particles is called with: the caller's own, with the ability's
   colours and dice where they were left out. A stroke is drawn again on every frame, so no copy is made
   for it: what is missing is written into the caller's object for the length of the call (vfxcFill) and
   taken out again (vfxcUnfill), which leaves the object as it was for an ability that keeps one and uses
   it for several strokes. No options at all: the play's own ready-made ones. Only an object that cannot
   be written to is copied. */
function vfxcOpt(o, e, colours) {
  var d, k;
  if (!o || typeof o !== "object") return colours ? e.optC : e.optR;
  if (Object.isExtensible(o)) return o;
  d = {};
  for (k in o) d[k] = o[k];
  vfxcFill(d, e, colours);
  return d;
}
function vfxcFill(o, e, colours) {
  var m = 0;
  if (colours) {
    if (o.ink == null) { o.ink = e.pal.ink; m |= 1; }
    if (o.glow == null) { o.glow = e.pal.glow; m |= 2; }
    if (o.core == null) { o.core = e.pal.core; m |= 4; }
  }
  if (o.rng == null) { o.rng = e.rng; m |= 8; }
  return m;
}
function vfxcUnfill(o, m) {
  if (m & 1) o.ink = undefined;
  if (m & 2) o.glow = undefined;
  if (m & 4) o.core = undefined;
  if (m & 8) o.rng = undefined;
}
// One stroke of the brush for a play. kind 0: ribbon (a = path), 1: bolt (a, b to c, d), 2: ring (a, b, radius c), 3: speed lines (a, b).
function vfxcStroke(e, kind, a, b, c, d, o) {
  var L = vfxCore.L, opt = vfxcOpt(o, e, true), m = opt === o ? vfxcFill(opt, e, true) : 0;
  try {
    if (kind === 0) { if (typeof vfxRibbon === "function") vfxRibbon(L, a, opt); }
    else if (kind === 1) { if (typeof vfxBolt === "function") vfxBolt(L, a, b, c, d, opt); }
    else if (kind === 2) { if (typeof vfxRing === "function") vfxRing(L, a, b, c, opt); }
    else if (typeof vfxSpeedLines === "function") vfxSpeedLines(L, a, b, opt);
  } finally { if (m) vfxcUnfill(opt, m); }
}
function vfxcBurst(e, kind, x, y, n, o) {
  var opt, m, made = 0;
  if (typeof vfxEmit !== "function" || !(n > 0)) return 0;
  opt = vfxcOpt(o, e, false); m = opt === o ? vfxcFill(opt, e, false) : 0;
  try { made = vfxEmit(kind, x, y, e.fx.n(n), opt); } finally { if (m) vfxcUnfill(opt, m); }
  return made;
}

/* ---------- abilities and whose turn it is ---------- */
function vfxAbilities(armyId, key, list) {
  var S = vfxCore, arr = (Array.isArray(list) ? list : list ? [list] : []).filter(function (a) { return !!a && typeof a === "object"; });
  if (typeof armyId !== "string" || !armyId || typeof key !== "string" || !key) return;
  if (!vfxcHas(S.abil, armyId)) S.abil[armyId] = {};
  if (arr.length) S.abil[armyId][key] = arr; else delete S.abil[armyId][key];
}
// The list for this very piece (its slot), else for its kind, else for the first of its kind. A slot of
// another kind is passed over, as army.js does: a pawn that has just promoted may still be marked "p".
function vfxAbilityFor(armyId, t, slot) {
  var set = vfxcHas(vfxCore.abil, armyId) ? vfxCore.abil[armyId] : null;
  if (!set || typeof t !== "string" || !t) return null;
  if (typeof slot === "string" && slot.charAt(0) === t && vfxcHas(set, slot)) return set[slot];
  if (vfxcHas(set, t)) return set[t];
  return vfxcHas(set, t + "1") ? set[t + "1"] : null;
}
// Each piece works through its list in order and starts again: one counter for each side's slot.
function vfxNextAbility(armyId, side, t, slot) {
  var S = vfxCore, list = vfxAbilityFor(armyId, t, slot), key = side + ":" + (typeof slot === "string" && slot.charAt(0) === t ? slot : t), n;
  if (!list) return null;
  n = vfxcHas(S.turn, key) ? S.turn[key] : 0;
  S.turn[key] = n + 1;
  return list[n % list.length];
}
function vfxCycleReset() { vfxCore.turn = {}; }

/* ---------- buffers ---------- */
// Where there is no canvas the effects still run, so their timing can be tested: they draw into this,
// which accepts every call and keeps nothing.
function vfxcNullCtx() {
  var no = function () {}, grad = { addColorStop: no }, c = { canvas: { width: 0, height: 0 }, globalAlpha: 1, globalCompositeOperation: "source-over", fillStyle: "#000", strokeStyle: "#000", lineWidth: 1, lineCap: "butt", lineJoin: "miter", miterLimit: 10, font: "", textAlign: "start", textBaseline: "alphabetic", imageSmoothingEnabled: true };
  "save restore scale rotate translate transform setTransform resetTransform beginPath closePath moveTo lineTo bezierCurveTo quadraticCurveTo arc arcTo ellipse rect roundRect fill stroke clip fillRect strokeRect clearRect drawImage fillText strokeText setLineDash putImageData".split(" ").forEach(function (m) { c[m] = no; });
  c.createLinearGradient = c.createRadialGradient = c.createConicGradient = function () { return grad; };
  c.createPattern = function () { return null; };
  c.measureText = function () { return { width: 0 }; };
  c.getImageData = c.createImageData = function () { return { width: 0, height: 0, data: [] }; };
  c.getLineDash = function () { return []; };
  c.getTransform = function () { return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }; };
  c.isPointInPath = c.isPointInStroke = function () { return false; };
  return c;
}
// An off-screen canvas with its context, or null where there is none to be had. The tests' stand-in page
// answers every question with one and the same object: a "context" that is its own canvas is not one.
function vfxcBuffer(w, h) {
  try {
    if (typeof document === "undefined" || !document || !document.createElement) return null;
    var cv = document.createElement("canvas"), ctx = cv && cv.getContext ? cv.getContext("2d") : null;
    if (!ctx || ctx === cv || typeof ctx.drawImage !== "function") return null;
    cv.width = w; cv.height = h;
    return { cv: cv, ctx: ctx, w: w, h: h };
  } catch (e) { return null; }
}
// The named buffer at that size, made on first use.
function vfxcSized(name, w, h) {
  var S = vfxCore, b = S.buf[name];
  if (!b) { b = vfxcBuffer(w, h); if (b) S.buf[name] = b; return b; }
  if (b.w !== w || b.h !== h) { b.cv.width = w; b.cv.height = h; b.w = w; b.h = h; }
  return b;
}
// The one canvas the visitor sees: made once, kept in a variable, and moved from board to board.
function vfxcView() {
  var S = vfxCore, b;
  if (S.view) return S.view;
  b = vfxcBuffer(16, 16);
  if (!b) return null;
  try { b.cv.className = "army-fx"; b.cv.setAttribute("aria-hidden", "true"); } catch (e) {}
  S.view = b;
  return b;
}
// Point the three layers at the real buffers, or at the stand-in that draws nothing.
function vfxcLayers() {
  var S = vfxCore, b = S.buf, n = S.nul || (S.nul = vfxcNullCtx()), on = S.real && b.back && b.front && b.glow;
  S.L.back = on ? b.back.ctx : n; S.L.front = on ? b.front.ctx : n; S.L.glow = on ? b.glow.ctx : n;
}
function vfxcReady() {
  var S = vfxCore;
  if (!S.dice) S.dice = vfxcDice(1);
  if (!S.L.back) vfxcLayers();
}
// Give the canvas its pixels: the size on screen times the screen's density (2 at most), and never more
// than VFXC_PIXELS in all. The light is blurred through two small copies, a quarter and an eighth the size.
function vfxcResize(cssW, cssH) {
  var S = vfxCore, v = S.view, dpr = vfxcClamp(vfxcNum(window.devicePixelRatio, 1), 0.75, 2), bw = Math.round(cssW * dpr), bh = Math.round(cssH * dpr), s, qw, qh, ew, eh;
  if (bw * bh > VFXC_PIXELS) { s = Math.sqrt(VFXC_PIXELS / (bw * bh)); bw = Math.floor(bw * s); bh = Math.floor(bh * s); }
  bw = Math.max(16, bw); bh = Math.max(16, bh);
  if (bw === S.bw && bh === S.bh && v.w === bw && v.h === bh && S.buf.be2) return true;
  S.bw = bw; S.bh = bh; S.k = bw / 800; S.tile = Math.ceil(128 * S.k);
  v.cv.width = bw; v.cv.height = bh; v.w = bw; v.h = bh;
  qw = Math.ceil(bw / 4); qh = Math.ceil(bh / 4); ew = Math.ceil(bw / 8); eh = Math.ceil(bh / 8);
  S.sil.length = 0;                // the cut-out shapes were made for the old size
  if (S.buf.mix) { vfxcSized("mix", bw, bh); vfxcSized("c1", bw, bh); vfxcSized("c2", bw, bh); }
  return !!(vfxcSized("back", bw, bh) && vfxcSized("front", bw, bh) && vfxcSized("glow", bw, bh) &&
    vfxcSized("bq", qw, qh) && vfxcSized("bq2", qw, qh) && vfxcSized("be", ew, eh) && vfxcSized("be2", ew, eh));
}
// The three full-size buffers that split the colours on the frames of a hit. Made when a play starts, not
// at the hit itself, where a pause to make them would show.
function vfxcSplitBuffers() {
  var S = vfxCore;
  return !!(S.real && vfxcSized("mix", S.bw, S.bh) && vfxcSized("c1", S.bw, S.bh) && vfxcSized("c2", S.bw, S.bh));
}

/* ---------- the canvas on the board ---------- */
function vfxcConnected(el) {
  try { return typeof el.isConnected === "boolean" ? el.isConnected : document.documentElement.contains(el); } catch (e) { return false; }
}
function vfxcFlipOf(svg) { try { return svg.getAttribute("data-flip") === "1" ? "1" : "0"; } catch (e) { return "0"; } }
// Which page of the site this is. A scar must not follow the visitor from one section's board to another's.
function vfxcPath() { try { return String(window.location.pathname || ""); } catch (e) { return ""; } }
// Lay the canvas exactly over the board. It is measured from the svg itself, not from the wrap: an
// evaluation bar may stand beside the board in there.
function vfxcPlace(now) {
  var S = vfxCore, sr, wr, w, h, left, top;
  S.measuredAt = now;
  try {
    sr = S.svg.getBoundingClientRect(); wr = S.wrap.getBoundingClientRect();
    w = vfxcNum(sr.width, 0); h = vfxcNum(sr.height, 0);
    if (!(w > 1) || !(h > 1)) return false;
    left = vfxcNum(sr.left, 0) - vfxcNum(wr.left, 0) - vfxcNum(S.wrap.clientLeft, 0); top = vfxcNum(sr.top, 0) - vfxcNum(wr.top, 0) - vfxcNum(S.wrap.clientTop, 0);
    if (!S.placed || Math.abs(w - S.cssW) > 0.4 || Math.abs(h - S.cssH) > 0.4 || Math.abs(left - S.left) > 0.4 || Math.abs(top - S.top) > 0.4) {
      S.placed = true; S.cssW = w; S.cssH = h; S.left = left; S.top = top; S.wrapH = vfxcNum(wr.height, h);
      S.view.cv.style.cssText = "position:absolute;pointer-events:none;z-index:4;left:" + left.toFixed(2) + "px;top:" + top.toFixed(2) + "px;width:" + w.toFixed(2) + "px;height:" + h.toFixed(2) + "px";
      S.banners.forEach(vfxcBannerPlace);
    }
    return vfxcResize(w, h);
  } catch (e) { return false; }
}
// Put the canvas beside this board, inside its wrap. False when that cannot be done (no screen, a board
// that is not shown): the effects then run unseen.
function vfxcAttach(svg) {
  var S = vfxCore, wrap = null, ok = false;
  vfxcCamClear();                  // the board being left must not stay pushed aside
  S.svg = null; S.wrap = null; S.real = false; S.placed = false; S.piecesAt = -1e9;
  try {
    wrap = svg ? svg.parentNode : null;
    if (wrap && typeof svg.getBoundingClientRect === "function" && typeof wrap.appendChild === "function" && vfxcView()) {
      S.svg = svg; S.wrap = wrap; S.flip = vfxcFlipOf(svg);
      try { if (window.getComputedStyle && window.getComputedStyle(wrap).position === "static") wrap.style.position = "relative"; } catch (e2) {}      // a trainer's wrap: the canvas must be placed inside it, not inside some far parent
      if (S.view.cv.parentNode !== wrap) wrap.appendChild(S.view.cv);
      ok = vfxcPlace(S.last);
    }
  } catch (e) { ok = false; }
  if (!ok) { S.svg = null; S.wrap = null; }
  S.real = ok;
  vfxcLayers();
  if (ok) S.banners.forEach(function (b) { try { if (b.el.parentNode !== S.wrap) S.wrap.appendChild(b.el); } catch (e) {} });
  return ok;
}
// Each frame: is the board the effect started on still in the page? A trainer draws its board again in
// the same tick as the capture, so the effect moves over to the board that took its place. No board, one
// seen from the other side, or the board of another page: the effect is over.
function vfxcBoardCheck() {
  var S = vfxCore, next = null;
  if (!S.svg) return true;
  if (vfxcConnected(S.svg)) {
    if (S.view.cv.parentNode !== S.svg.parentNode) vfxcAttach(S.svg);
    return true;
  }
  try { next = document.querySelector("#view .board-wrap > svg.board"); } catch (e) { next = null; }
  if (!next || !vfxcConnected(next) || vfxcFlipOf(next) !== S.flip || vfxcPath() !== S.path || !vfxcAttach(next)) { vfxCancel(); return false; }
  return true;
}
// The board a new capture is on. The same one: measure it again. One that replaced it: move over.
// A second board, the same position turned round, another page: what was playing belongs to neither.
function vfxcBoardFor(board, flip, now) {
  var S = vfxCore;
  if (!board) { if (!S.svg && flip !== undefined) S.flip = flip ? "1" : "0"; return; }
  if (board === S.svg) { if (S.real && !S.cam.live) vfxcPlace(now); return; }
  if (S.svg && (vfxcConnected(S.svg) || vfxcFlipOf(board) !== S.flip || vfxcPath() !== S.path)) vfxCancel();
  S.path = vfxcPath();
  if (!vfxcAttach(board) && flip !== undefined) S.flip = flip ? "1" : "0";
}

/* ---------- the pieces, as shapes ---------- */
/* A piece's picture as one flat colour on a small tile, kept for as long as the canvas keeps its size.
   Three things are made of it: the hole cut out of the ground layer so that layer reads as lying under
   the pieces (grown a little, as the board's own outline around a portrait is), the coloured afterimages
   of a dash, and the black or white figure in the flash of a hit.
   The tile covers the piece's square and 14 units around it, like the frame a portrait is drawn in.
   tag: the shape also takes in the role tag, the small plate a portrait wears in the top right corner of
   its square (army.js draws it at 70, 2, 28 wide, with a hairline round it).
   Sixty-four shapes are kept. When one more is needed, the one that has gone unused the longest goes. */
function vfxcSilhouette(d, color, grow, tag) {
  var S = vfxCore, list = S.sil, k = S.k, T = S.tile, old = 0, i, s, b, c, n, a;
  tag = !!tag;
  for (i = 0; i < list.length; i++) { s = list[i]; if (s.img === d.img && s.mirror === !!d.mirror && s.color === color && s.grow === grow && s.tag === tag) { s.used = S.frame; return s.cv; } }
  s = { img: d.img, mirror: !!d.mirror, color: color, grow: grow, tag: tag, used: S.frame, cv: null };
  try {
    b = vfxcBuffer(T, T);
    if (b) {
      c = b.ctx; n = grow > 0 ? 9 : 1;
      for (i = 0; i < n; i++) {      // eight copies pushed out all round and one in the middle: the shape, grown
        a = i * 0.7854;
        c.setTransform(k, 0, 0, k, (14 + (n > 1 && i < 8 ? Math.cos(a) * grow : 0)) * k, (14 + (n > 1 && i < 8 ? Math.sin(a) * grow : 0)) * k);
        if (d.mirror) { c.translate(100, 0); c.scale(-1, 1); }
        c.drawImage(d.img, d.x, d.y, d.w, d.h);
      }
      if (tag) {
        c.setTransform(k, 0, 0, k, 14 * k, 14 * k); c.fillStyle = "#000000";
        c.beginPath(); c.moveTo(76, 1); c.arcTo(99, 1, 99, 31, 7.8); c.arcTo(99, 31, 69, 31, 7.8); c.arcTo(69, 31, 69, 1, 7.8); c.arcTo(69, 1, 99, 1, 7.8); c.closePath(); c.fill();
      }
      c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = "source-in"; c.fillStyle = color; c.fillRect(0, 0, T, T); c.globalCompositeOperation = "source-over";
      s.cv = b.cv;
    }
  } catch (e) { s.cv = null; }
  if (list.length >= 64) {
    for (i = 1; i < list.length; i++) if (list[i].used < list[old].used) old = i;
    list[old] = s;
  } else list.push(s);
  return s.cv;
}
// Where the pieces stand, read from the board a few times a second: they move while a scar is still fading.
function vfxcPieces(now) {
  var S = vfxCore, list = S.pieces, n = 0, els, i, el, at, code, t, white, slot, xy, p, art;
  if (!S.real || !S.svg || typeof sqXY !== "function") { list.length = 0; return; }
  if (now - S.piecesAt < 140 && now >= S.piecesAt) return;
  S.piecesAt = now;
  try {
    els = S.svg.querySelectorAll(".l-pc .pc[data-at]");
    for (i = 0; i < els.length; i++) {
      el = els[i]; at = el.getAttribute("data-at"); code = el.getAttribute("data-p");
      if (!/^[a-h][1-8]$/.test(at || "") || !code) continue;
      t = code.toLowerCase(); white = code !== t; slot = el.getAttribute("data-slot") || t;
      xy = sqXY(at, S.flip === "1");
      p = list[n] || (list[n] = { x: 0, y: 0, d: null, grow: 0, tag: false });
      p.x = xy[0]; p.y = xy[1]; p.d = vfxcDrawable(white, t, slot);
      art = typeof armySprite === "function" && !!armySprite(white, t, slot);
      p.grow = art ? 3.2 : 0.6;      // a portrait wears an outline; the classic glyph does not
      p.tag = art && t !== "p";      // and, unless it is a pawn, a role tag
      n++;
    }
  } catch (e) {}
  list.length = n;
}
// Cut the pieces out of the ground layer. box: only the pieces touching that part of the board.
function vfxcCutPieces(ctx, box) {
  var S = vfxCore, list = S.pieces, i, p, tile;
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = "destination-out";
  for (i = 0; i < list.length; i++) {
    p = list[i];
    if (!p.d || (box && (p.x > box[2] + 20 || p.x + 100 < box[0] - 20 || p.y > box[3] + 20 || p.y + 100 < box[1] - 20))) continue;
    tile = vfxcSilhouette(p.d, "#000000", p.grow, p.tag);
    if (tile) ctx.drawImage(tile, p.x - 14, p.y - 14, 128, 128);
  }
  ctx.globalCompositeOperation = "source-over";
}

/* ---------- light, grain and scars ---------- */
// A soft disc of light in one colour, drawn once and kept: no blur is ever computed while a frame is drawn.
function vfxcGlowSprite(color) {
  var S = vfxCore, b, g, rgb;
  if (vfxcHas(S.lights, color)) return S.lights[color];
  if (S.lightN >= 32) { S.lights = {}; S.lightN = 0; }
  b = vfxcBuffer(96, 96);
  try {
    if (b) {
      rgb = vfxcRgb(color); g = b.ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
      g.addColorStop(0, "rgba(" + rgb + ",1)"); g.addColorStop(0.22, "rgba(" + rgb + ",0.62)"); g.addColorStop(0.55, "rgba(" + rgb + ",0.17)"); g.addColorStop(1, "rgba(" + rgb + ",0)");
      b.ctx.fillStyle = g; b.ctx.fillRect(0, 0, 96, 96);
    }
  } catch (e) { b = null; }
  S.lights[color] = b ? b.cv : null; S.lightN++;
  return S.lights[color];
}
function vfxcLight(ctx, x, y, r, color, alpha) {
  var sp = vfxCore.real && alpha > 0.003 && r > 0 ? vfxcGlowSprite(color) : null, a, op;
  if (!sp) return;
  a = ctx.globalAlpha; op = ctx.globalCompositeOperation;
  ctx.globalAlpha = alpha > 1 ? 1 : alpha; ctx.globalCompositeOperation = "lighter";
  ctx.drawImage(sp, x - r, y - r, r * 2, r * 2);
  ctx.globalAlpha = a; ctx.globalCompositeOperation = op;
}
// Film grain: one tile of specks, each a little lighter or a little darker than what lies under it, fading
// out towards the rim so the grained area has no edge. Made once, when the first play starts; each frame
// it is only turned and laid down, one speck to one pixel so it stays fine.
function vfxcGrainTile() {
  var S = vfxCore, n = 512, b, c, img, d, i, v, dice, g;
  if (S.buf.grain !== undefined) return S.buf.grain;
  b = vfxcBuffer(n, n);
  try {
    if (b) {
      c = b.ctx; img = c.createImageData(n, n); d = img.data; dice = vfxcDice(90210);
      for (i = 0; i < d.length; i += 4) { v = dice() + dice() - 1; d[i] = d[i + 1] = d[i + 2] = v > 0 ? 255 : 0; d[i + 3] = (v > 0 ? v : -v) * 200; }
      c.putImageData(img, 0, 0);
      g = c.createRadialGradient(n / 2, n / 2, n * 0.12, n / 2, n / 2, n / 2);
      g.addColorStop(0, "rgba(0,0,0,1)"); g.addColorStop(0.6, "rgba(0,0,0,0.8)"); g.addColorStop(1, "rgba(0,0,0,0)");
      c.globalCompositeOperation = "destination-in"; c.fillStyle = g; c.fillRect(0, 0, n, n); c.globalCompositeOperation = "source-over";
    }
  } catch (e) { b = null; }
  S.buf.grain = b || null;
  return S.buf.grain;
}
// The darkening of the board around a hit, as a picture: clear in the middle, darkest from 540 units out
// and on to its corners. Painted once; a frame lays it down with the strength it wants.
function vfxcDimTile() {
  var S = vfxCore, n = 512, h = n / 2, b, g;
  if (S.buf.dim !== undefined) return S.buf.dim;
  b = vfxcBuffer(n, n);
  try {
    if (b) {
      g = b.ctx.createRadialGradient(h, h, h * 60 / VFXC_DIM_R, h, h, h * 540 / VFXC_DIM_R);
      g.addColorStop(0, "rgba(6,8,14,0)"); g.addColorStop(0.45, "rgba(6,8,14,0.6)"); g.addColorStop(1, "rgba(6,8,14,1)");
      b.ctx.fillStyle = g; b.ctx.fillRect(0, 0, n, n);
    }
  } catch (e) { b = null; }
  S.buf.dim = b || null;
  return S.buf.dim;
}
// Paint a scar once, into a tile of its own. After that a frame costs one drawImage however rich the scar is.
// The tile is a whole number of pixels wide and lies on whole pixels of the canvas, so it is copied as it is
// and stays sharp: d.ox, d.oy is its corner and d.span its side, in board units.
function vfxcDecalPaint(d) {
  var S = vfxCore, k = S.k, px, b;
  d.k = k; d.tile = null; d.span = d.size + 4; d.ox = d.x - d.span / 2; d.oy = d.y - d.span / 2;
  if (typeof vfxDecal !== "function") return;
  try {
    if (!S.real) { vfxDecal(S.L.back, d.kind, d.x, d.y, d.size, d.seed, 1, d.o); return; }
    px = Math.max(8, Math.ceil(d.span * k)); b = vfxcBuffer(px, px);
    if (!b) return;
    d.span = px / k; d.ox = Math.round((d.x - d.span / 2) * k) / k; d.oy = Math.round((d.y - d.span / 2) * k) / k;
    b.ctx.setTransform(k, 0, 0, k, -d.ox * k, -d.oy * k);
    vfxDecal(b.ctx, d.kind, d.x, d.y, d.size, d.seed, 1, d.o);
    d.tile = b.cv;
  } catch (err) { d.tile = null; S.error = "decal " + d.kind + ": " + (err && err.message ? err.message : String(err)); }
}
// Leave a scar. It stays whole while the ability that made it is playing and fades once that is over.
function vfxcStamp(e, kind, x, y, o, now) {
  var S = vfxCore, list = S.decals, i, old, d, k;
  if (typeof kind !== "string" || !kind) return null;
  o = o && typeof o === "object" ? o : {};
  x = vfxcNum(x, e.at.x); y = vfxcNum(y, e.at.y);
  for (i = 0; i < list.length; i++) {      // an older scar on the same spot gives way quickly
    old = list[i];
    if (Math.abs(old.x - x) < 40 && Math.abs(old.y - y) < 40) { if (old.fadeAt < 0) old.fadeAt = now; old.life = Math.min(old.life, 420); }
  }
  d = { kind: kind, x: x, y: y, size: vfxcClamp(vfxcNum(o.size, 100), 10, 800), seed: o.seed != null ? vfxcNum(o.seed, 1) >>> 0 : Math.floor(e.rng() * 4294967295) >>> 0,
    alpha: vfxcClamp(vfxcNum(o.alpha, 1), 0, 1), life: vfxcClamp(vfxcNum(o.life, e.reduced ? 900 : VFXC_DECAL_MS), 100, 8000),
    born: now, fadeAt: e.dead ? now : -1, owner: e, o: { ink: e.pal.ink, glow: e.pal.glow, core: e.pal.core, hot: e.pal.hot, alt: e.pal.alt }, tile: null, k: 0, span: 0, ox: 0, oy: 0 };
  for (k in o) if (vfxcHas(o, k) && k !== "size" && k !== "seed" && k !== "alpha" && k !== "life") d.o[k] = o[k];
  if (list.length >= 12) list.shift();
  list.push(d); S.stat.decals++;
  vfxcDecalPaint(d);
  return d;
}
// The scars go onto the ground layer first: whatever else lies on the ground this frame lies over them.
// draw false: only their ages are looked at (a frame that is not drawn).
function vfxcDecals(now, draw) {
  var S = vfxCore, list = S.decals, c = S.L.back, box = S.box, i, d, a, u;
  if (draw) { box[0] = 800; box[1] = 800; box[2] = 0; box[3] = 0; }
  for (i = 0; i < list.length; i++) {
    d = list[i];
    if (d.fadeAt < 0 && d.owner.dead) d.fadeAt = now;
    a = d.alpha * vfxcSmooth((now - d.born) / 140);
    if (d.fadeAt >= 0) {
      u = (now - d.fadeAt) / d.life;
      if (u >= 1) { list.splice(i, 1); i--; continue; }
      a *= 1 - vfxcSmooth(u);
    }
    if (!S.real || !draw) continue;
    if (d.k !== S.k) vfxcDecalPaint(d);
    if (d.ox < box[0]) box[0] = d.ox; if (d.oy < box[1]) box[1] = d.oy; if (d.ox + d.span > box[2]) box[2] = d.ox + d.span; if (d.oy + d.span > box[3]) box[3] = d.oy + d.span;
    if (!d.tile || a <= 0.003) continue;
    c.globalAlpha = a; c.drawImage(d.tile, d.ox, d.oy, d.span, d.span);
  }
  c.globalAlpha = 1;
}

/* ---------- the banner ---------- */
function vfxcBannerPlace(b) {
  var S = vfxCore, pad = Math.round(S.cssH * 0.04);
  try {
    b.el.style.cssText = "position:absolute;pointer-events:none;z-index:5;left:" + S.left.toFixed(1) + "px;width:" + S.cssW.toFixed(1) + "px;" +
      (b.top ? "top:" + (S.top + pad).toFixed(1) + "px" : "bottom:" + Math.max(0, S.wrapH - S.top - S.cssH + pad).toFixed(1) + "px");
    b.el.style.setProperty("--army-ink", b.pal.ink); b.el.style.setProperty("--army-glow", b.pal.glow); b.el.style.setProperty("--army-core", b.pal.core);
  } catch (e) {}
}
function vfxcBannersOff() {
  var S = vfxCore;
  S.banners.forEach(function (b) { try { if (b.el.parentNode) b.el.parentNode.removeChild(b.el); } catch (e) {} });
  S.banners.length = 0;
}
// The name of the technique, on a strip along the edge of the board that is farther from the hit, so it
// never covers what it names. It takes no clicks, and the frame loop takes it away again: no timer.
function vfxcBanner(e, now) {
  var S = vfxCore, b;
  if (!S.real || !S.wrap || typeof e.ab.banner !== "string" || !e.ab.banner) return;
  vfxcBannersOff();
  try {
    b = { el: document.createElement("div"), until: now + VFXC_BANNER_MS, top: e.at.y > 400, pal: e.pal };
    b.el.className = "army-banner army-banner-" + (b.top ? "top" : "bottom") + " army-banner-" + e.side;
    b.el.setAttribute("aria-hidden", "true");
    b.el.textContent = e.ab.banner;
    vfxcBannerPlace(b);
    S.wrap.appendChild(b.el);
    S.banners.push(b);
  } catch (err) {}
}

/* ---------- the camera: shake and punch ---------- */
function vfxcPush(el, transform, origin) { try { if (el) { el.style.transformOrigin = origin; el.style.transform = transform; } } catch (e) {} }
// Take the push off the board and the canvas. Called when the shake has run out, and on every way out:
// cancel, a board that left the page, a frame that threw. The board is never left standing crooked.
function vfxcCamClear() {
  var S = vfxCore;
  if (!S.cam.live) return;
  S.cam.live = false;
  vfxcPush(S.svg, "", ""); if (S.view) vfxcPush(S.view.cv, "", "");
}
function vfxcCamOff() { var c = vfxCore.cam; c.on = false; c.shake = 0; c.zoom = 0; c.x = 0; c.y = 0; c.s = 1; vfxcCamClear(); }
// Start a shake of "px" pixels, and with "zoom" a punch towards the point (x, y). A shake already
// running is not cut short by a weaker one.
function vfxcShake(px, zoom, x, y, dx, dy, now) {
  var c = vfxCore.cam, t = now - c.shakeAt, left = c.on && c.shake > 0 && t >= 0 && t < 160 ? c.shake * (1 - t / 160) * (1 - t / 160) : 0;
  if (px >= left) { c.shake = px; c.shakeAt = now; c.dx = dx; c.dy = dy; }
  if (zoom > 0) { c.zoom = zoom; c.zoomAt = now; c.ox = x; c.oy = y; } else if (!c.on) { c.ox = x; c.oy = y; }
  c.on = true;
}
/* The shake starts as a shove in the direction of the blow and dies away over 160 ms; the punch is a
   spring: the board jumps a few percent towards the hit, swings back a little past its size and settles.
   Both are one transform on the board svg and on the canvas, so the two move as one. */
function vfxcCamera(now) {
  var S = vfxCore, c = S.cam, ts = now - c.shakeAt, tz = now - c.zoomAt, x = 0, y = 0, s = 1, f, w, t;
  if (!c.on) return;
  if (!(c.shake > 0 && ts < 160) && !(c.zoom > 0 && tz < 260)) { vfxcCamOff(); return; }
  if (c.shake > 0 && ts >= 0 && ts < 160) {
    f = 1 - ts / 160; f = f * f * c.shake; w = Math.cos(ts * 0.118); t = 0.45 * Math.sin(ts * 0.293 + 1.3);
    x = f * (c.dx * w - c.dy * t); y = f * (c.dy * w + c.dx * t);
  }
  if (c.zoom > 0 && tz >= 0 && tz < 260) s = 1 + c.zoom * Math.exp(-tz / 55) * Math.cos(tz * 0.0483);
  c.x = x; c.y = y; c.s = s;
  if (!S.real || !S.svg) return;
  t = "translate(" + x.toFixed(2) + "px," + y.toFixed(2) + "px) scale(" + s.toFixed(4) + ")";
  w = (c.ox * S.cssW / 800).toFixed(1) + "px " + (c.oy * S.cssH / 800).toFixed(1) + "px";
  vfxcPush(S.svg, t, w); vfxcPush(S.view.cv, t, w);
  c.live = true;
}

/* ---------- one play of an ability ---------- */
// What an ability's run() is given. The contract for theme authors: see the top of this file.
function vfxcFx(e) {
  var S = vfxCore, fx = {
    from: e.from, to: e.to, at: e.at, dir: { x: e.dx, y: e.dy }, ang: e.ang, dist: e.dist,
    side: e.side, role: e.role, slot: e.slot, army: e.army, victim: e.victim, elite: e.elite, reduced: e.reduced, flip: S.flip === "1",
    pal: e.pal, rng: e.rng, q: e.reduced ? Math.min(S.q, 0.5) : S.q, L: S.L, dur: e.dur, t: 0, p: 0, dt: 0, now: e.born
  };
  fx.n = function (count) { return Math.max(1, Math.round(vfxcNum(count, 1) * fx.q)); };
  fx.span = function (p0, p1, fn) {
    if (typeof fn !== "function") return;
    p0 = vfxcClamp(vfxcNum(p0, 0), 0, VFXC_END); p1 = vfxcClamp(vfxcNum(p1, 1), p0, VFXC_END);
    if (e.spans.length >= VFXC_MOMENTS / 2) { S.error = e.name + ": too many spans"; return; }
    e.spans.push({ p0: p0, p1: p1, fn: fn, done: false });
    if (p1 > e.endP) e.endP = p1;
  };
  fx.at2 = function (p, fn) {
    if (typeof fn !== "function") return;
    if (e.ats.length >= VFXC_MOMENTS) { S.error = e.name + ": too many moments"; return; }      // a moment that schedules itself again, for ever, would never let the frame end
    p = vfxcClamp(vfxcNum(p, 0), 0, VFXC_END);
    e.ats.push({ p: p, fn: fn, done: false });
    if (p > e.endP) e.endP = p;
  };
  fx.ribbon = function (path, o) { vfxcStroke(e, 0, path, 0, 0, 0, o); };
  fx.bolt = function (ax, ay, bx, by, o) { vfxcStroke(e, 1, ax, ay, bx, by, o); };
  fx.ring = function (x, y, r, o) { vfxcStroke(e, 2, x, y, r, 0, o); };
  fx.speed = function (x, y, o) { vfxcStroke(e, 3, x, y, 0, 0, o); };
  fx.emit = function (kind, x, y, n, o) { return vfxcBurst(e, kind, x, y, n, o); };
  fx.decal = function (kind, x, y, o) { return !!vfxcStamp(e, kind, x, y, o, fx.now); };
  fx.impact = function (power) { vfxcImpact(e, power === undefined ? e.power : power, fx.now); };
  fx.dim = function (alpha) { alpha = vfxcClamp(vfxcNum(alpha, 0), 0, 0.9); if (alpha > e.dimMore) e.dimMore = alpha; };
  fx.light = function (x, y, r, color, alpha) { vfxcLight(S.L.glow, x, y, r, typeof color === "string" && color ? color : e.pal.glow, alpha == null ? 1 : vfxcNum(alpha, 0)); };
  fx.shake = function (px) { if (!e.reduced) vfxcShake(vfxcClamp(vfxcNum(px, 0), 0, 12), 0, e.at.x, e.at.y, e.dx, e.dy, fx.now); };
  fx.sheet = function (name, x, y, size, u, o) { return vfxcSheet(e, name, x, y, size, u, o); };
  return fx;
}
// An ability with no run() of its own still gets a clean cut across the square, in its own colours.
function vfxcDefaultRun(fx) {
  var a = fx.ang + 0.9, len = fx.elite ? 86 : 70, cx = Math.cos(a), cy = Math.sin(a), cut = [], i, t, bow;
  for (i = 0; i <= 14; i++) { t = i / 14 * 2 - 1; bow = (1 - t * t) * 16; cut.push(fx.at.x + cx * len * t - cy * bow, fx.at.y + cy * len * t + cx * bow); }
  fx.span(VFXC_DASH, 0.62, function (u) {
    var head = 1 - Math.pow(1 - u, 3), tail = u < 0.45 ? 0 : (u - 0.45) / 0.55;
    fx.ribbon(cut, { w: fx.elite ? 26 : 18, taper: "blade", head: head, tail: tail * tail, flecks: 3 });
  });
  fx.at2(0.6, function () {
    fx.emit("spark", fx.at.x, fx.at.y, fx.elite ? 16 : 9, { dir: a, spread: 1.1, speed: [180, 460], life: [140, 280], size: [2, 4], color: [fx.pal.core, fx.pal.hot], glow: true });
  });
}
function playCapture(piece, fromRect, toRect, options) {
  var S = vfxCore, o = options || {}, side, role, slot, army, ab, now, sq, from, to, at, dx, dy, dist, e, vic, im, da, n;
  if (!piece || !toRect) return null;
  side = piece.side === "b" ? "b" : "w";
  role = String(piece.role || "p").toLowerCase().charAt(0);
  slot = piece.slot && String(piece.slot).charAt(0) === role ? String(piece.slot) : role;      // a slot of another kind is a mark left over from before a promotion
  army = piece.army ? String(piece.army) : vfxcArmyId(side === "w");
  // A tab nobody is looking at gets no frames. A show started there would wait, and play over a later position.
  try { if (window.document && window.document.hidden === true) return null; } catch (err) {}
  if (!vfxAbilityFor(army, role, slot)) return null;
  vfxcReady();
  now = vfxcNum(o.now, NaN); if (!isFinite(now)) now = vfxcNow();
  if (S.running && now - S.last > VFXC_STALE) vfxCancel();      // what was playing never got its frames: it belongs to a position long gone
  vfxcBoardFor(o.board || null, o.flip, now);
  // A board was named and the canvas could not be laid over it (no canvas here, a board that is not shown):
  // nothing would be seen. Say so, with the piece's turn unused, and the board plays its own effect.
  if (o.board && !S.real) return null;
  ab = vfxNextAbility(army, side, role, slot);
  if (!ab) return null;
  S.piecesAt = -1e9;      // a piece has just moved: look where they stand before the next frame is drawn
  if (S.real) vfxcDrawable(side === "w", role, slot);      // its picture is wanted in a moment, for the afterimages: if it has to be fetched, start now
  // the squares, from pixels on the page to board units: a square is as wide as the rectangle given
  sq = vfxcNum(toRect.width, 0); if (!(sq > 0)) sq = 100;
  to = { x: (vfxcNum(toRect.left, 0) + sq / 2) * 100 / sq, y: (vfxcNum(toRect.top, 0) + sq / 2) * 100 / sq };
  from = fromRect ? { x: (vfxcNum(fromRect.left, 0) + sq / 2) * 100 / sq, y: (vfxcNum(fromRect.top, 0) + sq / 2) * 100 / sq } : { x: to.x, y: to.y };
  at = o.atRect ? { x: (vfxcNum(o.atRect.left, 0) + sq / 2) * 100 / sq, y: (vfxcNum(o.atRect.top, 0) + sq / 2) * 100 / sq } : { x: to.x, y: to.y };
  dx = to.x - from.x; dy = to.y - from.y; dist = Math.sqrt(dx * dx + dy * dy);
  if (dist < 0.001) { dx = 0; dy = -1; dist = 0; } else { dx /= dist; dy /= dist; }
  vic = o.victim && typeof o.victim === "object" ? o.victim : {};
  im = ab.impact && typeof ab.impact === "object" ? ab.impact : {};
  da = ab.dash && typeof ab.dash === "object" ? ab.dash : {};
  n = da.ghosts == null ? (role === "p" ? 3 : 4) : Math.round(vfxcNum(da.ghosts, 4));
  S.stat.plays++;
  e = {
    ab: ab, name: String(ab.name || "ability"), side: side, role: role, slot: slot, army: army,
    victim: { side: vic.side === "w" || vic.side === "b" ? vic.side : side === "w" ? "b" : "w", role: String(vic.role || "p").toLowerCase().charAt(0), slot: vic.slot ? String(vic.slot) : "" },
    elite: role !== "p", royal: role === "q" || role === "k",
    reduced: o.reduced !== undefined ? !!o.reduced : typeof reducedMotion !== "undefined" && !!reducedMotion,
    dur: vfxcClamp(vfxcNum(ab.ms, role === "p" ? 420 : 820), 120, 4000),
    from: from, to: to, at: at, dx: dx, dy: dy, ang: Math.atan2(dy, dx), dist: dist,
    pal: vfxcPal(ab.pal), seed: 0, rng: null,
    born: now, t: 0, p: 0, endP: 1, fresh: true, begun: false, dead: false, stop: 0,
    spans: [], ats: [],
    impactAt: im.at == null || im.at === false ? VFXC_IMPACT : vfxcClamp(vfxcNum(im.at, VFXC_IMPACT), 0, VFXC_END),
    auto: im.at !== false && im.auto !== false, power: vfxcClamp(vfxcNum(im.power, 1), 0, 2), impacted: false,
    ghosts: n <= 0 ? 0 : vfxcClamp(n, 3, 5), ghostLife: 0, intake: da.intake !== false, dimBy: vfxcClamp(vfxcNum(da.dim, 1), 0, 2), tile: null, tries: 0,
    after: false, motes: !(ab.after && ab.after.motes === false), moteClock: 0, moteO: null, dimMore: 0, fx: null, optC: null, optR: null
  };
  if (e.auto && e.impactAt > e.endP) e.endP = e.impactAt;      // a hit named for after the end is waited for
  e.seed = o.seed != null ? vfxcNum(o.seed, 1) >>> 0 : (vfxcHash(e.name) ^ Math.imul(S.stat.plays, 0x9E3779B1) ^ Math.round(from.x * 13 + from.y * 7 + to.x * 3 + to.y)) >>> 0;
  e.rng = vfxcRng(e.seed);
  e.optC = { ink: e.pal.ink, glow: e.pal.glow, core: e.pal.core, rng: e.rng }; e.optR = { rng: e.rng };      // what a stroke or a burst gets when the ability gives no options
  e.ghostLife = Math.max(0.16, 115 / e.dur);
  if (e.victim.slot === "") e.victim.slot = e.victim.role;
  e.fx = vfxcFx(e);
  if (S.fx.length >= 6) S.fx.shift().dead = true;      // six at once is a pile-up nobody can read: the oldest steps aside
  S.fx.push(e);
  if (!e.reduced && S.real) { vfxcGrainTile(); vfxcDimTile(); if (e.power > 0) vfxcSplitBuffers(); }      // made now, not in the middle of a frame
  vfxcCall(e, typeof ab.run === "function" ? ab.run : vfxcDefaultRun, e.fx);
  if (o.showCallouts !== undefined ? !!o.showCallouts : !(typeof state !== "undefined" && state && state.armyCall === false)) vfxcBanner(e, now);
  if (!S.running) { S.running = true; S.last = now; S.skip = true; }
  S.lastName = e.name;
  vfxcKick();
  return e.name;
}
/* What the board calls when a piece was taken. True: an effect of the mover's army is playing. False:
   that army has nothing for this piece, and the board plays its own ring and specks as before.
   cap = { flip, from, to, at, mover: { code, slot }, victim: { code, slot }, reduced }, squares as "e4";
   "at" is the square of the piece that was taken, which is not "to" when a pawn is taken in passing. */
function captureDispatch(svg, cap) {
  var ok = /^[a-h][1-8]$/, code, t, white, slot, army, flip, k = 1, sr, vc, at, name;
  var rect = function (sqName) { var xy = sqXY(sqName, flip); return { left: xy[0] * k, top: xy[1] * k, width: 100 * k, height: 100 * k }; };
  try {
    if (!cap || !cap.mover || !cap.mover.code || !ok.test(cap.from || "") || !ok.test(cap.to || "") || typeof sqXY !== "function") return false;
    code = String(cap.mover.code); t = code.toLowerCase().charAt(0); white = code !== code.toLowerCase(); slot = cap.mover.slot ? String(cap.mover.slot) : t;
    army = vfxcArmyId(white);
    if (!vfxAbilityFor(army, t, slot)) return false;
    flip = cap.flip !== undefined ? !!cap.flip : vfxcFlipOf(svg) === "1";
    try { sr = svg.getBoundingClientRect(); if (vfxcNum(sr.width, 0) > 1) k = sr.width / 800; } catch (e2) {}
    at = ok.test(cap.at || "") ? cap.at : cap.to;
    vc = cap.victim && cap.victim.code ? String(cap.victim.code) : white ? "p" : "P";
    name = playCapture({ side: white ? "w" : "b", role: t, slot: slot, army: army }, rect(cap.from), rect(cap.to), {
      board: svg || null, flip: flip, atRect: rect(at), reduced: cap.reduced,
      victim: { side: vc !== vc.toLowerCase() ? "w" : "b", role: vc.toLowerCase().charAt(0), slot: cap.victim && cap.victim.slot ? String(cap.victim.slot) : "" }
    });
    return name !== null;
  } catch (e) { return false; }
}

/* ---------- stage 1: the dash ---------- */
// The breath before the strike: motes drawn in towards the blade, each on a curling path.
function vfxcIntake(e) {
  var fx = e.fx, n, cx, cy, i, a, r, o;
  if (e.reduced || !e.intake || typeof vfxEmit !== "function") return;
  n = fx.n(e.elite ? 12 : 6); cx = e.from.x + e.dx * e.dist * 0.14; cy = e.from.y + e.dy * e.dist * 0.14;
  o = { dir: 0, spread: 0.3, speed: [250, 440], life: [120, 190], size: [2, 4.5], color: [e.pal.glow, e.pal.core, e.pal.alt], curl: 0.35, glow: true, trail: 6, rng: e.rng };
  for (i = 0; i < n; i++) {
    a = e.rng() * 6.2832; r = 44 + e.rng() * 30;
    o.dir = a + Math.PI - 0.95;                         // inwards, and a little to one side: they spiral
    vfxEmit("wisp", cx + Math.cos(a) * r, cy + Math.sin(a) * r, 1, o);
  }
}
/* A smear of light from the square the piece left, and three to five afterimages of the piece along the
   way, each in the ability's colour and each fading faster than it appeared. The piece itself is the
   board's to move; these only say how fast it went. */
function vfxcDash(e, p) {
  var S = vfxCore, g = S.L.glow, f = S.L.front, n = e.ghosts, fade, head, hx, hy, w, nx, ny, i, u, a, t, x, y, d;
  if (e.reduced || n <= 0 || p >= VFXC_DASH * 0.8 + e.ghostLife) return;
  fade = 1 - vfxcSmooth((p - 0.08) / 0.24);
  if (fade > 0 && e.dist > 1) {
    head = vfxcSmooth(p / VFXC_DASH) * 0.92; hx = e.from.x + e.dx * e.dist * head; hy = e.from.y + e.dy * e.dist * head;
    w = e.elite ? 13 : 8; nx = -e.dy * w; ny = e.dx * w;
    g.globalAlpha = 0.5 * fade; g.fillStyle = e.pal.glow;
    g.beginPath(); g.moveTo(e.from.x - e.dx * 30, e.from.y - e.dy * 30); g.lineTo(hx + nx, hy + ny); g.lineTo(hx + e.dx * 26, hy + e.dy * 26); g.lineTo(hx - nx, hy - ny); g.closePath(); g.fill();
    f.globalAlpha = 0.6 * fade; f.fillStyle = e.pal.core;
    f.beginPath(); f.moveTo(e.from.x, e.from.y); f.lineTo(hx + nx * 0.28, hy + ny * 0.28); f.lineTo(hx + e.dx * 20, hy + e.dy * 20); f.lineTo(hx - nx * 0.28, hy - ny * 0.28); f.closePath(); f.fill();
  }
  if (S.real && !e.tile && e.tries < 8) {      // the picture may still be loading: ask a few times, then make do with a plain shape
    e.tries++; d = vfxcDrawable(e.side === "w", e.role, e.slot);
    if (d) e.tile = vfxcSilhouette(d, e.pal.glow, 0);
  }
  for (i = 0; i < n; i++) {
    u = (p - VFXC_DASH * 0.8 * i / n) / e.ghostLife;
    if (u < 0 || u >= 1) continue;
    a = (1 - u) * (1 - u) * (0.62 - 0.07 * i); t = (i + 0.4) / (n + 0.6);
    x = e.from.x + e.dx * e.dist * t; y = e.from.y + e.dy * e.dist * t;
    if (e.tile) {
      f.globalAlpha = a; f.drawImage(e.tile, x - 64, y - 64, 128, 128);
      g.globalAlpha = a * 0.7; g.drawImage(e.tile, x - 64, y - 64, 128, 128);
    } else {
      g.globalAlpha = a * 0.8; g.fillStyle = e.pal.glow;
      g.beginPath(); g.moveTo(x, y - 36); g.lineTo(x + 21, y - 4); g.lineTo(x + 15, y + 36); g.lineTo(x - 15, y + 36); g.lineTo(x - 21, y - 4); g.closePath(); g.fill();
    }
  }
  g.globalAlpha = 1; f.globalAlpha = 1;
}
// How dark the board goes around the hit, so the colours stand out: in over the dash, out after the impact.
function vfxcDimOf(e, p) {
  return (e.royal ? 0.42 : e.elite ? 0.3 : 0.16) * e.dimBy * vfxcSmooth(p / 0.14) * (1 - vfxcSmooth((p - 0.74) / 0.24));
}

/* ---------- stage 3: the impact ---------- */
function vfxcImpact(e, power, now) {
  var S = vfxCore, P, px, sx, sy, passing = Math.abs(e.at.x - e.to.x) > 1 || Math.abs(e.at.y - e.to.y) > 1;
  power = vfxcClamp(vfxcNum(power, e.power), 0, 2);
  e.impacted = true; S.stat.impacts++;
  if (!(power > 0) || e.reduced) return;      // power 0, or a visitor who asked for less motion: the hit lands without the show
  S.stat.juiced++;
  P = power * (e.royal ? 1.15 : e.elite ? 1 : 0.55);
  if (e.elite && power >= 0.5) { e.stop = Math.max(e.stop, 35 + 20 * Math.min(1, (power - 0.5) * 2)); S.frozen = true; }      // hitstop: this effect's own clock stands still
  px = P < 0.55 ? 3 * P / 0.55 : vfxcClamp(3 + (P - 0.55) * 6.5, 3, 7);
  vfxcShake(px, 0.022 * Math.min(P, 1.3), e.at.x, e.at.y, e.dx, e.dy, now);
  sx = vfxcClamp(Math.floor(e.at.x / 100), 0, 7) * 100; sy = vfxcClamp(Math.floor(e.at.y / 100), 0, 7) * 100;
  if (S.hits.length >= 4) S.hits.shift();
  S.hits.push({ x: e.at.x, y: e.at.y, sx: sx, sy: sy, dx: e.dx, dy: e.dy, ang: e.ang, t0: now, P: P, pal: e.pal, seed: (e.seed + S.stat.impacts * 7919) >>> 0, frames: 0, q: e.fx.q,
    // the figure in the flash: whoever stands on that square now. For a pawn taken in passing that is nobody, so the pawn that was there
    white: passing ? e.victim.side === "w" : e.side === "w", role: passing ? e.victim.role : e.role, slot: passing ? e.victim.slot : e.slot, built: false, split: 2.5 + 3 * Math.min(P, 1.2) });
}
// The flash: the square in pure white with the figure in black, and the same again the other way round,
// one frame each, the way an impact frame is inked. Rays close in from the rim; the figure keeps a
// clear edge around it. Both frames are painted once, when the hit lands.
function vfxcFlashBuild(h) {
  var S = vfxCore, T = S.tile, k = S.k, b = vfxcSized("flash", T, T * 2), dice = S.dice, d, c, f, i, a, w, r, fg, bg, edge, fig;
  h.built = true; h.flash = false;
  if (!b) return;
  try {
    d = vfxcDrawable(h.white, h.role, h.slot); c = b.ctx;
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = "source-over"; c.clearRect(0, 0, T, T * 2);
    for (f = 0; f < 2; f++) {
      bg = f ? "#0A0A0C" : "#FFFFFF"; fg = f ? "#FFFFFF" : "#0A0A0C";
      c.setTransform(k, 0, 0, k, 14 * k, 14 * k + f * T);
      c.fillStyle = bg; c.fillRect(0, 0, 100, 100);
      c.save(); c.beginPath(); c.rect(0, 0, 100, 100); c.clip();
      c.fillStyle = fg; c.beginPath(); dice.reset(h.seed + 77);
      for (i = 0; i < 14; i++) {
        a = (i + dice() * 0.7) / 14 * 6.2832; w = 0.03 + dice() * 0.06; r = 30 + dice() * 16;
        c.moveTo(50 + Math.cos(a) * r, 50 + Math.sin(a) * r); c.lineTo(50 + Math.cos(a - w) * 82, 50 + Math.sin(a - w) * 82); c.lineTo(50 + Math.cos(a + w) * 82, 50 + Math.sin(a + w) * 82); c.closePath();
      }
      c.fill(); c.restore();
      edge = d ? vfxcSilhouette(d, bg, 4) : null; fig = d ? vfxcSilhouette(d, fg, 0) : null;
      c.setTransform(1, 0, 0, 1, 0, f * T);
      if (edge) c.drawImage(edge, 0, 0);
      if (fig) c.drawImage(fig, 0, 0);
    }
    c.setTransform(1, 0, 0, 1, 0, 0);
    h.flash = true;
  } catch (e) { h.flash = false; }
}
/* What a hit draws while it rings out, by the real clock (the effect's own clock is standing still):
   the squares around it take the colour of the blow and lose it again, two rings spread, one fast and
   one slower behind it, and speed lines fan out, drawn anew every other frame the way they boil in a
   drawn film. The flash and the split colours are added when the frame is put together. */
function vfxcJuice(now) {
  var S = vfxCore, L = S.L, back = L.back, list = S.hits, i, h, t, b, u, ix, iy, x, y, o;
  for (i = 0; i < list.length; i++) {
    h = list[i]; t = now - h.t0;
    if (t > 470 || t < 0) { list.splice(i, 1); i--; continue; }
    b = 1 - t / 300;
    if (b > 0) {
      b = b * b * Math.min(1, h.P);
      back.fillStyle = h.pal.glow;
      for (iy = -1; iy <= 1; iy++) for (ix = -1; ix <= 1; ix++) {
        x = h.sx + ix * 100; y = h.sy + iy * 100;
        if (x < 0 || y < 0 || x > 700 || y > 700) continue;
        back.globalAlpha = b * (ix === 0 && iy === 0 ? 0.34 : ix === 0 || iy === 0 ? 0.24 : 0.13);
        back.fillRect(x, y, 100, 100);
      }
      back.globalAlpha = 1;
      vfxcLight(L.glow, h.x, h.y, 150 + 70 * h.P, h.pal.glow, 0.55 * b);
      vfxcLight(L.glow, h.x, h.y, 70 + 30 * h.P, h.pal.core, 0.7 * b * b);
    }
    if (typeof vfxRing === "function") {
      // each ring has a seed of its own: the brush takes the lie of a ring's breaks from o.seed, and without one two rings on one spot break alike
      o = S.ringO; o.ink = h.pal.ink; o.glow = h.pal.glow; o.core = h.pal.core;
      u = t / 260;
      if (u < 1) { o.u = u; o.alpha = Math.pow(1 - u, 1.4); o.w = (1 - u) * (12 + 8 * h.P) + 2; o.seed = (h.seed + 1) | 0; vfxRing(L, h.x, h.y, 18 + (120 + 50 * h.P) * (1 - Math.pow(1 - u, 3)), o); }
      u = (t - 70) / 400;
      if (u >= 0 && u < 1) { o.u = u; o.alpha = 0.7 * Math.pow(1 - u, 1.6); o.w = (1 - u) * (7 + 5 * h.P) + 1.5; o.seed = (h.seed + 2) | 0; vfxRing(L, h.x, h.y, 26 + (190 + 70 * h.P) * (1 - Math.pow(1 - u, 2.4)), o); }
    }
    if (t < 150 && typeof vfxSpeedLines === "function") {
      o = S.lineO; u = t / 150;
      o.ink = h.pal.ink; o.glow = h.pal.glow; o.core = h.pal.core; o.u = u; o.ang = h.ang; o.seed = (h.seed + 11) | 0;      // the brush itself redraws them four times as u runs
      o.alpha = 1 - u * u; o.r0 = 56 + 34 * u; o.r1 = 230 + 130 * h.P; o.n = Math.max(6, Math.round((14 + 10 * h.P) * h.q)); o.w = 7 + 4 * h.P;
      vfxSpeedLines(L, h.x, h.y, o);
    }
  }
}

/* ---------- stage 4: the aftermath ---------- */
function vfxcAftermath(e, now) {
  var fx = e.fx;
  if (e.ab.decal) vfxcStamp(e, e.ab.decal, e.at.x, e.at.y, null, now);
  if (e.reduced || !e.motes || typeof vfxEmit !== "function") return;
  e.moteO = { spread: 6.2832, speed: [8, 44], life: [600, 1300], size: [1.6, 4], color: [e.pal.glow, e.pal.hot, e.pal.alt], curl: 0.8, glow: true, layer: "front", rng: e.rng };
  vfxEmit("ember", e.at.x, e.at.y, fx.n(e.elite ? 9 : 4), e.moteO);
  vfxEmit("dust", e.at.x, e.at.y + 16, fx.n(e.elite ? 5 : 3), { spread: 6.2832, speed: [10, 40], life: [500, 900], size: [8, 18], color: "rgba(" + vfxcRgb(e.pal.ink) + ",0.3)", layer: "back", rng: e.rng });
}

/* ---------- the timeline ---------- */
/* Move one play on by dt. Its clock is its own: while a hit holds it (hitstop) real time goes by and the
   play stands still, and is drawn again as it stood. One-off moments fire in the order of their place
   on the timeline, the engine's own impact among them unless the ability struck first; then every span
   that has begun is called, and one that has run out gets a last call with u = 1 exactly. */
function vfxcAdvance(e, dt, now) {
  var S = vfxCore, fx = e.fx, step = dt, p, i, s, a, best, bp, d, open = false;
  if (e.dead) return;
  if (e.fresh) { e.fresh = false; step = Math.min(dt, Math.max(0, now - e.born)); }      // it began part of the way through this frame
  if (e.stop > 0) {
    S.frozen = true;
    if (e.stop >= step) { e.stop -= step; step = 0; } else { step -= e.stop; e.stop = 0; }
  }
  e.t += step;
  p = e.t / e.dur; if (p > e.endP) p = e.endP;
  e.p = p; e.dimMore = 0;
  fx.t = e.t; fx.p = p; fx.dt = step; fx.now = now; fx.q = e.reduced ? Math.min(S.q, 0.5) : S.q;
  if (!e.begun) { e.begun = true; vfxcIntake(e); }
  vfxcDash(e, p);
  for (;;) {
    best = -1; bp = Infinity;
    for (i = 0; i < e.ats.length; i++) { a = e.ats[i]; if (!a.done && a.p <= p && a.p < bp) { bp = a.p; best = i; } }
    if (e.auto && !e.impacted && e.impactAt <= p && e.impactAt < bp) { vfxcImpact(e, e.power, now); continue; }
    if (best < 0) break;
    e.ats[best].done = true;
    vfxcCall(e, e.ats[best].fn, fx);
  }
  for (i = 0; i < e.spans.length; i++) {
    s = e.spans[i];
    if (s.done || p < s.p0) continue;
    if (p >= s.p1) { s.done = true; vfxcCall(e, s.fn, 1, fx); }
    else if (!vfxcCall(e, s.fn, (p - s.p0) / (s.p1 - s.p0), fx)) s.done = true;      // it threw: once is enough
  }
  if (!e.after && p >= VFXC_AFTER) { e.after = true; vfxcAftermath(e, now); }
  else if (e.after && e.moteO && p < 1) {      // a few more motes while the scene settles
    e.moteClock += step;
    while (e.moteClock >= 70) { e.moteClock -= 70; if (e.rng() < fx.q) vfxEmit("ember", e.at.x + (e.rng() - 0.5) * 80, e.at.y + (e.rng() - 0.5) * 80, 1, e.moteO); }
  }
  if (!e.reduced) {
    d = vfxcDimOf(e, p) + e.dimMore;
    if (d > S.dim) { S.dim = d > 0.85 ? 0.85 : d; S.dimX = e.at.x; S.dimY = e.at.y; }
    S.grainOn = true; S.grainX = (e.from.x + e.at.x * 3) / 4; S.grainY = (e.from.y + e.at.y * 3) / 4;
  }
  if (e.t >= e.dur * e.endP) {      // over, unless a callback of this very frame scheduled something more
    for (i = 0; i < e.ats.length; i++) if (!e.ats[i].done) open = true;
    for (i = 0; i < e.spans.length; i++) if (!e.spans[i].done) open = true;
    if (!open) e.dead = true;
  }
}

/* ---------- sprite sheets ---------- */
/* A theme may paint its own smoke or blast as a sheet of frames and name it in its manifest:
     flipbooks: { boom: { file: "fx/boom.png", cols: 8, rows: 4, fps: 24, blend: "lighter" } }
   fx.sheet("boom", x, y, size, u) then draws the frame for u (0 to 1) over the brush work; leave u out
   and the sheet plays at its own fps. The picture is fetched the first time it is asked for. A sheet
   that is not there, or not there yet, draws nothing, and the ability looks as it does without it. */
function vfxcSheet(e, name, x, y, size, u, o) {
  var S = vfxCore, key = e.army + "/" + name, sh = vfxcHas(S.sheets, key) ? S.sheets[key] : undefined, def, n, f, fw, fh, w, h, a, pass, c;
  if (sh === undefined) {
    sh = null;
    try {
      def = typeof ARMIES !== "undefined" && vfxcHas(ARMIES, e.army) && ARMIES[e.army].flipbooks && vfxcHas(ARMIES[e.army].flipbooks, name) ? ARMIES[e.army].flipbooks[name] : null;
      if (def && typeof def.file === "string" && /^[A-Za-z0-9_][A-Za-z0-9_.\/ -]*$/.test(def.file) && def.file.indexOf("..") < 0 && typeof Image !== "undefined") {
        sh = { img: new Image(), cols: Math.max(1, Math.round(vfxcNum(def.cols, 1))), rows: Math.max(1, Math.round(vfxcNum(def.rows, 1))), frames: 0, fps: vfxcClamp(vfxcNum(def.fps, 24), 1, 120), add: def.blend === "lighter" };
        sh.frames = vfxcClamp(Math.round(vfxcNum(def.frames, sh.cols * sh.rows)), 1, sh.cols * sh.rows);
        sh.img.src = (window.SITE_ROOT || "") + "themes/" + e.army + "/" + def.file;
      }
    } catch (err) { sh = null; }
    S.sheets[key] = sh;
  }
  if (!sh || !S.real || !sh.img.complete || !(sh.img.naturalWidth > 0) || !(size > 0)) return false;
  n = sh.frames; f = u == null ? Math.floor(e.t * sh.fps / 1000) : Math.floor(vfxcClamp(vfxcNum(u, 0), 0, 1) * n);
  if (o && o.loop) f = f % n; else if (f >= n) f = n - 1;
  fw = sh.img.naturalWidth / sh.cols; fh = sh.img.naturalHeight / sh.rows; w = size; h = size * fh / fw;
  a = o && o.alpha != null ? vfxcClamp(vfxcNum(o.alpha, 1), 0, 1) : 1;
  for (pass = 0; pass < (sh.add ? 2 : 1); pass++) {      // light is drawn twice: where it is seen, and where it blooms
    c = pass ? S.L.glow : o && o.layer === "back" ? S.L.back : S.L.front;
    c.save(); c.translate(x, y);
    if (o && o.rot) c.rotate(o.rot);
    if (o && o.flip) c.scale(-1, 1);
    c.globalAlpha = a; if (sh.add) c.globalCompositeOperation = "lighter";
    c.drawImage(sh.img, (f % sh.cols) * fw, Math.floor(f / sh.cols) * fh, fw, fh, -w / 2, -h / 2, w, h);
    c.restore();
  }
  return true;
}

/* ---------- putting a frame together ---------- */
// Wipe the layers and set them to board units. When only scars are left, the two upper layers are
// empty already and are left alone.
function vfxcBegin(busy) {
  var S = vfxCore, b = S.buf, n = busy || S.upper ? 3 : 1, i, c;
  if (!S.real) return;
  for (i = 0; i < n; i++) {
    c = b[VFXC_LAYERS[i]].ctx;
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = "source-over";
    c.clearRect(0, 0, S.bw, S.bh);
    c.setTransform(S.k, 0, 0, S.k, 0, 0);
  }
  S.upper = busy;
}
/* Bloom. The light layer is copied down to a quarter of its size and again to an eighth; each small
   copy is softened by laying it over itself four times, a pixel apart; and the layer and both copies
   are added over the frame. Stretched back to full size the small copies are the wide soft glow around
   every bright thing, at the cost of three additions and no blur at all. */
function vfxcBloom(V) {
  var S = vfxCore, b = S.buf, src, dst, pass, o, i, c;
  for (pass = 0; pass < 2; pass++) {
    src = pass ? b.bq : b.glow; dst = pass ? b.be2 : b.bq2; c = dst.ctx;
    c.globalAlpha = 1; c.globalCompositeOperation = "source-over"; c.clearRect(0, 0, dst.w, dst.h); c.drawImage(src.cv, 0, 0, src.w, src.h, 0, 0, dst.w, dst.h);
    src = dst; dst = pass ? b.be : b.bq; c = dst.ctx; o = pass ? 1.5 : 1;
    c.clearRect(0, 0, dst.w, dst.h); c.globalCompositeOperation = "lighter"; c.globalAlpha = 0.125;
    // Eight taps, four on the diagonals and four on the axes: four alone leave a square halo with stepped edges.
    for (i = 0; i < 4; i++) c.drawImage(src.cv, i & 1 ? o : -o, i & 2 ? o : -o);
    for (i = 0; i < 4; i++) c.drawImage(src.cv, i & 2 ? 0 : (i & 1 ? 1.4 * o : -1.4 * o), i & 2 ? (i & 1 ? 1.4 * o : -1.4 * o) : 0);
    c.globalAlpha = 1; c.globalCompositeOperation = "source-over";
  }
  V.globalCompositeOperation = "lighter";
  V.globalAlpha = 1; V.drawImage(b.glow.cv, 0, 0);
  // The two soft passes are kept well under the sharp one: a light square has almost no headroom, and
  // at higher strengths every light on it burns out to white.
  V.globalAlpha = 0.55; V.drawImage(b.bq.cv, 0, 0, b.bq.w, b.bq.h, 0, 0, S.bw, S.bh);
  V.globalAlpha = 0.42; V.drawImage(b.be.cv, 0, 0, b.be.w, b.be.h, 0, 0, S.bw, S.bh);
  V.globalAlpha = 1; V.globalCompositeOperation = "source-over";
}
// One colour channel of a picture: over black, times the channel's colour, cut back to the picture's own shape.
function vfxcTint(dst, src, color) {
  var c = dst.ctx;
  c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = "source-over";
  c.fillStyle = "#000000"; c.fillRect(0, 0, dst.w, dst.h); c.drawImage(src.cv, 0, 0);
  c.globalCompositeOperation = "multiply"; c.fillStyle = color; c.fillRect(0, 0, dst.w, dst.h);
  c.globalCompositeOperation = "destination-in"; c.drawImage(src.cv, 0, 0);
  c.globalCompositeOperation = "source-over";
}
function vfxcFlashDraw(ctx, h, phase) {
  var S = vfxCore, T = S.tile;
  ctx.setTransform(S.k, 0, 0, S.k, 0, 0);
  ctx.drawImage(S.buf.flash.cv, 0, phase * T, T, T, h.sx - 14, h.sy - 14, 128, 128);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
/* The frame the visitor sees, from the bottom up: the ground layer with the pieces cut out of it, the
   dimming of the board, the front layer, the light with its bloom, and the grain. On the first frames
   of a hit the front layer also carries the flash, and its red is pulled one way and its green and
   blue the other, a few pixels along the line of the blow: two tinted copies added back together.
   busy: something is playing. Otherwise only scars are fading, and only their corner of the board is drawn. */
function vfxcComposite(now, busy) {
  var S = vfxCore, b = S.buf, V = S.view.ctx, k = S.k, box = S.box, hit, t, phase, flash, d, g, x, y, w, h, M, tile, turn;
  vfxcCutPieces(b.back.ctx, busy ? null : box);
  V.setTransform(1, 0, 0, 1, 0, 0); V.globalAlpha = 1; V.globalCompositeOperation = "source-over";
  V.clearRect(0, 0, S.bw, S.bh);
  S.dirty = true;
  if (busy) V.drawImage(b.back.cv, 0, 0);
  else if (box[2] > box[0]) {
    x = Math.max(0, Math.floor(box[0] * k) - 2); y = Math.max(0, Math.floor(box[1] * k) - 2); w = Math.min(S.bw - x, Math.ceil((box[2] - box[0]) * k) + 4); h = Math.min(S.bh - y, Math.ceil((box[3] - box[1]) * k) + 4);
    if (w > 0 && h > 0) V.drawImage(b.back.cv, x, y, w, h, x, y, w, h);
  }
  tile = S.dim > 0.004 ? vfxcDimTile() : null;
  if (tile) {
    V.setTransform(k, 0, 0, k, 0, 0); V.globalAlpha = S.dim;
    V.drawImage(tile.cv, vfxcClamp(S.dimX, 0, 800) - VFXC_DIM_R, vfxcClamp(S.dimY, 0, 800) - VFXC_DIM_R, VFXC_DIM_R * 2, VFXC_DIM_R * 2);
    V.globalAlpha = 1; V.setTransform(1, 0, 0, 1, 0, 0);
  }
  if (busy) {
    hit = S.hits.length ? S.hits[S.hits.length - 1] : null; t = hit ? now - hit.t0 : 1e9;
    phase = hit ? Math.min(hit.frames, Math.floor(t / 15)) : 9;      // two flash frames: one drawn frame each, and never under 15 ms on a fast screen
    if (hit && phase < 2 && !hit.built) vfxcFlashBuild(hit);
    flash = !!hit && phase < 2 && hit.flash;
    d = hit && t < 90 && S.q >= 0.5 ? hit.split * (1 - t / 90) * S.bw / S.cssW : 0;
    if (d >= 0.5 && vfxcSplitBuffers()) {
      M = b.mix.ctx;
      M.setTransform(1, 0, 0, 1, 0, 0); M.globalAlpha = 1; M.globalCompositeOperation = "source-over"; M.clearRect(0, 0, S.bw, S.bh);
      M.drawImage(b.front.cv, 0, 0);
      if (flash) vfxcFlashDraw(M, hit, phase);
      vfxcTint(b.c1, b.mix, "#FF0000"); vfxcTint(b.c2, b.mix, "#00FFFF");
      M.clearRect(0, 0, S.bw, S.bh); M.globalCompositeOperation = "lighter";
      M.drawImage(b.c1.cv, -Math.round(hit.dx * d), -Math.round(hit.dy * d)); M.drawImage(b.c2.cv, Math.round(hit.dx * d), Math.round(hit.dy * d));
      M.globalCompositeOperation = "source-over";
      V.drawImage(b.mix.cv, 0, 0);
    } else {
      V.drawImage(b.front.cv, 0, 0);
      if (flash) vfxcFlashDraw(V, hit, phase);
    }
    if (hit) hit.frames++;
    if (flash) {      // an impact frame is ink and paper: take the light off that one square, or the glow washes the black out
      g = b.glow.ctx; g.setTransform(k, 0, 0, k, 0, 0); g.globalCompositeOperation = "destination-out"; g.globalAlpha = 0.92;
      g.fillStyle = "#000000"; g.fillRect(hit.sx, hit.sy, 100, 100);
      g.globalAlpha = 1; g.globalCompositeOperation = "source-over";
    }
    vfxcBloom(V);
  }
  tile = S.grain > 0.01 ? vfxcGrainTile() : null;
  if (tile) {
    turn = Math.floor(now / 34) % 8;      // a new lie of the grain every other frame
    w = k >= 1.25 ? 512 : 256;            // half the tile's width on the canvas: a speck is one pixel, two on a dense screen
    V.setTransform(1, 0, 0, 1, Math.round(S.grainX * k), Math.round(S.grainY * k)); V.rotate((turn & 3) * 1.5708); if (turn & 4) V.scale(-1, 1);
    V.globalAlpha = 0.16 * S.grain; V.imageSmoothingEnabled = false;
    V.drawImage(tile.cv, -w, -w, w * 2, w * 2);
    V.imageSmoothingEnabled = true; V.globalAlpha = 1; V.setTransform(1, 0, 0, 1, 0, 0);
  }
}

/* ---------- the frame loop ---------- */
/* How hard the effects may work. The last 24 frame times are averaged: above about 20 ms the quality
   goes down a step at a time (it scales how many particles an effect throws), down to 0.35; when
   frames come quickly again it climbs back, more slowly than it fell. A frame after a pause in the
   loop, or after the tab was away, says nothing and is left out.
   A screen that shows 48 or 50 pictures a second gives frames of 20 ms however little there is to do, so
   between 20 and 26 ms the time our own code took (S.work, measured by the frame loop) decides: quality
   falls only if that is more than a little, and may climb back while it is small. */
function vfxcPace(raw) {
  var S = vfxCore, sum = 0, i;
  if (S.skip || !(raw > 0) || raw > 250) { S.skip = false; return; }
  S.times[S.timeAt] = raw; S.timeAt = (S.timeAt + 1) % 24; if (S.timeN < 24) S.timeN++;
  for (i = 0; i < S.timeN; i++) sum += S.times[i];
  S.avg = sum / S.timeN;
  if (S.cool > 0) { S.cool--; return; }
  if (S.timeN < 8) return;
  if (S.q > 0.35 && (S.avg > 26 || (S.avg > 20 && S.work > 6))) { S.q = Math.max(0.35, Math.round((S.q - 0.1) * 100) / 100); S.cool = 10; }
  else if (S.q < 1 && (S.avg < 14 || (S.avg < 22 && S.work < 5))) { S.q = Math.min(1, Math.round((S.q + 0.05) * 100) / 100); S.cool = 16; }
}
function vfxcAnything() {
  var S = vfxCore;
  return S.fx.length > 0 || S.decals.length > 0 || S.hits.length > 0 || S.banners.length > 0 || S.grain > 0 || S.cam.on || vfxcAlive() > 0;
}
// Nothing is left to draw: wipe the canvas, let go of the board, and stop asking for frames.
function vfxcIdle() {
  var S = vfxCore;
  S.running = false;
  vfxcCamOff();
  try { if (S.raf && window.cancelAnimationFrame) window.cancelAnimationFrame(S.raf); } catch (e) {}
  S.raf = 0;
  if (S.dirty && S.view) {
    S.dirty = false;
    try { S.view.ctx.setTransform(1, 0, 0, 1, 0, 0); S.view.ctx.clearRect(0, 0, S.view.w, S.view.h); } catch (e2) {}
  }
  return false;
}
function vfxcKick() {
  var S = vfxCore;
  if (S.raf || !S.running) return;
  try { S.raf = (window.requestAnimationFrame ? window.requestAnimationFrame(vfxcFrame) : 0) || 0; } catch (e) { S.raf = 0; }
}
function vfxcFrame(now) {
  var S = vfxCore, t0 = vfxcNow();
  S.raf = 0;
  if (!S.running) return;
  if (vfxStep(vfxcNum(now, t0))) vfxcKick();
  S.work += (vfxcNow() - t0 - S.work) * 0.2;      // how long a frame takes us: quality only climbs back while this is small
}
function vfxcStepIn(now) {
  var S = vfxCore, raw, dt, i, busy, thin;
  vfxcReady();
  raw = now - S.last; if (!(raw > 0)) raw = 0;
  S.last = now; dt = raw > 50 ? 50 : raw;      // after a short gap the effects go on from where they were; they do not leap
  if (!vfxcAnything()) return vfxcIdle();
  if (raw > VFXC_STALE) { vfxCancel(); return false; }      // the tab was away: the move this belonged to is old news
  vfxcPace(raw);
  if (!vfxcBoardCheck()) return false;
  S.frame++;
  if (S.real && !S.cam.live && now - S.measuredAt > 400) vfxcPlace(now);      // the window may have been resized
  vfxcPieces(now);
  busy = S.fx.length > 0 || S.hits.length > 0 || vfxcAlive() > 0;
  // Scars alone fade slowly: every second frame is drawn, and the one between only counts the time.
  thin = !busy && !S.upper && S.dirty && S.grain === 0 && (S.frame & 1) === 1;
  if (!thin) vfxcBegin(busy);
  S.frozen = false; S.dim = 0; S.grainOn = false;
  vfxcDecals(now, !thin);
  for (i = 0; i < S.fx.length; i++) vfxcAdvance(S.fx[i], dt, now);
  vfxcJuice(now);
  if (!S.frozen && typeof vfxParticlesStep === "function") vfxParticlesStep(dt, now);      // during a hitstop the sparks hang in the air too
  if (S.real && busy && typeof vfxParticlesDraw === "function") vfxParticlesDraw(S.L);
  vfxcCamera(now);
  S.grain += ((S.grainOn ? 1 : 0) - S.grain) * (1 - Math.exp(-dt / (S.grainOn ? 110 : 190)));
  if (!S.grainOn && S.grain < 0.02) S.grain = 0;
  if (S.real && !thin) vfxcComposite(now, busy);
  for (i = S.fx.length - 1; i >= 0; i--) if (S.fx[i].dead) S.fx.splice(i, 1);
  for (i = S.banners.length - 1; i >= 0; i--) if (now >= S.banners[i].until) {
    try { if (S.banners[i].el.parentNode) S.banners[i].el.parentNode.removeChild(S.banners[i].el); } catch (e) {}
    S.banners.splice(i, 1);
  }
  return vfxcAnything() ? true : vfxcIdle();
}
/* One frame, for the time given: move every play on, draw it, and say whether anything is still alive.
   The page's frame loop only calls this and stops when it answers false; a test calls it with times of
   its own. If anything in a frame throws, everything is stopped and the board is put straight. */
function vfxStep(now) {
  try {
    now = vfxcNum(now, NaN);
    return vfxcStepIn(isFinite(now) ? now : vfxcNow());
  } catch (err) {
    vfxCore.error = "frame: " + (err && err.message ? err.message : String(err));
    vfxCancel();
    return false;
  }
}
function vfxStats() {
  var S = vfxCore, pool = null;
  try { pool = typeof vfxPoolStats === "function" ? vfxPoolStats() : null; } catch (e) { pool = null; }
  return { running: S.running, effects: S.fx.length, q: S.q, pool: pool, last: S.lastName, decals: S.decals.length, plays: S.stat.plays, impacts: S.stat.impacts, juiced: S.stat.juiced,
    stamped: S.stat.decals, frames: S.frame, ms: Math.round(S.avg * 10) / 10, shaking: S.cam.on, real: S.real, error: S.error };
}
// Stop everything now: no play, no scar, no particle, an empty canvas, the board straight.
function vfxCancel() {
  var S = vfxCore, i;
  for (i = 0; i < S.fx.length; i++) S.fx[i].dead = true;
  S.fx.length = 0; S.decals.length = 0; S.hits.length = 0;
  S.grain = 0; S.grainOn = false; S.dim = 0; S.frozen = false;
  vfxcBannersOff();
  try { if (typeof vfxParticlesClear === "function") vfxParticlesClear(); } catch (e) {}
  S.dirty = S.dirty || S.real;
  vfxcIdle();
}
