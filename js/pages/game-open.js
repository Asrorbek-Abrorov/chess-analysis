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
  var G = state.game; if (!G || G.busy || G.refining) return;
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
    }, function () { return G.closed && !G.refining; }, function (draft) {      // once the review is on show the closer look is finished even if you leave: the game is then saved analysed
      // The first look is done: the review opens now, and the closer look at the key moments goes on behind it.
      G.refining = true;
      if (state.game !== G) return;
      G.report = draft; G.busy = false; G.refining = true; G.seen = {}; G.retry = null;
      if (draft.moments.length && !G.intro) G.ply = draft.moments[0].ply + 1;
      renderGame(); renderIntro();
    });
    if (G.meta.guest) { G.meta.rep = rep; G.meta.a = summaryOf(rep); }      // another player's game: kept while the app is open, never saved
    else if (gameById(G.meta.id) === G.meta) saveReport(G.meta, rep);      // (still one of your games: not after signing out meanwhile)
    // The finished review takes the place of the first one where you are: the board stays on your move, and
    // a mistake you are trying again stays open if it is still a mistake.
    var had = G.refining;
    G.report = rep; G.best = null;                                // (the follow-up line on the board was the first review's)
    if (G.showBest && !rep.moments.some(function (m) { return m.ply === G.ply - 1; })) G.showBest = false;
    if (!had) { G.seen = {}; if (rep.moments.length && !G.intro) G.ply = rep.moments[0].ply + 1; }
    if (!had || (G.retry && !rep.moments.some(function (m) { return m.ply === G.retry.ply; }))) G.retry = null;
    if (G.retry) G.retry.m = rep.moments.filter(function (m) { return m.ply === G.retry.ply; })[0];
  } catch (e) {
    // If only the closer look failed, the first review stays (it is not saved: opening the game again analyses it again).
    if (!G.refining) G.error = e.message || "Analysis failed.";
  }
  G.busy = false; G.refining = false;
  if (state.game === G) { renderGame(); renderIntro(); }
}
