"use strict";
/* ---------- engine (Stockfish in a web worker) ---------- */
var engine = null, engineKind = "";
function Engine(backup) {
  var self = this;
  if (backup) {       // a tiny worker that pulls the engine script from the CDN
    var src = "var u=" + JSON.stringify(BACKUP_ENGINE_URLS) + ";for(var i=0;i<u.length;i++){try{importScripts(u[i]);break}catch(e){if(i===u.length-1)throw e}}";
    this.worker = new Worker(URL.createObjectURL(new Blob([src], { type: "application/javascript" })));
  } else {
    this.worker = new Worker(ENGINE_FILE);
  }
  this.waiters = [];
  this.queue = Promise.resolve();
  this.dead = false;        // true once this worker has crashed or stopped answering; it is never used again
  this.started = false;
  this.seq = 0;             // every request gets a number; only the request whose number is current may read the engine's lines
  this.current = 0;
  this.worker.onmessage = function (e) { var line = String(e.data); self.waiters.slice().forEach(function (w) { w(line); }); };
  this.failed = new Promise(function (_, reject) {
    self.worker.onerror = function () { var started = self.started; self.kill(); reject(engineError("The chess engine couldn’t load. Check your connection and try again.", started)); };
  });
  this.failed.catch(function () {});
}
// gone: the engine was working and then died, so asking again on a new worker is worth it.
function engineError(message, gone) { var e = new UserError(message); e.engineGone = !!gone; return e; }
// This worker is finished. The next call to getEngine() starts a new one.
Engine.prototype.kill = function () {
  if (this.dead) return;
  this.dead = true;
  try { this.worker.terminate(); } catch (e) {}
  if (engine === this) { engine = null; enginePromise = null; }
};
Engine.prototype.until = function (command, test, timeout) {
  var self = this, id = ++this.seq;
  if (this.dead) return Promise.reject(engineError("The chess engine stopped. Try again.", true));
  this.current = id;
  var done = new Promise(function (resolve, reject) {
    // A request that gets no answer ends this worker. That way an answer that arrives late can never be
    // read as the answer to the next request, which is about a different position.
    var timer = setTimeout(function () { off(); var started = self.started; self.kill(); reject(engineError(started ? "The chess engine stopped responding. Try again." : "The chess engine couldn’t start. Check your connection and try again.", started)); }, timeout);
    function listener(line) { if (self.current !== id) return; var out = test(line); if (out !== undefined) { off(); resolve(out); } }
    function off() { clearTimeout(timer); var at = self.waiters.indexOf(listener); if (at >= 0) self.waiters.splice(at, 1); }
    self.waiters.push(listener);
  });
  this.worker.postMessage(command);
  return Promise.race([done, this.failed]);
};
Engine.prototype.start = async function () {
  await this.until("uci", function (l) { return l === "uciok" ? true : undefined; }, 45000);
  this.worker.postMessage("setoption name Hash value 32");
  await this.until("isready", function (l) { return l === "readyok" ? true : undefined; }, 20000);
  this.started = true;
};
// Returns {cp, mate, pv} from the side to move's point of view. Requests run one after another.
// lines: how many of the best moves to look at (default 1). With more than one, the result also has
// alts: [{cp, mate, pv}, ...], best first, so the caller can see how much worse the second choice is.
Engine.prototype.analyse = function (fen, ms, lines) {
  var self = this, want = Math.max(1, lines || 1);
  var run = function () {
    var byDepth = {}, top = 0, last = null;
    if (self.multipv !== want) { self.worker.postMessage("setoption name MultiPV value " + want); self.multipv = want; }
    self.worker.postMessage("position fen " + fen);
    return self.until("go movetime " + ms, function (line) {
      if (line.indexOf("info ") === 0 && line.indexOf(" pv ") > 0 && line.indexOf("bound") < 0) {
        var cp = line.match(/score cp (-?\d+)/), mate = line.match(/score mate (-?\d+)/);
        if (!cp && !mate) return;
        var one = { cp: cp ? +cp[1] : null, mate: mate ? +mate[1] : null, pv: line.split(" pv ")[1].trim().split(" ") };
        var idx = +((line.match(/ multipv (\d+)/) || [])[1] || 1), depth = +((line.match(/ depth (\d+)/) || [])[1] || 0);
        if (idx === 1) last = one;
        (byDepth[depth] || (byDepth[depth] = []))[idx - 1] = one;
        if (depth > top) top = depth;
      } else if (line.indexOf("bestmove") === 0) {
        var out = last || { cp: 0, mate: null, pv: [line.split(" ")[1]] };
        if (want > 1) {                    // the deepest search that finished every line it was asked for
          var full = function (d) { var l = byDepth[d] || []; for (var k = 0; k < l.length; k++) if (!l[k]) return 0; return l.length; };
          var most = 0, pick = -1;
          Object.keys(byDepth).forEach(function (d) { var c = full(+d); if (c > most || (c === most && c && +d > pick)) { most = c; pick = +d; } });
          out = pick >= 0 ? { cp: byDepth[pick][0].cp, mate: byDepth[pick][0].mate, pv: byDepth[pick][0].pv } : out;
          out.alts = pick >= 0 ? byDepth[pick].slice() : [out];
        }
        return out;
      }
    }, ms + 20000);
  };
  var result = this.queue.then(run, run);
  this.queue = result.catch(function () {});
  return result;
};
// Tell the engine a different game is coming, so nothing remembered from the last one leaks into it.
Engine.prototype.newGame = function () {
  var self = this;
  var run = function () {
    self.worker.postMessage("ucinewgame");
    return self.until("isready", function (l) { return l === "readyok" ? true : undefined; }, 20000);
  };
  var result = this.queue.then(run, run);
  this.queue = result.catch(function () {});
  return result;
};
// One move at a limited strength, for playing against. The strength is put back afterwards, so analysis stays at full power.
Engine.prototype.play = function (fen, level) {
  var self = this;
  var run = function () {
    var full = function () { self.worker.postMessage("setoption name Skill Level value 20"); };
    if (self.multipv !== 1) { self.worker.postMessage("setoption name MultiPV value 1"); self.multipv = 1; }
    self.worker.postMessage("setoption name Skill Level value " + level.skill);
    self.worker.postMessage("position fen " + fen);
    return self.until("go " + level.go, function (line) { if (line.indexOf("bestmove") === 0) return line.split(" ")[1] || ""; }, 30000)
      .then(function (m) { full(); return m; }, function (e) { full(); throw e; });
  };
  var result = this.queue.then(run, run);
  this.queue = result.catch(function () {});
  return result;
};
async function startEngine(backup) {
  var e = new Engine(backup);
  try { await e.start(); return e; } catch (err) { try { e.worker.terminate(); } catch (x) {} throw err; }
}
var enginePromise = null;
function liveEngine() {                    // the running worker, starting one if there is none (or the last one died)
  if (!enginePromise) {
    enginePromise = startEngine(false).then(function (e) { engineKind = "main"; return e; }, function () {
      return startEngine(true).then(function (e) { engineKind = "backup"; return e; });
    }).then(function (e) { engine = e; return e; }, function (err) { enginePromise = null; throw err; });
  }
  return enginePromise;
}
// Run one request. If the worker dies under it, start a new worker and ask once more.
function engineTry(work) {
  return liveEngine().then(work).catch(function (err) {
    if (!err || !err.engineGone) throw err;
    return liveEngine().then(work);
  });
}
// What the rest of the app talks to. It outlives any one worker, so a caller in the middle of a long
// analysis simply carries on after a restart.
var engineFront = {
  analyse: function (fen, ms, lines) { return engineTry(function (e) { return e.analyse(fen, ms, lines); }); },
  newGame: function () { return engineTry(function (e) { return e.newGame(); }); },
  play: function (fen, level) { return engineTry(function (e) { return e.play(fen, level); }); }
};
function getEngine() { return liveEngine().then(function () { return engineFront; }); }

