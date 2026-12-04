"use strict";
var bookRoot = null;
function bookTree() {                         // the lines as a tree: one branch per move; "$" holds the name of the opening reached
  if (bookRoot) return bookRoot;
  var root = Object.create(null);
  var add = function (moves, name) {
    var node = root;
    moves.forEach(function (san) { node = node[san] || (node[san] = Object.create(null)); });
    if (name && !node.$) node.$ = name;
  };
  BOOK.forEach(function (row) { var p = row.split("|"); add(p[2].split(" "), p[0] + " " + p[1]); });
  COURSES.forEach(function (c) { c.lines.forEach(function (l) { add(l.m.split(" "), ""); }); });
  return (bookRoot = root);
}
// How far a game follows known theory: n of its first moves are book; eco and name say which opening that is.
function bookInfo(sans) {
  var node = bookTree(), n = 0, name = "";
  while (n < sans.length && node[sans[n]]) { node = node[sans[n]]; n++; if (node.$) name = node.$; }
  return { n: n, eco: name.slice(0, 3), name: name.slice(4) };
}
function isBook(sans, n) { return n >= 1 && n <= bookInfo(sans).n; }      // are the first n moves a known opening line?
