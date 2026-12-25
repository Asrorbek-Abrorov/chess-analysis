"use strict";
/* ---------- Demon Slayer Corps ----------
   Nine portraits, one per starting piece: both knights, both bishops and both rooks are different
   characters, and each keeps its own for the whole game. The pictures are looked for in assets/ under
   the piece's name here (assets/r1.png, then .webp, then .svg); themes/ASSET_PROMPTS.md says how to make
   them. A picture that is not there is drawn as the classic glyph, so the army can be filled in one
   portrait at a time.
   name and title are shown when you point at a piece and in the list of the army; style heads the names
   of that piece's techniques. */
registerArmy({
  id: "demon-slayer",
  name: "Demon Slayer Corps",
  ext: ["png", "webp", "svg"],
  pieces: {
    p:  { name: "Mizunoto Slayer",   title: "Corps Swordsman",   style: "Nichirin Slash" },
    k:  { name: "Kagaya Ubuyashiki", title: "Corps Leader",      style: "Corps Sovereign" },
    q:  { name: "Gyomei Himejima",   title: "Stone Hashira",     style: "Stone Breathing" },
    r1: { name: "Kyojuro Rengoku",   title: "Flame Hashira",     style: "Flame Breathing" },
    r2: { name: "Tengen Uzui",       title: "Sound Hashira",     style: "Sound Breathing" },
    b1: { name: "Giyu Tomioka",      title: "Water Hashira",     style: "Water Breathing" },
    b2: { name: "Zenitsu Agatsuma",  title: "Thunder Swordsman", style: "Thunder Breathing" },
    n1: { name: "Muichiro Tokito",   title: "Mist Hashira",      style: "Mist Breathing" },
    n2: { name: "Obanai Iguro",      title: "Serpent Hashira",   style: "Serpent Breathing" }
  },
  // The capture techniques, four for each elite piece and one for the pawns. Loaded in this order.
  scripts: ["abilities-a.js", "abilities-b.js", "abilities-c.js"],
  // Hand-painted sprite sheets that a technique may lay over its drawn effect. None yet. One would be
  // written like this, with the file inside this folder; a technique then shows it with
  // fx.sheet("boom", x, y, size, u):
  //   boom: { file: "fx/boom.png", cols: 8, rows: 4, fps: 24, blend: "lighter" }
  flipbooks: {}
});
