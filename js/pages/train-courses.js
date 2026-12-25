"use strict";
/* ---------- train: opening courses (learn with arrows, then repeat from memory) ---------- */
var coursePick = { color: "w" };
function lineKey(course, i) { return "c:" + course.id + ":" + i; }
function lineState(course, i) {            // "new", "due" (learned, time to repeat) or "learned"
  var pr = state.progress[lineKey(course, i)];
  if (!pr) return "new";
  return pr[0] < 1 || pr[1] <= nowSec() ? "due" : "learned";
}
function courseCounts(course) {
  var c = { learned: 0, due: 0, mastered: 0, total: course.lines.length };
  course.lines.forEach(function (l, i) {
    var s = lineState(course, i), pr = state.progress[lineKey(course, i)];
    if (s !== "new") c.learned++; if (s === "due") c.due++; if (pr && pr[0] >= 3) c.mastered++;        // mastered: repeated cleanly three times
  });
  return c;
}
var METERS = [["Positional", "Tactical"], ["Defensive", "Aggressive"], ["Simple", "Theory-heavy"]];
var thumbCache = {};
function courseThumb(c) {                  // small picture of the opening's starting position, from your side of the board
  if (!thumbCache[c.id]) {
    var ch = new Chess(); c.key.split(" ").forEach(function (san) { ch.move(san, { sloppy: true }); });
    thumbCache[c.id] = boardSvg(ch.fen(), c.color === "b", { plain: true });
  }
  return thumbCache[c.id];
}
function metersHtml(c) {
  return '<div class="meters">' + METERS.map(function (m, k) {
    var v = c.style[k];
    return '<div class="meter"><span class="' + (v <= 2 ? "on" : "") + '">' + m[0] + '</span><span class="track"><i style="left:' + (v - 1) * 25 + '%"></i></span><span class="hi' + (v >= 4 ? " on" : "") + '">' + m[1] + '</span></div>';
  }).join("") + '</div>';
}
function coursesCard() {
  var list = COURSES.filter(function (c) { return c.color === coursePick.color; });
  return '<p class="muted">Learn an opening line by line: first with arrows showing every move, then again from memory.</p>' +
    '<div class="seg" id="ccolor"><button data-c="w" aria-pressed="' + (coursePick.color === "w") + '">For White</button><button data-c="b" aria-pressed="' + (coursePick.color === "b") + '">For Black</button></div>' +
    '<ul class="ccards" id="clist">' + list.map(function (c) {
      var k = courseCounts(c);
      return '<li><button class="ccard" data-id="' + c.id + '"><div class="ccard-top"><div class="thumb">' + courseThumb(c) + '</div>' +
        '<div><div class="ccard-name">' + esc(c.name) + '</div><div class="side"><i class="' + c.color + '"></i>' + (c.color === "w" ? "White" : "Black") + '</div>' +
        '<div class="ccard-about">' + esc(c.about) + '</div></div></div>' + metersHtml(c) +
        '<div class="ccard-prog"><span><b>' + k.learned + '/' + k.total + '</b> learned</span><span>' +
        (k.due ? '<b>' + k.due + '</b> to repeat' : k.mastered ? '<b>' + k.mastered + '</b> mastered' : plural(k.total, "line") + ' total') + '</span></div>' +
        '<div class="bar"><i style="width:' + k.learned / k.total * 100 + '%"></i></div></button></li>';
    }).join("") + '</ul>';
}
function bindCoursesCard() {
  $("#ccolor").onclick = function (e) { var b = e.target.closest("button"); if (b) { coursePick.color = b.dataset.c; redrawFrom(b, renderTrain); } };
  $("#clist").onclick = function (e) { var b = e.target.closest("button"); if (b) openCourse(b.dataset.id); };
}
function openCourse(id) {
  var course = COURSES.filter(function (c) { return c.id === id; })[0]; if (!course) return;
  state.train = { mode: "courseHome", course: course }; render(); window.scrollTo(0, 0);
}
function nextLine(course) {                // what to do next: repeat a due line first, otherwise the first new one
  for (var i = 0; i < course.lines.length; i++) if (lineState(course, i) === "due") return i;
  for (i = 0; i < course.lines.length; i++) if (lineState(course, i) === "new") return i;
  return -1;
}
function renderCourseHome() {
  var T = state.train, c = T.course, next = nextLine(c), now = nowSec();
  view.className = "view"; view.innerHTML = '<div class="g-head"><div><button class="back" id="back">‹ Train</button><h1 style="margin-top:2px">' + esc(c.name) + '</h1>' +
    '<div class="muted">You play ' + (c.color === "w" ? "White" : "Black") + '. ' + esc(c.about) + '</div></div></div>' + metersHtml(c) +
    (next >= 0 ? '<button class="btn wide" id="cont">' + (lineState(c, next) === "due" ? "Repeat: " : "Learn: ") + esc(c.lines[next].n) + '</button>'
      : '<p class="note">Every line here is learned. They will come back for a repeat one by one; you can also tap any line to practise it now.</p>') +
    challengeCard(c) +
    '<h2>Lines</h2><ul class="rows" id="lines">' + c.lines.map(function (l, i) {
      var s = lineState(c, i), pr = state.progress[lineKey(c, i)], label;
      if (s === "new") label = "New";
      else if (s === "due") label = "Repeat now";
      else { var days = Math.max(1, Math.round((pr[1] - now) / 86400)); label = "Learned, repeat in " + plural(days, "day"); }
      return '<li><button class="row" data-i="' + i + '"><div class="row-top"><span class="name">' + (i + 1) + '. ' + esc(l.n) + '</span>' +
        '<span class="small" style="white-space:nowrap;color:var(--' + (s === "learned" ? "good" : s === "due" ? "warn" : "muted") + ')">' + label + '</span></div>' +
        '<div class="small muted">' + plural(Math.ceil(l.m.split(" ").length / 2), "move") + '</div></button></li>';
    }).join("") + '</ul>';
  $("#back").onclick = goBack;
  if ($("#cont")) $("#cont").onclick = function () { startLine(c, next); };
  $("#lines").onclick = function (e) { var b = e.target.closest("button"); if (b) startLine(c, +b.dataset.i); };
  if ($("#challenge")) $("#challenge").onclick = function () { startStreak(c); };
}
function challengeCard(c) {
  var left = c.lines.filter(function (l, i) { return lineState(c, i) === "new"; }).length, best = bestStreak(c);
  return '<div class="card"><h2>Challenge</h2>' + (left
    ? '<p class="muted">Learn all ' + c.lines.length + ' lines to unlock it (' + left + ' to go). Then you play the whole opening from memory against lines picked at random, and build a streak.</p>'
    : '<p>Play the whole opening from memory. Your opponent picks a line at random; every line you get right adds 1 to your streak, and one wrong move ends it.</p>' +
      '<p class="muted small">Best streak: <b class="num" style="font-size:17px;color:var(--ink)">×' + best + '</b></p><button class="btn wide" id="challenge">Start the challenge</button>') + '</div>';
}
function startLine(course, i) {
  var line = course.lines[i], ch = new Chess(), moves = [];
  line.m.split(" ").forEach(function (san) { var m = ch.move(san, { sloppy: true }); if (m) moves.push(m); });
  var known = lineState(course, i) !== "new";       // a line you already learned goes straight to the memory test
  state.train = { mode: "course", course: course, index: i, line: line, moves: moves, stage: known ? "test" : "learn", review: known };
  runStage(); window.scrollTo(0, 0);
}
function runStage() {
  var L = state.train;
  L.t = { chess: new Chess(), sel: null }; L.step = 0; L.mistakes = 0; L.hint = false; L.note = ""; L.last = null; L.status = "play";
  render();
  courseOpponent();
}
function myTurn(L) { return (L.step % 2 === 0) === (L.course.color === "w"); }
async function courseOpponent() {          // play the other side's moves until it is your turn again
  var L = state.train;
  while (L.step < L.moves.length && !myTurn(L)) {
    L.status = "opp"; renderCourse();
    await sleep(L.step === 0 ? 450 : 380);
    if (state.train !== L) return;
    var m = L.moves[L.step];
    L.t.chess.move(m); L.last = m; L.step++;
    renderCourse(); slidePiece(m.from, m.to, L.course.color === "b"); moveSound(m.san);
    await sleep(120);
    if (state.train !== L) return;
  }
  if (L.step >= L.moves.length) return stageFinished();
  L.status = "play"; L.t.sel = null; renderCourse();
}
function courseMove(move) {
  var L = state.train, want = L.moves[L.step];
  if (move.from === want.from && move.to === want.to) {
    L.t.chess.move(want); L.last = want; L.step++; L.hint = false; L.note = ""; L.status = "wait";
    renderCourse(); slidePiece(want.from, want.to, L.course.color === "b"); moveSound(want.san);
    if (L.step >= L.moves.length) { setTimeout(function () { if (state.train === L) stageFinished(); }, 450); return; }
    courseOpponent();
  } else {
    sfx("wrong");
    if (L.stage === "learn") L.note = "Follow the arrow.";
    else { if (!L.hint) L.mistakes++; L.hint = true; L.note = "Not that move. The arrow shows the right one."; }
    L.t.sel = null; renderCourse();
  }
}
function stageFinished() {
  var L = state.train, key = lineKey(L.course, L.index), pr = state.progress[key];
  if (L.stage === "learn") { L.status = "learned-with-help"; sfx("right"); }
  else if (L.mistakes === 0) {
    var box = Math.min(TRAIN_DAYS.length, (pr ? pr[0] : 0) + 1);
    state.progress[key] = [box, nowSec() + TRAIN_DAYS[box - 1] * 86400]; saveProgress();
    L.status = "done"; L.days = TRAIN_DAYS[box - 1]; sfx("done");
  } else {
    if (pr) { state.progress[key] = [0, nowSec()]; saveProgress(); }     // a line you knew and forgot is due again
    L.status = "retry";
  }
  renderCourse();
  if (L.status === "done" && L.last) burst(L.last.to, L.course.color === "b");
}
function renderCourse() {
  var L = state.train, c = L.course, flip = c.color === "b", chess = L.t.chess, o = { tints: {} }, fb;
  var whose = slotsBrief(slotsOfChess(chess)); if (whose) o.slots = whose;      // which knight, bishop and rook is which, for an army's portraits; nothing while both sides play the classic pieces
  if (L.last) o.tints[L.last.from] = o.tints[L.last.to] = TINT.last;
  var mine = Math.ceil(L.moves.length / 2), doneMine = c.color === "w" ? Math.ceil(L.step / 2) : Math.floor(L.step / 2);
  if (L.status === "play") {
    var want = L.moves[L.step];
    o = tapMarks(L.t, o);
    if (L.stage === "learn" || L.hint) o.arrow = { from: want.from, to: want.to };
    fb = '<div class="verdict' + (L.note ? " bad" : "") + '">' + (L.note ? esc(L.note) : L.stage === "learn" ? "Play the move the arrow shows" : "Your move, from memory") + '</div>' +
      '<p class="muted small" style="margin-top:6px">Your move ' + (doneMine + 1) + ' of ' + mine + '. Drag the piece, or tap it and then the square.</p>' +
      (L.stage === "learn" ? '<p class="why-text">' + esc(L.line.idea) + '</p>' : '');
  } else if (L.status === "wait") {
    fb = '<div class="verdict">&nbsp;</div>';
  } else if (L.status === "opp") {
    fb = '<div class="verdict">' + (L.step === 0 && c.color === "b" ? "White starts…" : "Your opponent replies…") + '</div>' +
      (L.stage === "learn" ? '<p class="why-text" style="margin-top:6px">' + esc(L.line.idea) + '</p>' : '');
  } else if (L.status === "learned-with-help") {
    fb = '<div class="verdict good">That’s the line</div><p style="margin-top:6px">Now play the same moves again, this time with no arrows.</p>' +
      '<div class="btn-row"><button class="btn" id="test">Play it from memory</button><button class="btn quiet" id="relearn">Show me again</button></div>';
  } else if (L.status === "retry") {
    fb = '<div class="verdict meh">Almost</div><p style="margin-top:6px">You needed the arrow ' + (L.mistakes === 1 ? "once" : L.mistakes + " times") + '. Play it once more to lock it in.</p>' +
      '<div class="btn-row"><button class="btn" id="test">Try again from memory</button><button class="btn quiet" id="relearn">Show me the arrows</button></div>';
  } else {
    var next = nextLine(c);
    fb = '<div class="verdict good">Line learned</div><p style="margin-top:6px">' + esc(L.line.idea) + '</p>' +
      '<p class="muted small">It comes back for a repeat in ' + plural(L.days, "day") + '.</p>' +
      '<div class="btn-row">' + (next >= 0 ? '<button class="btn" id="nextline">' + (lineState(c, next) === "due" ? "Repeat" : "Learn") + ' the next line</button>' : '') +
      '<button class="btn quiet" id="tocourse">Back to the course</button></div>';
  }
  var san = L.moves.slice(0, L.step).map(function (m, k) { return (k % 2 === 0 ? (k / 2 + 1) + ". " : "") + m.san; }).join(" ");
  view.className = "view"; view.innerHTML = '<div class="g-head"><div><button class="back" id="back">‹ ' + esc(c.name) + '</button><div class="who" role="heading" aria-level="1">' + esc(L.line.n) + '</div>' +
    '<div class="small muted">' + (L.stage === "learn" ? "Step 1 of 2: learn it with arrows" : L.review ? "Repeat from memory" : "Step 2 of 2: from memory") + '</div></div></div>' +
    '<div class="board-wrap">' + boardSvg(chess.fen(), flip, o) + '</div>' +
    '<div class="feedback">' + fb + '</div>' +
    (san && (L.stage === "learn" || L.status === "done") ? '<p class="small muted num" style="font-size:15px">' + esc(san) + '</p>' : '');
  view.className = "view split"; pinBoard();      // on wide screens: board on the left (pinned), details on the right
  $("#back").onclick = goBack;
  if ($("#test")) $("#test").onclick = function () { L.stage = "test"; runStage(); };
  if ($("#relearn")) $("#relearn").onclick = function () { L.stage = "learn"; runStage(); };
  if ($("#nextline")) $("#nextline").onclick = function () { startLine(c, nextLine(c)); };
  if ($("#tocourse")) $("#tocourse").onclick = goBack;
  if (L.status === "play") bindBoard(L.t, flip, courseMove);
}

