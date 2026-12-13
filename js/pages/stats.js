"use strict";
/* ---------- stats ---------- */
var batch = { running: false, stop: false, done: 0, total: 0 };
function statRow(name, w, n, extra) { return '<li class="row"><div class="row-top"><span class="name">' + name + '</span><span class="val">' + pct(w, n) + '</span></div><div class="small muted">' + extra + '</div></li>'; }
function lossEnds(games) {
  var ends = {}, l = 0; games.forEach(function (g) { if (g.result === "loss") { ends[g.code] = (ends[g.code] || 0) + 1; l++; } });
  return { ends: ends, losses: l };
}
var END_NAMES = { checkmated: "checkmate", timeout: "running out of time", resigned: "resigning", abandoned: "leaving the game" };
// How the clock relates to your blunders, from the analysed games that have clock times.
function clockStats() {
  var buckets = [["More than half your time left", 0.5], ["20–50% of your time left", 0.2], ["5–20% of your time left", 0.05], ["Under 5% of your time left", 0]]
    .map(function (b) { return { name: b[0], min: b[1], moves: 0, bad: 0 }; });
  var out = { buckets: buckets, games: 0, spent: 0, moves: 0, spentBad: 0, bad: 0, phase: { o: 0, m: 0, e: 0 } };
  analysedGames().forEach(function (x) {
    var g = x.g, rep = x.rep; if (g.local || !timeControl(g)) return;
    out.games++;
    for (var i = g.color === "white" ? 0 : 1; i < rep.kinds.length; i += 2) {
      var c = clockAt(g, i); if (!c) continue;
      var frac = c.before / c.base, bad = rep.kinds[i] === "b";
      var b = buckets.filter(function (k) { return frac >= k.min; })[0];
      b.moves++; out.moves++; out.spent += c.spent; out.phase[rep.phases[i]] += c.spent;
      if (bad) { b.bad++; out.bad++; out.spentBad += c.spent; }
    }
  });
  return out;
}
function clockSection() {
  var cs = clockStats(); if (!cs.games || !cs.moves) return "";
  var rate = function (b) { return b.moves ? b.bad / b.moves * 100 : 0; }, top = Math.max.apply(null, cs.buckets.map(rate)) || 1;
  var html = '<h2>You and the clock</h2><p class="muted">Blunders per 100 of your moves, by how much time you had. From ' + plural(cs.games, "analysed game") + ' with clock times.</p><ul class="rows">';
  cs.buckets.forEach(function (b) {
    if (!b.moves) return;
    html += '<li class="row"><div class="row-top"><span class="name">' + b.name + '</span><span class="val">' + rate(b).toFixed(1) + '</span></div>' +
      '<div class="bar"><i style="width:' + rate(b) / top * 100 + '%;background:var(--bad)"></i></div><div class="small muted">' + plural(b.moves, "move") + ', ' + plural(b.bad, "blunder") + '</div></li>';
  });
  html += '</ul>';
  var low = { moves: cs.buckets[2].moves + cs.buckets[3].moves, bad: cs.buckets[2].bad + cs.buckets[3].bad }, high = cs.buckets[0], notes = [];
  if (low.moves >= 30 && high.moves >= 30) {
    var ratio = rate(low) / (rate(high) || 0.01);
    notes.push(ratio >= 1.8 ? "You blunder about " + (ratio >= 9.5 ? "10 or more" : ratio.toFixed(1).replace(/\.0$/, "")) + " times as often when you are low on time. Keeping more time for the end of the game would help most here."
      : ratio <= 0.7 ? "You blunder less when low on time than with plenty of it, so the clock isn’t the cause. Use your time when the position gets sharp."
      : "Your blunder rate barely changes with the clock, so time pressure isn’t the main cause.");
  } else notes.push("There aren’t enough moves in time trouble yet to say whether the clock causes your blunders.");
  if (cs.bad >= 5) {
    var avg = cs.spent / cs.moves, avgBad = cs.spentBad / cs.bad;
    notes.push("You spend " + avg.toFixed(1) + " s on an average move and " + avgBad.toFixed(1) + " s on the moves that turn out to be blunders." +
      (avgBad < avg * 0.6 ? " Those blunders are played quickly: pause before you let go of the piece." : avgBad > avg * 1.6 ? " You often blunder after a long think, so check the simple threats before going deep." : ""));
  }
  var total = cs.phase.o + cs.phase.m + cs.phase.e;
  if (total > 0) notes.push("Where your clock goes: opening " + pct(cs.phase.o, total) + ", middlegame " + pct(cs.phase.m, total) + ", endgame " + pct(cs.phase.e, total) + ".");
  return html + notes.map(function (t) { return '<p>' + t + '</p>'; }).join("");
}
// What kinds of mistake you make most, from the analyses that recorded a reason for each one.
function habitSection() {
  var n = {}, total = 0;
  analysedGames().forEach(function (x) { x.rep.moments.forEach(function (m) { var k = mistakeGroup(m.t); if (k) { n[k] = (n[k] || 0) + 1; total++; } }); });
  if (total < 5) return "";
  var keys = Object.keys(n).sort(function (a, b) { return n[b] - n[a]; });
  return '<h2 class="with-face">' + coachFace() + 'Your mistakes by kind</h2><p class="muted">From ' + plural(total, "mistake") + ' and blunders I could put a reason to.</p><ul class="rows">' + keys.map(function (k) {
    return '<li class="row"><div class="row-top"><span class="name">' + MISTAKE_GROUPS[k].name + '</span><span class="val">' + pct(n[k], total) + '</span></div><div class="bar"><i style="width:' + n[k] / n[keys[0]] * 100 + '%;background:var(--warn)"></i></div></li>';
  }).join("") + '</ul><div class="note">' + MISTAKE_GROUPS[keys[0]].tip + '</div>';
}
// Your rating after each game in one time control, oldest first, with what the chart says about it.
// Chess.com gives the rating you had when the game ended, so each point is the rating that game left you with.
function ratingSeries(games, tc) {
  var pts = games.filter(function (g) { return !g.local && g.tc === tc && g.ur > 0 && g.end > 0; })
    .sort(function (a, b) { return a.end - b.end; }).map(function (g) { return { t: g.end, r: g.ur }; });
  if (!pts.length) return null;
  var rs = pts.map(function (p) { return p.r; }), last = pts[pts.length - 1];
  var hi = Math.max.apply(null, rs), lo = Math.min.apply(null, rs), month = last.t - 30 * 86400;
  var before = pts.filter(function (p) { return p.t <= month; }).pop();
  var peakAt = pts.filter(function (p) { return p.r === hi; }).pop().t;
  return { pts: pts, now: last.r, hi: hi, lo: lo, peakAt: peakAt, month: before ? last.r - before.r : null, from: pts[0].t, to: last.t };
}
// The time controls worth a chart: at least 3 rated games, the most played first.
function ratingKinds(games) {
  var n = {}; games.forEach(function (g) { if (!g.local && g.ur > 0 && g.end > 0) n[g.tc] = (n[g.tc] || 0) + 1; });
  return Object.keys(n).filter(function (t) { return n[t] >= 3; }).sort(function (a, b) { return n[b] - n[a]; });
}
// An SVG line of the ratings. It stretches to the width of the screen, so it carries no text of its own.
function ratingChart(s) {
  var W = 320, H = 120, pad = 6, span = Math.max(s.hi - s.lo, 20), mid = (s.hi + s.lo) / 2, lo = mid - span / 2 - span * 0.08, hi = mid + span / 2 + span * 0.08;
  var pts = s.pts, step = Math.ceil(pts.length / 300);
  if (step > 1) pts = pts.filter(function (p, i) { return i % step === 0 || i === pts.length - 1; });
  var t0 = s.from, t1 = s.to > s.from ? s.to : s.from + 1;
  var xy = pts.map(function (p, i) {
    var x = pts.length === 1 ? W / 2 : pad + (W - 2 * pad) * (s.to > s.from ? (p.t - t0) / (t1 - t0) : i / (pts.length - 1));
    return x.toFixed(1) + "," + (pad + (H - 2 * pad) * (hi - p.r) / (hi - lo)).toFixed(1);
  });
  var end = xy[xy.length - 1].split(",");
  return '<svg class="rchart" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="Rating from ' + pts[0].r + ' to ' + s.now + '">' +
    '<polygon class="rchart-fill" points="' + xy[0].split(",")[0] + ',' + H + ' ' + xy.join(" ") + ' ' + end[0] + ',' + H + '"/>' +
    '<polyline class="rchart-line" points="' + xy.join(" ") + '"/></svg>';
}
function shortDate(t) { return new Date(t * 1000).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }); }
function ratingBody(s) {
  var change = s.month === null ? "" : s.month === 0 ? "No change in the last 30 days." : (s.month > 0 ? "Up " : "Down ") + Math.abs(s.month) + " in the last 30 days.";
  return '<p><b class="num" style="font-size:19px">' + s.now + '</b> now. ' + change + '</p>' + ratingChart(s) +
    '<div class="rchart-axis small muted"><span>' + shortDate(s.from) + '</span><span>' + shortDate(s.to) + '</span></div>' +
    '<p class="small muted">Highest ' + s.hi + ' on ' + shortDate(s.peakAt) + ', lowest ' + s.lo + ', over ' + plural(s.pts.length, "game") + '.</p>';
}
var ratingTc = "";
function ratingSection(all) {
  var kinds = ratingKinds(all); if (!kinds.length) return "";
  if (kinds.indexOf(ratingTc) < 0) ratingTc = kinds[0];
  var cap = function (t) { return t.charAt(0).toUpperCase() + t.slice(1); };
  return '<h2>Your rating</h2>' + (kinds.length > 1 ? '<div class="seg" id="rtc">' + kinds.map(function (t) {
    return '<button data-tc="' + esc(t) + '" aria-pressed="' + (t === ratingTc) + '">' + esc(cap(t)) + '</button>'; }).join("") + '</div>' : '<p class="muted">' + esc(cap(kinds[0])) + '</p>') +
    '<div id="rbody">' + ratingBody(ratingSeries(all, ratingTc)) + '</div>';
}
function wireRating(all) {
  var seg = $("#rtc"); if (!seg) return;
  Array.prototype.forEach.call(seg.querySelectorAll("button"), function (b) {
    b.onclick = function () {
      ratingTc = b.getAttribute("data-tc");
      Array.prototype.forEach.call(seg.querySelectorAll("button"), function (o) { o.setAttribute("aria-pressed", String(o === b)); });
      $("#rbody").innerHTML = ratingBody(ratingSeries(all, ratingTc));
    };
  });
}
function renderStats() {
  var all = state.games.filter(function (g) { return !g.local; }), n = all.length;
  var c = function (f) { return all.filter(f).length; };
  var w = c(function (g) { return g.result === "win"; }), d = c(function (g) { return g.result === "draw"; }), l = n - w - d;
  var html = '<h1>' + esc(state.user) + '</h1>';
  if (!n) html += '<p class="muted">No games loaded yet.</p>';
  else {
    html += '<p class="muted">' + plural(n, "game") + ' loaded.</p>' + wdlBar(w, d, l) + '<p><b class="num" style="font-size:19px">' + pct(w, n) + '</b> won, ' + pct(d, n) + ' drawn, ' + pct(l, n) + ' lost</p><ul class="rows">';
    [["white", "As White"], ["black", "As Black"]].forEach(function (p) {
      var k = c(function (g) { return g.color === p[0]; }); if (k) html += statRow(p[1], c(function (g) { return g.color === p[0] && g.result === "win"; }), k, plural(k, "game"));
    });
    var tcs = {}; all.forEach(function (g) { tcs[g.tc] = (tcs[g.tc] || 0) + 1; });
    Object.keys(tcs).sort(function (a, b) { return tcs[b] - tcs[a]; }).forEach(function (t) {
      html += statRow(t.charAt(0).toUpperCase() + t.slice(1), c(function (g) { return g.tc === t && g.result === "win"; }), tcs[t], plural(tcs[t], "game"));
    });
    html += '</ul>' + ratingSection(all);
    if (l) {
      var ends = lossEnds(all).ends;
      html += '<h2>How your losses end</h2><ul class="rows">' + Object.keys(ends).sort(function (a, b) { return ends[b] - ends[a]; }).slice(0, 4).map(function (k) {
        return '<li class="row"><div class="row-top"><span class="name">By ' + (END_NAMES[k] || k) + '</span><span class="val">' + pct(ends[k], l) + '</span></div><div class="bar"><i style="width:' + ends[k] / l * 100 + '%"></i></div></li>';
      }).join("") + '</ul>';
    }
  }
  var done = state.games.filter(function (g) { return g.a; });
  html += '<h2>How you play each phase</h2>';
  if (!done.length) html += '<p class="muted">Analyse some games to see your accuracy in the opening, middlegame and endgame.</p>';
  else {
    var mean = function (key) { var v = done.map(function (g) { return g.a[key]; }).filter(function (x) { return x !== null && x !== undefined; }); return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null; };
    var phases = [["Opening", mean("o"), "bo"], ["Middlegame", mean("m"), "bm"], ["Endgame", mean("e"), "be"]];
    var sum = function (key) { return done.reduce(function (a, g) { return a + (g.a[key] || 0); }, 0); }, blunders = sum("bo") + sum("bm") + sum("be");
    html += '<p class="muted">From ' + plural(done.length, "analysed game") + '. Average accuracy <b class="num">' + Math.round(mean("acc")) + '%</b>, with ' + (sum("b") / done.length).toFixed(1) + ' blunders and ' + (sum("mi") / done.length).toFixed(1) + ' mistakes a game.</p><ul class="rows">';
    phases.forEach(function (p) {
      if (p[1] === null) return;
      html += '<li class="row"><div class="row-top"><span class="name">' + p[0] + '</span><span class="val">' + Math.round(p[1]) + '%</span></div><div class="bar"><i style="width:' + p[1] + '%"></i></div>' +
        '<div class="small muted">' + (blunders ? pct(sum(p[2]), blunders) + ' of your blunders happen here' : 'No blunders here') + '</div></li>';
    });
    html += '</ul>';
    var have = phases.filter(function (p) { return p[1] !== null; });
    if (have.length >= 2) {
      var weak = have.slice().sort(function (a, b) { return a[1] - b[1]; })[0][0];
      var tips = { Opening: "Learn the main ideas of the openings you play most, and develop all your pieces before attacking.",
        Middlegame: "Before every move, check what your opponent’s last move threatens, and solve tactics puzzles regularly.",
        Endgame: "Practise basic endgames: king and pawn, rook endgames, and bringing your king to the centre." };
      html += '<div class="note">Your weakest phase is the ' + weak.toLowerCase() + '. ' + tips[weak] + '</div>';
    }
    if (done.length < 10) html += '<p class="small muted">With only a few analysed games these numbers jump around.</p>';
    html += habitSection();
    html += clockSection();
  }
  var left = state.games.filter(function (g) { return !g.a && !g.skip; }).length;
  if (batch.running) html += '<p class="small muted" id="btext" role="status">Analysing game ' + (batch.done + 1) + ' of ' + batch.total + '… Keep this screen open.</p><div class="progress"><i id="bbar" style="width:' + batch.done / batch.total * 100 + '%"></i></div><button class="btn quiet wide" id="bstop">Stop</button>';
  else if (left) html += (batch.error ? '<div class="note err">' + esc(batch.error) + '</div>' : '') + '<button class="btn wide" id="bgo">Analyse ' + Math.min(10, left) + ' more ' + (Math.min(10, left) === 1 ? "game" : "games") + '</button>';
  html += '<p class="small muted" style="margin-top:26px">The analysis depth, sounds, board colours and your username are in <a class="link" href="' + esc(sectionUrl("settings")) + '" data-sec="settings">Settings</a>.</p>';
  view.className = "view"; view.innerHTML = html;
  wireRating(all);
  if ($("#bgo")) $("#bgo").onclick = runBatch;
  if ($("#bstop")) $("#bstop").onclick = function () { batch.stop = true; this.disabled = true; this.textContent = "Stopping…"; };
}
async function runBatch() {
  var todo = state.games.filter(function (g) { return !g.a && !g.skip; }).slice(0, 10);
  batch = { running: true, stop: false, done: 0, total: todo.length, error: "" };
  batchRedraw();
  for (var i = 0; i < todo.length && !batch.stop; i++) {
    try {
      var rep = await analyseGame(todo[i], function (f) { var bar = $("#bbar"); if (bar) bar.style.width = (batch.done + f) / batch.total * 100 + "%"; }, function () { return batch.stop; });
      if (batch.stop && !state.user) break;
      saveReport(todo[i], rep);
    } catch (e) {
      if (/too short/.test(e.message || "")) { todo[i].skip = 1; saveGames(); }
      else if (!batch.stop) { batch.error = e.message || "Analysis failed."; break; }
    }
    batch.done++;
    var text = $("#btext"); if (text && batch.done < batch.total) text.textContent = "Analysing game " + (batch.done + 1) + " of " + batch.total + "… Keep this screen open.";
  }
  batch.running = false;
  batchRedraw();
}
// The run is started from Stats or from the games list: redraw whichever of the two is on screen.
function batchRedraw() {
  if (fullScreen() || !state.user) return;
  if (state.tab === "stats") renderStats();
  else if (state.tab === "games" && $("#refresh")) renderGames();
}

