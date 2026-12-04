"use strict";
/* ---------- sounds (made in the browser, no audio files) ---------- */
var audio = null;
state.sound = store.get("sound", true);
function audioCtx() {
  if (audio === null) { try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audio = false; } }
  if (audio && audio.state === "suspended") { try { audio.resume(); } catch (e) {} }
  return audio;
}
// Browsers only allow sound after a touch or click, so wake the audio up on the first one.
document.addEventListener("pointerdown", function () { if (state.sound) audioCtx(); }, { passive: true });
function tone(a, freq, at, dur, type, vol, slideTo) {
  var osc = a.createOscillator(), g = a.createGain();
  osc.type = type; osc.frequency.setValueAtTime(freq, at);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, at + dur);
  g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(vol, at + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, at + dur);      // soft start and end, so there is no click
  osc.connect(g); g.connect(a.destination); osc.start(at); osc.stop(at + dur + 0.02);
}
// A tap you can feel, inside Telegram. kind: "light", "medium", "rigid" (a knock), "ok", "bad" or "pick" (a selection tick).
state.haptic = store.get("haptic", true);
function haptic(kind) {
  try {
    var h = tg && tg.HapticFeedback; if (!h || !kind || !state.haptic) return;
    if (kind === "ok") h.notificationOccurred("success"); else if (kind === "bad") h.notificationOccurred("error");
    else if (kind === "pick") h.selectionChanged(); else h.impactOccurred(kind);
  } catch (e) {}
}
var SFX_HAPTIC = { move: "light", capture: "medium", check: "rigid", right: "ok", wrong: "bad", done: "ok", tick: "pick", start: "light", shine: "heavy", thud: "heavy" };
function sfx(name) {
  haptic(SFX_HAPTIC[name]);
  if (!state.sound) return;
  var a = audioCtx(); if (!a) return;
  try {
    var t = a.currentTime + 0.01;
    // Piece sounds are pure tones only (no noise): a short, soft "tok" that drops in pitch.
    if (name === "move") { tone(a, 520, t, 0.075, "sine", 0.3, 340); tone(a, 1040, t, 0.03, "sine", 0.06, 700); }
    else if (name === "capture") { tone(a, 360, t, 0.12, "sine", 0.36, 190); tone(a, 720, t, 0.04, "sine", 0.08, 420); }
    else if (name === "check") { tone(a, 520, t, 0.075, "sine", 0.26, 340); tone(a, 784, t + 0.07, 0.1, "sine", 0.2); tone(a, 1047, t + 0.16, 0.16, "sine", 0.2); }
    else if (name === "right") { tone(a, 587, t, 0.11, "sine", 0.3); tone(a, 880, t + 0.1, 0.22, "sine", 0.3); }
    else if (name === "wrong") { tone(a, 330, t, 0.14, "sine", 0.26, 262); tone(a, 220, t + 0.12, 0.22, "sine", 0.26, 185); }
    else if (name === "tick") { tone(a, 880, t, 0.05, "sine", 0.12); }                                  // the coach has an answer
    else if (name === "start") { tone(a, 392, t, 0.1, "sine", 0.22); tone(a, 523, t + 0.09, 0.16, "sine", 0.22); }      // a game begins
    else if (name === "done") { [523, 659, 784, 1047].forEach(function (f, i) { tone(a, f, t + i * 0.09, 0.26, "sine", 0.26); }); }
    // a key move lands: a low knock, then a bright rise (a good move) or a fall (a bad one)
    else if (name === "shine") { tone(a, 150, t, 0.2, "sine", 0.5, 62); [784, 1175, 1568].forEach(function (f, i) { tone(a, f, t + 0.05 + i * 0.07, 0.3, "sine", 0.16); }); }
    else if (name === "thud") { tone(a, 150, t, 0.22, "sine", 0.5, 55); tone(a, 311, t + 0.05, 0.3, "sine", 0.2, 196); tone(a, 233, t + 0.2, 0.36, "sine", 0.2, 147); }
  } catch (e) {}
}
// The sound of a move. While a key move is still in the air, it waits until the piece lands.
function moveSound(san) {
  var name = /[+#]/.test(san) ? "check" : /x/.test(san) ? "capture" : "move", wait = impact ? impact.t0 + impact.Ts - performance.now() : 0;
  if (wait > 30) setTimeout(function () { sfx(name); }, wait); else sfx(name);
}

