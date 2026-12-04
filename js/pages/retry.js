"use strict";
/* ---------- retry a mistake ----------
   In the review, any of your mistakes can be played again: the board goes back to the position before
   it and waits for your move. The coach says at once what is wrong with a try, without giving the
   answer away. Finding the engine's move, or one about as good, counts. */
function startRetry(i) {
  var G = state.game, m = G && G.report ? G.report.moments.filter(function (x) { return x.ply === i; })[0] : null;
  if (!m || !m.best) return;
  G.showBest = false; G.ask = null; G.ply = i + 1;
  G.retry = { ply: i, m: m, t: { chess: new Chess(G.fens[i]), sel: null }, status: "ask", note: "", hint: "", tries: 0, last: null, exact: false };
  getEngine().catch(function () {});       // warm up the engine for checking other good moves
  renderGame();
}
// What is wrong with a move tried in a retry. reply: the engine's view after it, from the opponent's side.
function retryHint(fenBefore, uci, san, reply, base) {
  var c = new Chess(fenBefore); c.move(uciToMove(uci));
  var answer = sanOf(c.fen(), reply.pv[0]), how = null, now = Math.round(100 - winPct(reply));
  try { how = punishHow(fenBefore, uci, reply.pv); } catch (e) {}
  var text = reply.mate !== null && reply.mate > 0 ? "<b>" + esc(san) + "</b> allows a forced checkmate" + (answer ? ", starting with <b>" + esc(answer) + "</b>." : ".")
    : how ? "<b>" + esc(san) + "</b>: " + esc(how.text) + (answer && how.text.indexOf(answer) < 0 ? " They answer <b>" + esc(answer) + "</b>." : "")
    : answer ? "<b>" + esc(san) + "</b> runs into <b>" + esc(answer) + "</b>." : "<b>" + esc(san) + "</b> is not it.";
  return text + " That leaves you about " + now + "% to win; the best move keeps about " + base + "%.";
}
async function retryMove(move) {
  var G = state.game, R = G ? G.retry : null; if (!R || R.status !== "ask") return;
  var g = G.meta, i = R.ply, m = R.m, flip = g.color === "black", base = G.report.wp[i];
  var uci = move.from + move.to + (move.promotion || ""), same = function (a, b) { return a.slice(0, 4) === b.slice(0, 4) && (a[4] || "q") === (b[4] || "q"); };
  var playedUci = G.moves[i].from + G.moves[i].to + (G.moves[i].promotion || "");
  var made = R.t.chess.move(move); if (!made) return;
  R.last = move; R.status = "checking"; R.note = ""; R.hint = "";
  renderGame(); moveSound(made.san);
  var gone = function () { return state.game !== G || G.retry !== R; };       // you left this retry while the engine was thinking
  var right = false, exact = same(uci, m.best), note = "Not that one. Try again.", hint = "";
  if (exact || R.t.chess.in_checkmate()) right = true;
  else if (same(uci, playedUci)) note = "That’s the move you played in the game. Try another.";
  else {
    try {       // another move can be just as good: ask the engine
      var eng = await getEngine(), r = await eng.analyse(R.t.chess.fen(), 400);
      if (gone()) return;
      right = base - (100 - winPct(r)) <= 6;
      if (!right) hint = retryHint(G.fens[i], uci, made.san, r, base);
    } catch (e) { note = "Not the engine’s first choice. Try again."; }
  }
  if (gone()) return;
  if (right) { R.status = "right"; R.exact = exact; G.seen[i] = true; sfx("right"); }
  else {
    sfx("wrong");
    await sleep(350);
    if (gone()) return;
    R.tries++; R.note = note; R.hint = hint; R.status = "ask"; R.last = null; R.t = { chess: new Chess(G.fens[i]), sel: null };
  }
  renderGame();
  if (right && R.last) burst(R.last.to, flip);
}
