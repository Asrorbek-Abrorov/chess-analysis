"use strict";
/* ---------- the summary of a game ----------
   Opening a game from a list first shows how it went: the result, a word from the coach, and how many of
   your moves fell in each class. From there you go into the review. */
var INTRO_TILES = ["brilliant", "great", "best", "inaccuracy", "mistake", "blunder"];
var END_HOW = { checkmated: "By checkmate", timeout: "On time", resigned: "By resignation", abandoned: "Game abandoned", agreed: "By agreement",
  repetition: "By repetition", stalemate: "Stalemate", insufficient: "Not enough material to win", "50move": "The 50-move rule", timevsinsufficient: "Time ran out, with too little material to win" };
function moveCounts(G) {                    // how many of your moves fell in each class (a checkmating move counts as a best move)
  var out = {};
  for (var k = G.meta.color === "white" ? 0 : 1; k < G.sans.length; k += 2) {
    var c = moveClass(G.sans, G.report, k); if (c === "mate") c = "best";
    out[c] = (out[c] || 0) + 1;
  }
  return out;
}
function gameResult(G) {                    // {title, how, tone}: plain text, for the top of the summary
  var g = G.meta, who = g.guest || "You", mate = /#/.test(G.sans[G.sans.length - 1] || "");
  return { title: g.result === "win" ? who + " won" : g.result === "loss" ? who + " lost" : "Draw",
    how: g.result === "win" ? (mate ? "By checkmate" : "") : END_HOW[g.code] || (mate ? "By checkmate" : ""),
    tone: g.result === "win" ? "good" : g.result === "loss" ? "bad" : "" };
}
// One sentence from the coach on how the game went, read from your chances move by move.
function gameStory(G) {
  var g = G.meta, rep = G.report, wp = rep.wp || [], lo = { w: 101, k: 0 }, hi = { w: -1, k: 0 }, text;
  wp.forEach(function (w, k) { if (k < 1) return; if (w < lo.w) lo = { w: w, k: k }; if (w > hi.w) hi = { w: w, k: k }; });
  var at = function (k) { return "move " + Math.ceil(k / 2); };
  if (g.result === "win") text = lo.w >= 40 ? "That game was yours from the opening." : lo.w <= 20 ? "You were in real trouble around " + at(lo.k) + " and turned it around." : "A real fight, and you came out on top.";
  else if (g.result === "loss") text = hi.w >= 80 ? "You were winning around " + at(hi.k) + ", and it slipped away." : hi.w <= 60 ? "A hard game: you were under pressure most of the way." : "A close game that got away from you.";
  else text = hi.w >= 80 ? "You had winning chances around " + at(hi.k) + "." : lo.w <= 20 ? "You saved a difficult position." : "An even game from start to finish.";
  if (rep.brilliant) text += " You found a brilliant move on the way.";
  else if (!rep.blunder && !rep.mistake && wp.length > 20) text += " No blunders and no mistakes from you.";
  return text + (rep.moments && rep.moments.length ? " Let’s look at the key moments." : " Let’s go through it.");
}
function introHtml(G) {
  var g = G.meta, rep = G.report, res = gameResult(G), sub = [res.how, (g.color === "white" ? "White" : "Black") + " vs " + g.opp].filter(Boolean).join(" · ");
  var html = '<button class="x" id="introx" aria-label="Close">✕</button><div class="intro-title ' + res.tone + '">' + esc(res.title) + '</div><div class="small muted intro-how">' + esc(sub) + '</div>';
  if (rep) {
    var count = moveCounts(G), tiles = INTRO_TILES.slice(), est = rep.estRating || {};
    if (count.miss) tiles[3] = "miss";      // a missed chance matters more than an inaccuracy
    html += coachSay(esc(gameStory(G))) + '<div class="tiles">' + tiles.map(function (c) {
      var k = count[c] || 0, M = MOVE_CLASS[c];
      return '<div class="tile' + (k ? '' : ' zero') + '"><span class="ic" style="background:' + M.c + '">' + M.t + '</span><b class="num">' + k + '</b><small>' + M.word.replace(" move", "") + '</small></div>';
    }).join("") + '</div><p class="small muted" style="margin:0 0 4px">Accuracy <b class="num">' + Math.round(rep.acc) + '%</b>' + (est.me ? ', played like <b class="num">' + est.me + '</b>' : '') + '</p>';
    if (G.refining) html += '<p class="muted small" id="itext" style="margin:0">Taking a closer look at the key moments…</p><div class="progress"><i id="ibar"></i></div>';
  } else html += coachSay(G.error ? esc(G.error) : "Give me a moment: I’m checking every move with the engine.") +
    (G.busy ? '<p class="muted small" id="itext" style="margin:0">Checking every move with Stockfish…</p><div class="progress"><i id="ibar"></i></div>' : '');
  return html + '<button class="btn wide" id="introgo">' + (rep ? "Game review" : "Open the game") + '</button>' +
    (rep && rep.moments.length ? '<button class="btn quiet wide" id="introbad">Go to the first mistake</button>' : '');
}
function closeIntro() {
  var sheet = document.getElementById("intro"), inside = !!(sheet && sheet.contains && sheet.contains(document.activeElement));
  if (sheet && sheet.parentNode) sheet.parentNode.removeChild(sheet);
  if (state.game) state.game.intro = false;
  if (inside) { try { ($('#gnav button[data-go="key"]') || $("#back")).focus({ preventScroll: true }); } catch (e) {} }      // the keyboard goes on to the review
}
function renderIntro() {                    // fills the summary in; called again when the analysis arrives
  var G = state.game, box = document.getElementById("introin");
  if (!G || !G.intro || !box) return;
  box.innerHTML = introHtml(G);
  $("#introx").onclick = closeIntro;
  $("#introgo").onclick = closeIntro;      // the review starts at the first move, with the coach on every one
  if ($("#introbad")) $("#introbad").onclick = function () { var m = G.report.moments[0]; closeIntro(); gameGo(m.ply + 1); };
}
function openIntro() {
  var G = state.game; if (!G) return;
  closeIntro();
  var sheet = document.createElement("div");
  sheet.className = "sheet"; sheet.id = "intro";
  sheet.innerHTML = '<div class="sheet-in intro" id="introin" role="dialog" aria-modal="true" tabindex="-1" aria-label="How the game went"></div>';
  document.body.appendChild(sheet);
  sheet.onclick = function (e) { if (e.target === sheet) closeIntro(); };
  G.intro = true;
  renderIntro();
  try { document.getElementById("introin").focus({ preventScroll: true }); } catch (e) {}      // the window takes the keyboard
}

