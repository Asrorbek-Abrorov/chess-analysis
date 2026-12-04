"use strict";
/* ---------- start ---------- */
var cardPage = cardFromLink(location.hash);       // a picture opened from Telegram: show only that
if (cardPage) renderCardPage(cardPage);
else { render(); followLaunch(); }
if (!cardPage) tryPendingGame(false);      // a game's own address
if (!cardPage) scoutAtStart();             // a player's address in Scout
if (!cardPage) trainAtStart();             // a course's own address
if (!cardPage && pageAtLoad === "analysis" && !state.train && !state.game) openAnalysis(null);      // the analysis board's own page
// After a reload the board still stands on the history entry made for it: its Back button leaves through that entry.
try { if (!cardPage && state.train && state.train.mode === "analysis" && !state.train.returnGame && history.state && history.state.board) state.train.pushed = true; } catch (e) {}
(async function () {
  if (cardPage) return;
  var cloudUser = "";
  try { cloudUser = await cloud.pullSettings(); } catch (e) {}
  if (!state.user && cloudUser) return chooseUser(cloudUser);          // first run on this device: pick up the username from the cloud
  if (!state.user) return;
  if (cloud.ok() && cloudUser !== state.user) cloud.pushSettings();
  var added = 0, pulled = 0;
  try { added = await loadGames(state.user, false); pulled = await cloud.syncReports(); } catch (e) {}
  gamesChecked = true;
  if (added || pulled || !state.games.length) backgroundRedraw();      // with no games, the home page stops saying it is still looking
  tryPendingGame(true);
})();
