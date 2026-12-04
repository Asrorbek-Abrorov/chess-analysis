"use strict";
/* ---------- follow-up lines ----------
   A short line of moves shown on the board as numbered arrows (1, 2, 3), which can also be played out
   move by move. fen: the position it starts from. list: the moves, as engine moves ("e2e4") or in
   normal notation ("Nf3"). cols: the arrow colours of the side that moves first and of the other side. */
function makeFollow(fen, list, cols, limit) {
  var c, out = [];
  try { c = new Chess(fen); } catch (e) { return null; }
  for (var k = 0; k < list.length && out.length < (limit || 3); k++) {
    var m = null;
    try { m = /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(list[k]) ? c.move(uciToMove(list[k])) : c.move(list[k], { sloppy: true }); } catch (e) {}
    if (!m) break;
    out.push({ from: m.from, to: m.to, promotion: m.promotion, san: m.san, fen: c.fen() });
  }
  return out.length ? { base: fen, moves: out, step: 0, playing: false, cols: cols, extra: [] } : null;
}
// Its arrows from step `from` on. A line of one move gets no number.
function followArrows(F, from) {
  return F.moves.slice(from || 0).map(function (m, k) {
    var at = (from || 0) + k;
    return { from: m.from, to: m.to, c: F.cols[at % 2], n: F.moves.length > 1 ? at + 1 : 0 };
  });
}
function bestFollow(G, i, m) {             // the better line for one of your mistakes
  var sans = (m.line || "").split(/\s+/).filter(function (t) { return t && !/^\d+[.…]+$/.test(t); });
  var F = (sans.length ? makeFollow(G.fens[i], sans, [ARROW.good, ARROW.other]) : null) || makeFollow(G.fens[i], [m.best], [ARROW.good, ARROW.other]);
  if (F) { F.kind = "best"; F.ply = i; }
  return F;
}
function followLabel(F) { return F.playing ? "Playing…" : F.step >= F.moves.length ? "↺ Play it again" : "▶ Play follow-up"; }
// Play the line that is on the board, one move at a time.
async function playFollow() {
  var G = state.game, F = G && G.shown; if (!F || F.playing) return;
  var alive = function () { return state.game === G && G.shown === F; };
  if (F.step >= F.moves.length) F.step = 0;
  F.playing = true; renderGame();
  while (F.step < F.moves.length) {
    await sleep(F.step ? 800 : 450);
    if (!alive()) { F.playing = false; return; }
    F.step++; renderGame(); moveSound(F.moves[F.step - 1].san);
  }
  F.playing = false;
  if (alive()) renderGame();
}

