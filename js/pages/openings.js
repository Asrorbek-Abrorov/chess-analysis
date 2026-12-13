"use strict";
/* ---------- openings ---------- */
function wdlBar(w, d, l) { var n = w + d + l || 1; return '<div class="wdl"><i class="w" style="width:' + w / n * 100 + '%"></i><i class="d" style="width:' + d / n * 100 + '%"></i><i class="l" style="width:' + l / n * 100 + '%"></i></div>'; }
function byFamily(games, color) {
  var groups = {};
  games.forEach(function (g) {
    if (g.local || g.color !== color) return;
    var o = groups[g.family] || (groups[g.family] = { family: g.family, n: 0, win: 0, draw: 0, loss: 0 }); o.n++; o[g.result]++;
  });
  return Object.keys(groups).map(function (k) { return groups[k]; }).sort(function (a, b) { return b.n - a.n; });
}
function familyScore(r) { return (r.win + r.draw / 2) / r.n; }
function familyRow(r, tappable) {
  var inner = '<div class="row-top"><span class="name">' + esc(r.family) + '</span><span class="val">' + pct(r.win + r.draw / 2, r.n) + '</span></div>' +
    wdlBar(r.win, r.draw, r.loss) + '<div class="small muted">' + plural(r.n, "game") + ': ' + r.win + ' won, ' + r.draw + ' drawn, ' + r.loss + ' lost</div>';
  return tappable ? '<li><button class="row" data-f="' + esc(r.family) + '">' + inner + '</button></li>' : '<li class="row">' + inner + '</li>';
}
function renderOpenings() {
  var color = state.openColor, rows = byFamily(state.games, color);
  var solid = rows.filter(function (r) { return r.n >= 5; }), verdict = "";
  if (solid.length >= 2) {
    var best = solid.slice().sort(function (a, b) { return familyScore(b) - familyScore(a); })[0], worst = solid.slice().sort(function (a, b) { return familyScore(a) - familyScore(b); })[0];
    if (best !== worst) verdict = '<p>You score best with the <b>' + esc(best.family) + '</b> (' + pct(best.win + best.draw / 2, best.n) + ') and worst with the <b>' + esc(worst.family) + '</b> (' + pct(worst.win + worst.draw / 2, worst.n) + ').</p>';
  }
  view.className = "view"; view.innerHTML = '<h1>Your openings</h1><p class="muted lead">How you score with each opening you play, from the games loaded here. A win counts 1 and a draw ½, so 50% means you break even.</p>' +
    '<div class="seg"><button data-c="white" aria-pressed="' + (color === "white") + '">As White</button><button data-c="black" aria-pressed="' + (color === "black") + '">As Black</button></div>' + verdict +
    (rows.length ? '<ul class="rows">' + rows.slice(0, 25).map(function (r) { return familyRow(r, true); }).join("") +
      '</ul><p class="small muted" style="margin-top:10px">Tap an opening to see its games. To practise one, use the Train tab.</p>' : '<p class="muted empty">No games as ' + color + ' yet.</p>');
  $(".seg").onclick = function (e) {
    var b = e.target.closest("button"); if (!b) return;
    state.openColor = b.dataset.c; renderOpenings();
    var again = $('.seg button[aria-pressed="true"]'); if (again) again.focus();       // the page was drawn anew
  };
  pageAddress();
  var ul = $(".rows"); if (ul) ul.onclick = function (e) { var b = e.target.closest("button"); if (b) { state.filter = { family: b.dataset.f, color: color }; state.shown = 0; goSection("games", true); } };
}

