"use strict";
/* ---------- setup ---------- */
function renderSetup(message) {
  view.className = "view"; view.classList.add("setup"); view.innerHTML =
    '<h1>See where your games turn</h1>' +
    coachSay('Hi, I’m your coach. Enter your Chess.com username and I’ll load your recent games and go through each one with the Stockfish engine: where you blundered, what was better, and how you played the opening, middlegame and endgame.') +
    '<div class="field"><input type="text" id="name" placeholder="Chess.com username" aria-label="Chess.com username" autocapitalize="none" autocomplete="off" spellcheck="false" value="' + esc(state.user || launch.user) + '">' +
    '<button class="btn" id="go">Load games</button></div>' +
    (launch.link && !launch.used ? '<p class="muted small">The game you opened from Telegram will open as soon as your games are loaded.</p>' : '') +
    '<div id="msg" role="alert">' + (message ? '<div class="note err">' + esc(message) + '</div>' : '') + '</div>';
  var input = $("#name"), go = $("#go");
  go.onclick = function () { chooseUser(input.value); };
  input.onkeydown = function (e) { if (e.key === "Enter") chooseUser(input.value); };
}
async function chooseUser(raw) {
  var name = raw.trim().replace(/^@/, ""), go = $("#go");
  if (!/^[A-Za-z0-9_-]{3,30}$/.test(name)) { $("#msg").innerHTML = '<div class="note err">That doesn’t look like a Chess.com username.</div>'; return; }
  if (go) { go.disabled = true; go.textContent = "Loading…"; }
  state.games = []; state.archives = { all: [], done: [] };
  try {
    await loadGames(name, false);
    gamesChecked = true;
    state.user = name; store.set("user", name); state.tab = pageTab();
    cloud.pushSettings();
    render();
    tryPendingGame(true);           // the page was opened at a game's address before you signed in
    trainAtStart();                 // or at a course's
    scoutAtStart();                 // or at a player's in Scout
    cloud.syncReports().then(function (n) { if (n) backgroundRedraw(); });
    followLaunch();
  } catch (e) {
    if (fullScreen()) return;           // a position from a link is open: don't draw the setup screen over it
    renderSetup(e.message || "Something went wrong."); if ($("#name")) $("#name").value = name;
  }
}

