"use strict";
/* ---------- navigation ---------- */
var view = $("#view"), tabs = $("#tabs");
try { new MutationObserver(afterRender).observe(view, { childList: true }); } catch (e) {}
// Something changed in the background (new games arrived, analyses came from the cloud). Redraw the screen
// only where that is safe: never over an open game or trainer, and never over a screen opened from the
// games list (pasting a PGN), where typed text would be lost.
function backgroundRedraw() {
  if (fullScreen() || !state.user) return;
  if (state.tab === "games") { if ($("#refresh")) renderGames(); }
  else render();
}
// A choice redraws its screen: the button that was pressed is found again, so the keyboard keeps its place.
function redrawFrom(b, draw) {
  var mark = function (x) { return [].map.call(x.attributes, function (a) { return a.name.indexOf("data-") ? "" : a.name + "=" + a.value; }).join("|"); };
  var box = "", key = "";
  try { box = b.parentNode.id; key = mark(b); } catch (e) {}
  draw();
  try {
    var again = box ? [].filter.call(document.getElementById(box).querySelectorAll("button"), function (x) { return mark(x) === key; })[0] : null;
    if (again && document.activeElement !== again) again.focus({ preventScroll: true });
  } catch (e) {}
}
// The screen was swapped and the link or button that was pressed went with it: the keyboard, and a screen reader,
// start from the top of the new page.
function landOnPage() {
  try {
    var el = document.activeElement;
    if (el && el !== document.body && document.documentElement.contains(el)) return;
    view.setAttribute("tabindex", "-1"); view.focus({ preventScroll: true });
  } catch (e) {}
}
function fullScreen() { return !!state.game || !!(state.train && state.train.mode !== "home"); }
function setTab(tab) { if (tab !== state.tab) haptic("pick"); state.tab = tab; state.sub = ""; state.game = null; if (state.train) state.train.closed = true; state.train = null; render(); window.scrollTo(0, 0); }
tabs.addEventListener("click", function (e) { var b = e.target.closest("button"); if (b) setTab(b.dataset.tab); });
function render() {
  var full = fullScreen();
  tabs.hidden = !state.user || full;
  document.body.classList.toggle("full", tabs.hidden);
  Array.prototype.forEach.call(tabs.querySelectorAll("button"), function (b) { b.setAttribute("aria-current", b.dataset.tab === state.tab ? "true" : "false"); });
  try { if (tg && tg.BackButton) { full ? tg.BackButton.show() : tg.BackButton.hide(); } } catch (e) {}
  view.onclick = null;
  markShell();
  if (state.tab === "play" && !state.game && !state.train) return renderFriend();      // a friend who was sent a link needs no username
  if (!state.user && !(state.train && state.train.mode === "analysis")) return renderSetup();
  if (state.game) return renderGame();
  if (state.train) return renderTrain();        // trainers and the analysis board take the whole screen
  if (state.tab === "train") return renderTrain();
  if (state.tab === "openings") return renderOpenings();
  if (state.tab === "stats") return renderStats();
  if (state.tab === "settings") return renderSettings();
  if (state.tab === "scout") return renderScout();
  if (state.tab === "home") return renderHome();
  if (state.sub === "add") return renderPaste();        // games/add/
  renderGames();
}
// On a computer the board must not slide when the page scrolls: pin it exactly where it first appears.
function pinBoard() {
  var bw = $(".view.split > .stage") || $(".view.split > .board-wrap"), head = $(".view.split > .g-head");
  if (!bw || !head || window.innerWidth < 900) return;
  bw.style.top = (head.offsetTop + head.offsetHeight + 14) + "px";
}
window.addEventListener("resize", pinBoard);
function goBack() {
  if (state.game) return closeGame();
  if (!state.train) return;
  if (state.train.pushed && !state.train.returnGame) {
    state.train.pushed = false;
    try { if (sectionNow() === "analysis") { clearTimeout(addressTimer); syncAddress(false); } history.back(); return; } catch (e) {}
  }      // the board has its own history entry: leave through it
  if (!state.train.returnGame && state.train.mode !== "analysis" && entryUp()) { try { history.back(); return; } catch (e) {} }      // a course or a trainer with a history entry of its own: leave through it
  var course = state.train.mode === "course" || state.train.mode === "streak" ? state.train.course : null, home = state.train.returnGame;
  state.train.closed = true;
  if (home) return openGame(home.id, home.ply);       // the analysis board was opened from a game: go back to it
  state.train = course ? { mode: "courseHome", course: course } : null;      // a line goes back to its course, everything else to Train
  render(); window.scrollTo(0, 0); landOnPage();
}
try { tg && tg.BackButton && tg.BackButton.onClick(goBack); } catch (e) {}

