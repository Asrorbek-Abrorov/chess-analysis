"use strict";
/* ---------- one game ---------- */
function openGame(id, ply) {
  var g = gameById(id); if (!g) return;
  var rp = replay(g.pgn);
  if (!rp) { renderGames("This game couldn’t be read."); return; }
  if (state.train) { state.train.closed = true; state.train = null; }
  state.game = { meta: g, sans: rp.sans, fens: rp.fens, moves: rp.moves, report: g.guest ? g.rep || null : store.get("rep:" + g.id, null), ply: 0, showBest: false, busy: false, error: "",
    seen: {},           // your mistakes whose better move has been shown or found (index of the move -> true)
    retry: null };      // set while you are trying to find the better move for one of them
  var G = state.game;
  if (hydrateReport(g, G.report, rp)) saveReport(g, G.report);       // a report from the Telegram bot: write its explanations
  if (ply !== undefined) G.ply = Math.max(0, Math.min(ply, rp.sans.length));
  render(); window.scrollTo(0, 0);
  if (ply === undefined) openIntro();       // opened from a list: first the summary, then the review from the first move
  if (!G.report) runAnalysis();
}
function closeGame() { closeShare(); closeIntro(); if (leaveReview()) return; if (state.game) { state.game.closed = true; state.game = null; render(); landOnPage(); } }
async function runAnalysis() {
  var G = state.game; if (!G || G.busy) return;
  G.busy = true; G.error = ""; G.report = null; renderGame();
  try {
    var rep = await analyseGame(G.meta, function (f, at) {
      if (state.game !== G) return;
      var words = at ? (at.deep ? "Taking a closer look at the key moments…" : "Checking move " + Math.ceil(at.ply / 2) + " of " + Math.ceil(at.n / 2) + "…") : "";
      [["#pbar", "#ptext"], ["#ibar", "#itext"]].forEach(function (ids) {       // in the review, and in the summary while it is open
        var bar = $(ids[0]), text = $(ids[1]);
        if (bar) bar.style.width = Math.round(f * 100) + "%";
        if (text && words) text.textContent = words;
      });
    }, function () { return G.closed; });
    if (G.meta.guest) { G.meta.rep = rep; G.meta.a = summaryOf(rep); }      // another player's game: kept while the app is open, never saved
    else saveReport(G.meta, rep);
    G.report = rep; G.seen = {}; G.retry = null;
    if (rep.moments.length && !G.intro) G.ply = rep.moments[0].ply + 1;
  } catch (e) { G.error = e.message || "Analysis failed."; }
  G.busy = false;
  if (state.game === G) { renderGame(); renderIntro(); }
}
