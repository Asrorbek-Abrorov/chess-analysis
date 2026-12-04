"use strict";
var lastEval = null, screenKey = "";
function evalBar(win, meWhite) {           // your winning chances as a bar beside the board (your side at the bottom)
  var h = Math.max(2, Math.min(98, win)), from = lastEval && lastEval.w === meWhite ? lastEval.h : h;
  lastEval = { h: h, w: meWhite };          // drawn at its old height first; afterRender() then moves it, so the change is animated
  return '<div class="evalbar' + (meWhite ? "" : " me-black") + '" aria-hidden="true"><i style="height:' + from + '%" data-h="' + h + '"></i></div>';
}
// Runs after every redraw of the screen: lets the bar and the graph cursor travel to their new place, and fades in a new screen.
function afterRender() {
  var moving = view.querySelectorAll("[data-h],[data-tx]");
  if (moving.length) {
    view.getBoundingClientRect();
    Array.prototype.forEach.call(moving, function (el) {
      if (el.dataset.h) { el.style.height = el.dataset.h + "%"; el.removeAttribute("data-h"); }
      if (el.dataset.tx) { el.style.transform = "translateX(" + el.dataset.tx + "px)"; el.removeAttribute("data-tx"); }
    });
  }
  var T = state.train, key = !state.user ? "setup" : state.game ? "game" : T ? T.mode + (T.course ? T.course.id : "") : state.tab + (state.tab === "train" ? state.trainTab || "" : "");
  if (key !== screenKey) {
    screenKey = key;
    if (!reducedMotion && view.animate) view.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 220, easing: "cubic-bezier(.2,0,0,1)" });
  }
}

