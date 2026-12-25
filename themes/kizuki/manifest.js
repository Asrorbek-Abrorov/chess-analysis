"use strict";
/* ---------- Twelve Kizuki (the demons) ----------
   Nine portraits, one per starting piece, as in the corps' army: both knights, both bishops and both
   rooks are different demons, and each keeps its own for the whole game. The pictures are looked for
   in assets/ under the piece's name here (assets/r1.png, then .webp, then .svg); ASSET_PROMPTS.md in
   this folder says how to make them. A picture that is not there is drawn as the classic glyph.
   name and title are shown when you point at a piece and in the list of the army; style heads the names
   of that piece's techniques. */
registerArmy({
  id: "kizuki",
  name: "Twelve Kizuki",
  ext: ["png", "webp", "svg"],
  pieces: {
    p:  { name: "Lesser Demon",     title: "Man-Eating Demon", style: "Demon Claws" },
    k:  { name: "Muzan Kibutsuji",  title: "Demon King",       style: "Demon King" },
    q:  { name: "Kokushibo",        title: "Upper Moon One",   style: "Moon Breathing" },
    r1: { name: "Doma",             title: "Upper Moon Two",   style: "Blood Demon Art" },
    r2: { name: "Akaza",            title: "Upper Moon Three", style: "Destructive Death" },
    b1: { name: "Gyutaro",          title: "Upper Moon Six",   style: "Blood Demon Art" },
    b2: { name: "Daki",             title: "Upper Moon Six",   style: "Blood Demon Art" },
    n1: { name: "Gyokko",           title: "Upper Moon Five",  style: "Blood Demon Art" },
    n2: { name: "Hantengu",         title: "Upper Moon Four",  style: "Blood Demon Art" }
  },
  // The capture techniques, four for each elite piece and one for the pawns. Loaded in this order.
  scripts: ["abilities-a.js", "abilities-b.js", "abilities-c.js"],
  // Hand-painted sprite sheets a technique may lay over its drawn effect, as in the corps' manifest. None yet.
  flipbooks: {}
});
