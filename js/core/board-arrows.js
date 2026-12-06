"use strict";
/* ---------- your own arrows and marked squares on the board ----------
   With a mouse: hold the right button on a square, drag to another square and let go. An arrow is drawn
   from the first to the second. A click of the right button without dragging marks that square in red.
   The same arrow or mark made again takes it away, a click of the left button on the board takes them all
   away, and so does a move: they belong to the position they were made on.
   They are drawn in their own layers of the board (l-mark under the pieces, l-draw over them), so nothing
   else that is drawn there touches them.
   Works on every board that is played or looked at (not on the small pictures of a board). */
var sketch = {
  place: "",          // where the arrows were drawn: the page and the position (the pieces' part of the FEN)
  list: [],           // the arrows: [{from, to}]
  marks: [],          // the marked squares
  down: false,        // the right button went down on a board and has not come up yet
  svg: null, from: "", to: "",      // while it is held: the board, the square it went down on, the square it is over
  menu: false,        // the browser asked for its menu while the button was held (some systems ask then, others when it comes up)
  up: 0, made: false  // when the button was last let go, and whether that drew or removed an arrow (for the menu that follows)
};
function sketchBoard(el) {
  var svg = el && el.closest ? el.closest("svg.board") : null;
  return svg && svg.parentNode && svg.parentNode.classList && svg.parentNode.classList.contains("board-wrap") ? svg : null;
}
// The list with this arrow added, or without it if it was already there.
function sketchToggle(list, from, to) {
  var rest = list.filter(function (a) { return a.from !== from || a.to !== to; });
  return rest.length < list.length ? rest : list.concat([{ from: from, to: to }]);
}
function sketchHtml(list, flip) {
  return topHtml({ arrows: list.map(function (a) { return { from: a.from, to: a.to, c: ARROW.mine }; }) }, flip, { arrows: false, badge: false }, { crown: "" });
}
function sketchShown() {                      // the arrows, with the one being drawn
  return sketch.from && sketch.to && sketch.to !== sketch.from ? sketchToggle(sketch.list, sketch.from, sketch.to) : sketch.list;
}
var SKETCH_MARK = "rgba(226,72,52,.72)";      // a marked square
function sketchMark(sq) {                     // mark the square, or take its mark away
  var at = sketch.marks.indexOf(sq);
  if (at >= 0) sketch.marks.splice(at, 1); else sketch.marks.push(sq);
}
function sketchMarksHtml(flip) {
  return sketch.marks.map(function (sq) {
    var xy = sqXY(sq, flip);
    return '<rect pointer-events="none" x="' + xy[0] + '" y="' + xy[1] + '" width="100" height="100" fill="' + SKETCH_MARK + '"/>';
  }).join("");
}
function sketchForget() { sketch.list = []; sketch.marks = []; sketch.from = sketch.to = ""; sketch.svg = null; }
// What the two layers hold when a board with this position is drawn. Another position or another page: all of it is gone.
function sketchAt(place) {
  var where = String(location.pathname || "") + "|" + place;
  if (where !== sketch.place) { sketch.place = where; sketchForget(); }
}
function sketchKept(place, flip) { sketchAt(place); return sketchHtml(sketchShown(), flip); }
function sketchKeptMarks(place, flip) { sketchAt(place); return sketchMarksHtml(flip); }
function sketchDraw(svg) {
  var layer = svg && svg.querySelector(".l-draw"), under = svg && svg.querySelector(".l-mark"), flip = svg && svg.dataset.flip === "1";
  if (layer) layer.innerHTML = sketchHtml(sketchShown(), flip);
  if (under) under.innerHTML = sketchMarksHtml(flip);
}
function sketchHeld() {                       // the board the arrow is being drawn on (the same position drawn anew is still that board)
  if (!sketch.from) return null;
  if (!(sketch.svg && document.body.contains(sketch.svg))) sketch.svg = sketchBoard(document.querySelector(".board-wrap svg.board"));
  if (!sketch.svg) sketch.from = sketch.to = "";
  return sketch.svg;
}
function sketchEnd(e, cancelled) {
  if (!sketch.down) return;
  var svg = sketchHeld(), from = sketch.from, sq = svg && !cancelled ? squareAt(svg, e, svg.dataset.flip === "1") : null, asked = sketch.menu;
  sketch.down = sketch.menu = false; sketch.from = sketch.to = ""; sketch.svg = null;
  sketch.up = Date.now(); sketch.made = !!sq && !!from && sq !== from;
  if (sketch.made) sketch.list = sketchToggle(sketch.list, from, sq);
  // A click without a drag marks the square. Not while the board itself has a use for that click
  // (in a game with a friend it takes a set move back: pages/friend.js puts that on the board's frame).
  else if (sq && sq === from && !(svg.parentNode && svg.parentNode.oncontextmenu)) sketchMark(sq);
  if (svg) sketchDraw(svg);
  // A plain click of the right button, on a system that asked for the menu when it went down: the page hears of it now.
  if (asked && !sketch.made && !cancelled && svg && sq) {
    try { svg.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: e.clientX, clientY: e.clientY })); } catch (x) {}
  }
}
// These listen on the whole page, before anything else hears the event: a board is drawn again and again,
// and drawing an arrow must not start a swipe through the game or take a set move back.
document.addEventListener("pointerdown", function (e) {
  if (sketch.down) { sketch.down = sketch.menu = false; sketch.from = sketch.to = ""; if (sketch.svg) sketchDraw(sketch.svg); sketch.svg = null; }      // a button's release was never heard
  var svg = sketchBoard(e.target); if (!svg || e.pointerType !== "mouse") return;
  if (e.button === 0) {                       // the left button: the arrows go, and the click does what it always did
    if (sketch.list.length || sketch.marks.length) { sketch.list = []; sketch.marks = []; sketchDraw(svg); }
    return;
  }
  if (e.button !== 2) return;
  var sq = squareAt(svg, e, svg.dataset.flip === "1"); if (!sq) return;
  e.stopPropagation();
  sketch.down = true; sketch.menu = false; sketch.svg = svg; sketch.from = sketch.to = sq;
  try { svg.setPointerCapture(e.pointerId); } catch (x) {}      // so letting go outside the window is still heard
}, true);
document.addEventListener("pointermove", function (e) {
  if (!sketch.down) return;
  if (!(e.buttons & 2)) { sketchEnd(e, false); return; }        // the right button came up while another was held: no "up" is sent for that
  var svg = sketchHeld(); if (!svg) return;
  var sq = squareAt(svg, e, svg.dataset.flip === "1") || sketch.from;      // off the board: no arrow
  if (sq !== sketch.to) { sketch.to = sq; sketchDraw(svg); }
}, true);
document.addEventListener("pointerup", function (e) { sketchEnd(e, false); }, true);
document.addEventListener("pointercancel", function (e) { sketchEnd(e, true); }, true);
// The browser's own menu does not open over the board, nor where a drag from the board ended. While the
// button is held, and after an arrow, nothing else hears of the menu either.
document.addEventListener("contextmenu", function (e) {
  if (sketch.down) { sketch.menu = true; e.preventDefault(); e.stopPropagation(); return; }
  if (Date.now() - sketch.up < 400) { e.preventDefault(); if (sketch.made) e.stopPropagation(); return; }
  if (sketchBoard(e.target) && e.pointerType !== "touch" && e.pointerType !== "pen") e.preventDefault();
}, true);
