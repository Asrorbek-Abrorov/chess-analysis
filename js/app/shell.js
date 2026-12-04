"use strict";
/* ---------- the frame around every page ----------
   An icon rail on a computer, a top bar and a tab bar on a phone (css/shell.css). It is drawn on a page whose
   <html> tag names its section in data-page. Each section has its own address (games/, train/ ...); moving between
   them swaps the screen in place and changes the address, so links, reload and the Back button all work. */
var UI_ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  games: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9.5h18M3 14.5h18M9 9.5V20"/>',
  analysis: '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M12 3.5v17M3.5 12h17"/><path d="M4 4h8v8H4zM12 12h8v8h-8z" fill="currentColor" stroke="none" opacity=".28"/>',
  train: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/>',
  openings: '<path d="M3 5.5c3-1.2 6-1.2 9 .5 3-1.7 6-1.7 9-.5V19c-3-1.2-6-1.2-9 .5-3-1.7-6-1.7-9-.5zM12 6v13.5"/>',
  stats: '<path d="M5 20v-8M12 20V4M19 20v-5"/>',
  scout: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  friends: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19.5c.8-3.6 3.2-5 6-5s5.2 1.4 6 5M16 5.2a3.2 3.2 0 0 1 0 5.8M18 14.8c1.7.6 2.7 2.2 3.1 4.7"/>',
  learn: '<path d="M2 9.5 12 4.5l10 5-10 5zM6 12v4.2c2 2 10 2 12 0V12M22 9.5v5.5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  left: '<path d="M15 5l-7 7 7 7"/>',
  right: '<path d="M9 5l7 7-7 7"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.5-4.5L4 8M4 4v4h4M4 13a8 8 0 0 0 14.5 4.5L20 16M20 20v-4h-4"/>',
  paste: '<rect x="9" y="3.5" width="6" height="3.5" rx="1"/><path d="M9 5.3H6.5a1 1 0 0 0-1 1V20a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V6.3a1 1 0 0 0-1-1H15M9 12h6M9 16h4"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  more: '<circle cx="5" cy="12" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="19" cy="12" r="1.4" fill="currentColor"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5c0 3 1.2 4.5 3.2 5M16 6h3c0 3-1.2 4.5-3.2 5M12 13v4M8.5 20h7M10 17h4"/>',
  settings: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M5.5 18.5l1.8-1.8M16.7 7.3l1.8-1.8"/><circle cx="12" cy="12" r="6.6"/>',
  play: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19.5c.8-3.6 3.2-5 6-5s5.2 1.4 6 5M16 5.2a3.2 3.2 0 0 1 0 5.8M18 14.8c1.7.6 2.7 2.2 3.1 4.7"/>',
  zap: '<path d="M13 3L5 13.5h6L10 21l8.5-11H12.5z"/>'
};
function uiIcon(name, size) {
  return '<svg class="ui-ic" width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + UI_ICONS[name] + '</svg>';
}
// The sections, in the order of the rail: [name, label]. The name is also the folder of its page and its icon.
var SECTIONS = [["home", "Home"], ["games", "Games"], ["play", "Play"], ["analysis", "Analysis"], ["train", "Train"], ["openings", "Openings"], ["stats", "Stats"], ["scout", "Scout"], ["settings", "Settings"]];
var PHONE_TABS = ["home", "games", "train", "stats"];                     // the rest are under "More" on a phone
// The analysis board is not a tab of its own: leaving it lands on the home page. A game under review (review/) belongs to the games.
var PAGE_TAB = { home: "home", games: "games", play: "play", train: "train", openings: "openings", stats: "stats", scout: "scout", settings: "settings", analysis: "home", review: "games" };
var SITE_HOME = window.SITE_ROOT || "";
var shellOn = false;

