"use strict";
/* ---------- drawing a screen in parts ----------
   The review, the analysis board and a game against the coach are drawn in named parts. The first time
   everything is built. After that paint() replaces only the parts whose content changed, and the board
   is changed in place (patchBoard): stepping through a game never rebuilds the page.
     parts: [{id, cls, html, hidden}] in page order. One of them is {stage: {fen, flip, o, bar, top, bot}}:
            the board, its eval bar (bar: {win, meWhite} or null) and the players' bars above and below it.
     key:   names the screen; with another key everything is built again. The same key must always
            come with the same list of parts.
   Returns true when the screen was built from nothing. */
var SPOKEN_PARTS = { gsay: 1, gcoach: 1, ffeed: 1 };      // what the coach says in a review: a screen reader reads it when it changes
var painted = { key: "", html: {}, top: "", bot: "" };
function partHtml(key, p) {
  if (p.stage) {
    var st = p.stage;
    return '<div class="stage" id="stage" data-key="' + esc(key) + '"><div class="hud" id="hud-t">' + (st.top || "") + '</div>' +
      '<div class="board-wrap" id="bw">' + (st.bar ? evalBar(st.bar.win, st.bar.meWhite) : "") + boardSvg(st.fen, st.flip, st.o) + '</div>' +
      '<div class="hud" id="hud-b">' + (st.bot || "") + '</div></div>';
  }
  return '<div id="' + p.id + '"' + (p.cls ? ' class="' + p.cls + '"' : "") + (p.hidden ? " hidden" : "") + (SPOKEN_PARTS[p.id] ? ' aria-live="polite"' : "") + '>' + p.html + '</div>';
}
function paint(key, cls, parts) {
  var stage = $("#stage"), fresh = !stage || stage.dataset.key !== key || painted.key !== key;
  if (fresh) {
    stopImpact(); sketchForget();               // another screen: the arrows you drew on the last one do not come along
    painted = { key: key, html: {}, top: "", bot: "" };
    view.className = "view";
    view.innerHTML = parts.map(function (p) {
      if (p.stage) { painted.top = p.stage.top || ""; painted.bot = p.stage.bot || ""; } else painted.html[p.id] = p.html;
      return partHtml(key, p);
    }).join("");
  } else parts.forEach(function (p) {
    if (p.stage) return patchStage(p.stage);
    var el = document.getElementById(p.id); if (!el) return;
    if (painted.html[p.id] !== p.html) { el.innerHTML = p.html; painted.html[p.id] = p.html; }
    if (el.hidden !== !!p.hidden) el.hidden = !!p.hidden;
    if (p.cls !== undefined && el.className !== p.cls) el.className = p.cls;
  });
  view.className = cls;
  var board = $("#stage svg.board");
  if (fresh && board) { moved = null; board._sig = boardSig(stageOf(parts).fen, stageOf(parts).flip, stageOf(parts).o); }
  var label = board && board.querySelector(".callout.new");
  if (label && !label.dataset.life) calloutLife(label, startImpact(board, label.dataset.sq, label.dataset.kind));
  return fresh;
}
function stageOf(parts) { for (var k = 0; k < parts.length; k++) if (parts[k].stage) return parts[k].stage; return {}; }
function patchStage(st) {
  var bw = $("#bw"), svg = bw.querySelector("svg.board"), bar = bw.querySelector(".evalbar"), top = st.top || "", bot = st.bot || "";
  if (painted.top !== top) { $("#hud-t").innerHTML = top; painted.top = top; }
  if (painted.bot !== bot) { $("#hud-b").innerHTML = bot; painted.bot = bot; }
  var sameBar = !!st.bar === !!bar && (!bar || bar.classList.contains("me-black") === !st.bar.meWhite);
  if (!svg || !sameBar || svg.dataset.flip !== (st.flip ? "1" : "0")) {      // another board altogether: draw it
    stopImpact(); moved = null;
    bw.innerHTML = (st.bar ? evalBar(st.bar.win, st.bar.meWhite) : "") + boardSvg(st.fen, st.flip, st.o);
    bw.querySelector("svg.board")._sig = boardSig(st.fen, st.flip, st.o);
    var fill = bw.querySelector("[data-h]"); if (fill) { fill.style.height = fill.dataset.h + "%"; fill.removeAttribute("data-h"); }
    return;
  }
  if (bar) { var h = Math.max(2, Math.min(98, st.bar.win)); bar.firstChild.style.height = h + "%"; bar.firstChild.removeAttribute("data-h"); lastEval = { h: h, w: st.bar.meWhite }; }
  patchBoard(svg, st.fen, st.flip, st.o);
}
// The label of a key move: fit its pill to the words, let it stay for a moment, then slide it back into the emblem.
// wait: ms until the piece lands, when the impact of the move is playing.
function calloutLife(c, wait) {
  if (c.dataset.life) return; c.dataset.life = "1";
  try {
    var t = c.querySelector("text"), r = c.querySelector("rect"), tw = t.getComputedTextLength(), kx = +c.dataset.kx;
    if (tw > 10) { r.setAttribute("width", tw + 70); r.setAttribute("x", c.dataset.side === "l" ? kx - 48 - tw : kx - 22); }
  } catch (e) {}
  setTimeout(function () {
    if (!c.parentNode) return;
    c.classList.remove("new"); c.classList.add("out");
    setTimeout(function () { if (c.parentNode) c.parentNode.removeChild(c); }, 260);
  }, 2400 + (wait || 0));
}
// The words on that label. Fun labels are a setting.
// The emblem beside it carries the sign (!!, ??), so the label is the word alone.
var CALLOUTS = { brilliant: ["Brilliant", "Galaxy brain"], great: ["Great", "Only move"], blunder: ["Blunder", "Oops"], miss: ["Miss", "So close"], mate: ["Checkmate", "Lights out"] };
function calloutText(cls) { return CALLOUTS[cls] ? CALLOUTS[cls][state.fun ? 1 : 0] : ""; }
// The small mark after a move in the list of moves.
var STRIP_ICON = { brilliant: "!!", great: "!", best: "★", inaccuracy: "?!", mistake: "?", blunder: "??", miss: "✕" };

