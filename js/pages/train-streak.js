"use strict";
/* ---------- course challenge: the whole opening from memory, one random line after another ----------
   Unlocked when every line of a course is learned. Your opponent picks a line at random; you must answer
   with the moves you were taught. A full line without a slip adds 1 to your streak. One wrong move ends
   the streak: the right moves are played out for you, then you start again from zero. */
function streakKey(course) { return "s:" + course.id; }
function bestStreak(course) { var p = state.progress[streakKey(course)]; return p ? p[0] : 0; }
var lineCache = {};
function courseLines(course) {             // every line of a course as a list of moves
  if (!lineCache[course.id]) lineCache[course.id] = course.lines.map(function (l) {
    var ch = new Chess(), out = []; l.m.split(" ").forEach(function (san) { var m = ch.move(san, { sloppy: true }); if (m) out.push(m); }); return out;
  });
  return lineCache[course.id];
}
function startStreak(course) {
  state.train = { mode: "streak", course: course, streak: 0, best: bestStreak(course), target: -1, lines: courseLines(course) };
  streakRound();
}
function streakRound() {
  var S = state.train, n = S.lines.length, pick;
  do { pick = Math.floor(Math.random() * n); } while (n > 1 && pick === S.target);      // not the same line twice in a row
  S.target = pick; S.t = { chess: new Chess(), sel: null }; S.seq = []; S.last = null; S.status = "opp"; S.wrong = ""; S.fixing = false; S.note = "";
  render(); window.scrollTo(0, 0);
  streakOpponent();
}
function streakCands(S) {                  // the lines that match the moves played so far
  var out = [];
  S.lines.forEach(function (moves, i) { for (var k = 0; k < S.seq.length; k++) if (!moves[k] || moves[k].san !== S.seq[k]) return; out.push(i); });
  return out;
}
function streakMine(S) { return (S.seq.length % 2 === 0) === (S.course.color === "w"); }
function streakDone(S, cands) { return cands.some(function (i) { return S.lines[i].length === S.seq.length; }); }
async function streakOpponent() {
  var S = state.train;
  while (!streakMine(S)) {
    if (S.fixing) { if (S.seq.length >= S.lines[S.target].length) { S.status = "lost"; return renderStreak(); } }
    else {
      var cands = streakCands(S);
      if (streakDone(S, cands)) return streakWon();
      if (cands.indexOf(S.target) < 0) S.target = cands[Math.floor(Math.random() * cands.length)];
    }
    S.status = "opp"; renderStreak();
    await sleep(S.seq.length === 0 ? 500 : 420);
    if (state.train !== S) return;
    var m = S.t.chess.move(S.lines[S.target][S.seq.length]);
    S.seq.push(m.san); S.last = m;
    renderStreak(); slidePiece(m.from, m.to, S.course.color === "b"); moveSound(m.san);
    await sleep(120);
    if (state.train !== S) return;
  }
  if (S.fixing) { S.status = S.seq.length >= S.lines[S.target].length ? "lost" : "fix"; S.t.sel = null; return renderStreak(); }
  if (streakDone(S, streakCands(S))) return streakWon();
  S.status = "play"; S.t.sel = null; renderStreak();
}
function streakMove(move) {
  var S = state.train, k = S.seq.length;
  // Any move that one of the taught lines plays in this position is right.
  var ok = streakCands(S).filter(function (i) { var w = S.lines[i][k]; return w && w.from === move.from && w.to === move.to; });
  if (!ok.length) return streakLost(move);
  if (ok.indexOf(S.target) < 0) S.target = ok[Math.floor(Math.random() * ok.length)];
  var m = S.t.chess.move(S.lines[S.target][k]);
  S.seq.push(m.san); S.last = m; S.status = "wait";
  renderStreak(); slidePiece(m.from, m.to, S.course.color === "b"); moveSound(m.san);
  if (streakDone(S, streakCands(S))) setTimeout(function () { if (state.train === S) streakWon(); }, 450);
  else streakOpponent();
}
function streakWon() {
  var S = state.train;
  S.streak++; S.status = "won";
  if (S.streak > S.best) { S.best = S.streak; state.progress[streakKey(S.course)] = [S.best, nowSec()]; saveProgress(); }
  sfx("done"); renderStreak();
  if (S.last) burst(S.last.to, S.course.color === "b");
  setTimeout(function () { if (state.train === S && S.status === "won") streakRound(); }, 1700);
}
// A wrong move ends the streak. The rest of the line is then shown with arrows, and you play it yourself.
function streakLost(move) {
  var S = state.train, cands = streakCands(S);
  if (cands.indexOf(S.target) < 0) S.target = cands[0];
  S.wrong = move.san; S.ended = S.streak; S.streak = 0; S.fixing = true; S.status = "fix"; S.note = ""; S.t.sel = null;
  sfx("wrong"); renderStreak();
}
function streakFixMove(move) {             // while fixing, only the move under the arrow is accepted
  var S = state.train, want = S.lines[S.target][S.seq.length];
  if (move.from !== want.from || move.to !== want.to) { sfx("wrong"); S.note = "Follow the arrow."; S.t.sel = null; return renderStreak(); }
  var m = S.t.chess.move(want);
  S.seq.push(m.san); S.last = m; S.note = ""; S.status = "wait";
  renderStreak(); slidePiece(m.from, m.to, S.course.color === "b"); moveSound(m.san);
  if (S.seq.length >= S.lines[S.target].length) setTimeout(function () { if (state.train === S) { S.status = "lost"; renderStreak(); } }, 450);
  else streakOpponent();
}
function renderStreak() {
  var S = state.train, c = S.course, flip = c.color === "b", o = { tints: {} }, line = c.lines[S.target], fb;
  var whose = slotsBrief(slotsOfChess(S.t.chess)); if (whose) o.slots = whose;      // which knight, bishop and rook is which, for an army's portraits; nothing while both sides play the classic pieces
  if (S.last) o.tints[S.last.from] = o.tints[S.last.to] = S.status === "won" ? TINT.good : TINT.last;
  var want = S.lines[S.target][S.seq.length];
  var counter = '<div class="streak"><div><div class="small muted">Streak</div><div class="streak-num' + (S.status === "won" ? " up" : "") + '">×' + S.streak + '</div></div>' +
    '<div style="text-align:right"><div class="small muted">Best</div><div class="streak-best">×' + S.best + '</div></div></div>';
  if (S.status === "play") {
    o = tapMarks(S.t, o);
    fb = '<div class="verdict">Your move</div><p class="muted small" style="margin-top:6px">No arrows here. Play the move you learned for this position.</p>';
  } else if (S.status === "opp") fb = '<div class="verdict">' + (S.seq.length === 0 && c.color === "b" ? "White starts…" : S.seq.length === 0 ? "Get ready…" : "Your opponent replies…") + '</div>';
  else if (S.status === "wait") fb = '<div class="verdict">&nbsp;</div>';
  else if (S.status === "won") fb = '<div class="verdict good">+1</div><p style="margin-top:6px">' + esc(line.n) + '</p><p class="muted small">Next line coming…</p>';
  else if (S.status === "fix") {
    o = tapMarks(S.t, o); o.arrow = { from: want.from, to: want.to };
    fb = '<div class="verdict bad">' + (S.note ? esc(S.note) : 'Not ' + esc(S.wrong)) + '</div><p style="margin-top:6px">This was <b>' + esc(line.n) + '</b>. Play the moves the arrows show to see how the line goes.</p><p class="why-text">' + esc(line.idea) + '</p>';
  } else {
    fb = '<div class="verdict meh">Streak ended at ×' + S.ended + '</div><p style="margin-top:6px">The line was <b>' + esc(line.n) + '</b>.</p><p class="why-text">' + esc(line.idea) + '</p>' +
      '<div class="btn-row"><button class="btn" id="again">Start again</button><button class="btn quiet" id="tocourse">Back to the course</button></div>';
  }
  view.className = "view"; view.innerHTML = '<div class="g-head"><div><button class="back" id="back">‹ ' + esc(c.name) + '</button><div class="who" role="heading" aria-level="1">Challenge</div>' +
    '<div class="small muted">Your opponent picks one of the ' + c.lines.length + ' lines at random. Every line you play right adds 1.</div></div></div>' +
    '<div class="board-wrap">' + boardSvg(S.t.chess.fen(), flip, o) + '</div>' + counter + '<div class="feedback">' + fb + '</div>';
  view.className = "view split"; pinBoard();      // on wide screens: board on the left (pinned), details on the right
  $("#back").onclick = goBack;
  if ($("#again")) $("#again").onclick = streakRound;
  if ($("#tocourse")) $("#tocourse").onclick = goBack;
  if (S.status === "play") bindBoard(S.t, flip, streakMove);
  if (S.status === "fix") bindBoard(S.t, flip, streakFixMove);
}