function pageNow() { var d = document.documentElement; return (d && d.dataset && d.dataset.page) || ""; }
// The tab a page starts on. A page that names no section is the app as it was: it starts on the games.
function pageTab() { return PAGE_TAB[pageNow()] || "games"; }
function sectionUrl(name) { return SITE_HOME + (name === "home" ? "" : name + "/"); }
// A section may have a page under it. So far there is one: games/add/, for adding a game from a PGN.
function subOk(name, sub) { return name === "games" && sub === "add" ? "add" : ""; }
function pageUrl(name, sub) { return sectionUrl(name) + (subOk(name, sub) ? sub + "/" : ""); }
function subNow() { return !state.game && !state.train && state.user ? subOk(state.tab, state.sub) : ""; }
function sectionNow() {                     // the section the screen now shows
  if (state.train && state.train.mode === "analysis") return "analysis";
  if (state.game) return "review";
  if (state.train) return "train";
  return state.tab;
}
function sectionOfAddress() {
  var path = location.href.split(/[?#]/)[0], name = path.indexOf(SITE_HOME) === 0 ? path.slice(SITE_HOME.length).split("/")[0] : "";
  return PAGE_TAB[name] ? name : "home";
}
function subOfAddress() {
  var path = location.href.split(/[?#]/)[0], parts = path.indexOf(SITE_HOME) === 0 ? path.slice(SITE_HOME.length).split("/") : [];
  return subOk(parts[0], parts[1]);
}
function onTheWeb() { return /^https?:$/.test(location.protocol); }
// What the address says about a game: review/?g=<the game>&m=<the move it is on>.
function gameOfAddress() {
  try { var q = new URLSearchParams(location.search), m = q.get("m"); return { id: q.get("g") || "", ply: m !== null && /^\d{1,4}$/.test(m) ? +m : undefined }; } catch (e) { return { id: "", ply: undefined }; }
}
// What the address says about the analysis board: analysis/?fen=<the position>&flip=1. Null for the starting position.
function boardOfAddress() {
  try { var q = new URLSearchParams(location.search), fen = legalFen(q.get("fen")); return fen ? { fen: fen, flip: q.get("flip") === "1" } : null; } catch (e) { return null; }
}
var START_FEN = new Chess().fen();
/* Train: train/?t=<tab> is the list on one of its tabs, train/?course=<id> a course.
   A course, and a trainer that is running, each get a history entry of their own, marked {train: depth, up: 1}:
   depth 1 is a course, 2 a running trainer; up says the entry was added from inside the site, so the screen's own
   Back button can leave through the history; n counts the entries added above the list. A running trainer cannot
   be brought back from its address, so its entry is stepped over when it is reached again. A trainer opened from a game (returnGame) belongs to that game instead. */
var TRAIN_TABS = ["courses", "blunders", "opponents", "play"];
function trainOfAddress() {
  try { var q = new URLSearchParams(location.search), t = q.get("t"), c = q.get("course") || ""; return { tab: TRAIN_TABS.indexOf(t) >= 0 ? t : "", course: /^[\w-]{1,40}$/.test(c) ? c : "" }; }
  catch (e) { return { tab: "", course: "" }; }
}
function trainDepth() { var T = state.train; return sectionNow() !== "train" || !T || T.returnGame ? 0 : T.mode === "courseHome" ? 1 : 2; }
function entryUp() { try { return !!(shellOn && onTheWeb() && history.state && history.state.up); } catch (e) { return false; } }
var drawnOnce = false;
function syncTrain() {
  try {
    if (!onTheWeb() || pendingGame) return;
    if (pageAtLoad === "train" && trainAtLoad.course && !state.user) return;      // a course is waiting for you to sign in: the address stays as it came
    var want = addressNow(), depth = trainDepth(), st = history.state || {}, have = st.train || 0, same = want === location.href.split("#")[0];
    if (depth > have && drawnOnce && !noPush) history.pushState({ train: depth, up: 1, n: (st.up && st.n || 0) + 1 }, "", want + location.hash);
    else if (!same || depth !== have) {
      var up = st.up && depth === have;          // an entry that now shows something shallower no longer has its own way back
      history.replaceState(depth || up ? { train: depth, up: up ? 1 : 0, n: up ? st.n || 1 : 0 } : null, "", want + location.hash);
    }
  } catch (e) {}
}
// Put on screen what a Train address names: the tab, or the course.
function openTrainFromAddress(a) {
  var course = null;
  try { if (a.course && state.user) course = COURSES.filter(function (c) { return c.id === a.course; })[0] || null; } catch (e) {}
  if (!a.course) state.trainTab = a.tab || "courses"; else if (a.tab) state.trainTab = a.tab;      // train/ alone is the first tab
  if (state.train) state.train.closed = true;
  state.train = course ? { mode: "courseHome", course: course } : null;
}
function trainAtStart() {                 // the page was opened at a course's address
  if (pageAtLoad !== "train" || !trainAtLoad.course || !state.user || state.train || state.game || state.tab !== "train") return;
  var a = { tab: "", course: trainAtLoad.course };
  trainAtLoad.course = "";                  // used once
  openTrainFromAddress(a);
  if (!state.train) return markShell();
  noPush = true;
  try { render(); } finally { noPush = false; }
}
// Play a friend: play/?j=<the game> is the link the friend opens, and the address of the game while it lasts.
function friendOfAddress() { try { var j = new URLSearchParams(location.search).get("j") || ""; return /^[a-z0-9]{16,40}$/.test(j) ? j : ""; } catch (e) { return ""; } }
// Openings and Scout: openings/?c=black is the Black side, scout/?u=<name> the player looked up.
function scoutOfAddress() { try { var u = new URLSearchParams(location.search).get("u") || ""; return /^[A-Za-z0-9_-]{3,30}$/.test(u) ? u : ""; } catch (e) { return ""; } }
function colorOfAddress() { try { return new URLSearchParams(location.search).get("c") === "black" ? "black" : "white"; } catch (e) { return "white"; } }
// A screen that redraws itself (a choice was made on it) tells the address so.
function pageAddress() { if (shellOn) syncAddress(false); }
function scoutAtStart() {                 // the page was opened at a player's address: look that player up
  if (pageAtLoad !== "scout" || !scoutAtLoad || !state.user || state.tab !== "scout" || state.game || state.train || state.scout) return;
  var name = scoutAtLoad; scoutAtLoad = "";
  scoutLookup(name);
}
// The whole address of the screen as it is now. What else the address carries (a link from Telegram, say) is kept.
function addressNow() {
  var now = sectionNow(), q = new URLSearchParams(location.search), G = state.game, A = state.train;
  q.delete("g"); q.delete("m"); q.delete("fen"); q.delete("flip"); q.delete("t"); q.delete("course"); q.delete("c"); q.delete("u"); q.delete("j");      // a position in the address was read when the page was opened
  if (launch.used) ["startapp", "tgWebAppStartParam"].forEach(function (k) { q.delete(k); });      // a link from Telegram that has been followed
  var R = now === "train" && A && A.returnGame ? gameById(A.returnGame.id) : null;
  if (R && !R.guest) {                     // playing on from a game: the address stays the game's, so a reload returns to it
    q.set("g", R.id); q.set("m", String(A.returnGame.ply || 0));
    return pageUrl("review") + "?" + q.toString();
  }
  if (now === "analysis") {                // the position on the analysis board, so the address can be kept or sent to someone
    var fen = A.t.chess.fen();
    if (fen !== START_FEN && legalFen(fen)) { q.set("fen", fen); if (A.flip) q.set("flip", "1"); }
  }
  if (now === "train" && !(A && A.returnGame)) {
    if (A && A.course) q.set("course", A.course.id);
    else if (state.trainTab && state.trainTab !== "courses" && TRAIN_TABS.indexOf(state.trainTab) > 0) q.set("t", state.trainTab);
  }
  if (now === "openings" && state.openColor === "black") q.set("c", "black");
  if (now === "play") { var J = friendAtLoad || (state.friend ? state.friend.id : ""); if (J) q.set("j", J); }      // the game being played, or the one about to be joined
  if (now === "scout") {
    var S = state.scout;
    if (S && (S.games || S.loading || S.failed) && /^[A-Za-z0-9_-]{3,30}$/.test(S.name || "")) q.set("u", S.name);
    else if (!S && pageAtLoad === "scout" && scoutAtLoad) q.set("u", scoutAtLoad);      // still to be looked up
  }
  if (G && !G.meta.guest) { q.set("g", G.meta.id); q.set("m", String(G.ply)); }       // another player's game is not kept, so it has no address
  var text = q.toString();
  return pageUrl(now, subNow()) + (text ? "?" + text : "");
}
/* Opening a game adds an entry to the history, so the browser's Back button closes it. That is done once: the
   boards opened from the game (try another move, play on) and the way back to it stay in the same entry.
   reviewPushed: the entry under this one is the screen the game was opened from.
   reviewKin: a game, or a trainer or board, is on screen. noPush: the game is being opened from the address itself. */
var reviewPushed = false, reviewKin = false, noPush = false, addressTimer = null;
// The game the address named when the page was opened, until it is on screen or known not to be on this device.
// Meanwhile the address is left as it came, so a reload or signing in still leads to the game.
var pendingGame = null;
function tryPendingGame(last) {            // last: the games have been loaded, there is nothing more to wait for
  if (!pendingGame) return;
  var a = pendingGame;
  if (!state.game && !state.train && !state.sub && state.user && openFromAddress(a)) { pendingGame = null; launch.used = true; reviewPushed = entryIsGame(); return; }      // after a reload the game still stands on the entry made for it
  if (last && state.user) {
    var missing = a.id && !gameById(a.id) && !fullScreen() && state.tab === "games" && !state.sub;
    pendingGame = null; markShell();
    if (missing) renderGames("That game isn’t among the games on this device. “Load older games” may bring it back.");
  }
}
// The entry of a running trainer cannot be come back to. A page opened from the trainer takes that entry instead of going on top of it.
function onTrainerEntry() { try { var st = history.state; return !!(st && st.up && st.train === 2); } catch (e) { return false; } }
function entryIsGame() { try { return !!(history.state && history.state.review); } catch (e) { return false; } }
function syncAddress(mayPush) {
  try {
    if (!onTheWeb() || (pendingGame && !state.game)) return;
    var want = addressNow(), have = location.href.split("#")[0];
    if (want === have) return;
    if (mayPush) { history[onTrainerEntry() ? "replaceState" : "pushState"]({ review: 1 }, "", want + location.hash); reviewPushed = true; }      // marked, so coming back to it with Forward is recognised
    else history.replaceState(history.state, "", want + location.hash);
  } catch (e) {}
}
// Stepping through a game changes the move in the address. Not on every step: a browser allows only so many changes a minute.
function gameAddress() {
  if (!shellOn) return;
  clearTimeout(addressTimer);
  addressTimer = setTimeout(function () { if (state.game || sectionNow() === "analysis") syncAddress(false); }, 300);
}
// The game's own Back button: when the game has a history entry of its own, leave through it.
function leaveReview() {
  if (!shellOn || !reviewPushed || !state.game) return false;
  try { if (!onTheWeb()) return false; reviewPushed = false; history.back(); return true; } catch (e) { return false; }
}
// Open the game the address names. False when there is no such game here.
function openFromAddress(a) {
  a = a || gameOfAddress();
  if (!a.id || !state.user || !gameById(a.id)) return false;
  noPush = true;
  try { openGame(a.id, a.ply); } finally { noPush = false; }
  return !!state.game;
}

// Called on every redraw: light up the current section and keep the address in step with the screen.
function markShell() {
  if (!shellOn) return;
  var now = sectionNow(), sub = subNow(), lit = now === "review" ? "games" : now, more = PHONE_TABS.indexOf(lit) < 0;
  Array.prototype.forEach.call(document.querySelectorAll("[data-sec]"), function (a) {
    if (a.dataset.sec === lit) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
  var m = document.getElementById("ui-more-btn");
  if (m) { if (more) m.setAttribute("aria-current", "page"); else m.removeAttribute("aria-current"); }
  document.documentElement.dataset.page = now;
  var label = SECTIONS.filter(function (x) { return x[0] === now; })[0];
  document.title = (sub === "add" ? "Add a game · " : now === "review" ? "Review · " : now === "analysis" ? "Analysis board · " : label && now !== "home" ? label[1] + " · " : "") + "Chess analysis";
  document.body.classList.toggle("ui-anon", !state.user);
  clearTimeout(addressTimer);
  if (now === "train" && !(state.train && state.train.returnGame)) syncTrain();
  else syncAddress(now === "review" && !reviewKin && !noPush);
  drawnOnce = true;
  reviewKin = !!(state.game || (state.train && state.train.returnGame));
  if (!reviewKin) reviewPushed = false;
}
function closeMore() {
  var box = document.getElementById("ui-more"), b = document.getElementById("ui-more-btn");
  if (box) box.classList.remove("open");
  if (b) b.setAttribute("aria-expanded", "false");
}
// Show a section. With push, the address gets a new entry, so the Back button returns to where you were.
function goSection(name, push, sub) {
  closeMore();
  if (!PAGE_TAB[name]) name = "home";
  sub = subOk(name, sub);
  var pushed = false;
  if (push) { pendingGame = null; trainAtLoad.course = ""; scoutAtLoad = ""; friendAtLoad = ""; }            // you went somewhere yourself
  if (push && name === "train" && sectionNow() === "train" && trainDepth() > 0 && entryUp()) {      // Train, pressed inside a course or trainer: back to the list through the history
    try { history.go(-(history.state.n || 1)); return; } catch (e) {}
  }
  if (push && (name !== sectionNow() || sub !== subNow())) {
    if (sectionNow() === "analysis") { clearTimeout(addressTimer); syncAddress(false); }      // the board's entry keeps the position you leave it in
    haptic("pick"); try { if (onTheWeb()) { history[onTrainerEntry() ? "replaceState" : "pushState"](name === "analysis" ? { board: 1 } : null, "", pageUrl(name, sub)); pushed = true; } } catch (e) {}
  }
  state.sub = sub;
  if (name === "review") {                // reached with the Back or Forward button: the address names the game
    var a = gameOfAddress(), G = state.game;
    if (G && (G.meta.id === a.id || (!a.id && G.meta.guest))) { reviewPushed = entryIsGame(); if (a.ply !== undefined && a.id) gameGo(a.ply); return; }
    var opened = openFromAddress();
    if (!opened && !a.id && state.guest) {          // another player's game from Scout: its address names no game
      noPush = true;
      try { openGame(state.guest.id); } finally { noPush = false; }
      opened = !!state.game;
    }
    if (opened) {
      reviewPushed = entryIsGame();                 // then the game's Back button goes back in history
      if (!reviewPushed) state.tab = state.game.meta.guest ? "scout" : "games";
      return;
    }
    name = !a.id && (state.guest || state.scout) ? "scout" : "games";
  }
  if (name === "train" && !push) {        // reached with Back or Forward: the address names the tab or the course
    try { if (history.state && history.state.up && history.state.train === 2) { history.back(); return; } } catch (e) {}      // the entry of a trainer that is no longer running: step over it
    if (state.game) { closeShare(); closeIntro(); state.game.closed = true; state.game = null; }
    openTrainFromAddress(trainOfAddress());
    state.tab = "train";
    noPush = true;
    try { render(); } finally { noPush = false; }
    window.scrollTo(0, 0); landOnPage();
    return;
  }
  if (name === "openings" && !push) state.openColor = colorOfAddress();      // reached with Back or Forward
  if (name === "play" && !push) friendAtLoad = friendOfAddress();            // and a game with a friend: the address names it
  var who = name === "scout" && !push && state.user ? scoutOfAddress() : "";      // and Scout: the player the address names, unless already on screen
  if (who && state.scout && String(state.scout.name || "").toLowerCase() === who.toLowerCase()) who = "";
  if (who) state.scout = null;
  if (name === "analysis") {
    if (sectionNow() !== "analysis") {
      var marked = false;
      try { marked = !!(history.state && history.state.board); } catch (e) {}
      openAnalysis(push ? null : boardOfAddress());           // reached with Back or Forward: the address names the position
      if ((pushed || marked) && state.train) state.train.pushed = true;      // its own Back button then goes back in history
    }
    return;
  }
  if (state.game) { closeShare(); closeIntro(); state.game.closed = true; state.game = null; }
  if (state.train) { state.train.closed = true; state.train = null; }
  state.tab = PAGE_TAB[name];
  render(); window.scrollTo(0, 0); landOnPage();
  if (who) scoutLookup(who);
}
function paintThemeButtons() {
  var other = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  Array.prototype.forEach.call(document.querySelectorAll(".ui-theme"), function (b) {
    b.setAttribute("aria-label", "Switch to the " + other + " theme");
    b.innerHTML = uiIcon(other === "light" ? "sun" : "moon", 20);
  });
}
function switchTheme() {
  store.set("theme", document.documentElement.dataset.theme === "dark" ? "light" : "dark");
  applyTheme(); paintThemeButtons();
  if (state.tab === "settings" && state.user && !fullScreen()) renderSettings();
}

// Telegram changed its own theme: the colours have followed (core/telegram.js); the buttons that show the theme follow here.
try {
  if (tg && tg.onEvent) tg.onEvent("themeChanged", function () {
    paintThemeButtons();
    if (state.tab === "settings" && state.user && !fullScreen()) renderSettings();
  });
} catch (e) {}

var gameAtLoad = gameOfAddress();    // the game the address named when the page was opened: the first screen drawn changes the address
var scoutAtLoad = scoutOfAddress();   // and about Scout
var friendAtLoad = friendOfAddress(); // and the game with a friend it named: joined when the Play page is drawn
var trainAtLoad = trainOfAddress();   // and what it said about Train
var pageAtLoad = pageNow();          // the section this page was opened on; the name on <html> follows the screen from here on
(function () {
  state.tab = pageTab();
  var d = document.documentElement;
  state.sub = subOk(pageAtLoad, d && d.dataset ? d.dataset.sub : "");
  if (pageAtLoad === "openings") state.openColor = colorOfAddress();
  if (pageAtLoad === "train" && trainAtLoad.tab) state.trainTab = trainAtLoad.tab;
  try { if (pageAtLoad === "train" && onTheWeb() && history.state && history.state.up && history.state.train === 2) history.back(); } catch (e) {}      // reloaded on a running trainer: it is gone, go to where it was started
  if (pageAtLoad === "review" && gameAtLoad.id) {
    pendingGame = gameAtLoad;
    if (state.user && gameById(gameAtLoad.id)) launch.used = true;       // the address wins over a link from Telegram it still carries
  }
  var board = pageAtLoad === "analysis" ? boardOfAddress() : null;
  if (board) { launch.fen = board.fen; launch.flip = board.flip; launch.link = null; }      // the board's own address wins over a link from Telegram that is still around
  try {
    if (!pageNow() || !document.body.insertAdjacentHTML || cardFromLink(location.hash)) return;      // a shared picture is shown on its own
    var knight = '<svg viewBox="0 0 100 100" aria-hidden="true"><use href="#pc-n" class="pw"/></svg>';
    var link = function (s, cls, size, inner) { return '<a' + (cls ? ' class="' + cls + '"' : '') + ' href="' + esc(sectionUrl(s[0])) + '" data-sec="' + s[0] + '">' + inner(uiIcon(s[0], size)) + s[1] + '</a>'; };
    var theme = '<button class="round ui-theme"></button>';
    var phone = SECTIONS.filter(function (s) { return PHONE_TABS.indexOf(s[0]) >= 0; }), rest = SECTIONS.filter(function (s) { return PHONE_TABS.indexOf(s[0]) < 0; });
    var plain = function (ic) { return ic; };
    document.body.insertAdjacentHTML("afterbegin",
      '<a class="ui-skip" href="#view">Skip to the page</a>' +
      '<aside class="rail"><a class="mark" href="' + esc(sectionUrl("home")) + '" data-go="home" aria-label="Chess analysis, home">' + knight + '</a><nav aria-label="Sections">' +
      SECTIONS.map(function (s) { return link(s, "it", 22, function (ic) { return '<i>' + ic + '</i>'; }); }).join("") + '</nav>' +
      '<div class="rail-foot">' + theme + '</div></aside>' +
      '<header class="topbar"><a class="mark" href="' + esc(sectionUrl("home")) + '" data-go="home" aria-label="Home">' + knight + '</a><b>Chess analysis</b>' + theme + '</header>');
    document.body.insertAdjacentHTML("beforeend",
      '<nav class="tabbar" aria-label="Sections">' + phone.map(function (s) { return link(s, "", 24, plain); }).join("") +
      '<button id="ui-more-btn" aria-expanded="false" aria-controls="ui-more">' + uiIcon("more", 24) + 'More</button></nav>' +
      '<div class="ui-more" id="ui-more">' + rest.map(function (s) { return link(s, "", 22, plain); }).join("") + '</div>');      // after its button, so Tab goes from the button into the menu
    document.body.classList.add("ui");
    shellOn = true;
    paintThemeButtons();
    document.addEventListener("click", function (e) {
      var t = e.target, a = t.closest && t.closest("a[data-sec],a[data-go]");
      if (a) {
        if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;          // a new tab or window: the link's own address does it
        e.preventDefault(); goSection(a.dataset.sec || a.dataset.go, true, a.dataset.sub); return;
      }
      if (t.closest && t.closest(".ui-skip")) {          // jump to the page without changing the address
        e.preventDefault(); view.setAttribute("tabindex", "-1"); view.focus(); return;
      }
      if (t.closest && t.closest(".ui-theme")) return switchTheme();
      var m = t.closest && t.closest("#ui-more-btn");
      if (m) { var open = document.getElementById("ui-more").classList.toggle("open"); m.setAttribute("aria-expanded", String(open)); return; }
      closeMore();
    });
    document.addEventListener("keydown", function (e) {
      var box = document.getElementById("ui-more");
      if (e.key === "Escape" && box && box.classList.contains("open")) { closeMore(); try { document.getElementById("ui-more-btn").focus(); } catch (x) {} }
    });
    window.addEventListener("popstate", function () {
      if (!drawnOnce) return;             // the page is still loading: the first screen is drawn from the address anyway
      var name = sectionOfAddress(), sub = subOfAddress();
      if (name === "play" && sectionNow() === "play" && friendOfAddress() === (state.friend ? state.friend.id : "")) return;      // the same game, or none: the screen stays
      if (name === sectionNow() && sub === subNow() && name !== "review" && name !== "train" && name !== "play") return;      // only the part after # changed: the screen stays
      goSection(name, false, sub);
    });
  } catch (e) { try { console.warn("The site's frame could not be drawn", e); } catch (x) {} }
})();
