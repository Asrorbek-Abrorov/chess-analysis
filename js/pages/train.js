"use strict";
/* ---------- train: home ---------- */
function puzzleId(g, ply) { return cloud.key(g.id).slice(2) + "#" + ply; }
function allPuzzles() {
  var out = [];
  analysedGames().forEach(function (x) {
    x.rep.moments.forEach(function (m) { if (m.best) out.push({ id: puzzleId(x.g, m.ply), g: x.g, m: m, base: x.rep.wp[m.ply] }); });
  });
  return out;
}
function puzzleQueue() {
  var now = nowSec(), due = [], fresh = [], learned = 0;
  allPuzzles().forEach(function (p) {
    var pr = state.progress[p.id];
    if (!pr) fresh.push(p); else { if (pr[1] <= now) due.push(p); if (pr[0] >= 3) learned++; }
  });
  due.sort(function (a, b) { return state.progress[a.id][1] - state.progress[b.id][1]; });
  fresh.sort(function (a, b) { return (a.m.kind === b.m.kind ? 0 : a.m.kind === "blunder" ? -1 : 1) || b.g.end - a.g.end; });
  return { due: due, fresh: fresh, learned: learned };
}
var pushTimer = null;
function saveProgress() {
  store.set("train", state.progress);
  clearTimeout(pushTimer); pushTimer = setTimeout(function () { cloud.pushProgress(); }, 2500);
}
var drillPick = { color: "white", family: "" };
function renderTrain() {
  if (state.train && state.train.mode === "puzzle") return renderPuzzle();
  if (state.train && state.train.mode === "drill") return renderDrill();
  if (state.train && state.train.mode === "courseHome") return renderCourseHome();
  if (state.train && state.train.mode === "course") return renderCourse();
  if (state.train && state.train.mode === "analysis") return renderAnalysis();
  if (state.train && state.train.mode === "streak") return renderStreak();
  if (state.train && state.train.mode === "play") return renderPlay();
  var q = puzzleQueue(), ready = q.due.length + q.fresh.length;
  var fams = {};
  state.games.forEach(function (g) { if (!g.local && g.color === drillPick.color && g.family !== "Unknown") fams[g.family] = (fams[g.family] || 0) + 1; });
  var top = Object.keys(fams).sort(function (a, b) { return fams[b] - fams[a]; }).slice(0, 6);
  if (drillPick.family && top.indexOf(drillPick.family) < 0) drillPick.family = "";
  var mine = state.games.filter(function (g) { return !g.local && g.color === drillPick.color; }).length;
  var sub = state.trainTab || "courses";
  var html = '<h1>Train</h1><div class="subtabs" id="subtabs">' +
    [["courses", "Opening courses"], ["blunders", "Your blunders" + (q.due.length ? " (" + q.due.length + ")" : "")], ["opponents", "Real opponents"], ["play", "Play the coach"]]
      .map(function (s) { return '<button data-s="' + s[0] + '" aria-pressed="' + (sub === s[0]) + '">' + s[1] + '</button>'; }).join("") + '</div>';
  if (sub === "courses") html += coursesCard();
  else if (sub === "blunders") html += '<div class="card"><h2>Your blunders</h2>' +
    (ready ? '<p>Each blunder from your analysed games becomes a position to solve: find the move you should have played.</p>' +
      '<p class="muted small">' + q.due.length + ' to repeat now, ' + q.fresh.length + ' new, ' + q.learned + ' learned.</p><button class="btn wide" id="pstart">Practise ' + plural(Math.min(PUZZLES_PER_SESSION, ready), "position") + '</button>'
      : (q.learned || Object.keys(state.progress).some(function (k) { return k.indexOf("c:") !== 0 && k.indexOf("s:") !== 0; }) ? '<p class="muted">Nothing to repeat right now. Solved positions come back after a few days, and new ones appear when you analyse more games.</p>'
        : '<p class="muted">Analyse a few games first (open one from Games, or use the button on the Stats tab). Your blunders will appear here as positions to solve.</p>')) +
    '</div>';
  else if (sub === "play") html += '<div class="card"><h2 class="with-face">' + coachFace() + 'Play the coach</h2>' +
    '<p>A full game against me, at the strength you choose. When it is over I’ll go through it with you move by move.</p>' +
    '<div class="seg" id="pcolor">' + [["white", "White"], ["black", "Black"], ["random", "Random"]].map(function (c) { return '<button data-c="' + c[0] + '" aria-pressed="' + (playPick.color === c[0]) + '">' + c[1] + '</button>'; }).join("") + '</div>' +
    '<div class="pill-list" id="plevel">' + PLAY_LEVELS.map(function (l, k) { return '<button data-l="' + k + '" aria-pressed="' + (playPick.level === k) + '">' + l.name + '</button>'; }).join("") + '</div>' +
    '<p class="muted small">' + PLAY_LEVELS[playPick.level].about + '</p>' +
    '<button class="btn wide" id="pgo">Start the game</button></div>';
  else html += '<div class="card"><h2>Against your real opponents</h2><p>Play your own openings against the moves your Chess.com opponents really chose. Stockfish checks every move you make.</p>' +
    '<div class="seg" id="dcolor"><button data-c="white" aria-pressed="' + (drillPick.color === "white") + '">As White</button><button data-c="black" aria-pressed="' + (drillPick.color === "black") + '">As Black</button></div>' +
    '<div class="pill-list" id="dfam"><button data-f="" aria-pressed="' + (!drillPick.family) + '">Any opening</button>' +
    top.map(function (f) { return '<button data-f="' + esc(f) + '" aria-pressed="' + (drillPick.family === f) + '">' + esc(f) + ' <span class="muted num">' + fams[f] + '</span></button>'; }).join("") + '</div>' +
    (mine ? '' : '<p class="muted small">You have no games as ' + drillPick.color + ' loaded yet, so the engine will choose your opponent’s moves.</p>') +
    '<button class="btn wide" id="dstart">Practise this opening</button></div>';
  view.className = "view"; view.innerHTML = html;
  $("#subtabs").onclick = function (e) {
    var b = e.target.closest("button"); if (!b) return;
    var s = b.dataset.s; state.trainTab = s; render(); window.scrollTo(0, 0);        // render(), so the address follows the tab
    var again = [].filter.call($("#subtabs").querySelectorAll("button"), function (x) { return x.dataset.s === s; })[0]; if (again) again.focus();
  };
  if ($("#clist")) bindCoursesCard();
  if ($("#pstart")) $("#pstart").onclick = startPuzzles;
  if ($("#pgo")) {
    $("#pcolor").onclick = function (e) { var b = e.target.closest("button"); if (b) { playPick.color = b.dataset.c; redrawFrom(b, renderTrain); } };
    $("#plevel").onclick = function (e) { var b = e.target.closest("button"); if (b) { playPick.level = +b.dataset.l; store.set("level", playPick.level); redrawFrom(b, renderTrain); } };
    $("#pgo").onclick = function () { startPlay({ color: playPick.color === "random" ? (Math.random() < 0.5 ? "white" : "black") : playPick.color }); };
  }
  if ($("#dcolor")) {
    $("#dcolor").onclick = function (e) { var b = e.target.closest("button"); if (b) { drillPick.color = b.dataset.c; drillPick.family = ""; redrawFrom(b, renderTrain); } };
    $("#dfam").onclick = function (e) { var b = e.target.closest("button"); if (b) { drillPick.family = b.dataset.f; redrawFrom(b, renderTrain); } };
    $("#dstart").onclick = function () { startDrill(drillPick.color, drillPick.family); };
  }
}

