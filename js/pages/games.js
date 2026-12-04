"use strict";
/* ---------- games ----------
   The list of your games (games/) with its filters, and the page for adding a game from a PGN (games/add/). */
var GAMES_PER_PAGE = 60;
var gamesPick = { res: "", color: "", tc: "", q: "" };       // the filters of the list; they last until the page is reloaded
var addPick = { color: "", text: "", picked: false };        // the add-a-game page: the side, the text typed so far, and whether you chose the side yourself
function tcWord(tc) { return tc && tc !== "?" ? tc.charAt(0).toUpperCase() + tc.slice(1) : ""; }
function gameSub(g) { return [g.family && g.family !== "Unknown" ? g.family : g.local ? g.opening : "", tcWord(g.tc), g.end ? dateText(g.end) : ""].filter(Boolean).join(" · "); }
function gameRow(g) {
  var marks = "", dot = function (kind, n, word) {
    return n ? '<span style="--c:' + MOVE_CLASS[kind].c + '" title="' + plural(n, word) + '"><i></i>' + n + '<span class="sr"> ' + (n === 1 ? word : word + "s") + '</span></span>' : '';
  };
  if (g.a) marks = dot("blunder", g.a.b, "blunder") + dot("mistake", g.a.mi, "mistake");
  return '<li><button data-id="' + esc(g.id) + '"><span class="ui-res ' + esc(g.result) + '">' + (g.result === "win" ? "W" : g.result === "loss" ? "L" : "D") + '</span>' +
    '<span class="m"><span class="t">' + (g.color === "white" ? "White" : "Black") + ' vs ' + esc(g.opp) + (g.or ? '<small>' + esc(g.or) + '</small>' : '') + '</span>' +
    '<span class="s">' + esc(gameSub(g)) + '</span></span>' +
    '<span class="marks">' + marks + '</span>' +
    (g.a ? '<span class="a"><span class="bar"><i style="width:' + Math.round(g.a.acc) + '%"></i></span>' + Math.round(g.a.acc) + '%<span class="sr"> accuracy</span></span>' : '<span class="a todo">Analyse</span>') +
    '</button></li>';
}
function gamesFiltered() {
  var p = gamesPick, q = p.q.trim().toLowerCase(), f = state.filter;
  return state.games.filter(function (g) {
    if (f && !(g.family === f.family && g.color === f.color)) return false;      // an opening chosen on the Openings page
    if (p.res && g.result !== p.res) return false;
    if (p.color && g.color !== p.color) return false;
    if (p.tc && g.tc !== p.tc) return false;
    return !q || [g.opp, g.family, g.opening].join(" ").toLowerCase().indexOf(q) >= 0;
  });
}
function gamesListHtml() {
  var list = gamesFiltered(), shown = Math.max(GAMES_PER_PAGE, state.shown || 0), p = gamesPick, narrowed = !!(state.filter || p.res || p.color || p.tc || p.q.trim());
  if (!state.games.length) return '<p class="gp-empty">No games found for ' + esc(state.user) + ' in the months loaded so far.</p>';
  if (!list.length) return '<p class="gp-empty">No games match these filters. <button class="gp-link" id="gclear">Show all games</button></p>';
  return (narrowed ? '<p class="gp-count">' + plural(list.length, "game") + ' of ' + state.games.length + '</p>' : '') +
    '<ul class="gp-list">' + list.slice(0, shown).map(gameRow).join("") + '</ul>' +
    (list.length > shown ? '<div class="gp-foot"><button class="ui-btn two" id="more">Show ' + Math.min(GAMES_PER_PAGE, list.length - shown) + ' more games <small>(' + (list.length - shown) + ' not shown)</small></button></div>' : '');
}
// The card that analyses the next games in a row. The work itself is runBatch() in pages/stats.js.
function gamesBatchHtml() {
  var all = state.games.length, done = state.games.filter(function (g) { return g.a; }).length, left = state.games.filter(function (g) { return !g.a && !g.skip; }).length, n = Math.min(10, left);
  var html = '<div class="gp-batch-top">' + uiRing(all ? done / all * 100 : 0, 64, done) + '<div><h2>' + (left ? "Analyse more games" : "All games analysed") + '</h2><p>' + done + ' of ' + plural(all, "game") + ' analysed</p></div></div>';
  if (batch.running) return html + '<p id="btext" role="status">Analysing game ' + (batch.done + 1) + ' of ' + batch.total + '… Keep this screen open.</p><div class="gp-bar"><i id="bbar" style="width:' + batch.done / batch.total * 100 + '%"></i></div><button class="ui-btn two" id="bstop">Stop</button>';
  if (!left) return html;
  return html + '<p>The engine runs in this tab, so keep it open while it works.</p>' + (batch.error ? '<p class="gp-err" role="alert">' + esc(batch.error) + '</p>' : '') +
    '<button class="ui-btn" id="bgo">Analyse ' + plural(n, "more game") + '</button>';
}
function renderGames(message) {
  if (state.sub) { state.sub = ""; markShell(); }        // a message for the list is shown on the list
  var p = gamesPick, tcs = [], done = state.games.filter(function (g) { return g.a; }).length;
  state.games.forEach(function (g) { if (g.tc && g.tc !== "?" && tcs.indexOf(g.tc) < 0) tcs.push(g.tc); });
  if (p.tc && tcs.indexOf(p.tc) < 0) p.tc = "";
  var chip = function (key, value, text) { return '<button class="gp-chip" data-k="' + key + '" data-v="' + esc(value) + '" aria-pressed="' + (p[key] === value) + '">' + esc(text) + '</button>'; };
  var add = '<a class="ui-btn two" href="' + esc(sectionUrl("games")) + 'add/" data-sec="games" data-sub="add">' + uiIcon("paste", 20) + 'Add a PGN</a>';
  view.className = "view"; view.classList.add("gpage"); view.innerHTML =
    '<div class="gp-head"><div><h1>Your games</h1><p>' + plural(state.games.length, "game") + ' loaded · ' + done + ' analysed</p></div>' +
    '<div class="gp-actions"><button class="ui-btn two" id="refresh">' + uiIcon("refresh", 20) + 'Refresh</button>' + add + '</div></div>' +
    (message ? '<div class="gp-err" role="alert">' + esc(message) + '</div>' : '') +
    '<div class="gp-filters" id="gfilters" role="group" aria-label="Filters">' +
      '<button class="gp-chip" data-k="all" aria-pressed="' + !(p.res || p.color || p.tc) + '">All</button>' + chip("res", "win", "Won") + chip("res", "draw", "Drawn") + chip("res", "loss", "Lost") +
      '<span class="gp-gap"></span>' + chip("color", "white", "White") + chip("color", "black", "Black") +
      (tcs.length > 1 ? '<span class="gp-gap"></span>' + tcs.map(function (t) { return chip("tc", t, tcWord(t)); }).join("") : '') +
      (state.filter ? '<button class="gp-chip" id="clear" aria-pressed="true">' + esc(state.filter.family) + ' as ' + esc(state.filter.color) + ' ✕</button>' : '') +
      '<label class="gp-search">' + uiIcon("scout", 20) + '<input type="search" id="gq" placeholder="Opponent or opening" aria-label="Search your games" value="' + esc(p.q) + '"></label></div>' +
    '<div class="gp-grid"><section class="ui-card" aria-label="Games"><div id="glist">' + gamesListHtml() + '</div>' +
      (hasOlder() && !state.filter ? '<div class="gp-foot"><button class="ui-btn two" id="older">Load older games</button></div>' : '') + '</section>' +
    '<div class="gp-side"><section class="ui-card gp-cta" id="gbatch">' + gamesBatchHtml() + '</section>' +
    '<section class="ui-card gp-cta"><h2>Another game</h2><p>Analyse a game from anywhere, or set up a position yourself.</p><div class="gp-actions">' + add +
      '<a class="ui-btn two" href="' + esc(sectionUrl("analysis")) + '" data-sec="analysis">' + uiIcon("analysis", 20) + 'Analysis board</a></div></section></div></div>';
  // A download takes a while. If the user has gone to another screen meanwhile (opened a game, say),
  // the list must not be drawn over that screen.
  var reload = async function (btn, older) {
    btn.disabled = true; btn.textContent = "Loading…";
    var message;
    try { await loadGames(state.user, older); await cloud.syncReports(); } catch (e) { message = e.message; }
    if (!fullScreen() && state.tab === "games" && !state.sub && $("#refresh")) renderGames(message);
  };
  $("#refresh").onclick = function () { reload(this, false); };
  if ($("#older")) $("#older").onclick = function () { reload(this, true); };
  $("#gfilters").onclick = function (e) {
    var b = e.target.closest("button"); if (!b) return;
    if (b.id === "clear") state.filter = null;
    else if (b.dataset.k === "all") { p.res = ""; p.color = ""; p.tc = ""; }
    else p[b.dataset.k] = p[b.dataset.k] === b.dataset.v ? "" : b.dataset.v;        // a second press takes the filter off
    var k = b.dataset.k, v = b.dataset.v;
    state.shown = 0; renderGames();
    var again = [].filter.call($("#gfilters").querySelectorAll("button"), function (x) { return x.dataset.k === k && x.dataset.v === v; })[0] || $("#gfilters").querySelector("button");
    if (again) again.focus();          // the page was drawn anew: put the keyboard back on the chip that was pressed
  };
  // typing redraws only the list, so the search box keeps its place and its cursor
  $("#gq").oninput = function () { p.q = this.value; state.shown = 0; $("#glist").innerHTML = gamesListHtml(); };
  $("#glist").onclick = function (e) {
    var b = e.target.closest("button"); if (!b) return;
    if (b.id === "more") {
      var had = Math.max(GAMES_PER_PAGE, state.shown || 0);
      state.shown = had + GAMES_PER_PAGE; this.innerHTML = gamesListHtml();
      var next = this.querySelectorAll(".gp-list button")[had]; if (next) next.focus();       // the first of the games just added
    }
    else if (b.id === "gclear") { state.filter = null; gamesPick = { res: "", color: "", tc: "", q: "" }; state.shown = 0; renderGames(); $("#gq").focus(); }
    else if (b.dataset.id) openGame(b.dataset.id);
  };
  if ($("#bgo")) $("#bgo").onclick = runBatch;
  if ($("#bstop")) $("#bstop").onclick = function () { batch.stop = true; this.disabled = true; this.textContent = "Stopping…"; };
}

