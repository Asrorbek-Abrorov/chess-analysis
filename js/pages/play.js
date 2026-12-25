"use strict";
/* ---------- play against the coach ----------
   A full game against the engine at a chosen strength: from the start, or from any position of a game or
   puzzle. A finished game is saved like a pasted one, so it opens in the normal review. */
var PLAY_LEVELS = [
  { name: "Beginner", skill: 0, go: "depth 1", about: "Plays quickly and misses a lot. Good for practising how to win a won game." },
  { name: "Casual", skill: 3, go: "depth 3", about: "Sees simple threats, but leaves pieces hanging now and then." },
  { name: "Club", skill: 8, go: "depth 6", about: "Solid moves and few gifts. You have to earn your chances." },
  { name: "Strong", skill: 14, go: "depth 10", about: "Punishes most mistakes. A serious test." },
  { name: "Full strength", skill: 20, go: "movetime 900", about: "Stockfish with nothing held back. Nobody beats this; play it to see how your mistakes get punished." }
];
var playPick = { color: "white", level: Math.max(0, Math.min(PLAY_LEVELS.length - 1, +store.get("level", 1) || 0)) };
// o: {color: the side you play, fen: where to start (left out for a new game), from: {id, ply} when it came from one of your games}
function startPlay(o) {
  var c = o.fen ? new Chess(o.fen) : new Chess();
  if (state.game) { state.game.closed = true; state.game = null; }
  if (state.train) state.train.closed = true;
  state.train = { mode: "play", t: { chess: c, sel: null }, color: o.color, level: PLAY_LEVELS[playPick.level], status: "you", last: null, hint: null, hintBusy: false,
    result: "", resigned: false, sure: false, error: "", returnGame: o.from || null, fresh: !o.fen, startNo: +c.fen().split(" ")[5], startWhite: c.turn() === "w" };
  getEngine().catch(function () {});
  render(); window.scrollTo(0, 0); sfx("start");
  playNext();
}
function playMine(P) { return (P.t.chess.turn() === "w") === (P.color === "white"); }
function playNext() {                  // whose turn is it now?
  var P = state.train;
  if (P.t.chess.game_over()) return playOver();
  if (playMine(P)) { P.status = "you"; P.t.sel = null; renderPlay(); }
  else coachMove(false);
}
async function coachMove(drawn) {
  var P = state.train, c = P.t.chess, started = Date.now(), uci = "";
  P.status = "coach"; P.hint = null; P.sure = false;
  if (!drawn) renderPlay();
  try { uci = await (await getEngine()).play(c.fen(), P.level); } catch (e) { P.error = e.message || "The engine isn’t available."; }
  if (state.train !== P || P.status !== "coach") return;
  if (Date.now() - started < 550) await sleep(550 - (Date.now() - started));      // never instant: a move needs a moment to register
  if (state.train !== P || P.status !== "coach") return;
  var m = uci ? c.move(uciToMove(uci)) : null;
  if (!m) { P.status = "stuck"; return renderPlay(); }
  P.last = m; P.error = "";
  P.status = c.game_over() ? "wait" : "you"; P.t.sel = null;
  renderPlay(); moveSound(m.san);
  if (c.game_over()) setTimeout(function () { if (state.train === P) playOver(); }, 500);
}
function playMove(move) {
  var P = state.train, c = P.t.chess, m = c.move(move); if (!m) return;
  P.last = m; P.hint = null; P.sure = false;
  P.status = c.game_over() ? "wait" : "coach";
  renderPlay(); moveSound(m.san);
  if (c.game_over()) setTimeout(function () { if (state.train === P) playOver(); }, 500);
  else coachMove(true);
}
function playOver() {
  var P = state.train, c = P.t.chess;
  P.result = P.resigned ? "loss" : c.in_checkmate() ? (playMine(P) ? "loss" : "win") : "draw";
  P.status = "over"; P.hint = null;
  sfx(P.result === "win" ? "done" : P.result === "loss" ? "wrong" : "right");
  renderPlay();
  if (P.result === "win" && P.last) burst(P.last.to, P.color === "black");
}
function playUndo() {                       // take back your last move (and the coach's answer to it)
  var P = state.train, c = P.t.chess; if (P.status !== "you") return;
  var m; do { m = c.undo(); } while (m && !playMine(P));
  var h = c.history({ verbose: true }); P.last = h.length ? h[h.length - 1] : null; P.hint = null; P.sure = false;
  sfx("move"); playNext();
}
async function playHint() {
  var P = state.train, fen = P.t.chess.fen(); if (P.status !== "you" || P.hintBusy) return;
  if (P.hint) { P.hint = null; return renderPlay(); }
  P.hintBusy = true; renderPlay();
  try { var r = await (await getEngine()).analyse(fen, 500); if (state.train === P && P.t.chess.fen() === fen && r.pv[0]) P.hint = uciToMove(r.pv[0]); } catch (e) {}
  P.hintBusy = false;
  if (state.train === P) { renderPlay(); sfx("tick"); }
}
function playReview() {                     // keep the game and open it in the review, like a pasted game
  var P = state.train, c = P.t.chess;
  var g = { id: "play:" + Date.now(), end: nowSec(), color: P.color, code: "", result: P.result, local: 1, opp: "the coach (" + P.level.name.toLowerCase() + ")",
    ur: 0, or: 0, tc: "against the coach", tcs: "", opening: "Game against the coach", family: "Unknown", pgn: movetext(c.pgn()), clk: [] };
  state.games.unshift(g); saveGames(); openGame(g.id);
}
// Which knight, bishop and rook is which, for an army's portraits; nothing while both sides play the classic
// pieces. A game played on from a position of one of your games keeps the faces its review showed: the pieces
// are followed through that game's moves first (it is read once, and used only if it does lead to the position
// this game started from), then through the moves made here. Any other game starts from its own first position.
function playSlots(P) {
  var c = P.t.chess, from = P.returnGame, g, rp, head;
  if (!armyThemed()) return undefined;
  if (from && P.past === undefined) {
    g = gameById(from.id); rp = g ? replay(g.pgn) : null; head = c.header();
    P.past = rp && rp.fens[from.ply] && rp.fens[from.ply].split(" ")[0] === (head && head.FEN ? head.FEN : SLOT_FEN).split(" ")[0] ? { fen: rp.fens[0], moves: rp.moves.slice(0, from.ply) } : null;
  }
  return P.past ? boardSlots(P.past.fen, P.past.moves, P.past.moves.length, c.history({ verbose: true })) : slotsBrief(slotsOfChess(c));
}
function renderPlay() {
  if (holding()) { afterDrag = renderPlay; return; }           // don’t redraw the board under a piece that is being held
  var P = state.train, c = P.t.chess, flip = P.color === "black", o = { tints: {} }, hist = c.history({ verbose: true }), n = hist.length, say, verdict = "", btns;
  if (P.last) o.tints[P.last.from] = o.tints[P.last.to] = TINT.last;
  if (P.last && c.in_checkmate()) { o.badge = { sq: P.last.to, kind: "mate" }; o.callout = { sq: P.last.to, kind: "mate", text: calloutText("mate") }; }
  if (P.status === "you") { o = tapMarks(P.t, o); if (P.hint) o.arrow = P.hint; }
  var whose = playSlots(P); if (whose) o.slots = whose;
  var last = P.last ? "<b>" + esc(P.last.san) + "</b>" : "";
  if (P.status === "over") {
    var how = c.in_stalemate() ? " by stalemate" : c.in_threefold_repetition() ? " by repetition" : c.insufficient_material() ? ": there isn’t enough left to give mate" : "";
    verdict = '<div class="verdict ' + { win: "good", loss: "bad", draw: "meh" }[P.result] + '">' + { win: "You won", loss: P.resigned ? "You resigned" : "You lost", draw: "Draw" }[P.result] + '</div>';
    say = P.result === "win" ? pick(n, ["Checkmate. Well played!", "That’s mate. A good win.", "Checkmate, and deserved."])
      : P.result === "loss" ? (P.resigned ? "Fair enough. Shall we look at where it turned?" : pick(n, ["Checkmate. Good game. Let’s look at where it turned.", "That’s mate. Let’s go through it together."]))
      : "A draw" + how + ". Well fought.";
    btns = '<div class="btn-row">' + (n >= 4 ? '<button class="btn" id="preview">Review this game</button>' : '') + '<button class="btn' + (n >= 4 ? " quiet" : "") + '" id="pagain">Play again</button></div>';
  } else {
    if (P.status === "stuck") say = esc(P.error || "I couldn’t find a move.") + ' <button class="link" id="pretry">Try again</button>';
    else if (P.status !== "you" || P.hintBusy) say = THINKING;
    else if (P.hint) say = "Look at the move the arrow shows.";
    else if (P.last && (P.last.color === "w") !== (P.color === "white")) say = pick(n, ["I played ", "My move: ", "I answered with "]) + last + "." + (c.in_check() ? " Check." : "") + " Your move.";
    else say = n === 0 && P.fresh ? "Good luck! You have White, so the first move is yours." : "Your move.";
    btns = '<div class="btn-row"><button class="btn quiet" id="phint"' + (P.status === "you" ? "" : " disabled") + '>' + (P.hint ? "Hide the hint" : "Hint") + '</button>' +
      '<button class="btn quiet" id="pundo"' + (P.status === "you" && hist.some(function (m) { return (m.color === "w") === (P.color === "white"); }) ? "" : " disabled") + '>Take back</button>' +
      '<button class="btn quiet" id="presign">' + (P.sure ? "Really resign?" : "Resign") + '</button></div>';
  }
  var strip = hist.map(function (m, k) {
    var ply = k + (P.startWhite ? 0 : 1), no = P.startNo + Math.floor(ply / 2);
    return (ply % 2 === 0 ? '<span class="no">' + no + '.</span>' : k === 0 ? '<span class="no">' + no + '…</span>' : '') + '<button disabled class="' + (k === n - 1 ? "cur" : "") + '">' + esc(m.san) + '</button>';
  }).join("");
  var whiteToMove = c.turn() === "w", meW = P.color === "white", live = P.status !== "over";
  var bar = function (white) {
    return hudHtml({ name: white === meW ? state.user || "You" : "Coach · " + P.level.name.toLowerCase(), white: white, fen: c.fen(), clock: live && whiteToMove === white ? (white === meW ? "Your move" : "Thinking") : "", turn: true });
  };
  P.pk = P.pk || Date.now();
  paint("play:" + P.pk, "view split has-hud", [
    { id: "ghead", cls: "g-head", html: '<div><button class="back" id="back">‹ Back</button><div class="who" role="heading" aria-level="1">You against the coach</div>' +
      '<div class="small muted">You are ' + (P.color === "white" ? "White" : "Black") + '. Level: ' + P.level.name.toLowerCase() + '.</div></div>' },
    { stage: { fen: c.fen(), flip: flip, o: o, bar: null, top: bar(!meW), bot: bar(meW) } },
    { id: "pfeed", cls: "feedback short", html: verdict + coachSay(say) },
    { id: "pbtns", html: btns },
    { id: "moves", cls: "moves", html: strip || '<span class="muted small" style="padding:5px 2px;font-family:var(--ui)">No moves yet.</span>' }
  ]);
  pinBoard();      // on wide screens: board on the left (pinned), details on the right
  var cur = $("#moves .cur"), stripEl = $("#moves");
  if (cur) stripEl.scrollLeft = cur.offsetLeft - stripEl.offsetLeft - stripEl.clientWidth / 2 + cur.clientWidth / 2;
  $("#back").onclick = goBack;
  if ($("#phint")) $("#phint").onclick = playHint;
  if ($("#pundo")) $("#pundo").onclick = playUndo;
  if ($("#presign")) $("#presign").onclick = function () { if (!P.sure) { P.sure = true; return renderPlay(); } P.resigned = true; playOver(); };
  if ($("#pretry")) $("#pretry").onclick = function () { coachMove(false); };
  if ($("#preview")) $("#preview").onclick = playReview;
  if ($("#pagain")) $("#pagain").onclick = function () { startPlay({ color: P.color }); };
  if (P.status === "you") bindBoard(P.t, flip, playMove); else unbindBoard();
}

