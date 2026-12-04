"use strict";
async function askCoach(kind) {
  var G = state.game; if (!G || !G.report) return;
  var ask = G.ask = { kind: kind, ply: G.ply, busy: true, html: "", arrows: [] };
  G.showBest = false; renderGame();
  var alive = function () { return state.game === G && G.ask === ask; };
  try {
    var eng = await getEngine(), out = kind === "threat" ? await findThreat(eng, G.fens[G.ply], G.meta.color === "white") : await whyMove(eng, G, G.ply - 1);
    ask.html = out.html; ask.arrows = out.arrows;
    ask.follow = out.line ? makeFollow(out.line.fen, out.line.pv, out.line.cols) : null;       // shown as numbered arrows
    if (ask.follow) { ask.follow.kind = "ask"; ask.follow.extra = out.extra || []; }
  } catch (e) { ask.html = esc(e.message || "The engine isn’t available right now."); }
  ask.busy = false;
  if (alive()) { renderGame(); sfx("tick"); }
}
// Move to another position in the open game; single steps slide the piece.
function gameGo(ply, auto) {
  var G = state.game; if (!G) return;
  if (!auto) gameStopAuto();                // stepping by hand ends the playing on
  ply = Math.max(0, Math.min(G.sans.length, ply));
  if (ply === G.ply && !G.showBest && !G.retry) return;
  var from = G.showBest || G.retry ? -9 : G.ply, flip = G.meta.color === "black";
  G.ply = ply; G.showBest = false; G.ask = null; G.retry = null; renderGame();      // the board slides the piece itself
  if (ply === from + 1) moveSound(G.sans[ply - 1]);
  else if (ply === from - 1) sfx("move");
}
// The next key moment after `from` (a number of moves made): a mistake or missed chance of yours, or a move that gets
// a label on the board (a brilliant move, a blunder ...). The end of the game when there is none.
function gameKeyPly(G, from) {
  var rep = G.report, n = G.sans.length;
  if (!rep) return n;
  for (var p = from + 1; p <= n; p++) {
    if (rep.moments.some(function (m) { return m.ply === p - 1; }) || calloutText(moveClass(G.sans, rep, p - 1))) return p;
  }
  return n;
}
var GAME_AUTO_MS = 700;                     // the pause on each move while the game plays on by itself
function gameStopAuto() {
  var G = state.game;
  if (!G || !G.auto) return false;
  clearTimeout(G.auto.timer); G.auto = null;
  return true;
}
// Next: the moves play by themselves up to the next key moment. Pressed again while they play, it stops them.
function gameAuto() {
  var G = state.game; if (!G) return;
  if (gameStopAuto()) return renderGame();
  var n = G.sans.length;
  if (G.ply >= n && !G.showBest && !G.retry) return;
  var A = G.auto = { to: gameKeyPly(G, G.ply), at: 0, timer: null };
  var step = function () {
    if (state.game !== G || G.auto !== A) return;
    if (G.ply + 1 >= A.to || G.ply + 1 >= n) G.auto = null;          // this is the last step: the button says Next again
    gameGo(G.ply + 1, true);
    if (G.auto !== A) return;
    A.at = G.ply;
    A.timer = setTimeout(function () {
      if (state.game !== G || G.auto !== A) return;
      if (G.ply !== A.at || G.ask || G.retry || G.showBest) { G.auto = null; return renderGame(); }      // something else took the board
      step();
    }, GAME_AUTO_MS);
  };
  step();
}
function scrubTo(x) {
  var graph = $("#graph"), G = state.game; if (!graph || !G) return;
  gameStopAuto();
  var r = graph.getBoundingClientRect(), ply = Math.max(0, Math.min(G.sans.length, Math.round((x - r.left) / r.width * G.sans.length)));
  if (ply !== G.ply || G.showBest || G.retry) { G.ply = ply; G.showBest = false; G.ask = null; G.retry = null; renderGame(); }
}
document.addEventListener("pointermove", function (e) { if (state.scrub && state.game) scrubTo(e.clientX); });
document.addEventListener("pointerup", function (e) {
  state.scrub = false;
  var s = state.swipe; state.swipe = null;
  if (s && state.game) {                   // a sideways swipe on the board steps through the game
    var dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy) * 1.5) gameGo(state.game.ply + (dx < 0 ? 1 : -1));
  }
});
document.addEventListener("pointercancel", function () { state.scrub = false; state.swipe = null; });
document.addEventListener("keydown", function (e) {
  if (!state.game || shareOpen || state.game.intro || /INPUT|TEXTAREA/.test(e.target.tagName)) return;      // not under an open window
  if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); gameGo(state.game.ply + (e.key === "ArrowRight" ? 1 : -1)); }
});