/* ---------- add a game from a PGN ---------- */
function pgnTag(raw, k) { return (raw.match(new RegExp('\\[' + k + ' "([^"]*)"\\]')) || [])[1] || ""; }
// The side you played, when the PGN names you as one of the players.
function pgnSide(raw) {
  var me = (state.user || "").toLowerCase(); if (!me) return "";
  return pgnTag(raw, "White").toLowerCase() === me ? "white" : pgnTag(raw, "Black").toLowerCase() === me ? "black" : "";
}
function renderPaste() {
  var side = function (c, text) { return '<button data-c="' + c + '" aria-pressed="' + (addPick.color === c) + '">' + text + '</button>'; };
  view.className = "view"; view.classList.add("gadd"); view.innerHTML =
    '<a class="gp-back" href="' + esc(sectionUrl("games")) + '" data-sec="games">' + uiIcon("left", 18) + 'Games</a>' +
    '<div class="gp-head"><div><h1>Add a game</h1><p>Analyse a game played anywhere: paste its PGN and say which side was yours.</p></div></div>' +
    '<section class="ui-card ga-card"><label class="ga-label" for="pgn">The game’s PGN</label>' +
    '<textarea id="pgn" spellcheck="false" autocapitalize="off" autocomplete="off" placeholder="1. e4 e5 2. Nf3 …"></textarea>' +
    '<p class="ga-hint">The moves alone are enough. With the usual headers above them I also read the players and the result.</p>' +
    '<div class="ga-label" id="sidel">The side you played</div><div class="ga-side" id="side" role="group" aria-labelledby="sidel">' + side("white", "White") + side("black", "Black") + '</div>' +
    '<div id="msg" role="alert"></div>' +
    '<div class="gp-actions"><button class="ui-btn" id="addgo">Analyse this game' + uiIcon("arrow", 20) + '</button></div></section>';
  var box = $("#pgn");
  box.value = addPick.text;
  var paint = function () { Array.prototype.forEach.call($("#side").querySelectorAll("button"), function (b) { b.setAttribute("aria-pressed", String(b.dataset.c === addPick.color)); }); };
  box.oninput = function () {
    addPick.text = this.value; $("#msg").innerHTML = "";
    if (!addPick.picked) { addPick.color = pgnSide(this.value); paint(); }       // your own choice is never changed for you
  };
  $("#side").onclick = function (e) { var b = e.target.closest("button"); if (!b) return; addPick.picked = true; addPick.color = b.dataset.c; $("#msg").innerHTML = ""; paint(); };
  $("#addgo").onclick = function () {
    var say = function (text) { $("#msg").innerHTML = '<p class="gp-err">' + text + '</p>'; };
    var raw = box.value, rp = replay(movetext(raw)), color = addPick.color;
    if (!rp || !rp.sans.length) { say("I couldn’t read a game from that. Paste the full PGN."); box.focus(); return; }
    if (!color) { say("Choose the side you played: White or Black."); return; }
    var res = pgnTag(raw, "Result"), known = /^(1-0|0-1|1\/2-1\/2)$/;
    if (!known.test(res)) res = (raw.trim().match(/(1-0|0-1|1\/2-1\/2)$/) || [])[1] || "";            // no header: the result written after the moves
    if (!res && rp.over === "mate") res = rp.sans.length % 2 ? "1-0" : "0-1";                        // or a game that ends in checkmate
    var result = res === "1/2-1/2" ? "draw" : (res === "1-0" || res === "0-1") ? ((res === "1-0") === (color === "white") ? "win" : "loss") : "draw";
    var g = { id: "pgn:" + Date.now(), end: nowSec(), color: color, code: "", result: result, local: 1,
      opp: pgnTag(raw, color === "white" ? "Black" : "White") || "opponent", ur: 0, or: 0, tc: "pasted", tcs: pgnTag(raw, "TimeControl"),
      opening: bookInfo(rp.sans).name || "Pasted game", family: "Unknown", pgn: movetext(raw), clk: clockTimes(raw) };
    state.games.unshift(g); saveGames();
    addPick = { color: "", text: "", picked: false }; state.sub = "";       // closing the game leads to the list, with the new game on top
    markShell();          // so this entry of the history becomes the list before the game gets its own
    openGame(g.id);
  };
}
