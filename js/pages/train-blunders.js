"use strict";
/* ---------- train: your blunders ---------- */
function startPuzzles() {
  var q = puzzleQueue(), queue = q.due.concat(q.fresh).slice(0, PUZZLES_PER_SESSION);
  if (!queue.length) return renderTrain();
  state.train = { mode: "puzzle", queue: queue, idx: 0, firstTry: 0 };
  getEngine().catch(function () {});       // warm up the engine for checking other good moves
  loadPuzzle(); render(); window.scrollTo(0, 0);
}
function loadPuzzle() {
  var T = state.train, p = T.queue[T.idx], rp = replay(p.g.pgn);
  T.fen = rp.fens[p.m.ply]; T.playedSan = rp.sans[p.m.ply];
  T.playedUci = rp.moves[p.m.ply].from + rp.moves[p.m.ply].to + (rp.moves[p.m.ply].promotion || "");
  T.t = { chess: new Chess(T.fen), sel: null };
  T.status = "ask"; T.tries = 0; T.note = ""; T.exact = false; T.last = null;
}
function gradePuzzle(first) {
  var T = state.train, id = T.queue[T.idx].id, pr = state.progress[id] || [0, 0];
  if (first) { var box = Math.min(TRAIN_DAYS.length, pr[0] + 1); state.progress[id] = [box, nowSec() + TRAIN_DAYS[box - 1] * 86400]; T.firstTry++; }
  else state.progress[id] = [0, nowSec() + 600];
  saveProgress();
}
function renderPuzzle() {
  var T = state.train;
  if (T.status === "done") {
    var left = puzzleQueue(); left = left.due.length + left.fresh.length;
    view.className = "view"; view.innerHTML = '<h1>Session finished</h1><p>You found the better move first time in <b class="num">' + T.firstTry + ' of ' + T.queue.length + '</b> positions.</p>' +
      '<p class="muted">The ones you missed come back in a few minutes; the ones you solved return after ' + plural(TRAIN_DAYS[0], "day") + ', then at longer gaps.</p>' +
      (left ? '<button class="btn wide" id="more">Practise ' + plural(Math.min(PUZZLES_PER_SESSION, left), "more position") + '</button>' : '') +
      '<button class="btn quiet wide" id="home">Back to Train</button>';
    if ($("#more")) $("#more").onclick = startPuzzles;
    $("#home").onclick = goBack;
    return;
  }
  var p = T.queue[T.idx], m = p.m, flip = p.g.color === "black", toMove = T.fen.split(" ")[1] === "w" ? "White" : "Black";
  var no = moveNo(T.fen), o, fb;
  if (T.status === "ask" || T.status === "checking") {
    o = T.status === "ask" ? tapMarks(T.t) : { tints: {} };
    if (T.last) o.tints[T.last.from] = o.tints[T.last.to] = TINT.last;
    fb = T.status === "checking" ? '<div class="verdict">Checking your move…</div>'
      : (T.note ? '<div class="verdict bad">' + esc(T.note) + '</div>' : '<div class="verdict">' + toMove + ' to move</div>') +
        '<p class="muted small" style="margin-top:6px">Drag a piece to its square, or tap the piece and then the square.</p>' +
        '<div class="btn-row"><button class="btn quiet" id="show">Show the answer</button></div>';
  } else {
    var best = uciToMove(m.best);
    if (T.status === "shown") { o = { tints: {}, arrow: best }; o.tints[best.from] = o.tints[best.to] = TINT.good; }
    else { o = { tints: {} }; o.tints[T.last.from] = o.tints[T.last.to] = TINT.good; }
    fb = '<div class="verdict ' + (T.status === "shown" ? "meh" : "good") + '">' +
      (T.status === "shown" ? 'The better move was ' + esc(no + " " + m.bestSan) : T.exact ? 'Correct' : 'That works too') + '</div>' +
      (T.status === "right" && !T.exact ? '<div class="small muted">The engine’s first choice was ' + esc(no + " " + m.bestSan) + '.</div>' : '') +
      (m.why ? '<div class="why-text"><span class="muted">In the game you played ' + esc(T.playedSan) + '.</span> ' + esc(m.why) + '</div>' : '') +
      (m.line ? '<div class="small muted" style="margin-top:4px">Engine line: ' + esc(m.line) + '</div>' : '') +
      '<div class="btn-row"><button class="btn" id="next">' + (T.idx + 1 < T.queue.length ? 'Next position' : 'Finish') + '</button><button class="btn quiet" id="open">Open the game</button></div>' +
      '<button class="btn quiet wide" id="pplay">Play this position against the coach</button>';
  }
  var board = T.status === "shown" ? T.fen : T.t.chess.fen();
  view.className = "view"; view.innerHTML = '<div class="g-head"><div><button class="back" id="back">‹ Train</button><div class="who" role="heading" aria-level="1">Position ' + (T.idx + 1) + ' of ' + T.queue.length + '</div>' +
    '<div class="small muted">You played <b class="num">' + esc(no + " " + T.playedSan) + '</b> here against ' + esc(p.g.opp) + '. It was a ' + (m.kind === "miss" ? "missed chance" : m.kind) + '. Find a better move.</div></div></div>' +
    '<div class="board-wrap">' + boardSvg(board, flip, o) + '</div><div class="feedback">' + fb + '</div>';
  view.className = "view split"; pinBoard();      // on wide screens: board on the left (pinned), details on the right
  $("#back").onclick = goBack;
  if ($("#show")) $("#show").onclick = function () { T.status = "shown"; gradePuzzle(false); renderPuzzle(); };
  if ($("#next")) $("#next").onclick = function () { T.idx++; if (T.idx >= T.queue.length) T.status = "done"; else loadPuzzle(); renderPuzzle(); window.scrollTo(0, 0); };
  if ($("#open")) $("#open").onclick = function () { openGame(p.g.id, m.ply + 1); };
  if ($("#pplay")) $("#pplay").onclick = function () { startPlay({ fen: T.fen, color: p.g.color }); };
  if (T.status === "ask") bindBoard(T.t, flip, puzzleMove);
}
async function puzzleMove(move) {
  var T = state.train, p = T.queue[T.idx], flip = p.g.color === "black";
  var uci = move.from + move.to + (move.promotion || ""), same = function (a, b) { return a.slice(0, 4) === b.slice(0, 4) && (a[4] || "q") === (b[4] || "q"); };
  T.t.chess.move(move); T.last = move; T.status = "checking"; T.note = "";
  renderPuzzle(); slidePiece(move.from, move.to, flip); moveSound(move.san);
  var right = false, exact = same(uci, p.m.best), note = "Not that one. Try again.";
  if (exact || T.t.chess.in_checkmate()) right = true;
  else if (same(uci, T.playedUci)) note = "That’s the move you played in the game. Try another.";
  else {
    try {       // another move can be just as good: ask the engine
      var eng = await getEngine(), r = await eng.analyse(T.t.chess.fen(), 400);
      if (state.train !== T || T.queue[T.idx] !== p) return;
      right = p.base - (100 - winPct(r)) <= 6;
    } catch (e) { note = "Not the engine’s first choice. Try again."; }
  }
  if (state.train !== T) return;
  if (right) { T.status = "right"; T.exact = exact; gradePuzzle(T.tries === 0); sfx("right"); }
  else {
    sfx("wrong");
    await sleep(350);
    if (state.train !== T || T.queue[T.idx] !== p) return;
    T.tries++; T.note = note; T.status = "ask"; T.last = null; T.t = { chess: new Chess(T.fen), sel: null };
  }
  renderPuzzle();
  if (right && T.last) burst(T.last.to, flip);
}

