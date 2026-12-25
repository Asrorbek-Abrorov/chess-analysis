"use strict";
/* ---------- analysis board: move the pieces freely, the engine keeps score ---------- */
// from: null for a fresh board, {id, ply} to start from a position in one of your games, or
// {fen, flip} for a position that belongs to no stored game (the address of the page, or a link from the Telegram bot).
function openAnalysis(from) {
  var c = new Chess(), redo = [], flip = false, title = "Analysis board", g = from && from.id ? gameById(from.id) : null, start = null;
  if (g && c.load_pgn(g.pgn, { sloppy: true })) {
    while (c.history().length > from.ply) redo.push(c.undo());      // the rest of the game stays available with the forward button
    flip = g.color === "black"; title = (g.color === "white" ? "White" : "Black") + " vs " + g.opp;
  } else {
    c = new Chess();
    if (from && from.fen && c.load(from.fen)) {
      flip = !!from.flip;
      try { if (tg && tg.initData) title = "Position from Telegram"; } catch (e) {}
      start = { no: Math.max(1, parseInt(from.fen.split(" ")[5], 10) || 1), white: c.turn() === "w" };      // for numbering the moves
    } else c = new Chess();
    from = null;
  }
  if (state.game) { state.game.closed = true; state.game = null; }
  state.train = { mode: "analysis", t: { chess: c, sel: null }, redo: redo, flip: flip, title: title, showBest: true, ev: null, token: 0, returnGame: from, grades: {}, said: {}, pending: null, threat: null, start: start };
  render(); window.scrollTo(0, 0);
  analysisThink();
}
// Ask the engine about the position on the board: a quick look first, then a deeper one.
async function analysisThink() {
  var A = state.train, c = A.t.chess, fen = c.fen(), token = ++A.token;
  A.ev = null; A.deep = false; A.engineError = ""; A.threat = null;
  if (c.game_over()) return;
  var sign = c.turn() === "w" ? 1 : -1;
  var toWhite = function (r) { return { cp: r.cp === null ? null : r.cp * sign, mate: r.mate === null ? null : r.mate * sign, pv: r.pv }; };
  try {
    var eng = await getEngine();
    if (state.train !== A || A.token !== token) return;
    var quick = await eng.analyse(fen, 350);
    if (state.train !== A || A.token !== token) return;
    A.ev = toWhite(quick); analysisGrade(); renderAnalysis();
    var deep = await eng.analyse(fen, 1600);
    if (state.train !== A || A.token !== token) return;
    A.ev = toWhite(deep); A.deep = true; analysisGrade(); renderAnalysis();
  } catch (e) {
    if (state.train === A && A.token === token) { A.engineError = e.message || "The engine isn’t available."; renderAnalysis(); }
  }
}
// Give the move just played a class, by comparing the engine's view before and after it.
function analysisGrade() {
  var A = state.train, p = A.pending, n = A.t.chess.history().length;
  if (!p || p.n !== n || !p.prev || !A.ev) return;
  var before = p.white ? winPct(p.prev) : 100 - winPct(p.prev), after = p.white ? winPct(A.ev) : 100 - winPct(A.ev);
  var grade = A.grades[n] = gradeMove(before, after, (p.prev.pv[0] || "").slice(0, 4) === p.uci.slice(0, 4));
  // The coach's comment on the move, in the same words as a game review.
  var bestSan = sanOf(p.fen, p.prev.pv[0]), text = "";
  try {
    if (grade === "blunder" || grade === "mistake" || grade === "inaccuracy") {
      var s = p.white ? 1 : -1, mateIn = p.prev.mate !== null && p.prev.mate * s > 0 && !(A.ev.mate !== null && A.ev.mate * s > 0) ? Math.abs(p.prev.mate) : 0;
      var ex = explain(p.fen, p.uci, p.prev.pv, A.ev.pv, p.prev, A.ev, p.white, mateIn, bestSan), named = bestSan && ex.why.indexOf(bestSan) >= 0;
      var does = bestSan && !named ? bestDoes(p.fen, p.uci, p.prev.pv, A.ev.pv, p.prev, A.ev, p.white) : "";
      text = esc(ex.why) + (bestSan && !named ? " Better was <b>" + esc(bestSan) + "</b>" + (does ? ", which " + esc(does) : "") + "." : "");
    } else if (grade === "excellent" && bestSan) text = "The engine’s first choice was <b>" + esc(bestSan) + "</b>, and there is next to nothing between them.";
    else if (grade === "good" && bestSan) text = "The engine’s first choice was <b>" + esc(bestSan) + "</b>, but there is little in it.";
  } catch (e) {}
  A.said[n] = text;
}
function analysisMove(move) {
  var A = state.train, c = A.t.chess, prev = A.ev, white = c.turn() === "w", before = c.fen(), m = c.move(move); if (!m) return;
  var n = c.history().length;
  Object.keys(A.grades).forEach(function (k) { if (+k >= n) { delete A.grades[k]; delete A.said[k]; } });      // a new move replaces the old continuation
  A.pending = { n: n, prev: prev, white: white, uci: m.from + m.to + (m.promotion || ""), fen: before };
  A.redo = [];
  analysisThink();                          // clears the old evaluation straight away, then fills in the new one
  renderAnalysis(); moveSound(m.san);
}
function analysisStep(dir, all) {             // back and forward through the moves made so far
  var A = state.train, c = A.t.chess, m = null, moved = false;
  do {
    if (dir < 0) { m = c.undo(); if (m) A.redo.push(m); } else { m = A.redo.length ? c.move(A.redo.pop()) : null; }
    if (m) moved = true;
  } while (all && m);
  if (!moved) return;
  A.t.sel = null;
  analysisThink();
  renderAnalysis();
  if (!all && m !== null) { if (dir > 0) moveSound(m.san); else sfx("move"); }
}
// Put another position on the board: a FEN, or the moves of a game (the board then stands at its last move).
// Returns what was wrong with the text, or "" when the position is on the board.
function analysisSet(text) {
  var A = state.train, raw = String(text || "").trim(), c = new Chess();
  if (!raw) return "Paste a position or the moves of a game first.";
  var fen = legalFen(raw) || (/^\S+(\s+\S+){3}$/.test(raw) && raw.split("/").length === 8 ? legalFen(raw + " 0 1") : ""), from = fen;      // many sites leave the two counters off
  if (fen) c.load(fen);
  else {
    var ok = false, head = "", at = (raw.match(/\[FEN "([^"]+)"\]/) || [])[1];
    if (at) { from = legalFen(at); if (!from) return "That game starts from a position that isn’t legal."; head = '[SetUp "1"]\n[FEN "' + from + '"]\n\n'; }
    // Headers written on one line, and castling written with zeros, are read as well.
    var body = movetext(raw.replace(/\[\w+\s+"[^"]*"\]/g, " ")).replace(/\b0-0-0\b/g, "O-O-O").replace(/\b0-0\b/g, "O-O");
    try { ok = c.load_pgn(head + body, { sloppy: true }) && c.history().length > 0; } catch (e) {}
    if (!ok) return "I can’t read that as a position or as the moves of a game.";
  }
  var turn = from ? from.split(" ")[1] : "w";
  A.t = { chess: c, sel: null }; A.redo = []; A.grades = {}; A.said = {}; A.facts = {}; A.pending = null; A.threat = null; A.win = undefined;
  if (A.returnGame && reviewPushed) A.pushed = true;       // the game's history entry is now the board's: Back leaves through it
  A.title = "Analysis board"; A.returnGame = null;
  A.start = from && from !== new Chess().fen() ? { no: Math.max(1, parseInt(from.split(" ")[5], 10) || 1), white: turn === "w" } : null;
  analysisThink(); renderAnalysis();
  return "";
}
function evalWords(ev) {
  if (ev.mate !== null) return (ev.mate > 0 ? "White" : "Black") + " mates in " + Math.abs(ev.mate);
  var a = Math.abs(ev.cp), side = ev.cp > 0 ? "White" : "Black";
  return a < 30 ? "The position is level" : a < 100 ? side + " is slightly better" : a < 300 ? side + " is clearly better" : side + " is winning";
}
function renderAnalysis() {
  if (holding()) { afterDrag = renderAnalysis; return; }       // don’t redraw the board under a piece that is being held
  var A = state.train, c = A.t.chess, fen = c.fen(), hist = c.history({ verbose: true }), o = tapMarks(A.t, { tints: {} });
  var last = hist.length ? hist[hist.length - 1] : null;
  var whose = slotsBrief(slotsOfChess(c)); if (whose) o.slots = whose;      // which knight, bishop and rook is which, for an army's portraits; nothing while both sides play the classic pieces
  var sans = hist.map(function (m) { return m.san; });
  var g = A.grades[hist.length], bad = g === "blunder" || g === "mistake" || g === "inaccuracy";
  var grade = !last ? "" : c.in_checkmate() ? "mate" : bad ? g : !A.start && isBook(sans, hist.length) ? "book" : g || "";
  if (last) o.tints[last.from] = o.tints[last.to] = grade ? MOVE_CLASS[grade].tint : TINT.last;
  if (grade) o.badge = { sq: last.to, kind: grade };
  if (grade && calloutText(grade)) o.callout = { sq: last.to, kind: grade, text: calloutText(grade) };
  var over = c.in_checkmate() ? (c.turn() === "w" ? "Black" : "White") + " wins by checkmate" : c.in_stalemate() ? "Stalemate: a draw" : c.game_over() ? "Draw" : "";
  var info, note = coachSay(analysisSays(A, hist, grade === "mate" ? "" : grade));      // the coach on the last move, there at once
  if (over) info = '<div class="verdict">' + over + '</div>';
  else if (A.engineError) info = '<div class="note err">' + esc(A.engineError) + '</div>';
  else if (!A.ev) info = '<div class="verdict muted">Thinking…</div><p class="muted small" style="margin-top:6px">' + (c.turn() === "w" ? "White" : "Black") + ' to move.</p>';
  else {
    var best = A.ev.pv[0], line = lineSan(fen, A.ev.pv, 6).join(" "), w = winPct(A.ev);
    if (A.showBest && best) o.arrow = uciToMove(best);
    if (A.threat && A.threat.fen === fen && A.threat.arrows.length) { o.arrow = null; o.arrows = A.threat.arrows; }
    A.win = w;                              // White's chances, kept so the bar stays where it is while the engine thinks
    info = '<div class="verdict"><span class="num">' + evalText(A.ev, 1) + '</span> <span style="font:500 15px var(--ui)">' + evalWords(A.ev) + '</span></div>' +
      '<p class="small" style="margin-top:6px"><span class="muted">' + (c.turn() === "w" ? "White" : "Black") + ' to move. Best line' + (A.deep ? "" : " (still thinking)") + ':</span> <b class="num" style="font-size:16px;font-weight:500">' + esc(line) + '</b></p>' +
      '<div class="ask"><button id="athreat" aria-pressed="' + !!(A.threat && A.threat.fen === fen) + '">What’s the threat?</button></div>' +
      (A.threat && A.threat.fen === fen ? coachSay(A.threat.busy ? THINKING : A.threat.html) : '');
  }
  var first = A.start || { no: 1, white: true }, shift = first.white ? 0 : 1;      // a position from a link may start at any move, with Black to play
  var strip = hist.map(function (m, k) {
    return ((k + shift) % 2 === 0 ? '<span class="no">' + (first.no + (k + shift) / 2) + '.</span>' : k === 0 ? '<span class="no">' + first.no + '…</span>' : '') + '<button disabled class="' + (k === hist.length - 1 ? "cur" : "") + '">' + esc(m.san) + '</button>';
  }).join("") + A.redo.slice().reverse().map(function (m) { return '<button disabled style="opacity:.4">' + esc(m.san) + '</button>'; }).join("");
  var whiteToMove = c.turn() === "w", win = c.in_checkmate() ? (whiteToMove ? 0 : 100) : over ? 50 : A.win === undefined ? 50 : A.win;
  // The pieces taken are counted from the starting position, so a position that was set up shows none.
  var side = function (white) { return hudHtml({ name: white ? "White" : "Black", white: white, fen: A.start ? START_FEN : fen, clock: !over && whiteToMove === white ? "To move" : "", turn: true }); };
  A.pk = A.pk || Date.now();
  paint("analysis:" + A.pk, "view split has-hud", [
    { id: "ghead", cls: "g-head", html: '<div><button class="back" id="back">‹ Back</button><div class="who" role="heading" aria-level="1">' + esc(A.title) + '</div>' +
      '<div class="small muted">Move the pieces for both sides. Drag a piece, or tap it and then its square.</div></div>' },
    { stage: { fen: fen, flip: A.flip, o: o, bar: { win: A.flip ? 100 - win : win, meWhite: !A.flip }, top: side(A.flip), bot: side(!A.flip) } },
    { id: "asay", cls: "gsay", html: note },
    { id: "afeed", cls: "feedback mid", html: info },
    { id: "gnav", cls: "nav", html: '<button data-go="start" aria-label="Back to the start">⏮</button><button data-go="prev" aria-label="Take back a move">◀</button>' +
      '<button data-go="next" aria-label="Forward a move">▶</button><button data-go="end" aria-label="Forward to the end">⏭</button>' },
    { id: "moves", cls: "moves", html: strip || '<span class="muted small" style="padding:5px 2px;font-family:var(--ui)">No moves yet.</span>' },
    { id: "abtns", html: '<div class="btn-row"><button class="btn quiet" id="aflip">Flip the board</button><button class="btn quiet" id="abest">' + (A.showBest ? "Hide" : "Show") + ' the best move</button></div>' +
      '<button class="btn quiet wide" id="anew">Clear the board to the starting position</button>' },
    // a part of its own, drawn again only when the position changes: what you type in it stays
    { id: "aset", cls: "a-set", html: '<label for="afen">Set up a position: paste a FEN, or the moves of a game</label>' +
      '<textarea id="afen" rows="2" spellcheck="false" autocomplete="off" autocapitalize="off">' + esc(fen) + '</textarea>' +
      '<div class="btn-row"><button class="btn quiet" id="aload">Set up</button><button class="btn quiet" id="acopy">Copy the position</button></div>' +
      '<p class="small a-msg" id="amsg" role="status"></p>' }
  ]);
  pinBoard();      // on wide screens: board on the left (pinned), details on the right
  gameAddress();   // the address follows the position
  var cur = $("#moves .cur"), stripEl = $("#moves");
  if (cur) { stripEl.scrollLeft = cur.offsetLeft - stripEl.offsetLeft - stripEl.clientWidth / 2 + cur.clientWidth / 2; stripEl.scrollTop = cur.offsetTop - stripEl.offsetTop - stripEl.clientHeight / 2 + cur.clientHeight / 2; }
  else stripEl.scrollTop = 0;
  $("#back").onclick = goBack;
  $("#gnav").onclick = function (e) { var b = e.target.closest("button"); if (!b) return; var d = b.dataset.go; analysisStep(d === "start" || d === "prev" ? -1 : 1, d === "start" || d === "end"); };
  $("#aflip").onclick = function () { A.flip = !A.flip; renderAnalysis(); };
  $("#abest").onclick = function () { A.showBest = !A.showBest; renderAnalysis(); };
  $("#anew").onclick = function () { A.t = { chess: new Chess(), sel: null }; A.redo = []; A.grades = {}; A.said = {}; A.facts = {}; A.title = "Analysis board"; if (A.returnGame && reviewPushed) A.pushed = true; A.returnGame = null; A.start = null; A.pending = null; analysisThink(); renderAnalysis(); };
  $("#aload").onclick = function () {
    var problem = analysisSet($("#afen").value);
    if (problem) { var m = $("#amsg"); m.textContent = problem; m.className = "small a-msg bad"; $("#afen").focus(); }
  };
  $("#acopy").onclick = function () {
    var m = $("#amsg"), box = $("#afen"), done = function (ok) { m.className = "small a-msg"; m.textContent = ok ? "Copied." : "Select the text above and copy it."; };
    box.value = fen;
    try { navigator.clipboard.writeText(fen).then(function () { done(true); }, function () { box.select(); done(false); }); }
    catch (e) { box.select(); done(false); }
  };
  if ($("#athreat")) $("#athreat").onclick = async function () {
    if (A.threat && A.threat.fen === fen) { A.threat = null; return renderAnalysis(); }
    var T = A.threat = { fen: fen, busy: true, html: "", arrows: [] }; renderAnalysis();
    try {
      var th = await findThreat(await getEngine(), fen, null), line = th.line ? makeFollow(th.line.fen, th.line.pv, th.line.cols) : null;
      T.html = th.html; T.arrows = line ? followArrows(line, 0).concat(th.extra || []) : th.arrows;       // the threat as numbered arrows
    }
    catch (e) { T.html = esc(e.message || "The engine isn’t available right now."); }
    T.busy = false;
    if (state.train === A && A.threat === T) renderAnalysis();
  };
  if (!over) bindBoard(A.t, A.flip, analysisMove); else unbindBoard();
}

