"use strict";
/* ---------- engine (Stockfish in a web worker) ---------- */
var engine = null, engineKind = "";
function Engine(backup, hash) {
  var self = this;
  this.hash = hash || 32;   // megabytes of memory for the engine's table of positions
  if (backup) {       // a tiny worker that pulls the engine script from the CDN
    var src = "var u=" + JSON.stringify(BACKUP_ENGINE_URLS) + ";for(var i=0;i<u.length;i++){try{importScripts(u[i]);break}catch(e){if(i===u.length-1)throw e}}";
    this.worker = new Worker(URL.createObjectURL(new Blob([src], { type: "application/javascript" })));
  } else {
    this.worker = new Worker(ENGINE_FILE);
  }
  this.waiters = [];
  this.offs = [];           // for each answer still owed: what to call to stop waiting for it and fail the request (see until)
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
  // Whatever this worker still owed fails now ("the engine stopped"), so nobody waits for ever for an answer
  // that cannot come, and no timer of a dead worker is left running.
  this.offs.slice().forEach(function (drop) { drop(); });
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
    function off() { clearTimeout(timer); var at = self.waiters.indexOf(listener); if (at >= 0) self.waiters.splice(at, 1); at = self.offs.indexOf(drop); if (at >= 0) self.offs.splice(at, 1); }
    function drop() { off(); reject(engineError("The chess engine stopped. Try again.", true)); }
    self.waiters.push(listener); self.offs.push(drop);
  });
  this.worker.postMessage(command);
  return Promise.race([done, this.failed]);
};
Engine.prototype.start = async function () {
  await this.until("uci", function (l) { return l === "uciok" ? true : undefined; }, 45000);
  this.worker.postMessage("setoption name Hash value " + this.hash);
  await this.until("isready", function (l) { return l === "readyok" ? true : undefined; }, 20000);
  this.started = true;
};
// Returns {cp, mate, pv} from the side to move's point of view. Requests run one after another.
// lines: how many of the best moves to look at (default 1). With more than one, the result also has
// alts: [{cp, mate, pv}, ...], best first, so the caller can see how much worse the second choice is.
Engine.prototype.analyse = function (fen, ms, lines) { return this.search(fen, "movetime " + ms, lines, { timeout: ms + 20000 }); };
// The same, with the limit said in the engine's own words: "movetime 300" (milliseconds) or "nodes 30000"
// (positions looked at: the same amount of work on a fast computer and a slow one). The result also says how
// deep the search went (depth). opts.owner: the batch this search belongs to (see openBatch); a search of a
// batch that has been cancelled is not started, and one that is running can be cut short with halt().
Engine.prototype.search = function (fen, go, lines, opts) {
  var self = this, want = Math.max(1, lines || 1), owner = opts && opts.owner || null;
  var run = function () {
    if (owner && owner.cancelled) return Promise.reject(new UserError("Stopped."));
    var byDepth = {}, top = 0, last = null, lastDepth = 0;
    self.owner = owner;
    if (self.multipv !== want) { self.worker.postMessage("setoption name MultiPV value " + want); self.multipv = want; }
    self.worker.postMessage("position fen " + fen);
    return self.until("go " + go, function (line) {
      if (line.indexOf("info ") === 0 && line.indexOf(" pv ") > 0 && line.indexOf("bound") < 0) {
        var cp = line.match(/score cp (-?\d+)/), mate = line.match(/score mate (-?\d+)/);
        if (!cp && !mate) return;
        var one = { cp: cp ? +cp[1] : null, mate: mate ? +mate[1] : null, pv: line.split(" pv ")[1].trim().split(" ") };
        var idx = +((line.match(/ multipv (\d+)/) || [])[1] || 1), depth = +((line.match(/ depth (\d+)/) || [])[1] || 0);
        if (idx === 1) { last = one; lastDepth = depth; }
        (byDepth[depth] || (byDepth[depth] = []))[idx - 1] = one;
        if (depth > top) top = depth;
      } else if (line.indexOf("bestmove") === 0) {
        var out = last || { cp: 0, mate: null, pv: [line.split(" ")[1]] };
        out.depth = lastDepth;
        if (want > 1) {                    // the deepest search that finished every line it was asked for
          var full = function (d) { var l = byDepth[d] || []; for (var k = 0; k < l.length; k++) if (!l[k]) return 0; return l.length; };
          var most = 0, pick = -1;
          Object.keys(byDepth).forEach(function (d) { var c = full(+d); if (c > most || (c === most && c && +d > pick)) { most = c; pick = +d; } });
          out = pick >= 0 ? { cp: byDepth[pick][0].cp, mate: byDepth[pick][0].mate, pv: byDepth[pick][0].pv, depth: pick } : out;
          out.alts = pick >= 0 ? byDepth[pick].slice() : [out];
        }
        return out;
      }
    }, opts && opts.timeout || 30000).then(function (r) { self.owner = null; return r; }, function (e) { self.owner = null; throw e; });
  };
  var result = this.queue.then(run, run);
  this.queue = result.catch(function () {});
  return result;
};
// Cut short the search this worker is running for `owner`. The engine answers at once with what it has, so
// the worker stays usable; whoever asked sees that the batch was cancelled and throws the answer away.
Engine.prototype.halt = function (owner) {
  if (!this.dead && owner && this.owner === owner) { try { this.worker.postMessage("stop"); } catch (e) {} }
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
async function startEngine(backup, hash) {
  var e = new Engine(backup, hash);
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

/* ---------- several engines at once, for analysing a whole game ----------
   A whole game is many positions that have nothing to do with each other, so they are shared out between
   a few engines, each in its own worker and each using one core. The engine above (getEngine) is not one
   of them: it stays free for hints, the trainers and the analysis board while a game is being analysed.
   Works wherever the single engine works: no shared memory, so no special headers from the web host. */
var POOL_HASH = 16;                 // megabytes per engine: small, so a phone or Telegram's browser has room for all of them
var POOL_IDLE = 45000;              // the engines are let go this long after the last analysis, to give the memory back
var pool = { engines: [], starting: null, backup: false, users: 0, timer: 0,
  cap: 0,        // how many engines this device managed to start, once that is known (a phone may have room for fewer than it is given)
  age: 0 };      // goes up each time the pool is stopped: an engine that finishes starting after that is not kept
// How many engines: two on a phone or tablet (or when the browser does not say how many cores it has), up to
// four on a computer, leaving a core for the page and one for the engine that answers hints.
function poolSize() {
  var nav = window.navigator || {}, cores = +nav.hardwareConcurrency || 0, ua = String(nav.userAgent || "");
  var small = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || (/Macintosh/.test(ua) && nav.maxTouchPoints > 1) || (nav.deviceMemory && nav.deviceMemory <= 4);
  if (small || !cores) return cores === 1 ? 1 : 2;
  return Math.max(1, Math.min(4, cores - 2));
}
function poolLive() { pool.engines = pool.engines.filter(function (e) { return !e.dead; }); return pool.engines; }
// The engines, started if they are not running (and any that died replaced). If the site's own engine file
// cannot be loaded, one backup engine from the CDN does the work alone.
function poolStart() {
  if (pool.starting) return pool.starting;
  var want = pool.backup ? 1 : pool.cap || poolSize(), live = poolLive(), age = pool.age;
  if (live.length >= want) return Promise.resolve(live);
  var keep = function (e) { if (!e) return; if (age === pool.age) pool.engines.push(e); else e.kill(); };
  var first = live.length ? Promise.resolve(null) : startEngine(false, POOL_HASH).catch(function () {
    return startEngine(true, POOL_HASH).then(function (e) { pool.backup = true; return e; });
  });
  pool.starting = first.then(function (e) {
    keep(e);
    var more = [];
    for (var i = poolLive().length; i < (pool.backup ? 1 : want); i++) more.push(startEngine(false, POOL_HASH).catch(function () { return null; }));
    return Promise.all(more);
  }).then(function (list) {
    list.forEach(keep);
    pool.starting = null;
    if (age === pool.age && poolLive().length) pool.cap = Math.max(1, Math.min(want, pool.engines.length));      // what could not be started is not tried again for every search
    if (!poolLive().length) throw engineError("The chess engine couldn’t start. Check your connection and try again.", false);
    return pool.engines;
  }, function (err) { pool.starting = null; throw err; });
  return pool.starting;
}
function poolStop() {
  clearTimeout(pool.timer); pool.timer = 0; pool.age++;
  pool.engines.forEach(function (e) { e.kill(); });
  pool.engines = [];
}
/* One analysis run on the pool. Returns a batch:
     size                              how many engines there are (searches given different lanes run side by side)
     search(fen, go, lines, lane)      like Engine.search; lane picks the engine, so one engine can be given
                                       positions that follow each other (it remembers what it saw of the last one)
     cancel()                          nothing more is started, and what is running is cut short; every search
                                       of this batch that has not answered yet fails with "Stopped."
     close()                           the run is over (always call it)
   A search whose engine dies is asked once more on another engine. */
async function openBatch() {
  clearTimeout(pool.timer); pool.timer = 0; pool.users++;
  var B = { cancelled: false, closed: false, size: 1 };
  var gone = function () { return new UserError("Stopped."); };
  B.cancel = function () { if (B.cancelled) return; B.cancelled = true; pool.engines.forEach(function (e) { e.halt(B); }); };
  B.close = function () {
    if (B.closed) return;
    B.closed = true; B.cancel();
    pool.users = Math.max(0, pool.users - 1);
    if (!pool.users) { clearTimeout(pool.timer); pool.timer = setTimeout(function () { if (!pool.users) poolStop(); }, POOL_IDLE); }
  };
  B.search = function (fen, go, lines, lane) {
    var ask = function (again) {
      if (B.cancelled) return Promise.reject(gone());
      return poolStart().then(function (list) {
        if (B.cancelled) throw gone();
        return list[(lane || 0) % list.length].search(fen, go, lines, { owner: B, timeout: 40000 });
      }).catch(function (err) {
        if (B.cancelled) throw gone();
        if (!err || !err.engineGone || again) throw err;
        return ask(true);
      });
    };
    return ask(false).then(function (r) { if (B.cancelled) throw gone(); return r; });
  };
  try {
    var list = await poolStart();
    B.size = list.length;
    // nothing remembered from the last game leaks into this one
    await Promise.all(list.map(function (e) { return e.newGame().catch(function () {}); }));
  } catch (err) { B.close(); throw err; }
  return B;
}
// Leaving the page (or putting it away for good): the engines stop at once.
window.addEventListener("pagehide", function () { pool.engines.forEach(function (e) { e.halt(e.owner); }); poolStop(); });
