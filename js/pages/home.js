"use strict";
/* ---------- the home page ----------
   What to do next, at a glance: the coach on your last game, four numbers, your recent games and today's
   training. Everything here is read from the games and analyses already saved; nothing is computed anew. */
var HOME_TAGS = ["brilliant", "great", "best", "miss", "mistake", "blunder"];
function uiRing(value, size, text) {       // a ring filled to value percent, with that number inside (or the text given)
  var r = (size - 9) / 2, c = 2 * Math.PI * r, mid = size / 2, v = Math.max(0, Math.min(100, value));
  return '<span class="ui-ring" style="width:' + size + 'px;height:' + size + 'px"><svg width="' + size + '" height="' + size + '" viewBox="0 0 ' + size + ' ' + size + '" aria-hidden="true">' +
    '<circle cx="' + mid + '" cy="' + mid + '" r="' + r + '"/><circle class="v" cx="' + mid + '" cy="' + mid + '" r="' + r + '" stroke-dasharray="' + (c * v / 100).toFixed(1) + ' ' + c.toFixed(1) + '"/></svg><b>' + (text == null ? Math.round(value) : text) + '</b></span>';
}
function homeResLetter(g) { return g.result === "win" ? "W" : g.result === "loss" ? "L" : "D"; }
function homeSub(g) { return gameSub(g); }      // the same line the games list shows

