"use strict";
/* ---------- helpers ---------- */
function $(sel, root) { return (root || document).querySelector(sel); }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function pct(a, b) { return b ? Math.round(a / b * 100) + "%" : "–"; }
function plural(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }
function nowSec() { return Math.floor(Date.now() / 1000); }
function dateText(sec) { var d = new Date(sec * 1000); return d.getDate() + "." + (d.getMonth() + 1 < 10 ? "0" : "") + (d.getMonth() + 1) + "." + d.getFullYear(); }
function clockText(sec) {
  sec = Math.max(0, sec); var m = Math.floor(sec / 60), s = sec - m * 60;
  return m >= 60 ? Math.floor(m / 60) + ":" + (m % 60 < 10 ? "0" : "") + (m % 60) + ":" + (s < 10 ? "0" : "") + Math.floor(s)
    : m + ":" + (s < 10 ? "0" : "") + (sec < 20 ? s.toFixed(1) : Math.floor(s));
}
function listText(items) { return items.length < 2 ? items.join("") : items.slice(0, -1).join(", ") + " and " + items[items.length - 1]; }
function UserError(message) { this.message = message; }
// The coach speaking: its picture and a speech bubble.
function coachFace() { return '<img class="face" src="' + esc(COACH_IMG) + '" alt="" onerror="this.style.visibility=\'hidden\'">'; }
function coachSay(html) { return '<div class="coach">' + coachFace() + '<div class="say">' + html + '</div></div>'; }
var THINKING = '<span class="dots" role="img" aria-label="Thinking"><i></i><i></i><i></i></span>';
// One of several wordings, always the same one for the same seed, so a note reads the same each time you open it.
function pick(seed, list) { var h = 0, t = String(seed); for (var i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) >>> 0; return list[h % list.length]; }

