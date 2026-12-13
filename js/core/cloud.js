"use strict";
/* ---------- sync between devices (Telegram cloud storage) ----------
   Saved per Telegram account and per bot. It holds your username, your analyses and your training
   progress, so opening the app on another device shows the same history. Values are limited to
   4096 characters and there can be at most 1024 of them. */
var cloud = {
  keys: null,
  ok: function () { try { return !!(tg && tg.initData && tg.CloudStorage && (!tg.isVersionAtLeast || tg.isVersionAtLeast("6.9"))); } catch (e) { return false; } },
  call: function (method, args) {
    return new Promise(function (resolve) {
      try { tg.CloudStorage[method].apply(tg.CloudStorage, args.concat([function (err, value) { resolve(err ? null : value); }])); }
      catch (e) { resolve(null); }
    });
  },
  key: function (id) { return "r_" + id.replace(/^https?:\/\/(www\.)?chess\.com\/game\//, "").replace(/[^A-Za-z0-9_-]/g, "_").slice(-100); },
  fit: function (rep) {                    // squeeze a report under the size limit
    var s = JSON.stringify(rep); if (s.length <= 4000) return s;
    var slim = JSON.parse(s);
    if (slim.opp) { slim.opp.forEach(function (m) { delete m.line; }); s = JSON.stringify(slim); if (s.length <= 4000) return s; delete slim.opp; }      // how to punish their slips: the first thing to go
    slim.moments.forEach(function (m) { delete m.does; });
    s = JSON.stringify(slim); if (s.length <= 4000) return s;
    slim.moments.forEach(function (m) { delete m.line; });
    s = JSON.stringify(slim); if (s.length <= 4000) return s;
    slim.moments.forEach(function (m) { delete m.why; });
    s = JSON.stringify(slim); return s.length <= 4000 ? s : null;
  },
  pushReport: function (g, rep) {
    if (!this.ok() || g.local) return;
    var value = this.fit(rep), k = this.key(g.id); if (!value) return;
    if (this.keys && this.keys.length > 1000 && this.keys.indexOf(k) < 0) return;
    this.call("setItem", [k, value]); if (this.keys && this.keys.indexOf(k) < 0) this.keys.push(k);
  },
  pushSettings: function () {
    if (!this.ok()) return;
    this.call("setItem", ["user", state.user]); this.call("setItem", ["speed", state.speed]);
  },
  pushProgress: function () {              // training progress, split into pieces that fit
    if (!this.ok()) return;
    var s = JSON.stringify(state.progress), parts = [];
    for (var i = 0; i < s.length; i += 3800) parts.push(s.slice(i, i + 3800));
    if (parts.length > 20) return;
    for (i = 0; i < parts.length; i++) this.call("setItem", ["t" + i, parts[i]]);
    this.call("setItem", ["tn", String(parts.length)]);
  },
  // Read what other devices saved. Returns the username stored in the cloud (or "").
  pullSettings: async function () {
    if (!this.ok()) return "";
    this.keys = (await this.call("getKeys", [])) || [];
    var base = (await this.call("getItems", [["user", "speed", "tn"]])) || {};
    if (base.speed && SPEEDS[base.speed] && !localStorage.getItem("ca:speed")) { state.speed = base.speed; store.set("speed", state.speed); }
    var n = +base.tn || 0;
    if (n) {
      var names = []; for (var i = 0; i < n; i++) names.push("t" + i);
      var got = (await this.call("getItems", [names])) || {}, text = names.map(function (k) { return got[k] || ""; }).join("");
      try {
        var remote = JSON.parse(text), changed = false;
        Object.keys(remote).forEach(function (id) {         // keep whichever copy is further along
          var mine = state.progress[id];
          if (id.indexOf("s:") === 0) { if (!mine || remote[id][0] > mine[0]) { state.progress[id] = remote[id]; changed = true; } }     // best streak: the higher one wins
          else if (!mine || remote[id][1] > mine[1]) { state.progress[id] = remote[id]; changed = true; }
        });
        if (changed) store.set("train", state.progress);
      } catch (e) {}
    }
    return base.user || "";
  },
  // Download analyses made elsewhere and upload the ones only this device has.
  syncReports: async function () {
    if (!this.ok() || !this.keys) return 0;
    var self = this, have = {}, wanted = [], pulled = 0;
    this.keys.forEach(function (k) { have[k] = 1; });
    state.games.forEach(function (g) { if (!g.local && !g.a && have[self.key(g.id)]) wanted.push(g); });
    for (var i = 0; i < wanted.length; i += 20) {
      var chunk = wanted.slice(i, i + 20);
      var got = (await this.call("getItems", [chunk.map(function (g) { return self.key(g.id); })])) || {};
      chunk.forEach(function (g) {
        try { var rep = JSON.parse(got[self.key(g.id)] || ""); if (rep && rep.wp) { store.set("rep:" + g.id, rep); g.a = summaryOf(rep); pulled++; } } catch (e) {}
      });
    }
    if (pulled) saveGames();
    var up = state.games.filter(function (g) { return !g.local && g.a && !have[self.key(g.id)]; }).slice(0, 60);
    up.forEach(function (g) { var rep = store.get("rep:" + g.id, null); if (rep) self.pushReport(g, rep); });
    state.synced = nowSec();
    return pulled;
  }
};

