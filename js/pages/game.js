"use strict";
function renderGame() {
  var G = state.game, g = G.meta, rep = G.report, n = G.sans.length, flip = g.color === "black";
  var i = G.ply - 1;                                             // index of the move that led to this position
  var moment = rep && i >= 0 ? rep.moments.filter(function (m) { return m.ply === i; })[0] : null;
  var marks = { tints: {} }, fen = G.fens[G.ply];
  var R = G.retry && moment && G.retry.ply === i ? G.retry : null;      // you are trying to find the better move for this mistake
  var asked = G.ask && G.ask.ply === G.ply && !G.showBest && !R ? G.ask : null;
  // F: a line of moves shown as numbered arrows: the better line for your mistake, or the line the coach is talking about
  var F = null;
  if (!R && moment && G.showBest && moment.best) F = G.best && G.best.ply === i ? G.best : (G.best = bestFollow(G, i, moment));
  else if (asked && asked.follow) F = asked.follow;
  G.shown = F;
  if (R) {
    fen = R.t.chess.fen();
    if (R.status === "ask") marks = tapMarks(R.t, { tints: {} });
    if (R.last) marks.tints[R.last.from] = marks.tints[R.last.to] = R.status === "right" ? TINT.good : TINT.last;
  } else if (F && (F.kind === "best" || F.step)) {
    var fm = F.moves[Math.max(0, F.step - 1)];
    fen = F.step ? fm.fen : F.base;
    marks.tints[fm.from] = marks.tints[fm.to] = F.step ? TINT.last : TINT.good;
  } else if (moment && G.showBest && moment.best) {
    fen = G.fens[i]; var bm = uciToMove(moment.best);
    marks.tints[bm.from] = TINT.good; marks.tints[bm.to] = TINT.good; marks.arrow = bm;
  } else if (i >= 0) {
    var cls = rep ? moveClass(G.sans, rep, i) : "";
    marks.tints[G.moves[i].from] = marks.tints[G.moves[i].to] = cls ? MOVE_CLASS[cls].tint : TINT.last;
    if (cls) marks.badge = { sq: G.moves[i].to, kind: cls };
    if (calloutText(cls)) marks.callout = { sq: G.moves[i].to, kind: cls, text: calloutText(cls) };      // a label floats over a key move
    var slip = oppSlip(rep, i);      // your opponent's blunder or mistake: an arrow shows the move that punishes it
    if (slip && slip.best && !asked) { try { marks.arrow = uciToMove(slip.best); } catch (e) {} }
  }
  if (F) marks.arrows = followArrows(F, F.step).concat(F.step ? [] : F.extra);
  else if (asked && asked.arrows.length) marks.arrows = asked.arrows;
  // An army's portraits belong to pieces, not to kinds of piece: the board is told which knight, bishop and
  // rook is which, from the moves of the game and then along the line that is being played on it (a retry,
  // a line the coach shows). Nothing is added while both sides play the classic pieces.
  if (armyThemed()) {
    // Where the line starts: the better line of a mistake, like a retry, from the position before that move; a
    // line of the coach's from the position on the board. The coach's line is not looked up by its own first
    // position, which is not one of the game's when it shows a threat: there the same side moves again.
    var lineOn = !R && F && (F.kind === "best" || F.step), base = R || (lineOn && F.kind === "best") ? i : lineOn ? G.ply : G.fens.indexOf(fen);
    if (lineOn && base >= 0 && G.fens[base].split(" ")[0] !== String(F.base).split(" ")[0]) base = -1;      // not the line of this position after all: the board works the pieces out itself
    var whose = base < 0 ? undefined : boardSlots(G.fens[0], G.moves, base, R ? R.t.chess.history({ verbose: true }) : lineOn ? F.moves.slice(0, F.step) : []);
    if (whose) marks.slots = whose;
  }
  var mine = i >= 0 && ((G.fens[i].split(" ")[1] === "w") === (g.color === "white"));
  var kind = rep && i >= 0 ? kindOf(rep, i) : "";
  var clk = i >= 0 ? clockAt(g, i) : null;
  var clockHtml = clk ? '<span class="clock">' + clockText(clk.left) + ' left, ' + (clk.spent < 10 ? clk.spent.toFixed(1) : Math.round(clk.spent)) + ' s used</span>' : '';
  // The title line and the graph/buttons under it never change size, so nothing jumps while you step through.
  // The explanation, which varies in length, comes after them.
  // say: what the coach says about this move. It has a part of its own: above the board on a phone, on top
  // of the panel on a computer. The small number in it is your chance to win in this position.
  // body: what else belongs to the move (the better line, the buttons), under the list of moves.
  var title, body = "", say = "";
  var odds = rep && rep.wp[G.ply] !== undefined ? '<span class="odds num" title="Your chance to win here">' + rep.wp[G.ply] + '%</span>' : '';
  if (i < 0) { title = '<div class="mv">Starting position</div>'; say = coachLine(G, -1); body = '<div class="why muted">Use the arrows or swipe the board to step through the game.</div>'; }
  else {
    var cls = rep ? moveClass(G.sans, rep, i) : "";
    var lead = moment ? '<b>' + esc(G.sans[i]) + '</b> is a ' + (moment.kind === "miss" ? "missed chance" : moment.kind) + '. ' : '';
    title = '<div class="mv">' + esc(moveNo(G.fens[i]) + " " + G.sans[i]) + (kind ? KIND_SIGN[kind] : '') + (cls ? '<span class="tag" style="background:' + MOVE_CLASS[cls].c + '">' + MOVE_CLASS[cls].word + '</span>' : '') + '</div>' + clockHtml;
    var went = moment ? 'Your position went from <span class="num">' + moment.ev0 + '</span> to <span class="num">' + moment.ev1 + '</span>' +
      (moment.punish ? ' after <b>' + esc(moveNo(G.fens[i + 1]) + " " + moment.punish) + '</b>' : '') + '.' : '';
    if (R) {
      // Retry: the board shows the position before the mistake and takes your move.
      if (R.status === "right") {
        say = (R.exact ? 'Correct. ' : 'That works too. ') + 'In the game you played <b>' + esc(G.sans[i]) + '</b>. ' + esc(moment.why || "");
        body = '<div class="feedback"><div class="verdict good">' + (R.exact ? 'Correct' : 'That works too') + '</div>' +
          (R.exact ? '' : '<div class="small muted">The engine’s first choice was ' + esc(moveNo(G.fens[i]) + " " + moment.bestSan) + '.</div>') +
          '<div class="btn-row"><button class="btn" id="rdone">Back to the review</button></div></div>';
      } else {
        say = R.status === "checking" ? THINKING : R.note ? R.hint || esc(R.note)
          : lead + 'Now find something better. Drag a piece to its square, or tap the piece and then the square.';
        body = '<div class="feedback">' + (R.status === "checking" ? '<div class="verdict">Checking your move…</div>'
          : (R.note ? '<div class="verdict bad">' + esc(R.note) + '</div>' : '<div class="verdict">Find a better move than ' + esc(G.sans[i]) + '</div>') +
          '<div class="btn-row"><button class="btn quiet" id="rshow">Show the answer</button><button class="btn quiet" id="rdone">Stop</button></div>') + '</div>';
      }
    } else if (moment && !G.seen[i] && moment.best) {
      // Your mistake, and the better move has not been shown yet: offer to find it first.
      var gives = moment.bestSan && (moment.why || "").indexOf(moment.bestSan) >= 0;      // the explanation would name the answer
      say = odds + lead + esc(gives || !moment.why ? (moment.kind === "miss" ? "Your opponent had just slipped, and there was a way to make them pay." : "There was a better move here.") : moment.why);
      body = '<div class="why">' + went + '</div>' +
        '<div class="btn-row"><button class="btn" id="rtry">Retry this move</button><button class="btn quiet" id="toggle">Show follow-up</button></div>';
    } else if (moment && G.showBest && F) {
      // The better line is on the board as numbered arrows, and can be played out.
      say = odds + lead + esc(moment.why || "");
      body = '<div class="why">Better was <b>' + esc(moment.line || moveNo(G.fens[i]) + " " + moment.bestSan) + '</b>' + (moment.does ? ', which ' + esc(moment.does) : '') + '.</div>' +
        '<div class="btn-row">' + (F.moves.length > 1 ? '<button class="btn" id="fplay"' + (F.playing ? ' disabled' : '') + '>' + followLabel(F) + '</button>' : '') +
        '<button class="btn quiet" id="toggle">Show what I played</button></div>';
    } else if (moment) {
      say = odds + lead + esc(moment.why || "");
      body = '<div class="why">Better was <b>' + esc(moveNo(G.fens[i]) + " " + moment.bestSan) + '</b>' + (moment.does ? ', which ' + esc(moment.does) : '') + '. ' + went + ' ' +
        '<button class="link" id="toggle">' + (G.showBest ? 'Show what I played' : 'Show follow-up') + '</button>' +
        (moment.best ? ' <button class="link" id="rtry">Retry this move</button>' : '') + '</div>';
    } else say = odds + coachLine(G, i);
  }
  // Parts that only depend on the analysis are made once and kept.
  if (!G.cache || G.cache.rep !== rep) G.cache = { rep: rep, rest: "", restKey: null,
    strip: G.sans.map(function (san, k) {
      var kk = rep ? kindOf(rep, k) : "", cl = rep ? moveClass(G.sans, rep, k) : "", ic = STRIP_ICON[cl], white = G.fens[k].split(" ")[1] === "w";
      return (white ? '<span class="no">' + G.fens[k].split(" ")[5] + '.</span>' : '') +
        '<button data-ply="' + (k + 1) + '"' + (kk ? ' class="' + kk + '"' : '') + '>' + esc(san) + (ic ? '<i class="ic ' + cl + '" style="background:' + MOVE_CLASS[cl].c + '">' + ic + '</i>' : '') + '</button>';
    }).join(""),
    graph: rep ? graphSvg(rep, n) : "", phases: rep ? phaseBands(rep) : "" };
  var who = (g.guest ? esc(g.guest) + ', ' : '') + (g.color === "white" ? "White" : "Black") + ' vs ' + esc(g.opp), meW = g.color === "white";
  var shown = (G.showBest || R) && moment ? i : G.ply, whiteToMove = fen.split(" ")[1] === "w";
  var bar = function (white) {              // one player's bar: the opponent's goes above the board, yours below
    var isMe = white === meW;
    return hudHtml({ name: isMe ? g.guest || state.user || "You" : g.opp, rating: isMe ? g.ur : g.or, white: white, fen: fen, clock: clockOf(g, shown, white), turn: whiteToMove === white });
  };
  var parts = [
    { id: "ghead", cls: "g-head", html: '<div><button class="back" id="back">‹ Back</button><div class="who" role="heading" aria-level="1">' + who + '</div>' +
      '<div class="small muted">' + esc(g.opening) + (g.end && !g.local ? ', ' + dateText(g.end) : '') + '</div></div>' +
      '<div class="g-tools"><span class="badge ' + g.result + '">' + { win: "Won", draw: "Draw", loss: "Lost" }[g.result] + '</span>' +
      (rep && !G.refining ? '<button class="icon-btn" id="share" aria-label="Share a picture of this move or game">' + SHARE_ICON + '</button>' : '') + '</div>' },
    { stage: { fen: fen, flip: flip, o: marks, bar: rep ? { win: rep.wp[shown], meWhite: meW } : null, top: bar(!meW), bot: bar(meW) } },
    { id: "caphead", cls: "caption cap-head", html: title },
    { id: "gsay", cls: "gsay", html: coachSay(say) }
  ];
  // (always in the list, shown only while the closer look is running: a screen keeps the same parts from one redraw to the next)
  if (rep) parts.push({ id: "gstatus", hidden: !G.refining, html: '<p class="muted small" id="ptext">Taking a closer look at the key moments…</p><div class="progress"><i id="pbar"></i></div>' });
  if (rep) parts.push({ id: "graph", cls: "graph", html: G.cache.graph }, { id: "gphases", html: G.cache.phases });
  else parts.push({ id: "gstatus", html: G.busy ? '<p class="muted small" id="ptext">Checking every move with Stockfish…</p><div class="progress"><i id="pbar"></i></div>'
    : G.error ? '<div class="note err">' + esc(G.error) + '</div><button class="btn wide" id="retry">Try again</button>' : '' });
  var said = asked ? (asked.busy ? THINKING : asked.html +
    (asked.follow && asked.follow.moves.length > 1 ? ' <button class="link" id="fplay"' + (asked.follow.playing ? ' disabled' : '') + '>' + followLabel(asked.follow) + '</button>' : '')) : '';
  parts.push(
    // (always the same, so the buttons are not redrawn under the finger; what changes is set after the page is drawn)
    { id: "gnav", cls: "nav five", html: '<button data-go="start" aria-label="First move">⏮</button><button data-go="prev" aria-label="Previous move">◀</button>' +
      '<button data-go="key" id="gkey"><span class="go">Next <i aria-hidden="true">▶▶</i></span><span class="stop">Pause <i aria-hidden="true">❚❚</i></span></button>' +
      '<button data-go="next" aria-label="Next move">▶</button><button data-go="end" aria-label="Last move">⏭</button>' },
    { id: "moves", cls: "moves", html: G.cache.strip },
    { id: "capbody", cls: "cap-body", html: body },
    { id: "ask", cls: "ask", hidden: !!R, html:
      (rep && i >= 0 ? '<button data-k="why" aria-pressed="' + !!(asked && asked.kind === "why") + '">' + (moment ? 'Why is this bad?' : 'Why this move?') + '</button>' : '') +
      (rep ? '<button data-k="threat" aria-pressed="' + !!(asked && asked.kind === "threat") + '">What’s the threat?</button>' : '') +
      '<button data-k="whatif">' + (i >= 0 ? 'What if I play something else?' : 'Try moves on this board') + '</button>' },
    { id: "gcoach", html: asked ? coachSay(said) : '' },
    { id: "gplayon", html: G.ply < n ? '<button class="btn quiet wide" id="playon" style="margin:0 0 6px">Play on from here against the coach</button>' : '' });
  if (rep) {
    var restKey = Object.keys(G.seen).sort().join(",");       // the part below changes only when a better move is revealed
    if (G.cache.restKey !== restKey) {
      var est = rep.estRating || {}, estLine = function (r) { return r ? '<div class="small muted est">played like <b class="num">' + r + '</b></div>' : ''; };
      var html = '<div class="summary"><div><div class="small muted">' + (g.guest ? esc(g.guest) : 'Your accuracy') + '</div><div class="big">' + Math.round(rep.acc) + '%</div>' + estLine(est.me) + '</div>' +
        '<div><div class="small muted">' + esc(g.opp) + '</div><div class="big">' + Math.round(rep.oppAcc) + '%</div>' + estLine(est.opp) + '</div></div>' +
        '<p class="small muted">' + listText([plural(rep.blunder, "blunder"), plural(rep.mistake, "mistake"), rep.inaccuracy === 1 ? "1 inaccuracy" : rep.inaccuracy + " inaccuracies"]
          .concat(rep.miss ? [plural(rep.miss, "missed chance")] : [])) + (g.guest ? ' from ' + esc(g.guest) + '.' : ' from you.') +
        (est.me || est.opp ? ' “Played like” is a rough estimate of the rating this one game was played at, from its accuracy.' : '') + '</p>';
      html += '<h2 class="with-face">' + coachFace() + 'Coach’s notes</h2><ul class="notes">' + coachNotes(G).map(function (n) { return '<li class="' + n[0] + '">' + n[1] + '</li>'; }).join("") + '</ul>';
      html += '<h2>Where it turned</h2>';
      var hidden = rep.moments.filter(function (m) { return m.best && !G.seen[m.ply]; }).length;
      if (hidden) html += '<p class="small muted">The better moves stay hidden until you have tried them. <button class="link" id="showall">Show them all</button></p>';
      html += rep.moments.length ? '<ul class="moments">' + rep.moments.map(function (m) {
        var c = clockAt(g, m.ply), open = !m.best || G.seen[m.ply], names = m.bestSan && (m.why || "").indexOf(m.bestSan) >= 0;
        return '<li><button data-ply="' + (m.ply + 1) + '"><div class="mm">' + esc(moveNo(G.fens[m.ply]) + " " + G.sans[m.ply]) + KIND_SIGN[m.kind] +
          '<span style="color:var(--' + (m.kind === "blunder" ? "bad" : "warn") + ')">' + KIND_WORD[m.kind] + ', ' + PHASE_NAMES[rep.phases[m.ply]].toLowerCase() + '</span></div>' +
          '<div class="small">' + esc(open || !names ? m.why || "" : "") + '</div>' +
          '<div class="small muted">' + (open ? 'Better: ' + esc(m.line || m.bestSan) : 'Open it to find the better move') + (c ? ' (you had ' + clockText(c.before) + ' on the clock)' : '') + '</div></button></li>';
      }).join("") + '</ul>' : '<p class="muted">No blunders or mistakes from you in this game.</p>';
      if ((rep.rules || 1) < RULES) html += '<p class="small muted">This game was analysed before the rules for classing moves changed. Analyse it again to see it by the new rules.</p>';
      html += '<button class="btn quiet wide" id="again">Analyse this game again</button>';
      G.cache.rest = html; G.cache.restKey = restKey;
    }
    parts.push({ id: "grest", html: G.cache.rest });
  }
  var built = paint("game:" + g.id + ":" + (rep ? "r" : G.busy ? "b" : G.error ? "e" : "n"), "view split has-hud", parts);
  pinBoard();                               // on wide screens: board on the left (pinned), details on the right
  gameAddress();                            // the address follows the move you are on
  var strip = $("#moves"), was = strip.querySelector(".cur"), cur = i >= 0 ? strip.querySelector('button[data-ply="' + (i + 1) + '"]') : null;
  if (was && was !== cur) was.classList.remove("cur");
  if (cur) { cur.classList.add("cur"); strip.scrollLeft = cur.offsetLeft - strip.offsetLeft - strip.clientWidth / 2 + cur.clientWidth / 2; strip.scrollTop = cur.offsetTop - strip.offsetTop - strip.clientHeight / 2 + cur.clientHeight / 2; }      // keep the current move in view without scrolling the page
  var gcur = $("#graph .gcur");
  if (gcur) { gcur.style.transition = built || state.scrub ? "none" : ""; gcur.style.transform = "translateX(" + (G.ply / n * 600) + "px)"; }      // the cursor slides to its new place, except while you drag it
  if ($("#share")) $("#share").onclick = function () { openShare(); };
  if ($("#fplay")) $("#fplay").onclick = playFollow;
  $("#back").onclick = closeGame;
  if ($("#retry")) $("#retry").onclick = runAnalysis;
  $("#ask").onclick = function (e) {
    var b = e.target.closest("button"); if (!b) return;
    if (b.dataset.k === "whatif") return openAnalysis({ id: g.id, ply: Math.max(0, i) });      // the position before this move, so you can try another
    if (asked && asked.kind === b.dataset.k) { G.ask = null; return renderGame(); }
    askCoach(b.dataset.k);
  };
  if ($("#again")) $("#again").onclick = function () { if (G.busy || G.refining) return; window.scrollTo(0, 0); runAnalysis(); };
  if ($("#playon")) $("#playon").onclick = function () { startPlay({ fen: G.fens[G.ply], color: g.color, from: { id: g.id, ply: G.ply } }); };
  if ($("#toggle")) $("#toggle").onclick = function () { G.showBest = !G.showBest; G.best = null; G.seen[i] = true; G.ask = null; renderGame(); };
  if ($("#rtry")) $("#rtry").onclick = function () { startRetry(i); };
  if ($("#showall")) $("#showall").onclick = function () { rep.moments.forEach(function (m) { G.seen[m.ply] = true; }); renderGame(); };
  if ($("#rshow")) $("#rshow").onclick = function () { G.retry = null; G.seen[i] = true; G.showBest = true; renderGame(); };
  if ($("#rdone")) $("#rdone").onclick = function () { G.retry = null; renderGame(); };
  if (R && R.status === "ask") bindBoard(R.t, flip, retryMove); else unbindBoard();
  var keyBtn = $("#gkey"), playing = !!G.auto;
  keyBtn.classList.toggle("on", playing); keyBtn.disabled = !playing && G.ply >= n && !G.showBest && !R;
  keyBtn.setAttribute("aria-label", playing ? "Pause" : rep ? "Play on to the next key moment" : "Play the moves");
  keyBtn.title = playing ? "" : rep ? "Plays the moves up to the next key moment" : "";
  $("#gnav").onclick = function (e) {
    var b = e.target.closest("button"); if (!b) return; var d = b.dataset.go;
    if (d === "key") return gameAuto();
    gameGo(d === "start" ? 0 : d === "end" ? n : G.ply + (d === "next" ? 1 : -1));
  };
  // Hold a move in the list to ask the coach about it. (Kept on G: the list stays on the page from one redraw to the next.)
  var letGo = function () { clearTimeout(G.held); G.held = null; };
  $("#moves").onpointerdown = function (e) {
    var b = e.target.closest("button"); if (!b || !rep || G.busy) return;
    var ply = +b.dataset.ply; G.heldDone = false; clearTimeout(G.held);
    G.held = setTimeout(function () { G.held = null; G.heldDone = true; haptic("medium"); gameGo(ply); askCoach("why"); }, 480);
  };
  $("#moves").onpointerup = $("#moves").onpointerleave = $("#moves").onpointercancel = letGo;
  $("#moves").onscroll = letGo;
  $("#moves").oncontextmenu = function (e) { e.preventDefault(); };
  $("#moves").onclick = function (e) { var b = e.target.closest("button"); if (G.heldDone) { G.heldDone = false; return; } if (b) gameGo(+b.dataset.ply); };
  var mo = $(".moments"); if (mo) mo.onclick = function (e) { var b = e.target.closest("button"); if (b) { gameGo(+b.dataset.ply); window.scrollTo({ top: 0, behavior: "smooth" }); } };
  var graph = $("#graph");
  if (graph) graph.onpointerdown = function (e) { state.scrub = true; scrubTo(e.clientX); };
  $("#bw").onpointerdown = R ? null : function (e) { state.swipe = { x: e.clientX, y: e.clientY }; };       // while retrying, the board is for moving pieces
}
