"use strict";
// Clock facts for the move with index i: time left afterwards and time spent on it.
function clockAt(g, i) {
  var tc = timeControl(g); if (!tc || g.clk[i] === undefined) return null;
  var prev = i >= 2 ? g.clk[i - 2] : tc.base;
  return { left: g.clk[i], spent: Math.max(0, Math.round((prev - g.clk[i] + tc.inc) * 10) / 10), before: prev, base: tc.base };
}
function graphSvg(rep, n) {               // the cursor is put in its place by renderGame
  var W = 600, H = 100, pts = rep.wp.map(function (w, i) { return [i / n * W, H - w]; });
  var line = pts.map(function (p, i) { return (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1); }).join("");
  var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" aria-hidden="true">' +
    '<path d="' + line + 'L' + W + ' ' + H + 'L0 ' + H + 'Z" fill="var(--accent)" opacity=".22"/>' +
    '<line x1="0" y1="50" x2="' + W + '" y2="50" stroke="var(--muted)" stroke-width="1" stroke-dasharray="3 5" vector-effect="non-scaling-stroke"/>' +
    '<path d="' + line + '" fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke"/>';
  rep.moments.forEach(function (m) { var p = pts[m.ply + 1]; s += '<ellipse cx="' + p[0] + '" cy="' + p[1] + '" rx="5" ry="5.5" fill="var(--' + (m.kind === "blunder" ? "bad" : "warn") + ')"/>'; });
  return s + '<line class="gcur" x1="0" y1="0" x2="0" y2="' + H + '" stroke="var(--ink)" stroke-width="2" vector-effect="non-scaling-stroke" style="transform:translateX(0px)"/></svg>';
}
function phaseBands(rep) {
  var counts = { o: 0, m: 0, e: 0 };
  rep.phases.split("").forEach(function (c) { counts[c]++; });
  return '<div class="phases">' + ["o", "m", "e"].filter(function (k) { return counts[k]; }).map(function (k) {
    var a = rep.ph[k].acc;
    return '<div style="flex:' + counts[k] + ' 1 0"><div class="ph-name">' + PHASE_NAMES[k] + '</div><div class="ph-acc">' + (a === null ? "–" : Math.round(a) + "%") + '</div></div>';
  }).join("") + '</div>';
}
function kindOf(rep, i) { return { b: "blunder", m: "mistake", i: "inaccuracy", x: "miss" }[rep.kinds[i]] || ""; }
