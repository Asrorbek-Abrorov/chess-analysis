"use strict";
/* ---------- scout an opponent ---------- */
var SCOUT_MONTHS = 2, SCOUT_GAMES = 5, SCOUT_LIST = 12;
function renderScout() {
  var S = state.scout || {};
  var html = '<h1>Scout an opponent</h1><p class="muted">Look up any Chess.com player before you play them: what they open with, where they score badly, and how they lose.</p>' +
    '<div class="field"><input type="text" id="sname" placeholder="Their Chess.com username" aria-label="Their Chess.com username" autocapitalize="none" autocomplete="off" spellcheck="false" value="' + esc(S.name || "") + '">' +
    '<button class="btn" id="sgo"' + (S.loading ? " disabled" : "") + '>' + (S.loading ? "Loading…" : "Look up") + '</button></div>' +
    (S.error ? '<div class="note err" role="alert">' + esc(S.error) + '</div>' : '');
  if (S.games) {
    var games = S.games, n = games.length;
    if (!n) html += '<p class="muted">' + esc(S.name) + ' has no standard games in the last ' + SCOUT_MONTHS + ' months.</p>';
    else {
      var c = function (f) { return games.filter(f).length; }, w = c(function (g) { return g.result === "win"; }), d = c(function (g) { return g.result === "draw"; }), l = n - w - d;
      var ratings = {}; games.slice().reverse().forEach(function (g) { if (g.ur) ratings[g.tc] = g.ur; });
      var rtext = Object.keys(ratings).map(function (t) { return t + " " + ratings[t]; }).join(", ");
      html += '<h2>' + esc(S.name) + '</h2><p class="muted">' + plural(n, "game") + ' in the last ' + SCOUT_MONTHS + ' months' + (rtext ? '. Ratings: <span class="num">' + esc(rtext) + '</span>' : '') + '.</p>' +
        wdlBar(w, d, l) + '<p><b class="num" style="font-size:19px">' + pct(w, n) + '</b> won, ' + pct(d, n) + ' drawn, ' + pct(l, n) + ' lost</p>';
      var h2h = state.games.filter(function (g) { return !g.local && g.opp.toLowerCase() === S.name.toLowerCase(); });
      if (h2h.length) {
        var hw = h2h.filter(function (g) { return g.result === "win"; }).length, hd = h2h.filter(function (g) { return g.result === "draw"; }).length;
        html += '<p>Your record against them: <b>' + hw + ' won, ' + hd + ' drawn, ' + (h2h.length - hw - hd) + ' lost</b>.</p>';
      }
      var hints = [];
      [["white", "When they have White"], ["black", "When they have Black"]].forEach(function (p) {
        var rows = byFamily(games, p[0]); if (!rows.length) return;
        html += '<h2>' + p[1] + '</h2><ul class="rows">' + rows.slice(0, 4).map(function (r) { return familyRow(r, false); }).join("") + '</ul>';
        var solid = rows.filter(function (r) { return r.n >= 3; });
        if (solid.length >= 2) {
          var worst = solid.slice().sort(function (a, b) { return familyScore(a) - familyScore(b); })[0];
          hints.push("With " + (p[0] === "white" ? "White" : "Black") + " they do worst in the " + esc(worst.family) + " (" + pct(worst.win, worst.n) + " wins in " + plural(worst.n, "game") + ").");
        }
      });
      var le = lossEnds(games);
      if (le.losses >= 4) {
        var topEnd = Object.keys(le.ends).sort(function (a, b) { return le.ends[b] - le.ends[a]; })[0];
        hints.push(pct(le.ends[topEnd], le.losses) + " of their losses come by " + (END_NAMES[topEnd] || topEnd) + "." +
          (topEnd === "timeout" && le.ends[topEnd] / le.losses >= 0.35 ? " They get into time trouble: keep the position complicated and your own clock healthy." : ""));
      }
      if (hints.length) html += '<h2>What to aim for</h2>' + hints.map(function (h) { return '<p>' + h + '</p>'; }).join("");
      html += '<h2>How they play each phase</h2>';
      if (S.phase) {
        var ph = S.phase, rowsP = [["Opening", ph.o], ["Middlegame", ph.m], ["Endgame", ph.e]].filter(function (r) { return r[1] !== null; });
        html += '<p class="muted">From their last ' + plural(ph.games, "game") + ': ' + ph.blunders.toFixed(1) + ' blunders a game.</p><ul class="rows">' + rowsP.map(function (r) {
          return '<li class="row"><div class="row-top"><span class="name">' + r[0] + '</span><span class="val">' + Math.round(r[1]) + '%</span></div><div class="bar"><i style="width:' + r[1] + '%"></i></div></li>';
        }).join("") + '</ul>';
        if (rowsP.length >= 2) html += '<div class="note">Their weakest phase is the ' + rowsP.slice().sort(function (a, b) { return a[1] - b[1]; })[0][0].toLowerCase() + '.</div>';
      } else if (S.analysing) html += '<p class="small muted" id="stext">Analysing their games… Keep this screen open.</p><div class="progress"><i id="sbar" style="width:' + (S.progress || 0) * 100 + '%"></i></div>';
      else html += (S.phaseError ? '<div class="note err">' + esc(S.phaseError) + '</div>' : '') +
        '<p class="muted">Run the engine over their latest games to see their accuracy in the opening, middlegame and endgame.</p><button class="btn wide" id="sdeep">Analyse their last ' + Math.min(SCOUT_GAMES, n) + ' games</button>';
      html += '<h2 class="with-face">' + coachFace() + 'Go through their games</h2><p class="muted">Open one and I’ll comment on every move, from ' + esc(S.name) + '’s side of the board.</p>' +
        '<ul class="gp-list ui-card" id="sgames">' + games.slice(0, SCOUT_LIST).map(gameRow).join("") + '</ul>';
    }
  }
  view.className = "view"; view.innerHTML = html;
  pageAddress();
  var input = $("#sname");
  $("#sgo").onclick = function () { scoutLookup(input.value); };
  input.onkeydown = function (e) { if (e.key === "Enter") scoutLookup(input.value); };
  if ($("#sdeep")) $("#sdeep").onclick = scoutAnalyse;
  if ($("#sgames")) $("#sgames").onclick = function (e) {
    var b = e.target.closest("button"), g = b ? S.games.filter(function (x) { return x.id === b.dataset.id; })[0] : null;
    if (g) openGuest(g, S.name);
  };
}
// Open a game of the player you are scouting in the review. It is not added to your games and its analysis
// is not saved. A game they played against you is already yours, and opens as your own game.
function openGuest(g, name) {
  if (!state.games.some(function (x) { return x.id === g.id; })) { g.guest = name; state.guest = g; }
  openGame(g.id);
}
async function scoutLookup(raw) {
  var name = raw.trim().replace(/^@/, "");
  if (!/^[A-Za-z0-9_-]{3,30}$/.test(name)) { state.scout = { name: name, error: "That doesn’t look like a Chess.com username." }; return renderScout(); }
  var typing = function () { var el = document.activeElement; return !!(el && el.id === "sname"); };       // Enter in the field: the keyboard stays in it through the redraws
  var back = function (was) { var el = $("#sname"); if (was && el) { try { el.focus({ preventScroll: true }); el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} } };
  var was = typing();
  var S = state.scout = { name: name, loading: true }; renderScout(); back(was);
  try { S.games = await fetchPlayer(name, SCOUT_MONTHS); } catch (e) { S.error = e.message || "Something went wrong."; S.failed = true; }      // asked for and not got: the address keeps the name, so a reload tries again
  S.loading = false;
  if (state.scout === S && state.tab === "scout" && !fullScreen()) { was = typing(); renderScout(); back(was); }
}
async function scoutAnalyse() {
  var S = state.scout, todo = S.games.slice(0, SCOUT_GAMES), reps = [];
  S.analysing = true; S.progress = 0; S.phaseError = ""; renderScout();
  var alive = function () { return state.scout === S && state.tab === "scout"; };
  for (var i = 0; i < todo.length && alive(); i++) {
    try {
      var one = await analyseGame(todo[i], function (f) { S.progress = (i + f) / todo.length; var bar = $("#sbar"); if (bar) bar.style.width = S.progress * 100 + "%"; }, function () { return !alive(); });
      todo[i].rep = one; todo[i].a = summaryOf(one); reps.push(one);       // kept on the game, so opening it below needs no second analysis
    } catch (e) { if (!/too short/.test(e.message || "") && alive()) { S.phaseError = e.message || "Analysis failed."; break; } }
  }
  S.analysing = false;
  if (reps.length && !S.phaseError) {
    var mean = function (k) { var v = reps.map(function (r) { return r.ph[k].acc; }).filter(function (x) { return x !== null; }); return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null; };
    S.phase = { games: reps.length, o: mean("o"), m: mean("m"), e: mean("e"), blunders: reps.reduce(function (a, r) { return a + r.blunder; }, 0) / reps.length };
  } else if (!S.phaseError && alive()) S.phaseError = "Those games couldn’t be analysed.";
  if (alive() && !fullScreen()) renderScout();
}