// The top card: the coach on your last game, the game's numbers, and its final position.
// True once this visit has asked Chess.com for your games (and got an answer, or none).
var gamesChecked = false;
function homeHero(g) {
  var say = function (text) { return '<div class="home-say">' + coachFace() + '<div class="home-bubble"><p>' + text + '</p></div></div>'; };
  if (!g) return '<section class="ui-card home-hero" style="grid-template-columns:minmax(0,1fr)"><div>' +
    say("Welcome, " + esc(state.user) + (gamesChecked ? "! I found no games of yours on Chess.com in the last months. Open Games and press “Load older games”, or add a game from its PGN."
      : "! I’m looking for your games on Chess.com. They will show up here as soon as they arrive.")) +
    '<div class="home-actions"><a class="ui-btn" href="' + esc(sectionUrl("games")) + '" data-sec="games">Go to your games' + uiIcon("arrow", 20) + '</a>' +
    '<a class="ui-btn two" href="' + esc(sectionUrl("analysis")) + '" data-sec="analysis">Analysis board</a></div></div></section>';
  var rp = null, rep = null, G = null, res = { title: g.result === "win" ? "You won" : g.result === "loss" ? "You lost" : "Draw", how: "" }, story = "", tags = "", duel = "", first = null;
  try {
    rp = replay(g.pgn); rep = g.a ? store.get("rep:" + g.id, null) : null;
    if (rp) { G = { meta: g, sans: rp.sans, report: rep }; res = gameResult(G); }
    if (G && rep) {
      story = gameStory(G);
      var count = moveCounts(G);
      tags = HOME_TAGS.filter(function (c) { return count[c] && MOVE_CLASS[c]; }).map(function (c) {
        return '<span class="ui-tag" style="--c:' + MOVE_CLASS[c].c + '"><i></i>' + count[c] + ' ' + esc(MOVE_CLASS[c].word) + '</span>'; }).join("");
      var est = rep.estRating || {}, like = function (n) { return n ? '<small>played like ' + Math.round(n) + '</small>' : ''; };
      duel = '<div class="home-duel"><div>' + uiRing(rep.acc, 56) + '<div><b>Your accuracy</b>' + like(est.me) + '</div></div>' +
        (rep.oppAcc != null ? '<div>' + uiRing(rep.oppAcc, 56) + '<div><b>' + esc(g.opp) + '</b>' + like(est.opp) + '</div></div>' : '') + '</div>';
      if (rep.moments && rep.moments.length) first = rep.moments[0].ply + 1;
    }
  } catch (e) {}
  var hello = "Welcome back, " + esc(state.user) + "! ";
  var text = story ? hello + esc(story) : hello + "Your last game is not analysed yet. Open it and I’ll go through every move with you.";
  var line = [(g.color === "white" ? "White" : "Black") + " vs " + g.opp + (g.or ? " " + g.or : ""), homeSub(g)].filter(Boolean).join(" · ");
  var board = "";
  try { if (rp) board = '<button class="home-board" id="home-board" aria-label="Open your last game">' + boardSvg(rp.fens[rp.fens.length - 1], g.color === "black", { plain: true }) + '</button>'; } catch (e) {}
  return '<section class="ui-card home-hero"' + (board ? '' : ' style="grid-template-columns:minmax(0,1fr)"') + '><div>' + say(text) +
    '<div class="home-last"><span class="ui-res ' + esc(g.result) + '">' + homeResLetter(g) + '</span><span><b>' + esc(res.title + (res.how ? " · " + res.how.toLowerCase() : "")) + '</b><small>' + esc(line) + '</small></span></div>' +
    (tags ? '<div class="home-tags">' + tags + '</div>' : '') + duel +
    '<div class="home-actions"><button class="ui-btn" id="home-open">' + (rep ? "Review this game" : "Analyse this game") + uiIcon("arrow", 20) + '</button>' +
    (first ? '<button class="ui-btn two" id="home-first" data-ply="' + first + '">First key moment</button>' : '') + '</div></div>' + board + '</section>';
}
function homeNumbers(games) {
  var own = games.filter(function (g) { return !g.local; }), done = own.filter(function (g) { return g.a; }), recent = done.slice(0, 12), due = 0;
  try { due = puzzleQueue().due.length; } catch (e) {}
  var acc = recent.length ? Math.round(recent.reduce(function (s, g) { return s + g.a.acc; }, 0) / recent.length) + "%" : "–";
  var won = own.filter(function (g) { return g.result === "win"; }).length;
  var stat = function (icon, big, text) { return '<div class="ui-card home-stat"><span class="ui-tile">' + uiIcon(icon, 22) + '</span><span><b>' + big + '</b><small>' + text + '</small></span></div>'; };
  return '<div class="home-quad">' + stat("train", due, due === 1 ? "position to repeat" : "positions to repeat") +
    stat("stats", acc, recent.length ? "accuracy, last " + plural(recent.length, "analysed game") : "accuracy, no analysed games yet") +
    stat("trophy", pct(won, own.length), "won of " + plural(own.length, "game")) +
    stat("zap", done.length, "of " + plural(own.length, "game") + " analysed") + '</div>';
}
function renderHome() {
  var games = state.games.slice().sort(function (a, b) { return (b.end || 0) - (a.end || 0); }), last = games[0] || null;
  var go = '<span class="go">' + uiIcon("right", 20) + '</span>', q = { due: [], fresh: [] };
  try { q = puzzleQueue(); } catch (e) {}
  var todo = function (sec, icon, title, sub, t) { return '<a href="' + esc(sectionUrl(sec)) + (t ? '?t=' + t + '" data-t="' + t : '') + '" data-sec="' + sec + '"><span class="ui-tile">' + uiIcon(icon, 22) + '</span><span><b>' + title + '</b><small>' + sub + '</small></span>' + go + '</a>'; };
  var soon = function (icon, title, sub) { return '<div><span class="ui-tile">' + uiIcon(icon, 22) + '</span><span><b>' + title + '</b><small>' + sub + '</small></span><span class="ui-soon">Soon</span></div>'; };
  view.className = "view"; view.classList.add("home"); view.innerHTML = '<h1 class="sr">Home</h1>' + homeHero(last) + homeNumbers(games) +
    '<div class="home-grid"><section class="ui-card"><div class="home-h"><h2>Recent games</h2><a class="home-more" href="' + esc(sectionUrl("games")) + '" data-sec="games">All ' + plural(games.length, "game") + uiIcon("right", 16) + '</a></div>' +
    (games.length ? '<ul class="home-games" id="home-games">' + games.slice(0, 6).map(function (g) {
      return '<li><button data-id="' + esc(g.id) + '"><span class="ui-res ' + esc(g.result) + '">' + homeResLetter(g) + '</span>' +
        '<span style="min-width:0"><span class="t">' + (g.color === "white" ? "White" : "Black") + ' vs ' + esc(g.opp) + (g.or ? '<small>' + esc(g.or) + '</small>' : '') + '</span><span class="s">' + esc(homeSub(g)) + '</span></span>' +
        (g.a ? '<span class="a">' + Math.round(g.a.acc) + '%</span>' : '<span class="a todo">Analyse</span>') + '</button></li>';
    }).join("") + '</ul>' : '<p class="home-empty">No games here yet.</p>') + '</section>' +
    '<div class="home-stack"><section class="ui-card"><div class="home-h"><h2>Train today</h2><a class="home-more" href="' + esc(sectionUrl("train")) + '" data-sec="train">All' + uiIcon("right", 16) + '</a></div><div class="home-todo">' +
      todo("train", "train", "Your blunders", q.due.length || q.fresh.length ? q.due.length + " to repeat · " + q.fresh.length + " new" : "Analyse a game to get positions", "blunders") +
      todo("openings", "openings", "Your openings", "How each one scores for you") +
      todo("analysis", "analysis", "Analysis board", "Set up any position with the engine") + '</div></section>' +
    '<section class="ui-card"><div class="home-h"><h2>Coming up</h2></div><div class="home-todo">' +
      soon("friends", "Play a friend", "Send a link, play in the browser") + soon("learn", "Lessons", "Short lessons with the coach") + '</div></section></div></div>';
  Array.prototype.forEach.call(view.querySelectorAll("a[data-t]"), function (a) { a.onclick = function () { state.trainTab = a.dataset.t; }; });      // a tile that leads to one tab of Train
  var open = function (ply) { if (last) openGame(last.id, ply); };
  if ($("#home-open")) $("#home-open").onclick = function () { open(); };
  if ($("#home-board")) $("#home-board").onclick = function () { open(); };
  if ($("#home-first")) $("#home-first").onclick = function () { open(+this.dataset.ply); };
  if ($("#home-games")) $("#home-games").onclick = function (e) { var b = e.target.closest("button"); if (b) openGame(b.dataset.id); };
}
