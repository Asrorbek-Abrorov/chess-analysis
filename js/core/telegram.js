"use strict";
/* ---------- Telegram ---------- */
var tg = (window.Telegram && window.Telegram.WebApp) || null;
function applyTheme() {
  var saved = null; try { saved = JSON.parse(localStorage.getItem("ca:theme")); } catch (e) {}
  var dark = saved === "dark" || saved === "light" ? saved === "dark" : tg && tg.initData && tg.colorScheme ? tg.colorScheme === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  var bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
  try { tg && tg.setHeaderColor && tg.setHeaderColor(bg); tg && tg.setBackgroundColor && tg.setBackgroundColor(bg); } catch (e) {}
}
try { if (tg) { tg.ready(); tg.expand(); tg.disableVerticalSwipes && tg.disableVerticalSwipes(); tg.onEvent && tg.onEvent("themeChanged", applyTheme); } } catch (e) {}
applyTheme();

