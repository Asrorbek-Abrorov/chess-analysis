"use strict";
/* ---------- the impact of a key move ----------
   Brilliant, great, blunder, miss and checkmate get a short scene on the board of a screen drawn in parts:
     1. the board dims, and the squares the piece crosses stay lit
     2. the piece glides in, lifts off its square, hangs there for a moment and lands hard
     3. a ring of light spreads from the square and gives the board its light back; every square with a
        piece on it flashes in the colour of the move as the ring passes
     4. the emblem pops and the label slides out of it (see topHtml and calloutLife)
   Two layers lie over the board while it plays: .fx-dim (the dimming, with the ring as a hole in it) and
   .fx-hero (the lit squares and a copy of the piece; the real piece is hidden until it has landed).
   Any other change of the board stops it at once. With reduced motion it does not play at all.
   On a board that draws an army's portraits the two copies wear what the pieces themselves wear, and the
   landing plays that army's technique in place of the ring and specks of a capture. */
var impact = null;                   // the scene that is playing
var moved = null, impactSq = "";     // set by patchBoard: the piece syncPieces just moved onto impactSq, and where it came from
                                     // (on a themed board also takenArt, the picture of what it took, and cap, the capture for the effects)
var IMPACT_WAVE = 700;               // how long the ring takes to cross the board, in ms
function stopImpact() {
  var I = impact; if (!I) return;
  impact = null;
  if (I.raf) cancelAnimationFrame(I.raf);
  I.timers.forEach(clearTimeout);
  [I.dim, I.hero].forEach(function (el) { if (el.parentNode) el.parentNode.removeChild(el); });
  if (I.real) I.real.style.visibility = "";
  Array.prototype.forEach.call(I.svg.querySelectorAll(".fl"), function (el) { el.parentNode.removeChild(el); });
}
// How far the ring has come, as a share of its way, after share p of its time: fast at first, then slowing.
function waveAt(p) { return 1 - Math.pow(1 - Math.max(0, Math.min(1, p)), 1.8); }
function waveTime(share) { return 1 - Math.pow(1 - Math.max(0, Math.min(1, share)), 1 / 1.8); }      // the other way round
// The squares a piece crosses on a straight move from a to b (corners of squares, board units), without a and b.
function squaresBetween(a, b) {
  var dx = (b[0] - a[0]) / 100, dy = (b[1] - a[1]) / 100, steps = Math.max(Math.abs(dx), Math.abs(dy)), out = [];
  if (dx !== 0 && dy !== 0 && Math.abs(dx) !== Math.abs(dy)) return out;      // a knight jumps
  for (var k = 1; k < steps; k++) out.push([a[0] + dx / steps * k * 100, a[1] + dy / steps * k * 100]);
  return out;
}
// Start the scene for the move that landed on sq. Returns how long until the piece lands, in ms (0: nothing plays).
function startImpact(svg, sq, kind) {
  stopImpact();
  var wrap = svg.parentNode, flip = svg.dataset.flip === "1", real = svg.querySelector('.l-pc .pc[data-at="' + sq + '"]');
  if (reducedMotion || !real || !wrap || !svg.animate || !window.requestAnimationFrame || !MOVE_CLASS[kind]) return 0;
  var d = sqXY(sq, flip), m = moved && moved.svg === svg && moved.to === sq ? moved : null, from = null;
  var at = m && /^translate\((-?[\d.]+)px,\s*(-?[\d.]+)px\)$/.exec(m.from || "");       // not a piece dropped by hand: that one is there already
  if (at && (+at[1] !== d[0] || +at[2] !== d[1])) from = [+at[1], +at[2]];
  var Ts = from ? 520 : 300, col = kind === "mate" ? "#D9A520" : MOVE_CLASS[kind].c, good = kind !== "blunder" && kind !== "miss";
  var sr = svg.getBoundingClientRect(), wr = wrap.getBoundingClientRect(), k = sr.width / 800; if (!k) return 0;
  var box = "left:" + (sr.left - wr.left) + "px;top:" + (sr.top - wr.top) + "px;width:" + sr.width + "px;height:" + sr.height + "px";
  var dim = document.createElement("div"), hero = svgEl("svg", { "class": "fx-hero", viewBox: "0 0 800 800", "aria-hidden": "true" });
  dim.className = "fx-dim"; dim.style.cssText = box; hero.style.cssText = box;
  var code = real.dataset.p, lit = function (xy) { return ((xy[0] + xy[1]) / 100) % 2 === 0 ? "var(--maple)" : "var(--walnut)"; };
  var square = function (xy, id) { return '<rect' + (id ? ' class="' + id + '"' : '') + ' x="' + xy[0] + '" y="' + xy[1] + '" width="100" height="100" fill="' + lit(xy) + '"/>'; };
  var trail = (from ? [from].concat(squaresBetween(from, d)) : []).map(function (xy) { return square(xy); }).join("") + square(d, "land");
  // art: what the piece itself shows, on a board that draws portraits. A copy made from the kind of piece alone
  // would turn a portrait into the drawn piece for as long as the scene lasts.
  var pieceAt = function (c, cls, art) { return '<g class="' + cls + '" style="transform:translate(' + d[0] + 'px,' + d[1] + 'px)">' + (art || pieceUse(c.toLowerCase(), c === c.toUpperCase())) + '</g>'; };
  var worn = armyThemed() && real.hasAttribute("data-slot") ? real.innerHTML : "";
  hero.innerHTML = '<g class="trail" opacity="0">' + trail + '</g>' + (m && m.taken ? pieceAt(m.taken, "gone", m.takenArt) : '') +
    '<ellipse class="shade" cx="' + (d[0] + 50) + '" cy="' + (d[1] + 88) + '" rx="30" ry="8" fill="rgba(0,0,0,.4)" opacity="0"/>' + pieceAt(code, "hp", worn);
  wrap.appendChild(dim); wrap.appendChild(hero);
  real.style.visibility = "hidden";
  var I = impact = { svg: svg, dim: dim, hero: hero, real: real, timers: [], raf: 0, t0: performance.now(), Ts: Ts, cx: (d[0] + 50) * k, cy: (d[1] + 50) * k, k: k };
  I.far = Math.max.apply(null, [[0, 0], [800, 0], [0, 800], [800, 800]].map(function (c) { return Math.sqrt(Math.pow(c[0] - d[0] - 50, 2) + Math.pow(c[1] - d[1] - 50, 2)); })) + 60;
  var later = function (ms, f) { I.timers.push(setTimeout(function () { if (impact === I) f(); }, ms)); };
  svg.style.setProperty("--at", Ts + "ms"); svg.style.setProperty("--lab", (Ts + 210) + "ms");
  // 1. the light goes down
  waveBg(I, 0);
  dim.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 110, easing: "ease-out", fill: "forwards" });
  hero.querySelector(".trail").animate([{ opacity: 0 }, { opacity: 1 }], { duration: 110, fill: "forwards" });
  // 2. the piece: in, up, down. Times are ms from the start; it lands at Ts and has settled 120 ms later.
  var here = "translate(" + d[0] + "px," + d[1] + "px)", up = "translate(" + d[0] + "px," + (d[1] - 66) + "px) scale(1.1)", top = "translate(" + d[0] + "px," + (d[1] - 72) + "px) scale(1.13)";
  var out = "cubic-bezier(.2,0,0,1)", total = Ts + 120, key = function (ms, transform, easing) { return { offset: ms / total, transform: transform, easing: easing || "linear" }; };
  var frames = from ? [key(0, "translate(" + from[0] + "px," + from[1] + "px)", out), key(150, here), key(215, here, out), key(345, up, "ease-in-out"), key(465, top, "cubic-bezier(.6,0,1,.6)")]
    : [key(0, here, out), key(135, up, "ease-in-out"), key(245, top, "cubic-bezier(.6,0,1,.6)")];
  frames.push(key(Ts, here, "ease-out"), key(Ts + 36, "translate(" + d[0] + "px," + (d[1] + 3) + "px) scale(1.08,.9)", out), key(total, here));
  hero.querySelector(".hp").animate(frames, { duration: total, fill: "forwards" });
  var lift = from ? 215 : 0;
  hero.querySelector(".shade").animate([{ offset: 0, opacity: 0 }, { offset: lift / total, opacity: 0 }, { offset: (lift + 130) / total, opacity: 0.22 }, { offset: (Ts - 50) / total, opacity: 0.18 },
    { offset: Ts / total, opacity: 0.5 }, { offset: 1, opacity: 0 }], { duration: total, fill: "forwards" });
  // 3. it lands: the square takes the colour of the move, what it took is gone, and the ring starts
  later(Ts, function () {
    hero.querySelector(".land").setAttribute("fill", col);
    var gone = hero.querySelector(".gone"); if (gone) gone.parentNode.removeChild(gone);
    if (m && m.taken && !(m.cap && captureDispatch(svg, m.cap))) captureFx(svg, sq, flip, m.taken);      // a themed army's technique, or the ring and specks
    sfx(good ? "shine" : "thud");
    hero.querySelector(".trail").animate([{ opacity: 1 }, { opacity: 0 }], { duration: 240, delay: 90, fill: "forwards" });
  });
  later(Ts + 340, function () {                       // the real piece takes over from its copy, once the lit squares above it have faded
    real.style.visibility = ""; I.real = null;
    Array.prototype.forEach.call(hero.querySelectorAll(".hp,.shade"), function (el) { el.parentNode.removeChild(el); });
  });
  later(Ts + IMPACT_WAVE + 80, stopImpact);
  // every other square with a piece on it flashes as the ring reaches it
  var tint = svg.querySelector(".l-tint");
  Array.prototype.forEach.call(svg.querySelectorAll(".l-pc .pc[data-at]"), function (pc) {
    if (pc === real) return;
    var q = sqXY(pc.dataset.at, flip), dist = Math.sqrt(Math.pow(q[0] - d[0], 2) + Math.pow(q[1] - d[1], 2));
    var fl = svgEl("rect", { "class": "fl", "pointer-events": "none", x: q[0], y: q[1], width: 100, height: 100, fill: col, opacity: 0 });
    tint.appendChild(fl);
    fl.animate([{ opacity: 0 }, { opacity: 0.82, offset: 0.22 }, { opacity: 0.82, offset: 0.5 }, { opacity: 0 }],
      { duration: 400, delay: Ts + 20 + waveTime(Math.max(0, dist - 60) / I.far) * IMPACT_WAVE, easing: "ease-out" });
  });
  var tick = function (now) {
    if (impact !== I) return;
    if (!dim.parentNode || !document.body.contains(dim)) return stopImpact();       // the board was drawn again
    var t = now - I.t0 - Ts - 20;
    if (t >= IMPACT_WAVE) { dim.style.opacity = 0; dim.style.background = "none"; return; }
    if (t > 0) waveBg(I, waveAt(t / IMPACT_WAVE) * I.far);
    I.raf = requestAnimationFrame(tick);
  };
  I.raf = requestAnimationFrame(tick);
  return Ts;
}
// The dimming, with the ring as a hole of radius R (board units) around the square: clear inside, a rim of light, dark outside.
function waveBg(I, R) {
  var dark = "rgba(9,14,22,.6)", r = R * I.k, px = function (v) { return Math.max(0, v).toFixed(1) + "px"; };
  I.dim.style.background = R <= 0 ? dark : "radial-gradient(circle at " + I.cx.toFixed(1) + "px " + I.cy.toFixed(1) + "px,rgba(255,255,255,0) " + px(r - 40 * I.k) +
    ",rgba(255,255,255,.14) " + px(r - 12 * I.k) + ",rgba(255,255,255,.55) " + px(r - 1) + "," + dark + " " + px(r + 3) + ")";
}
// Slide the piece that now stands on `to` in from `from`.
function glide(el, a, b) {
  if (!el) return;
  el.parentNode.appendChild(el);                               // draw it above the other pieces while it moves
  el.style.transition = "none"; el.style.transform = "translate(" + a[0] + "px," + a[1] + "px)";
  el.getBoundingClientRect();
  el.style.transition = "transform .18s cubic-bezier(.2,0,0,1)"; el.style.transform = "translate(" + b[0] + "px," + b[1] + "px)";
}
function slidePiece(from, to, flip) {
  if (reducedMotion && !armyThemed()) return;
  var el = document.querySelector('svg.board .pc[data-at="' + to + '"]'); if (!el) return;
  var svg = el.parentNode, prev = boardSeen.prev || {}, cur = boardSeen.map || {}, was = prev[from], now = cur[to];
  var themed = armyThemed() && el.hasAttribute("data-slot"), cap = null;      // a board that draws the armies' portraits; what its effects are told of a capture
  if (was && now && was.w === now.w && !cur[from]) {           // the board drawn before this one really is the position one move earlier
    var gone = prev[to] && prev[to].w !== now.w ? to : was.t === "p" && from[0] !== to[0] && !prev[to] ? to[0] + from[1] : "";      // a capture, or en passant
    if (gone && !(prev[gone] && (gone === to || !cur[gone]))) gone = "";
    // The board was drawn again for this move, so neither piece can be asked what it was: the mover's slot and
    // the slot of the piece it took come from the position before. A pawn that takes and promotes is still the pawn.
    if (gone && themed && prev[gone].w !== was.w) cap = { flip: flip, from: from, to: to, at: gone, mover: { code: pieceCode(was), slot: slotBefore(from, pieceCode(was), el) },
      victim: { code: pieceCode(prev[gone]), slot: slotBefore(gone, pieceCode(prev[gone]), null) }, reduced: !!reducedMotion };
    // Reduced motion: nothing slides and nothing fades, as before. Only a themed army's technique is shown, in its still form.
    if (reducedMotion) { if (cap) captureDispatch(svg.parentNode, cap); return; }
    if (gone && svg.animate) {                                 // the taken piece fades out under the one that takes it
      var xy = sqXY(gone, flip), ghost = svgEl("g", { "class": "pc" });
      ghost.style.transform = "translate(" + xy[0] + "px," + xy[1] + "px)";
      ghost.innerHTML = themed ? pieceArt(prev[gone].t, prev[gone].w, slotBefore(gone, pieceCode(prev[gone]), null)) : pieceUse(prev[gone].t, prev[gone].w);
      if (!(cap && captureDispatch(svg.parentNode, cap))) captureFx(svg.parentNode, gone, flip, pieceCode(prev[gone]));      // an army without a technique for this piece: the ring and specks, as ever
      svg.insertBefore(ghost, el);
      ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 190, easing: "ease-in", fill: "forwards" }).onfinish = function () { if (ghost.parentNode) ghost.parentNode.removeChild(ghost); };
    }
    if (was.t === "k" && now.t === "k" && Math.abs(from.charCodeAt(0) - to.charCodeAt(0)) === 2) {      // castling either way: the rook moves as well
      var corner = (to[0] === "g" || from[0] === "g" ? "h" : "a") + to[1], inner = (to[0] === "g" || from[0] === "g" ? "f" : "d") + to[1], rookNow = cur[inner] ? inner : corner;
      glide(svg.querySelector('.pc[data-at="' + rookNow + '"]'), sqXY(rookNow === inner ? corner : inner, flip), sqXY(rookNow, flip));
    }
  }
  if (reducedMotion) return;
  if (!skipSlide) glide(el, sqXY(from, flip), sqXY(to, flip));      // a piece you just dropped by hand is already in place
}
// A small burst from a square, for the moments worth marking: a solved position, a learned line, a win.
function burst(sq, flip) {
  var svg = $("svg.board"); if (reducedMotion || !svg || !svg.animate || !sq) return;
  var p = sqXY(sq, flip), cols = ["#1F9D5C", "#E8D5B0", "#CF861C", "#FBF7EE"];
  for (var k = 0; k < 10; k++) (function (k) {
    var ang = k / 10 * Math.PI * 2 + 0.3, d = 95 + (k % 3) * 30, dot = svgEl("circle", { cx: p[0] + 50, cy: p[1] + 50, r: 9 - (k % 3) * 2, fill: cols[k % 4], "pointer-events": "none" });
    svg.appendChild(dot);
    dot.animate([{ transform: "translate(0,0)", opacity: 1 }, { transform: "translate(" + Math.cos(ang) * d + "px," + Math.sin(ang) * d + "px)", opacity: 0 }],
      { duration: 480, easing: "cubic-bezier(.2,0,0,1)", fill: "forwards" }).onfinish = function () { if (dot.parentNode) dot.parentNode.removeChild(dot); };
  })(k);
}
var TINT = { last: "rgba(214,190,60,.5)", bad: "rgba(200,64,44,.55)", good: "rgba(31,157,92,.4)", pick: "rgba(47,111,143,.5)" };

