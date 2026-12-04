"use strict";
/* Moving pieces by hand. Two ways, both always on:
     - hold a piece and drag it to its square, or
     - tap the piece, then tap the square.
   `t` holds {chess, sel}; onMove(move) is called with a legal move. */
var drag = null, skipSlide = false, afterDrag = null;
function svgEl(name, attrs) { var el = document.createElementNS("http://www.w3.org/2000/svg", name); for (var k in attrs) el.setAttribute(k, attrs[k]); return el; }
function squareAt(svg, e, flip) {
  var r = svg.getBoundingClientRect(), f = Math.floor((e.clientX - r.left) / r.width * 8), k = Math.floor((e.clientY - r.top) / r.height * 8);
  if (f < 0 || f > 7 || k < 0 || k > 7) return null;
  return flip ? "abcdefgh"[7 - f] + (k + 1) : "abcdefgh"[f] + (8 - k);
}
function legalTo(c, from, to) { return c.moves({ square: from, verbose: true }).filter(function (m) { return m.to === to; }); }
function preferQueen(options) { return options.filter(function (m) { return m.promotion === "q"; })[0] || options[0]; }
function paintSelection(svg, t, flip) {       // highlight the chosen piece and dot the squares it can reach
  Array.prototype.forEach.call(svg.querySelectorAll(".hint"), function (n) { n.parentNode.removeChild(n); });
  if (!t.sel) return;
  var xy = sqXY(t.sel, flip);
  svg.querySelector(".l-tint").appendChild(svgEl("rect", { "class": "hint", "pointer-events": "none", x: xy[0], y: xy[1], width: 100, height: 100, fill: TINT.pick }));
  t.chess.moves({ square: t.sel, verbose: true }).forEach(function (m) {
    var d = sqXY(m.to, flip);
    svg.querySelector(".l-top").appendChild(svgEl("circle", { "class": "hint", "pointer-events": "none", cx: d[0] + 50, cy: d[1] + 50, r: 15, fill: "rgba(20,40,34,.38)" }));
  });
}
function tapMarks(t, extra) { var o = extra || {}; o.tints = o.tints || {}; o.live = true; return o; }
function holding() {                          // is a piece being held right now? (forgets a hold whose board has gone)
  if (drag && !document.body.contains(drag.svg)) drag = null;
  return !!drag;
}
// Safety net: if the finger or mouse is released somewhere the board doesn't see, let the piece go.
document.addEventListener("pointerup", function () {
  if (!drag) return;
  setTimeout(function () { if (!drag) return; if (drag.svg.onpointercancel) drag.svg.onpointercancel({}); else drag = null; }, 0);
});
// The board of a screen drawn in parts stays on the page, so when its pieces may no longer be moved it has to be told.
function unbindBoard() {
  var svg = $("#stage svg.board"); if (!svg) return;
  svg.onpointerdown = svg.onpointermove = svg.onpointerup = svg.onpointercancel = null;
}
function bindBoard(t, flip, onMove) {
  var svg = $("svg.board.live"); if (!svg) return;
  holding();
  paintSelection(svg, t, flip);
  svg.onpointerdown = function (e) {
    if (e.button > 0) return;
    var sq = squareAt(svg, e, flip); if (!sq) return;
    var c = t.chess, piece = c.get(sq);
    if (t.sel && t.sel !== sq) {              // second tap: move there if it is legal
      var options = legalTo(c, t.sel, sq);
      if (options.length) { e.preventDefault(); t.sel = null; onMove(preferQueen(options)); return; }
    }
    if (piece && piece.color === c.turn() && c.moves({ square: sq }).length) {      // pick the piece up
      e.preventDefault();
      var el = svg.querySelector('.pc[data-at="' + sq + '"]');
      drag = { svg: svg, from: sq, el: el, moved: false, x: e.clientX, y: e.clientY, wasSel: t.sel === sq, touch: e.pointerType === "touch" };
      if (t.sel !== sq) haptic("pick");
      t.sel = sq; paintSelection(svg, t, flip);
      if (el) el.parentNode.appendChild(el);                                        // above everything while held
      try { svg.setPointerCapture(e.pointerId); } catch (x) {}
    } else if (t.sel) { t.sel = null; paintSelection(svg, t, flip); }
  };
  svg.onpointermove = function (e) {
    if (!drag || drag.svg !== svg || !drag.el) return;
    if (!drag.moved && Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) < 8) return;
    drag.moved = true; drag.el.classList.add("held");
    var r = svg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * 800, y = (e.clientY - r.top) / r.height * 800;
    drag.el.style.transition = "none";      // a finger hides the piece, so on touch screens it floats just above
    drag.el.style.transform = "translate(" + (x - 62) + "px," + (y - (drag.touch ? 118 : 62)) + "px) scale(1.25)";
    var over = squareAt(svg, e, flip);       // light up the square the piece is over: green if it can go there, grey if not
    if (over !== drag.over) {
      drag.over = over;
      if (drag.glow) { drag.glow.parentNode.removeChild(drag.glow); drag.glow = null; }
      if (over && over !== drag.from) {
        var can = legalTo(t.chess, drag.from, over).length > 0, xy = sqXY(over, flip);
        drag.glow = svgEl("rect", { "pointer-events": "none", x: xy[0] + 4, y: xy[1] + 4, width: 92, height: 92, rx: 4,
          fill: can ? "rgba(31,157,92,.45)" : "rgba(20,40,34,.10)", stroke: can ? "#1F9D5C" : "rgba(20,40,34,.4)", "stroke-width": 8 });
        svg.querySelector(".l-tint").appendChild(drag.glow);
      }
    }
  };
  function finish(e, cancelled) {
    if (!drag || drag.svg !== svg) return;
    var d = drag; drag = null;
    if (d.glow && d.glow.parentNode) d.glow.parentNode.removeChild(d.glow);
    if (d.el) d.el.classList.remove("held");
    var back = function () { if (!d.el) return; var p = sqXY(d.from, flip); d.el.style.transition = "transform .12s ease-out"; d.el.style.transform = "translate(" + p[0] + "px," + p[1] + "px)"; };
    if (cancelled) back();
    else if (!d.moved) { if (d.wasSel) { t.sel = null; paintSelection(svg, t, flip); } }     // a plain tap: keep it selected (or let go on a second tap)
    else {
      var sq = squareAt(svg, e, flip), options = sq && sq !== d.from ? legalTo(t.chess, d.from, sq) : [];
      if (options.length) { t.sel = null; skipSlide = true; try { onMove(preferQueen(options)); } finally { skipSlide = false; } }
      else back();
    }
    var later = afterDrag; afterDrag = null; if (later) later();
  }
  svg.onpointerup = function (e) { finish(e, false); };
  svg.onpointercancel = function (e) { finish(e, true); };
}
