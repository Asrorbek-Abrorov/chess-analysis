"use strict";
/* ---------- the classic army ----------
   The drawn Staunton set of js/core/board.js. It lists no pieces, and a piece that is not listed is drawn
   as the classic glyph: so this is the whole army. The same army is also built into js/core/army.js, so
   the board works even when the themes/ folder cannot be loaded.

   This is also the smallest manifest there can be. An army with pictures of its own adds, for example:
     ext: ["png", "webp", "svg"],                 the kinds of file to look for in assets/, in this order
     pieces: {
       n: { name: "Knight" },                     one picture for every knight: assets/n.png
       r1: { name: "...", title: "...", style: "..." },     or one per piece: the rook that starts on the a-file
       q: { glyph: true }                         keep the classic glyph for this piece
     },
     scripts: ["abilities.js"]                    capture effects, loaded from the army's folder
   The names a piece can be listed under: p, k, q, and n1 n2, b1 b2, r1 r2 (counted from the a-file), or
   the bare n, b, r for both of a pair. */
registerArmy({
  id: "classic",
  name: "Classic",
  pieces: {}
});
