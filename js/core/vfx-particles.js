"use strict";
/* ---------- capture effects: the particles ----------
   The small moving things of a capture effect: sparks, embers, droplets, stone shards, beads, petals,
   wisps, lightning arcs, smoke, flame, dust, ink flecks and mist.

   How it is put together, and why:
     * Nothing here reads the clock or the screen. The effects core calls vfxParticlesStep(dt, now) to move
       the particles and vfxParticlesDraw(L) to draw them, so the same code runs in the tests with a made-up time.
     * All particles live in VFX_POOL numbered slots. What a particle is (place, speed, age, colour ...) is
       spread over typed arrays, one array for each property, and a list of the free slots says where the
       next one goes. Nothing is made or thrown away while an effect plays, so the browser never has to stop
       to tidy memory in the middle of one. When every slot is taken, new particles are not made, and counted.
     * Places are in board units (one square = 100). A particle also has a height z over the board: it is
       drawn at y - z, so a shard thrown up comes down again, bounces and raises dust, on a flat picture.
     * Colours are kept as numbers into one list of colour texts. That lets the drawing gather all
       particles of one colour and fill them with one path, which is much cheaper than one fill each.
     * Pieces with shading (a shard, a bead, a petal ...) are small pictures drawn once into an atlas, then
       tinted once for each colour in use and copied with drawImage.
     * The functions that run for every particle on every frame take whole numbers and flags only, and
       leave fractions in typed arrays for one another. A fraction handed to a function, or handed back by
       one, can cost a small object each time; a number read from a typed array never does.
   Every name of this file's own starts with vfxPt or VFXPT_. */
var VFX_POOL = 1200;

var VFXPT_TAU = 6.283185307179586;
var VFXPT_SPARK = 0, VFXPT_EMBER = 1, VFXPT_DROPLET = 2, VFXPT_SHARD = 3, VFXPT_BEAD = 4, VFXPT_PETAL = 5, VFXPT_WISP = 6,
  VFXPT_ARC = 7, VFXPT_SMOKE = 8, VFXPT_FLAME = 9, VFXPT_DUST = 10, VFXPT_FLECK = 11, VFXPT_MIST = 12;
var VFXPT_KINDS = { spark: 0, ember: 1, droplet: 2, shard: 3, bead: 4, petal: 5, wisp: 6, arc: 7, smoke: 8, flame: 9, dust: 10, fleck: 11, mist: 12 };

/* What a particle of each kind is like when the caller says nothing else.
   sp: speed, units a second.  l: life, ms.  s: size, units (how wide it is drawn; for an arc, how long).
   z, vz: height at the start and speed upwards.  grav: pull towards the board, units a second squared
   (below zero: it rises, as heat does).  drag: how fast it slows, per second.  curl: how much the swirling
   air carries it, 0..1.  back: drawn under the pieces.  tms: ms between two points of its trail.
   halo, haloA: size (times its own) and strength of its soft light in the glow layer. Kept low on purpose:
     the core shows the glow layer about two and a half times over (the layer itself and two blurred copies,
     added), and the lights of a burst lie on top of one another where it starts. At twice these strengths
     a dozen embers or wisps are one white patch that hides the piece under it.
   c1: body colour.  c2: second tone (a spark's hot core, a puff's shadow side, an ember's trail, a shard's dust).
   c3: the ink line of a smoke or flame puff. */
var VFXPT_DEF = [
  /* spark   */ { sp0: 240, sp1: 640, l0: 180, l1: 420, s0: 1.6, s1: 3.2, z0: 0, z1: 0, vz0: 0, vz1: 0, grav: 0, drag: 3.2, curl: 0, back: 0, glow: 1, trail: 0, bounce: 0, dust: 0, spin: 0, tms: 12, halo: 0, haloA: 0, c1: "#FFD98A", c2: "#FFFFFF", c3: "#16161A" },
  /* ember   */ { sp0: 30, sp1: 130, l0: 600, l1: 1300, s0: 2.4, s1: 4.6, z0: 2, z1: 10, vz0: 10, vz1: 40, grav: -46, drag: 1.4, curl: 0.6, back: 0, glow: 1, trail: 6, bounce: 0, dust: 0, spin: 0, tms: 26, halo: 5.5, haloA: 0.36, c1: "#FF9A2E", c2: "#E2421B", c3: "#16161A" },
  /* droplet */ { sp0: 90, sp1: 260, l0: 520, l1: 900, s0: 3, s1: 5.5, z0: 6, z1: 16, vz0: 70, vz1: 170, grav: 560, drag: 0.6, curl: 0.12, back: 0, glow: 0, trail: 5, bounce: 0, dust: 0, spin: 0, tms: 14, halo: 3, haloA: 0.3, c1: "#58C7F2", c2: "#FFFFFF", c3: "#16161A" },
  /* shard   */ { sp0: 110, sp1: 320, l0: 700, l1: 1200, s0: 5, s1: 10, z0: 4, z1: 10, vz0: 110, vz1: 240, grav: 680, drag: 0.5, curl: 0, back: 0, glow: 0, trail: 0, bounce: 0.45, dust: 1, spin: 9, tms: 16, halo: 2.2, haloA: 0.3, c1: "#8F8B82", c2: "#D8CFBC", c3: "#16161A" },
  /* bead    */ { sp0: 140, sp1: 380, l0: 650, l1: 1100, s0: 4, s1: 6.5, z0: 4, z1: 8, vz0: 90, vz1: 210, grav: 640, drag: 0.4, curl: 0, back: 0, glow: 1, trail: 0, bounce: 0.62, dust: 0, spin: 0, tms: 16, halo: 3.4, haloA: 0.36, c1: "#F6C445", c2: "#FFF3C4", c3: "#16161A" },
  /* petal   */ { sp0: 30, sp1: 110, l0: 1100, l1: 2100, s0: 6, s1: 10, z0: 18, z1: 46, vz0: -5, vz1: 30, grav: 90, drag: 1.3, curl: 0.7, back: 0, glow: 0, trail: 0, bounce: 0, dust: 0, spin: 2.4, tms: 16, halo: 2.2, haloA: 0.3, c1: "#B892EE", c2: "#7A4FC4", c3: "#16161A" },
  /* wisp    */ { sp0: 60, sp1: 190, l0: 520, l1: 980, s0: 3.5, s1: 6, z0: 0, z1: 0, vz0: 0, vz1: 0, grav: 0, drag: 1.1, curl: 0.9, back: 0, glow: 1, trail: 8, bounce: 0, dust: 0, spin: 0, tms: 26, halo: 5, haloA: 0.34, c1: "#9FE8FF", c2: "#FFFFFF", c3: "#16161A" },
  /* arc     */ { sp0: 160, sp1: 520, l0: 110, l1: 260, s0: 14, s1: 30, z0: 0, z1: 0, vz0: 0, vz1: 0, grav: 0, drag: 6, curl: 0, back: 0, glow: 1, trail: 0, bounce: 0, dust: 0, spin: 0, tms: 10, halo: 1.3, haloA: 0.26, c1: "#FFE45C", c2: "#FFFFFF", c3: "#16161A" },
  /* smoke   */ { sp0: 10, sp1: 48, l0: 700, l1: 1300, s0: 18, s1: 34, z0: 0, z1: 6, vz0: 6, vz1: 22, grav: -14, drag: 1.6, curl: 0.35, back: 1, glow: 0, trail: 0, bounce: 0, dust: 0, spin: 0.6, tms: 16, halo: 1.6, haloA: 0.25, c1: "#6E6763", c2: "#3F3A38", c3: "#1B1819" },
  /* flame   */ { sp0: 20, sp1: 80, l0: 380, l1: 720, s0: 16, s1: 30, z0: 0, z1: 6, vz0: 30, vz1: 70, grav: -60, drag: 1.8, curl: 0.3, back: 0, glow: 1, trail: 0, bounce: 0, dust: 0, spin: 0.8, tms: 16, halo: 1.9, haloA: 0.24, c1: "#FF9A26", c2: "#E2371B", c3: "#5C0F0B" },
  /* dust    */ { sp0: 14, sp1: 52, l0: 260, l1: 460, s0: 7, s1: 13, z0: 0, z1: 0, vz0: 0, vz1: 0, grav: 0, drag: 3.4, curl: 0.1, back: 1, glow: 0, trail: 0, bounce: 0, dust: 0, spin: 0, tms: 16, halo: 2, haloA: 0.25, c1: "#DCD2BE", c2: "#B8AC94", c3: "#16161A" },
  /* fleck   */ { sp0: 120, sp1: 400, l0: 340, l1: 700, s0: 4, s1: 9, z0: 0, z1: 0, vz0: 0, vz1: 0, grav: 0, drag: 5.5, curl: 0, back: 0, glow: 0, trail: 0, bounce: 0, dust: 0, spin: 0, tms: 16, halo: 2, haloA: 0.25, c1: "#16161A", c2: "#16161A", c3: "#16161A" },
  /* mist    */ { sp0: 6, sp1: 30, l0: 1000, l1: 1900, s0: 60, s1: 120, z0: 0, z1: 0, vz0: 0, vz1: 0, grav: 0, drag: 0.9, curl: 0.3, back: 1, glow: 0, trail: 0, bounce: 0, dust: 0, spin: 0.25, tms: 16, halo: 1.2, haloA: 0.2, c1: "rgba(226,246,238,0.5)", c2: "rgba(150,196,184,0.34)", c3: "#16161A" }
];
/* The fractions of each kind once more as plain numbers in a row of 16: the five [low, high] pairs
   (speed, life, size, z, vz), then grav, drag, curl, bounce, spin. A fraction read out of an object has to
   be wrapped in a new number object before it can be handed on; one read out of this table does not. */
function vfxPtNumTable(defs) {
  var out = new Float64Array(defs.length * 16), k, D, at;
  for (k = 0; k < defs.length; k++) {
    D = defs[k]; at = k * 16;
    out[at] = D.sp0; out[at + 1] = D.sp1; out[at + 2] = D.l0; out[at + 3] = D.l1; out[at + 4] = D.s0; out[at + 5] = D.s1;
    out[at + 6] = D.z0; out[at + 7] = D.z1; out[at + 8] = D.vz0; out[at + 9] = D.vz1;
    out[at + 10] = D.grav; out[at + 11] = D.drag; out[at + 12] = D.curl; out[at + 13] = D.bounce; out[at + 14] = D.spin;
  }
  return out;
}
var VFXPT_NUM = vfxPtNumTable(VFXPT_DEF);
var VFXPT_NONE = {};                  // stands in for options nobody gave
var VFXPT_SOFT = Math.floor(VFX_POOL * 0.92);      // bursts the engine starts itself stop here, so a new main burst still finds room
var VFXPT_CURL_PUSH = 520;            // how hard the swirling air pushes at curl 1, units a second squared
/* The most a caller can ask for. An effect lasts about a second on a board 800 units wide, so nothing sane
   comes near these; they are here so that a slip in an ability (a life in seconds times a thousand, an
   infinity out of a division) cannot leave a particle that never dies, which would keep the frame loop
   running for ever, or a number so large that the place turns into "not a number". */
var VFXPT_MAX_LIFE = 30000, VFXPT_MAX_SIZE = 1600, VFXPT_MAX_SPEED = 20000, VFXPT_MAX_BURST = 100000;
var VFXPT_F_ALIVE = 1, VFXPT_F_BACK = 2, VFXPT_F_GLOW = 4, VFXPT_F_DUST = 8, VFXPT_F_AIR = 16, VFXPT_F_LANDED = 32, VFXPT_F_QUIET = 64;

/* ---------- random numbers ----------
   An effect never calls Math.random: with the same seed it plays the same way every time, which is what
   lets a test compare two runs. */
function vfxPtMul(s) {
  var t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
function vfxPtSeedOf(seed) {
  var t, h = 2166136261, i;
  if (typeof seed === "number" && isFinite(seed) && seed % 1 === 0) return seed >>> 0;
  t = String(seed === undefined || seed === null ? "vfx" : seed);
  for (i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function vfxRng(seed) {
  var s = vfxPtSeedOf(seed) | 0;
  return function () { s = (s + 0x6D2B79F5) | 0; return vfxPtMul(s); };
}
/* The engine's own generators keep their state in a typed array: a plain variable holding a big number
   would make a new number object on every change. Seeds are kept as signed 32-bit numbers for the same
   reason: the browser's quicker compiler handles those bare, but wraps a large unsigned one in an object.
   0: bursts without an rng, 1: bursts a particle starts, 2: cel puffs, 3: the particle being made now,
   4: a burst whose caller gave an rng */
var vfxPtRs = new Int32Array(5);
var vfxPtRnd = new Float64Array(11);       // the eleven random numbers of the particle being made
function vfxPtPuffRand() { var s = (vfxPtRs[2] + 0x6D2B79F5) | 0; vfxPtRs[2] = s; return vfxPtMul(s); }
// Fills vfxPtRnd from the seed in vfxPtRs[3]: everything random about one particle comes from that one seed.
function vfxPtRoll() {
  var s = vfxPtRs[3] | 0, R = vfxPtRnd, j, t;
  for (j = 0; j < 11; j++) {
    s = (s + 0x6D2B79F5) | 0;
    t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    R[j] = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}
// A whole number 0..65535 that depends only on particle i's seed and a counter: flicker without remembering anything.
function vfxPtHash(i, k) {
  var s = (vfxPtSeed[i] + Math.imul(k + 1, 0x9E3779B1)) | 0, t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (t ^ (t >>> 14)) >>> 16;
}

/* ---------- curl noise ----------
   The air the light particles drift in. Take a height map made of a few sine waves and let the air flow
   along its contour lines: flow = (d/dy, -d/dx) of the map. Such a flow neither piles up nor thins out
   anywhere (its divergence is exactly zero), so embers and petals swirl in loops instead of bunching into
   clumps. Three long waves make the broad sweep, four short ones the tighter eddies; each drifts in time. */
function vfxPtCurlTable(list) {         // five numbers a wave: length, heading in degrees, drift (radians a second), phase, strength
  var out = new Float64Array(list.length), sum = 0, i, k, a;
  for (i = 0; i < list.length; i += 5) sum += list[i + 4];
  for (i = 0; i < list.length; i += 5) {
    k = VFXPT_TAU / list[i]; a = list[i + 1] * Math.PI / 180;
    out[i] = k * Math.cos(a); out[i + 1] = k * Math.sin(a); out[i + 2] = list[i + 2]; out[i + 3] = list[i + 3];
    out[i + 4] = list[i + 4] / sum / k;         // the strengths add up to 1, so the flow is never faster than 1
  }
  return out;
}
var VFXPT_CURL = vfxPtCurlTable([
  560, 20, 0.55, 0.3, 0.36,   720, 100, -0.42, 1.9, 0.30,   900, 155, 0.31, 4.1, 0.24,
  150, 50, 1.5, 2.2, 0.16,    118, 128, -1.9, 5.3, 0.14,    96, 12, 2.3, 0.9, 0.11,    134, 80, -1.2, 3.7, 0.12
]);
var vfxPtCurlOut = new Float64Array(2);       // what vfxCurl writes to when it is given nothing to write to
function vfxCurl(x, y, t, out) {
  var W = VFXPT_CURL, s = t * 0.001, u = 0, v = 0, i, c;
  if (!out) out = vfxPtCurlOut;         // a caller passes its own array; this is only so that a slip does not throw
  for (i = 0; i < 35; i += 5) {
    c = Math.cos(W[i] * x + W[i + 1] * y + W[i + 2] * s + W[i + 3]) * W[i + 4];
    u += c * W[i + 1]; v -= c * W[i];
  }
  if (!(u - u === 0) || !(v - v === 0)) { u = 0; v = 0; }      // a place or a time that is not a number: still air
  out[0] = u; out[1] = v;
  return out;
}

/* ---------- the pool ---------- */
var vfxPtX = new Float32Array(VFX_POOL), vfxPtY = new Float32Array(VFX_POOL), vfxPtZ = new Float32Array(VFX_POOL);
var vfxPtVx = new Float32Array(VFX_POOL), vfxPtVy = new Float32Array(VFX_POOL), vfxPtVz = new Float32Array(VFX_POOL);
var vfxPtAge = new Float32Array(VFX_POOL), vfxPtLife = new Float32Array(VFX_POOL), vfxPtSize = new Float32Array(VFX_POOL);
var vfxPtRot = new Float32Array(VFX_POOL), vfxPtSpin = new Float32Array(VFX_POOL), vfxPtGrav = new Float32Array(VFX_POOL);
var vfxPtDrag = new Float32Array(VFX_POOL), vfxPtCurl = new Float32Array(VFX_POOL), vfxPtBounce = new Float32Array(VFX_POOL);
var vfxPtStretch = new Float32Array(VFX_POOL);
var vfxPtAux = new Float32Array(VFX_POOL);        // a petal's flutter, the moment a droplet landed
var vfxPtSubT = new Float32Array(VFX_POOL);       // ms since it last threw off particles of its own
var vfxPtTrailT = new Float32Array(VFX_POOL);     // ms since its trail last took a point
var vfxPtSeed = new Int32Array(VFX_POOL);         // fixed for its whole life: which ink blot, how it flickers
var vfxPtESeed = new Int32Array(VFX_POOL);        // moves on each time it throws off particles
var vfxPtKind = new Uint8Array(VFX_POOL), vfxPtFlag = new Uint8Array(VFX_POOL), vfxPtGenA = new Uint8Array(VFX_POOL);
var vfxPtC1 = new Uint16Array(VFX_POOL), vfxPtC2 = new Uint16Array(VFX_POOL), vfxPtC3 = new Uint16Array(VFX_POOL);
var vfxPtSub = new Uint16Array(VFX_POOL), vfxPtDie = new Uint16Array(VFX_POOL);      // rows of the table of emitters below, 0 for none
/* A trail is the last few places a particle was on screen: up to 8 points for each slot, written round
   and round. N: how many it may hold (0: no trail), C: how many it holds, H: where the next one goes. */
var vfxPtTrail = new Float32Array(VFX_POOL * 16);
var vfxPtTrailN = new Uint8Array(VFX_POOL), vfxPtTrailC = new Uint8Array(VFX_POOL), vfxPtTrailH = new Uint8Array(VFX_POOL);
var vfxPtFree = new Int16Array(VFX_POOL), vfxPtFreeN = 0;       // the free slots, taken from the end
var vfxPtAliveN = 0, vfxPtHigh = 0;             // how many are alive; no slot at or above vfxPtHigh is in use
var vfxPtKindN = new Uint16Array(13), vfxPtTrailed = 0;         // alive of each kind, alive with a trail: lets the drawing skip empty passes
var vfxPtPeak = 0, vfxPtSpawned = 0, vfxPtDropped = 0;
var vfxPtInnerOn = 0, vfxPtGen = 1, vfxPtQuiet = 0, vfxPtRgSet = 0;      // set while a particle, not a caller, starts a burst
var vfxPtCtx = new Float64Array(7);             // 0: height such a burst starts at, 1: its heading, 2: the layer's own opacity, 3: the time now, 4 and 5: where a burst starts, 6: the opacity vfxPtBlit last set (-1: none yet)
var vfxPtBl = new Float64Array(6);              // what vfxPtBlit is to copy: x, y, size, turn, squash, opacity

/* Colours: every colour text in use gets a number. Number 0 is white, and stands in when the list is full. */
var VFXPT_COLORS = 256;
var vfxPtColors = ["#FFFFFF"], vfxPtColorIds = null, vfxPtColorN = 1;
function vfxPtColorsReset() {
  vfxPtColorIds = Object.create(null); vfxPtColorIds["#FFFFFF"] = 0; vfxPtColorN = 1;
  vfxPtTintFlush();          // a number may mean another colour from now on, so the tinted pictures are stale
}
function vfxPtColor(text) {
  var id;
  if (typeof text !== "string" || !text) return 0;
  id = vfxPtColorIds[text];
  if (id !== undefined) return id;
  if (vfxPtColorN >= VFXPT_COLORS) return 0;
  id = vfxPtColorN++; vfxPtColors[id] = text; vfxPtColorIds[text] = id;
  return id;
}

/* A darker tone of a colour, as a colour text: the shadow side of a puff whose caller gave only its colour
   (the kind's own shadow tone belongs to the kind's own colour: grey-brown under purple smoke, red under a
   blue flame). Understands #RGB, #RGBA, #RRGGBB, #RRGGBBAA, rgb() and rgba() written with plain numbers;
   anything else comes back as it is. pct: how much of the colour is left, in hundredths. Worked out once
   for each colour and kept, so a burst costs one look-up. */
var vfxPtDarkMemo = [null, Object.create(null), Object.create(null)], vfxPtDarkN = 0;
function vfxPtDarker(text, pct, which) {
  var memo = vfxPtDarkMemo[which], got, m, h, r, g, b, a = 1, k;
  if (typeof text !== "string" || !text) return text;
  got = memo[text];
  if (got !== undefined) return got;            // the usual way out: nothing is worked out, nothing is made
  got = text; k = pct / 100;
  m = /^#([0-9a-f]{3,8})$/i.exec(text);
  if (m && m[1].length !== 5 && m[1].length !== 7) {
    h = m[1];
    if (h.length < 5) { r = parseInt(h.charAt(0), 16) * 17; g = parseInt(h.charAt(1), 16) * 17; b = parseInt(h.charAt(2), 16) * 17; if (h.length === 4) a = parseInt(h.charAt(3), 16) / 15; }
    else { r = parseInt(h.substr(0, 2), 16); g = parseInt(h.substr(2, 2), 16); b = parseInt(h.substr(4, 2), 16); if (h.length === 8) a = parseInt(h.substr(6, 2), 16) / 255; }
  } else {
    m = /^rgba?\(\s*(\d+(?:\.\d+)?)\s*[, ]\s*(\d+(?:\.\d+)?)\s*[, ]\s*(\d+(?:\.\d+)?)\s*(?:[,\/]\s*(\d*\.?\d+)\s*)?\)$/i.exec(text);
    if (m) { r = +m[1]; g = +m[2]; b = +m[3]; if (m[4] !== undefined) a = +m[4]; } else r = NaN;
  }
  if (r - r === 0 && g - g === 0 && b - b === 0 && a - a === 0) {
    r = Math.round(r * k); g = Math.round(g * k); b = Math.round(b * k); a = Math.round((a < 0 ? 0 : a > 1 ? 1 : a) * 1000) / 1000;
    got = a < 1 ? "rgba(" + r + "," + g + "," + b + "," + a + ")" : "rgb(" + r + "," + g + "," + b + ")";
  }
  if (vfxPtDarkN < 600) { vfxPtDarkN++; memo[text] = got; }       // a caller that makes up a new colour text every frame does not fill the memory
  return got;
}

/* The `sub` and `die` options are objects. A particle cannot hold an object, so it holds the number of a
   row here; the row is given back when the last particle using it has gone. */
var VFXPT_SPECS = 128;
var vfxPtSpecRef = [], vfxPtSpecUse = new Uint16Array(VFXPT_SPECS);
function vfxPtSpecAdd(spec) {
  var i, free = 0;
  for (i = 1; i < VFXPT_SPECS; i++) {
    if (vfxPtSpecRef[i] === spec) return i;
    if (!free && !vfxPtSpecRef[i]) free = i;       // a row is free when it holds nothing (not when its count is 0: a row just taken has no count yet)
  }
  if (free) vfxPtSpecRef[free] = spec;
  return free;
}
function vfxPtSpecDrop(id) { if (id && --vfxPtSpecUse[id] === 0) vfxPtSpecRef[id] = null; }

function vfxParticlesClear(resetStats) {
  var i;
  for (i = 0; i < VFX_POOL; i++) {
    vfxPtFlag[i] = 0; vfxPtSub[i] = 0; vfxPtDie[i] = 0; vfxPtTrailN[i] = 0; vfxPtTrailC[i] = 0;
    vfxPtFree[i] = VFX_POOL - 1 - i;              // so that the first slot handed out is slot 0
  }
  vfxPtFreeN = VFX_POOL; vfxPtAliveN = 0; vfxPtHigh = 0; vfxPtTrailed = 0;
  for (i = 0; i < 13; i++) vfxPtKindN[i] = 0;
  for (i = 0; i < VFXPT_SPECS; i++) { vfxPtSpecRef[i] = null; vfxPtSpecUse[i] = 0; }
  vfxPtInnerOn = 0; vfxPtGen = 1; vfxPtQuiet = 0; vfxPtRgSet = 0;
  vfxPtRs[0] = 0x2F6B5A1D; vfxPtRs[1] = 0; vfxPtRs[2] = 0; vfxPtRs[3] = 0; vfxPtRs[4] = 0;
  vfxPtColorsReset();
  if (resetStats) { vfxPtPeak = 0; vfxPtSpawned = 0; vfxPtDropped = 0; }
}
function vfxParticlesAlive() { return vfxPtAliveN; }
function vfxPoolStats() { return { size: VFX_POOL, alive: vfxPtAliveN, peak: vfxPtPeak, spawned: vfxPtSpawned, dropped: vfxPtDropped }; }

/* ---------- emitting ---------- */
var vfxPtRg = new Float64Array(10);      // the five [low, high] pairs of the burst being made: speed, life, size, z, vz
var vfxPtBp = new Float64Array(7);       // and its grav, drag, curl, bounce, stretch, spin, spread
/* Works out pair w for a burst of kind k from an option that may be a number, a [low, high] pair or missing.
   Every branch writes straight into the typed array: a variable that is sometimes the caller's value and
   sometimes a table entry makes the browser wrap the number in an object. */
function vfxPtRange(v, k, w) {
  var at = k * 16 + w * 2, G = vfxPtRg, g = w * 2;
  G[g] = VFXPT_NUM[at]; G[g + 1] = VFXPT_NUM[at + 1];
  if (v === undefined || v === null) return;
  if (typeof v === "number") { G[g] = v; G[g + 1] = v; }
  else if (v.length > 1) { G[g] = +v[0]; G[g + 1] = +v[1]; }
  else if (v.length === 1) { G[g] = +v[0]; G[g + 1] = G[g]; }
  // x - x is 0 for every real number and "not a number" for NaN and both infinities: a test that needs no call
  if (!(G[g] - G[g] === 0)) G[g] = VFXPT_NUM[at];           // not a number: fall back to the kind's own
  if (!(G[g + 1] - G[g + 1] === 0)) G[g + 1] = G[g];
  if (w === 1 || w === 2) return;                           // life and size are held between their limits once per particle
  if (G[g] > VFXPT_MAX_SPEED) G[g] = VFXPT_MAX_SPEED; else if (G[g] < -VFXPT_MAX_SPEED) G[g] = -VFXPT_MAX_SPEED;
  if (G[g + 1] > VFXPT_MAX_SPEED) G[g + 1] = VFXPT_MAX_SPEED; else if (G[g + 1] < -VFXPT_MAX_SPEED) G[g + 1] = -VFXPT_MAX_SPEED;
}
function vfxPtIsList(v) { return !!v && typeof v !== "string" && v.length > 0; }

function vfxEmit(kind, x, y, n, o) {
  var k = typeof kind === "string" && VFXPT_KINDS.hasOwnProperty(kind) ? VFXPT_KINDS[kind] : -1;
  if (k < 0 || typeof x !== "number" || typeof y !== "number" || !(x - x === 0) || !(y - y === 0)) return 0;
  // A caller's burst is never "a particle's own". If an rng or an options object threw in the middle of
  // one of those, these would still say so, and this burst would be held to the lower limit with the
  // other's numbers.
  vfxPtInnerOn = 0; vfxPtGen = 1; vfxPtQuiet = 0; vfxPtRgSet = 0;
  vfxPtCtx[0] = 0; vfxPtCtx[1] = 0; vfxPtCtx[4] = x; vfxPtCtx[5] = y;
  return vfxPtSpawn(k, n, o);
}
/* Makes up to n particles of kind number k. Where they start (vfxPtCtx[4], [5]), the height they start
   from ([0]) and the heading they take when the options give none ([1]) are left in vfxPtCtx by the caller. */
function vfxPtSpawn(k, n, o) {
  var inner = vfxPtInnerOn, gen = vfxPtGen, x = vfxPtCtx[4], y = vfxPtCtx[5], G = vfxPtRg, R = vfxPtRnd, P = vfxPtBp, N = VFXPT_NUM, at = k * 16, own = inner ? 1 : 0, sd = 0, D, rng, room, i, idx, a, sp, r, z, vz, f, tn;
  var dir, spread, list1, list2, c1, c2, c3, grav, drag, curl, bounce, stretch, spin, baseZ, sub = 0, die = 0, der = 0, pick;
  n = Math.floor(n);
  if (!(n > 0)) return 0;
  if (n > VFXPT_MAX_BURST) n = VFXPT_MAX_BURST;      // also keeps the count of dropped particles a real number when n is infinite
  if (!o) o = VFXPT_NONE;
  D = VFXPT_DEF[k];
  /* The caller's rng is asked for one number a burst, before the pool has its say: the play then takes the
     same numbers from it however full the pool is, and repeats exactly. That number seeds every particle
     of the burst. (Asked once a particle, each answer would cost a new number object.) */
  if (typeof o.rng === "function") { own = 4; rng = o.rng; vfxPtRs[4] = rng() * 4294967296; }
  room = (inner ? VFXPT_SOFT : VFX_POOL) - vfxPtAliveN; if (room < 0) room = 0;
  if (n > room) { vfxPtDropped += n - room; n = room; }
  if (!n) return 0;
  if (!vfxPtRgSet) { vfxPtRange(o.speed, k, 0); vfxPtRange(o.life, k, 1); vfxPtRange(o.size, k, 2); vfxPtRange(o.z, k, 3); vfxPtRange(o.vz, k, 4); }
  if (typeof o.dir === "number" && o.dir - o.dir === 0) vfxPtCtx[1] = o.dir;
  dir = vfxPtCtx[1];
  list1 = vfxPtIsList(o.color) ? o.color : null; c1 = list1 ? 0 : vfxPtColor(typeof o.color === "string" ? o.color : D.c1);
  list2 = vfxPtIsList(o.color2) ? o.color2 : null; c2 = list2 ? 0 : vfxPtColor(typeof o.color2 === "string" ? o.color2 : D.c2);
  c3 = vfxPtColor(typeof o.ink === "string" ? o.ink : D.c3);
  // A puff that was given a colour but no shadow tone gets a darker tone of that colour, not the kind's own.
  if ((k === VFXPT_MIST || k === VFXPT_DUST || k === VFXPT_SMOKE || k === VFXPT_FLAME) && !list2 && typeof o.color2 !== "string") {
    if (list1) der = 1;
    else if (typeof o.color === "string" && o.color) {
      c2 = vfxPtColor(vfxPtDarker(o.color, 72, 1));
      if (k === VFXPT_FLAME && typeof o.ink !== "string") c3 = vfxPtColor(vfxPtDarker(o.color, 30, 2));      // and a flame its ink line
    }
  }
  /* Each number goes into the typed array first, the kind's own and then the caller's over it. Written the
     short way (caller's or else the kind's, in one variable) the browser wraps the fraction in an object. */
  P[0] = N[at + 10]; if (typeof o.grav === "number" && o.grav - o.grav === 0) P[0] = o.grav;
  if (P[0] > 100000) P[0] = 100000; else if (P[0] < -100000) P[0] = -100000;
  P[1] = N[at + 11]; if (typeof o.drag === "number" && o.drag >= 0) P[1] = o.drag;
  if (P[1] > 1000) P[1] = 1000;
  P[2] = N[at + 12]; if (typeof o.curl === "number") P[2] = o.curl;
  if (!(P[2] > 0)) P[2] = 0; else if (P[2] > 1) P[2] = 1;
  P[3] = N[at + 13]; if (typeof o.bounce === "number") P[3] = o.bounce;
  if (!(P[3] > 0)) P[3] = 0; else if (P[3] > 0.95) P[3] = 0.95;
  P[4] = 1; if (typeof o.stretch === "number" && o.stretch >= 0) P[4] = o.stretch;
  if (P[4] > 100) P[4] = 100;
  P[5] = N[at + 14]; if (typeof o.spin === "number" && o.spin - o.spin === 0) P[5] = o.spin;
  if (P[5] > 200) P[5] = 200; else if (P[5] < -200) P[5] = -200;
  P[6] = VFXPT_TAU; if (typeof o.spread === "number" && o.spread - o.spread === 0) P[6] = o.spread;
  grav = P[0]; drag = P[1]; curl = P[2]; bounce = P[3]; stretch = P[4]; spin = P[5]; spread = P[6];
  tn = typeof o.trail === "number" ? o.trail : D.trail; tn = tn > 0 ? (tn < 5 ? 5 : tn > 8 ? 8 : Math.floor(tn)) : 0;
  f = VFXPT_F_ALIVE | ((o.layer === "back" || (o.layer !== "front" && D.back)) ? VFXPT_F_BACK : 0) |
    ((o.glow === undefined || o.glow === null ? D.glow : o.glow) ? VFXPT_F_GLOW : 0) |
    ((o.dust === undefined || o.dust === null ? D.dust : o.dust) ? VFXPT_F_DUST : 0) | (vfxPtQuiet ? VFXPT_F_QUIET : 0);
  // Three generations and no more: a particle of the third never throws off particles of its own.
  if (gen < 3) {
    if (o.sub && typeof VFXPT_KINDS[o.sub.kind] === "number") sub = vfxPtSpecAdd(o.sub);
    if (o.die && typeof VFXPT_KINDS[o.die.kind] === "number") die = vfxPtSpecAdd(o.die);
  }
  baseZ = vfxPtCtx[0];
  for (i = 0; i < n; i++) {
    idx = vfxPtFree[--vfxPtFreeN];
    /* Each particle's seed is the burst's count moved on by one odd step; everything random about the
       particle comes from that seed. The count is the caller's rng's number, or the engine's own (one for
       callers, one handed over by the particle that started the burst). */
    sd = (vfxPtRs[own] - 1640531527) | 0; vfxPtRs[own] = sd; vfxPtRs[3] = sd;
    vfxPtRoll();
    a = dir + (R[0] - 0.5) * spread;
    sp = G[0] + (G[1] - G[0]) * R[1];
    r = G[2] + (G[3] - G[2]) * R[2]; vfxPtLife[idx] = r > 16 ? (r < VFXPT_MAX_LIFE ? r : VFXPT_MAX_LIFE) : 16;
    r = G[4] + (G[5] - G[4]) * R[3]; vfxPtSize[idx] = r > 0.2 ? (r < VFXPT_MAX_SIZE ? r : VFXPT_MAX_SIZE) : 0.2;
    z = baseZ + G[6] + (G[7] - G[6]) * R[4]; if (!(z > 0)) z = 0;
    vz = G[8] + (G[9] - G[8]) * R[5];
    if (list1) {
      pick = list1[(R[6] * list1.length) | 0];
      vfxPtC1[idx] = vfxPtColor(pick);
      vfxPtC2[idx] = der ? vfxPtColor(vfxPtDarker(pick, 72, 1)) : list2 ? vfxPtColor(list2[(R[7] * list2.length) | 0]) : c2;
    } else {
      vfxPtC1[idx] = c1;
      vfxPtC2[idx] = list2 ? vfxPtColor(list2[(R[7] * list2.length) | 0]) : c2;
    }
    r = R[8]; vfxPtSpin[idx] = spin * (0.55 + 0.9 * ((r * 2) % 1)) * (r < 0.5 ? -1 : 1);      // no two tumble alike
    r = R[9] * VFXPT_TAU;
    vfxPtRot[idx] = k === VFXPT_SPARK ? a : k === VFXPT_ARC ? a + (r - Math.PI) * 0.2 : r;
    vfxPtAux[idx] = r * 1.7;
    vfxPtSeed[idx] = R[10] * 4294967296; vfxPtESeed[idx] = vfxPtSeed[idx] ^ 0x51ED270B;
    vfxPtX[idx] = x; vfxPtY[idx] = y; vfxPtZ[idx] = z;
    vfxPtVx[idx] = Math.cos(a) * sp; vfxPtVy[idx] = Math.sin(a) * sp; vfxPtVz[idx] = vz;
    vfxPtAge[idx] = 0; vfxPtGrav[idx] = grav; vfxPtDrag[idx] = drag; vfxPtCurl[idx] = curl; vfxPtBounce[idx] = bounce; vfxPtStretch[idx] = stretch;
    vfxPtC3[idx] = c3; vfxPtKind[idx] = k; vfxPtGenA[idx] = gen;
    vfxPtFlag[idx] = f | ((z > 0 || vz !== 0 || grav < 0) ? VFXPT_F_AIR : 0);
    vfxPtSub[idx] = sub; vfxPtDie[idx] = die; vfxPtSubT[idx] = 0;
    vfxPtTrailN[idx] = tn; vfxPtTrailC[idx] = 0; vfxPtTrailH[idx] = 0; vfxPtTrailT[idx] = 0;
    if (idx >= vfxPtHigh) vfxPtHigh = idx + 1;
  }
  if (sub) vfxPtSpecUse[sub] += n;
  if (die) vfxPtSpecUse[die] += n;
  if (tn) vfxPtTrailed += n;
  vfxPtKindN[k] += n; vfxPtAliveN += n; vfxPtSpawned += n;
  if (vfxPtAliveN > vfxPtPeak) vfxPtPeak = vfxPtAliveN;
  return n;
}

/* A burst started by particle i itself: the sparks it trails, what it leaves when it dies, dust, a splash.
   It takes its random numbers from the particle's own seed, so it repeats with the play that made the
   particle. It starts where the particle is and, unless its options say where to, heads the way the
   particle is going. how 1: it heads backwards instead (what a particle trails is left behind it);
   how 2: it starts on the board, not at the particle's height (dust, splashes). */
function vfxPtInner(i, kind, n, o, gen, how) {
  var k = VFXPT_KINDS[kind], made;
  if (typeof k !== "number") return 0;
  vfxPtInnerOn = 1; vfxPtGen = gen; vfxPtRs[1] = vfxPtESeed[i];
  if (how === 2) vfxPtCtx[0] = 0; else vfxPtCtx[0] = vfxPtZ[i];
  vfxPtCtx[1] = Math.atan2(vfxPtVy[i], vfxPtVx[i]);
  if (how === 1) vfxPtCtx[1] += Math.PI;
  vfxPtCtx[4] = vfxPtX[i]; vfxPtCtx[5] = vfxPtY[i];
  made = vfxPtSpawn(k, n, o);
  vfxPtESeed[i] = vfxPtRs[1] ^ 0x5BD1E995;
  vfxPtInnerOn = 0; vfxPtGen = 1; vfxPtQuiet = 0; vfxPtRgSet = 0;
  return made;
}
/* Dust and splashes are the engine's own bursts. Their speed, life, size and height are written straight
   into vfxPtRg (and vfxPtRgSet says so), which spares reading them out of an options object each time. */
var VFXPT_DUST_O = { color: "#DCD2BE", layer: "back" };
var VFXPT_SPLASH_O = { color: "#58C7F2", grav: 560, trail: 0, layer: "front" };
function vfxPtDust(i, n) {
  var o = VFXPT_DUST_O, s = vfxPtSize[i], G = vfxPtRg;
  o.color = vfxPtColors[vfxPtC2[i]];           // dust has the colour of the particle's second tone
  G[0] = 14; G[1] = 52; G[2] = 240; G[3] = 420; G[4] = 4 + s * 0.5; G[5] = 6 + s * 0.9; G[6] = 0; G[7] = 0; G[8] = 0; G[9] = 0;
  vfxPtRgSet = 1;
  vfxPtInner(i, "dust", n, o, 3, 2);
}
function vfxPtSplash(i) {
  var o = VFXPT_SPLASH_O, s = vfxPtSize[i], G = vfxPtRg;
  o.color = vfxPtColors[vfxPtC1[i]];
  o.layer = (vfxPtFlag[i] & VFXPT_F_BACK) ? "back" : "front";
  G[0] = 28; G[1] = 90; G[2] = 240; G[3] = 420; G[4] = 1 + s * 0.2; G[5] = 1.2 + s * 0.38; G[6] = 0.5; G[7] = 0.5; G[8] = 55; G[9] = 120;
  vfxPtRgSet = 1;
  vfxPtQuiet = 1;                    // the small drops of a splash do not splash again
  vfxPtInner(i, "droplet", 3, o, 3, 2);
}
function vfxPtKill(i, fire) {
  var d = vfxPtDie[i], s = vfxPtSub[i], spec;
  if (fire && d) {
    spec = vfxPtSpecRef[d];
    if (spec) vfxPtInner(i, spec.kind, typeof spec.n === "number" ? spec.n : 1, spec.o, vfxPtGenA[i] + 1, 0);
  }
  vfxPtSpecDrop(d); vfxPtSpecDrop(s);
  if (vfxPtTrailN[i]) vfxPtTrailed--;
  vfxPtKindN[vfxPtKind[i]]--;
  vfxPtFlag[i] = 0; vfxPtSub[i] = 0; vfxPtDie[i] = 0; vfxPtTrailN[i] = 0; vfxPtTrailC[i] = 0;
  vfxPtFree[vfxPtFreeN++] = i; vfxPtAliveN--;
}

/* ---------- physics ---------- */
function vfxParticlesStep(dt, now) {
  var hi = vfxPtHigh, W = VFXPT_CURL, s, i, j, f, k, age, x, y, z, vx, vy, vz, d, c, g, b, tn, tt, h, sid, spec, ev, aux, hit, cu, cv, cy, ct, cc;
  if (typeof now === "number" && now === now) vfxPtCtx[3] = now; else if (dt > 0) vfxPtCtx[3] += dt;
  if (!(dt > 0) || !vfxPtAliveN) return;
  if (dt > 50) dt = 50;                 // after a stall, do not let everything leap
  s = dt * 0.001; now = vfxPtCtx[3];
  for (i = 0; i < hi; i++) {
    f = vfxPtFlag[i];
    if (!(f & VFXPT_F_ALIVE)) continue;
    age = vfxPtAge[i] + dt;
    if (age >= vfxPtLife[i]) { vfxPtKill(i, 1); continue; }
    vfxPtAge[i] = age;
    k = vfxPtKind[i]; x = vfxPtX[i]; y = vfxPtY[i]; z = vfxPtZ[i]; vx = vfxPtVx[i]; vy = vfxPtVy[i];

    // The trail takes the place it is leaving, so the newest point is always just behind it.
    tn = vfxPtTrailN[i];
    if (tn) {
      tt = vfxPtTrailT[i] + dt;
      if (tt >= VFXPT_DEF[k].tms) {
        tt = 0; h = vfxPtTrailH[i]; b = i * 16 + h * 2;
        vfxPtTrail[b] = x; vfxPtTrail[b + 1] = y - z;
        h++; vfxPtTrailH[i] = h >= tn ? 0 : h;
        if (vfxPtTrailC[i] < tn) vfxPtTrailC[i]++;
      }
      vfxPtTrailT[i] = tt;
    }

    d = 1 / (1 + vfxPtDrag[i] * s); vx *= d; vy *= d;
    if ((f & VFXPT_F_LANDED) && (k === VFXPT_SHARD || k === VFXPT_BEAD)) { b = 1 / (1 + 8 * s); vx *= b; vy *= b; }      // it scrapes along the board
    c = vfxPtCurl[i];
    if (c > 0) {              // the sum of vfxCurl, written out here so that no number has to be handed over and back
      cu = 0; cv = 0; cy = y - z; ct = now * 0.001;
      for (j = 0; j < 35; j += 5) {
        cc = Math.cos(W[j] * x + W[j + 1] * cy + W[j + 2] * ct + W[j + 3]) * W[j + 4];
        cu += cc * W[j + 1]; cv -= cc * W[j];
      }
      c *= VFXPT_CURL_PUSH * s; vx += cu * c; vy += cv * c;
    }
    if (k === VFXPT_PETAL && !(f & VFXPT_F_LANDED)) {        // a falling petal rocks from side to side and turns over
      aux = vfxPtAux[i] + s * (3.2 + (vfxPtSeed[i] & 255) * 0.016); vfxPtAux[i] = aux;
      vx += Math.cos(aux * 0.7) * 46 * s;
      vfxPtRot[i] += Math.sin(aux) * 1.6 * s;
    }

    if (f & VFXPT_F_AIR) {
      vz = vfxPtVz[i]; g = vfxPtGrav[i];
      vz -= g * s;
      if (g < 0) vz *= d;                                   // what rises is slowed by the air, or it would race away
      else if (k === VFXPT_PETAL && vz < -30) vz = -30;     // a petal cannot fall faster than this
      z += vz * s;
      if (z <= 0 && vz < 0) {                               // it reached the board
        hit = -vz; b = vfxPtBounce[i];
        if (b > 0 && hit > 30) {
          z = -z * b; vz = hit * b; vx *= 0.7; vy *= 0.7; vfxPtSpin[i] *= -0.55;
          if ((f & VFXPT_F_DUST) && hit > 55) vfxPtDust(i, hit > 140 ? 3 : 2);
        } else {
          z = 0; vz = 0; f = (f & ~VFXPT_F_AIR) | VFXPT_F_LANDED; vfxPtFlag[i] = f;
          if (k === VFXPT_DROPLET) {
            vx = 0; vy = 0; vfxPtAux[i] = age; vfxPtTrailC[i] = 0; vfxPtCurl[i] = 0;
            if (f & VFXPT_F_QUIET) vfxPtLife[i] = age;
            else { if (vfxPtLife[i] - age > 200) vfxPtLife[i] = age + 200; vfxPtSplash(i); }      // what is left of its life is the ring it leaves
          } else if (k === VFXPT_SHARD || k === VFXPT_BEAD) {
            vfxPtSpin[i] = 0;
            if ((f & VFXPT_F_DUST) && hit > 20) vfxPtDust(i, 2);
          } else if (k === VFXPT_PETAL) {
            vx *= 0.3; vy *= 0.3; vfxPtSpin[i] *= 0.1; vfxPtCurl[i] = 0;
            if (vfxPtLife[i] - age > 700) vfxPtLife[i] = age + 700;
          }
        }
      }
      vfxPtVz[i] = vz; vfxPtZ[i] = z;
    }

    x += vx * s; y += vy * s;
    vfxPtX[i] = x; vfxPtY[i] = y; vfxPtVx[i] = vx; vfxPtVy[i] = vy;
    if (vfxPtSpin[i] !== 0) vfxPtRot[i] += vfxPtSpin[i] * s;

    sid = vfxPtSub[i];
    if (sid) {
      spec = vfxPtSpecRef[sid]; ev = spec ? spec.every : 40;
      if (!(ev >= 8)) ev = ev > 0 ? 8 : 40;
      tt = vfxPtSubT[i] + dt;
      if (tt >= ev && spec) {
        tt -= ev; if (tt > ev) tt = ev;       // once a step at most: a slow frame must not turn into a burst
        vfxPtInner(i, spec.kind, typeof spec.n === "number" ? spec.n : 1, spec.o, vfxPtGenA[i] + 1, 1);
      }
      vfxPtSubT[i] = tt;
    }
  }
  while (vfxPtHigh > 0 && !(vfxPtFlag[vfxPtHigh - 1] & VFXPT_F_ALIVE)) vfxPtHigh--;
  if (!vfxPtAliveN && vfxPtColorN > 96) vfxPtColorsReset();      // a quiet moment: forget the colours of effects long over
}

/* ---------- the stamp atlas ----------
   Small pictures drawn once and then only copied. The atlas has three rows of 64 px cells:
     row 0  the finished pictures in their usual colours (what vfxStampDraw copies)
     row 1  each shape in plain white
     row 2  what goes over the colour: ink edge, shadow side, glint
   A particle of any colour is rows 1 and 2 put together with that colour between them; that is done once
   for each colour in use, into a second small canvas (vfxPtTint), and copied from there. */
var VFXPT_STAMPS = { glow: 0, ember: 1, spark: 2, ink: 3, ink1: 3, ink2: 4, ink3: 5, petal: 6, droplet: 7, shard: 8, bead: 9 };
var VFXPT_ST_COLOR = ["#FFFFFF", "#FF8A2A", "#FFE7A6", "#16161A", "#16161A", "#16161A", "#B892EE", "#58C7F2", "#8F8B82", "#F6C445"];
var VFXPT_TINTS = 48;                 // tinted pictures kept at once: 8 across, 6 down
var vfxPtAtlasState = 0;              // 0: not tried yet, 1: ready, -1: cannot be made here
var vfxPtAtlasC = null, vfxPtAtlasSrc = null, vfxPtTintC = null, vfxPtTintG = null;
var vfxPtTintMap = new Int16Array(10 * VFXPT_COLORS), vfxPtTintKey = new Int32Array(VFXPT_TINTS), vfxPtTintNext = 0;
var vfxPtPxK = 1, vfxPtPxW = -1;      // device pixels in one board unit, and the canvas width that was measured at
var vfxPtSdK = 1, vfxPtSdW = -1;      // the same for the context vfxStampDraw was last given, which need not be one of the layers

function vfxPtTintFlush() {
  var i;
  for (i = 0; i < vfxPtTintMap.length; i++) vfxPtTintMap[i] = -1;
  for (i = 0; i < VFXPT_TINTS; i++) vfxPtTintKey[i] = -1;
  vfxPtTintNext = 0;
}
// A drawing surface that is not on the page: an OffscreenCanvas where the browser has one that can draw,
// otherwise a canvas element that is never attached. null where neither exists (the tests' stand-in page).
function vfxPtSurface(w, h) {
  var c = null, g = null;
  try { if (typeof OffscreenCanvas === "function") { c = new OffscreenCanvas(w, h); g = c.getContext("2d"); } } catch (e) { g = null; }
  if (!g || typeof g.drawImage !== "function") {
    c = null; g = null;
    try {
      if (typeof document !== "undefined" && document && typeof document.createElement === "function") {
        c = document.createElement("canvas");
        if (c && typeof c.width === "number" && typeof c.getContext === "function") { c.width = w; c.height = h; g = c.getContext("2d"); }
      }
    } catch (e2) { g = null; }
  }
  if (!c || !g || typeof g.drawImage !== "function" || typeof g.createRadialGradient !== "function") return null;
  return { c: c, g: g };
}
function vfxPtDisc(g, r, stops) {         // a round light, white, fading outwards by the given steps
  var gr = g.createRadialGradient(0, 0, 0, 0, 0, r), i;
  for (i = 0; i < stops.length; i += 2) gr.addColorStop(stops[i], "rgba(255,255,255," + stops[i + 1] + ")");
  g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r, 0, VFXPT_TAU); g.fill();
}
function vfxPtStar(g, k) {                // a four-pointed glint, wider than tall
  g.beginPath(); g.moveTo(29 * k, 0);
  g.quadraticCurveTo(2.6 * k, 2.6 * k, 0, 19 * k); g.quadraticCurveTo(-2.6 * k, 2.6 * k, -29 * k, 0);
  g.quadraticCurveTo(-2.6 * k, -2.6 * k, 0, -19 * k); g.quadraticCurveTo(2.6 * k, -2.6 * k, 29 * k, 0);
  g.closePath(); g.fill();
}
// An ink blot: an uneven body, drops thrown off it (some still joined by a neck) and one long flick.
// v 0: a round blot, 1: a long one, 2: a small one with many drops. Always the same three.
function vfxPtInkBlot(g, v) {
  var r = vfxRng(977 + v * 131), n = 11, X = [], Y = [], lean = v === 1 ? 1.55 : 1, core = v === 2 ? 6.5 : 10.5, i, a, d, s, mx, my, ca, sa;
  for (i = 0; i < n; i++) { a = i / n * VFXPT_TAU; d = core * (0.68 + 0.64 * r()); X.push(Math.cos(a) * d * lean); Y.push(Math.sin(a) * d / lean); }
  g.beginPath(); g.moveTo((X[n - 1] + X[0]) / 2, (Y[n - 1] + Y[0]) / 2);
  for (i = 0; i < n; i++) g.quadraticCurveTo(X[i], Y[i], (X[i] + X[(i + 1) % n]) / 2, (Y[i] + Y[(i + 1) % n]) / 2);
  g.closePath(); g.fill();
  for (i = 0; i < 7 + v * 3; i++) {
    a = r() * VFXPT_TAU; d = 15 + r() * 11; s = 0.8 + r() * (v === 2 ? 1.9 : 2.7); ca = Math.cos(a); sa = Math.sin(a);
    mx = ca * d; my = sa * d * (v === 1 ? 0.62 : 1);
    g.beginPath(); g.arc(mx, my, s, 0, VFXPT_TAU); g.fill();
    if (r() < 0.42) {
      g.beginPath(); g.moveTo(mx - sa * s * 0.7, my + ca * s * 0.7); g.lineTo(ca * core * 0.4, sa * core * 0.4); g.lineTo(mx + sa * s * 0.7, my - ca * s * 0.7); g.closePath(); g.fill();
    }
  }
  a = v === 1 ? 0.14 : r() * VFXPT_TAU; ca = Math.cos(a); sa = Math.sin(a); d = v === 1 ? 29 : 27;
  g.beginPath(); g.moveTo(ca * core * 0.5 - sa * 3.4, sa * core * 0.5 + ca * 3.4);
  g.quadraticCurveTo(ca * d * 0.6 - sa * 1.1, sa * d * 0.6 + ca * 1.1, ca * d, sa * d);
  g.quadraticCurveTo(ca * d * 0.6 + sa * 1.6, sa * d * 0.6 - ca * 1.6, ca * core * 0.5 + sa * 3.4, sa * core * 0.5 - ca * 3.4);
  g.closePath(); g.fill();
}
// The outline of the four shaded shapes, around 0,0. Petal and droplet point to the right: that is the way they travel.
function vfxPtOutline(g, st) {
  g.beginPath();
  if (st === 6) { g.moveTo(-26, 0); g.bezierCurveTo(-15, -17, 9, -21, 24, -8); g.lineTo(17, 0); g.lineTo(24, 8); g.bezierCurveTo(9, 21, -15, 17, -26, 0); }
  else if (st === 7) { g.moveTo(-28, 0); g.bezierCurveTo(-9, -3, -1, -13, 10, -13); g.bezierCurveTo(27.4, -13, 27.4, 13, 10, 13); g.bezierCurveTo(-1, 13, -9, 3, -28, 0); }
  else if (st === 8) { g.moveTo(-23, -6); g.lineTo(-8, -22); g.lineTo(14, -17); g.lineTo(26, 2); g.lineTo(9, 22); g.lineTo(-16, 17); }
  else g.arc(0, 0, 24, 0, VFXPT_TAU);
  g.closePath();
}
function vfxPtStampMask(g, st) {
  g.fillStyle = "#FFFFFF";
  if (st === 0) vfxPtDisc(g, 31, [0, 1, 0.16, 0.74, 0.38, 0.34, 0.66, 0.1, 1, 0]);
  else if (st === 1) vfxPtDisc(g, 31, [0, 1, 0.28, 0.95, 0.5, 0.46, 0.76, 0.12, 1, 0]);
  else if (st === 2) { vfxPtDisc(g, 13, [0, 0.7, 1, 0]); g.fillStyle = "#FFFFFF"; vfxPtStar(g, 1); }
  else if (st < 6) vfxPtInkBlot(g, st - 3);
  else { vfxPtOutline(g, st); g.fill(); }
}
function vfxPtStampOver(g, st) {
  if (st === 1) { vfxPtDisc(g, 15, [0, 1, 0.42, 0.9, 1, 0]); return; }                    // the white-hot heart of an ember
  if (st === 2) { g.fillStyle = "rgba(255,255,255,0.96)"; vfxPtStar(g, 0.56); return; }
  if (st < 6) return;
  g.save(); vfxPtOutline(g, st); g.clip();                 // everything below stays inside the shape
  if (st === 6) {            // petal: the near half in shadow, a pale midrib, a soft light on the far half
    g.fillStyle = "rgba(0,0,0,0.2)"; g.beginPath(); g.moveTo(-26, 0); g.quadraticCurveTo(-4, 3, 17, 0); g.lineTo(26, 10); g.lineTo(10, 24); g.lineTo(-20, 20); g.closePath(); g.fill();
    g.fillStyle = "rgba(255,255,255,0.3)"; g.save(); g.translate(1, -9); g.scale(1, 0.36); g.beginPath(); g.arc(0, 0, 10, 0, VFXPT_TAU); g.restore(); g.fill();
    g.fillStyle = "rgba(255,255,255,0.62)"; g.beginPath(); g.moveTo(-22, 0); g.quadraticCurveTo(-4, 1.7, 13, 0); g.quadraticCurveTo(-4, -1.5, -22, 0); g.closePath(); g.fill();
  } else if (st === 7) {     // droplet: lit round the front, shadow behind and below, two glints
    g.fillStyle = "rgba(0,0,0,0.22)"; g.beginPath(); g.rect(-32, -32, 64, 64); g.moveTo(24.5, -4); g.arc(12, -4, 12.5, 0, VFXPT_TAU, true); g.fill("evenodd");
    g.fillStyle = "rgba(255,255,255,0.95)"; g.save(); g.translate(15, -6); g.rotate(0.5); g.scale(1, 0.62); g.beginPath(); g.arc(0, 0, 3.6, 0, VFXPT_TAU); g.restore(); g.fill();
    g.beginPath(); g.arc(7.5, -8.5, 1.3, 0, VFXPT_TAU); g.fill();
  } else if (st === 8) {     // shard: three faces round a ridge, one lit, one dark
    g.fillStyle = "rgba(255,255,255,0.3)"; g.beginPath(); g.moveTo(-23, -6); g.lineTo(-8, -22); g.lineTo(14, -17); g.lineTo(1, -1); g.closePath(); g.fill();
    g.fillStyle = "rgba(0,0,0,0.34)"; g.beginPath(); g.moveTo(26, 2); g.lineTo(9, 22); g.lineTo(-16, 17); g.lineTo(1, -1); g.closePath(); g.fill();
    g.strokeStyle = "rgba(10,10,14,0.42)"; g.lineWidth = 1.3; g.beginPath(); g.moveTo(1, -1); g.lineTo(14, -17); g.moveTo(1, -1); g.lineTo(-16, 17); g.moveTo(1, -1); g.lineTo(26, 2); g.stroke();
  } else {                   // bead: a crescent of shadow, a hard glint, a rim of light coming back from the board
    g.fillStyle = "rgba(0,0,0,0.32)"; g.beginPath(); g.rect(-32, -32, 64, 64); g.moveTo(16, -6); g.arc(-5, -6, 21, 0, VFXPT_TAU, true); g.fill("evenodd");
    g.fillStyle = "rgba(255,255,255,0.95)"; g.save(); g.translate(-9, -10); g.rotate(-0.62); g.scale(1, 0.6); g.beginPath(); g.arc(0, 0, 6.2, 0, VFXPT_TAU); g.restore(); g.fill();
    g.strokeStyle = "rgba(255,255,255,0.36)"; g.lineWidth = 2; g.beginPath(); g.arc(0, 0, 19, 0.25, 1.35); g.stroke();
  }
  // The ink line. Half of its width falls outside the shape and is cut away, so the edge stays crisp.
  vfxPtOutline(g, st); g.strokeStyle = "rgba(10,10,14," + (st === 6 ? 0.5 : 0.74) + ")"; g.lineWidth = st === 8 ? 4.4 : 3.4; g.lineJoin = "round"; g.stroke();
  g.restore();
}
function vfxPtAtlasBuild() {
  var A = vfxPtSurface(640, 192), T, g, st, p;
  if (!A) return false;
  T = vfxPtSurface(512, 384);
  if (!T) return false;
  g = A.g;
  for (st = 0; st < 10; st++) {
    g.save(); g.translate(st * 64 + 32, 96); vfxPtStampMask(g, st); g.restore();
    g.save(); g.translate(st * 64 + 32, 160); vfxPtStampOver(g, st); g.restore();
    g.save(); g.translate(st * 64 + 32, 32); vfxPtStampMask(g, st);
    g.globalCompositeOperation = "source-atop"; g.fillStyle = VFXPT_ST_COLOR[st]; g.fillRect(-32, -32, 64, 64);      // colour only where the shape is
    g.globalCompositeOperation = "source-over"; vfxPtStampOver(g, st); g.restore();
  }
  vfxPtAtlasC = A.c; vfxPtAtlasSrc = A.c; vfxPtTintC = T.c; vfxPtTintG = T.g;
  vfxPtTintFlush();
  // Where the browser can, keep the finished atlas as a bitmap: it sits ready on the graphics card.
  try {
    if (typeof createImageBitmap === "function") {
      p = createImageBitmap(A.c);
      if (p && typeof p.then === "function") p.then(function (bmp) { if (bmp && vfxPtAtlasC === A.c) vfxPtAtlasSrc = bmp; }, function () {});
    }
  } catch (e) {}
  return true;
}
function vfxStampReady() {
  if (!vfxPtAtlasState) {
    vfxPtAtlasState = -1;
    try { if (vfxPtAtlasBuild()) vfxPtAtlasState = 1; } catch (e) { vfxPtAtlasState = -1; }
  }
  return vfxPtAtlasState === 1;
}
// Where in vfxPtTintC stamp st sits in colour number c, making it first if need be. -1: it could not be made.
function vfxPtTint(st, c) {
  var key = st * VFXPT_COLORS + c, slot = vfxPtTintMap[key], g = vfxPtTintG, old, dx, dy;
  if (slot >= 0) return slot;
  if (!g) return -1;
  slot = vfxPtTintNext; vfxPtTintNext = slot + 1 < VFXPT_TINTS ? slot + 1 : 0;      // the oldest picture makes way
  old = vfxPtTintKey[slot]; if (old >= 0) vfxPtTintMap[old] = -1;
  vfxPtTintKey[slot] = key; vfxPtTintMap[key] = slot;
  dx = (slot & 7) * 64; dy = (slot >> 3) * 64;
  /* The colour goes on with "source-in": it takes the place of the white shape and keeps the shape's own
     edge, and a see-through colour stays see-through, as it does for the kinds that are filled as paths
     ("source-atop" would mix it with the white under it and give a pale solid). source-in also wipes
     whatever lies outside the rectangle it fills, so the cell is clipped first. An unknown colour text
     is ignored by the canvas: the white set just before it is what then shows. */
  try {
    g.save();
    try {
      g.beginPath(); g.rect(dx, dy, 64, 64); g.clip();
      g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
      g.clearRect(dx, dy, 64, 64);
      g.drawImage(vfxPtAtlasC, st * 64, 64, 64, 64, dx, dy, 64, 64);
      g.globalCompositeOperation = "source-in"; g.fillStyle = "#FFFFFF"; g.fillStyle = vfxPtColors[c]; g.fillRect(dx, dy, 64, 64);
      g.globalCompositeOperation = "source-over";
      g.drawImage(vfxPtAtlasC, st * 64, 128, 64, 64, dx, dy, 64, 64);
    } finally { g.restore(); }
  } catch (e) { vfxPtTintKey[slot] = -1; vfxPtTintMap[key] = -1; return -1; }
  return slot;
}
/* Copies the 64 px cell at sx, sy of src as vfxPtBl says: so wide, centred there, turned, squashed across
   its own axis (a petal turning over). The corner is put on a whole device pixel (vfxPtPxK pixels to the
   unit): a copy that starts between two pixels has to be blended with its neighbours, which costs time
   and blurs it. */
function vfxPtBlit(ctx, src, sx, sy) {
  var B = vfxPtBl, x = B[0], y = B[1], s = B[2], rot = B[3], sq = B[4], k = vfxPtPxK, h = s * 0.5, a = vfxPtCtx[2] * B[5];
  if (a !== vfxPtCtx[6]) { ctx.globalAlpha = a; vfxPtCtx[6] = a; }      // most copies of a pass have the same opacity: tell the canvas once
  if (rot !== 0 || sq !== 1) {
    ctx.save(); ctx.translate(Math.floor(x * k) / k, Math.floor(y * k) / k);
    if (rot !== 0) ctx.rotate(rot);
    if (sq !== 1) ctx.scale(1, sq);
    ctx.drawImage(src, sx, sy, 64, 64, -h, -h, s, s);
    ctx.restore();
  } else ctx.drawImage(src, sx, sy, 64, 64, Math.floor((x - h) * k) / k, Math.floor((y - h) * k) / k, s, s);
}
// How many device pixels one board unit is, read from the context's transform. Asked again only when the
// canvas changes size, because asking makes a new object each time.
function vfxPtScaleOf(ctx) {
  var m, k = 1;
  try {
    if (typeof ctx.getTransform === "function") { m = ctx.getTransform(); k = Math.sqrt(m.a * m.a + m.b * m.b); }
  } catch (e) { k = 1; }
  return k > 0.01 && k < 100 ? k : 1;
}
function vfxPtPixel(ctx) {
  var w = ctx.canvas ? ctx.canvas.width : 0;
  if (typeof w === "number" && w === vfxPtPxW) return;
  vfxPtPxW = typeof w === "number" ? w : -1;
  vfxPtPxK = vfxPtScaleOf(ctx);
}
// One of the finished pictures: "glow", "ember", "spark", "ink" (or "ink1"), "ink2", "ink3", "petal",
// "droplet", "shard", "bead". size is the width of the whole cell in units; the picture fills most of it.
function vfxStampDraw(ctx, name, x, y, size, rot, alpha) {
  var st = typeof name === "string" && VFXPT_STAMPS.hasOwnProperty(name) ? VFXPT_STAMPS[name] : -1, B = vfxPtBl, keep, base, w, pk;
  if (st < 0 || !ctx || !(size > 0) || !vfxStampReady()) return false;
  /* A canvas quietly ignores an opacity outside 0..1 and a copy with a number that is not one: the stamp
     would then show at the strength of whatever was drawn before it, or not at all. So the numbers are put
     right here: nothing to see draws nothing, more than full is full. */
  if (typeof x !== "number" || typeof y !== "number" || !(x - x === 0) || !(y - y === 0) || !(size - size === 0)) return false;
  if (typeof alpha !== "number" || !(alpha - alpha === 0)) alpha = 1;
  if (!(alpha > 0)) return true;        // drawn, as far as the caller is concerned: there was nothing to see
  if (alpha > 1) alpha = 1;
  keep = ctx.globalAlpha; base = vfxPtCtx[2]; pk = vfxPtPxK;
  vfxPtCtx[2] = typeof keep === "number" && keep >= 0 && keep <= 1 ? keep : 1;
  w = ctx.canvas ? ctx.canvas.width : 0;
  if (typeof w !== "number" || w !== vfxPtSdW) { vfxPtSdW = typeof w === "number" ? w : -1; vfxPtSdK = vfxPtScaleOf(ctx); }
  vfxPtPxK = vfxPtSdK;                  // whole pixels of this context, not of the particles' layers
  vfxPtCtx[6] = -1;
  B[0] = x; B[1] = y; B[2] = size; B[3] = typeof rot === "number" && rot - rot === 0 ? rot : 0; B[4] = 1; B[5] = alpha;
  vfxPtBlit(ctx, vfxPtAtlasSrc, st * 64, 0);
  ctx.globalAlpha = vfxPtCtx[2]; vfxPtCtx[2] = base; vfxPtPxK = pk;
  return true;
}

/* ---------- drawing: gathering by colour ----------
   Before a pass, the particles it is about are sorted into one chain for each colour (each particle
   points to the next of its colour). The pass then fills each chain as one path. */
var vfxPtBHead = new Int16Array(VFXPT_COLORS), vfxPtBTail = new Int16Array(VFXPT_COLORS), vfxPtBMark = new Int32Array(VFXPT_COLORS);
var vfxPtBNext = new Int16Array(VFX_POOL), vfxPtBUsed = new Int16Array(VFXPT_COLORS), vfxPtBStamp = 0;
/* mode: a kind; -1 everything that has a trail to show; -2 every kind but sparks.
   layer: 0 over the pieces, 1 under them, -1 whatever glows (for the glow layer).
   sel: which colour to sort by. 0 body, 1 second tone, 3 the trail's (an ember's trail is its second tone). */
function vfxPtCollect(mode, layer, sel) {
  var hi = vfxPtHigh, n = 0, mark, i, f, k, c;
  if (mode >= 0 ? !vfxPtKindN[mode] : (mode === -1 && !vfxPtTrailed)) return 0;
  mark = vfxPtBStamp = (vfxPtBStamp + 1) | 0;
  for (i = 0; i < hi; i++) {
    f = vfxPtFlag[i];
    if (!(f & VFXPT_F_ALIVE)) continue;
    k = vfxPtKind[i];
    if (mode >= 0) { if (k !== mode) continue; }
    else if (mode === -1) { if (!vfxPtTrailC[i]) continue; }
    else if (k === VFXPT_SPARK) continue;
    if (layer < 0) { if (!(f & VFXPT_F_GLOW)) continue; }
    else if (((f & VFXPT_F_BACK) ? 1 : 0) !== layer) continue;
    c = sel === 0 ? vfxPtC1[i] : sel === 1 ? vfxPtC2[i] : (k === VFXPT_EMBER ? vfxPtC2[i] : vfxPtC1[i]);
    if (vfxPtBMark[c] !== mark) { vfxPtBMark[c] = mark; vfxPtBHead[c] = i; vfxPtBUsed[n++] = c; }
    else vfxPtBNext[vfxPtBTail[c]] = i;
    vfxPtBTail[c] = i; vfxPtBNext[i] = -1;
  }
  return n;
}
function vfxPtFill(ctx, mode, layer, sel, path) {
  var n = vfxPtCollect(mode, layer, sel), u, c, i;
  for (u = 0; u < n; u++) {
    c = vfxPtBUsed[u];
    ctx.fillStyle = vfxPtColors[c]; ctx.beginPath();
    for (i = vfxPtBHead[c]; i >= 0; i = vfxPtBNext[i]) path(ctx, i);
    ctx.fill();
  }
}

/* ---------- drawing: the shapes ----------
   Each of these adds the outline of particle i to the path that is open. All outlines run the same way
   round, so two that overlap in one path fill solid instead of cutting a hole in each other. */
// A spark is a needle along the way it flies: the faster, the longer. It dies by thinning, not by fading.
function vfxPtNeedle(ctx, i, core) {
  var k = core ? 0.45 : 1, x = vfxPtX[i], y = vfxPtY[i] - vfxPtZ[i], vx = vfxPtVx[i], vy = vfxPtVy[i] - vfxPtVz[i];
  var sp = Math.sqrt(vx * vx + vy * vy), u = vfxPtAge[i] / vfxPtLife[i], e = 1 - u * u, size = vfxPtSize[i], w, len, dx, dy;
  if (sp < 1) { dx = Math.cos(vfxPtRot[i]); dy = Math.sin(vfxPtRot[i]); } else { dx = vx / sp; dy = vy / sp; }
  w = size * 0.5 * e * k;
  len = sp * 0.04 * vfxPtStretch[i]; if (len > 90) len = 90; if (len < size * 1.4) len = size * 1.4;
  len *= (0.35 + 0.65 * e) * (core ? 0.7 : 1);
  ctx.moveTo(x + dx * len * 0.3, y + dy * len * 0.3);
  ctx.lineTo(x - dy * w, y + dx * w);
  ctx.lineTo(x - dx * len * 0.7, y - dy * len * 0.7);
  ctx.lineTo(x + dy * w, y - dx * w);
  ctx.closePath();
}
function vfxPtPathSpark(ctx, i) { vfxPtNeedle(ctx, i, 0); }
function vfxPtPathSparkCore(ctx, i) { vfxPtNeedle(ctx, i, 1); }        // the white-hot middle: shorter and under half as wide

/* A trail: the particle's last places joined into one shape, as wide as the particle at its head and
   running out to a point at the oldest place. Up one side, back down the other. */
var vfxPtTX = new Float32Array(10), vfxPtTY = new Float32Array(10), vfxPtTNX = new Float32Array(10), vfxPtTNY = new Float32Array(10);
function vfxPtTrailPoly(ctx, i, core) {
  var n = vfxPtTrailC[i], cap = vfxPtTrailN[i], h = vfxPtTrailH[i], b = i * 16, m = 1, X = vfxPtTX, Y = vfxPtTY, NX = vfxPtTNX, NY = vfxPtTNY;
  var k = vfxPtKind[i], u = vfxPtAge[i] / vfxPtLife[i], w0 = vfxPtSize[i], j, q, t, tx, ty, d, w, e;
  if (!n) return;
  if (k === VFXPT_WISP) w0 *= 0.5 * (u < 0.125 ? u * 8 : 1) * (1 - u * u);       // a wisp is all trail: it swells in, then thins away
  else if (k === VFXPT_EMBER) w0 *= 0.4 * (1 - u * u);
  else if (k === VFXPT_DROPLET) w0 *= 0.34 * (u > 0.8 ? (1 - u) * 5 : 1);
  else w0 *= 0.42 * (1 - u);
  if (core) w0 *= 0.38;
  if (!(w0 > 0.05)) return;
  X[0] = vfxPtX[i]; Y[0] = vfxPtY[i] - vfxPtZ[i];
  for (j = 1; j <= n; j++) {                  // newest first
    q = h - j; if (q < 0) q += cap;
    tx = vfxPtTrail[b + q * 2]; ty = vfxPtTrail[b + q * 2 + 1];
    d = (tx - X[m - 1]) * (tx - X[m - 1]) + (ty - Y[m - 1]) * (ty - Y[m - 1]);
    if (d < 0.04) continue;                   // two points on one spot have no direction between them
    X[m] = tx; Y[m] = ty; m++;
  }
  if (m < 2) return;
  for (j = 0; j < m; j++) {
    q = j > 0 ? j - 1 : 0; t = j < m - 1 ? j + 1 : m - 1;
    tx = X[q] - X[t]; ty = Y[q] - Y[t]; d = Math.sqrt(tx * tx + ty * ty); if (d < 0.0001) d = 1;
    NX[j] = -ty / d; NY[j] = tx / d;
  }
  ctx.moveTo(X[0] + NX[0] * w0, Y[0] + NY[0] * w0);
  for (j = 1; j < m; j++) { e = 1 - j / (m - 1); w = w0 * e * (1.6 - 0.6 * e); ctx.lineTo(X[j] + NX[j] * w, Y[j] + NY[j] * w); }
  for (j = m - 2; j >= 0; j--) { e = 1 - j / (m - 1); w = w0 * e * (1.6 - 0.6 * e); ctx.lineTo(X[j] - NX[j] * w, Y[j] - NY[j] * w); }
  ctx.closePath();
}
function vfxPtPathTrail(ctx, i) { vfxPtTrailPoly(ctx, i, 0); }
function vfxPtPathTrailCore(ctx, i) { vfxPtTrailPoly(ctx, i, 1); }

/* An arc is a short crooked piece of lightning. Its bends are worked out from its seed and from how many
   45 ms steps it has lived, so it jumps to a new shape about 22 times a second, and now and then is not
   there at all. Nothing about the shape is stored. */
function vfxPtArcOn(i) { return vfxPtHash(i, ((vfxPtAge[i] / 45) | 0) * 7 + 5) >= 11796; }       // dark for 18% of its shapes
function vfxPtArcPoly(ctx, i, core) {
  var age = vfxPtAge[i], u = age / vfxPtLife[i], jag = ((age / 45) | 0) * 7, len = vfxPtSize[i], a = vfxPtRot[i];
  var dx = Math.cos(a), dy = Math.sin(a), x = vfxPtX[i], y = vfxPtY[i] - vfxPtZ[i], X = vfxPtTX, Y = vfxPtTY, w0, w, j, t, off;
  if (!vfxPtArcOn(i)) return;
  w0 = (0.7 + len * 0.035) * (1 - u * 0.6) * (core ? 0.42 : 1);
  for (j = 0; j < 5; j++) {
    t = j / 4 - 0.5;
    off = (j === 0 || j === 4) ? 0 : (vfxPtHash(i, jag + j) / 65536 - 0.5) * len * 0.42;
    X[j] = x + dx * len * t - dy * off; Y[j] = y + dy * len * t + dx * off;
  }
  ctx.moveTo(X[0], Y[0]);
  for (j = 1; j < 4; j++) { w = j === 2 ? w0 : w0 * 0.72; ctx.lineTo(X[j] - dy * w, Y[j] + dx * w); }
  ctx.lineTo(X[4], Y[4]);
  for (j = 3; j > 0; j--) { w = j === 2 ? w0 : w0 * 0.72; ctx.lineTo(X[j] + dy * w, Y[j] - dx * w); }
  ctx.closePath();
}
function vfxPtPathArc(ctx, i) { vfxPtArcPoly(ctx, i, 0); }
function vfxPtPathArcCore(ctx, i) { vfxPtArcPoly(ctx, i, 1); }

/* Mist is three flat discs that turn slowly about each other. All mist of one colour is one path, so
   blobs that touch melt into one hard-edged bank of even tone: cel fog, not a blur. It comes by growing
   and goes by shrinking. A second, lower pass in the shadow tone gives the bank its under-side. */
function vfxPtMistLobes(ctx, i, shade) {
  var u = vfxPtAge[i] / vfxPtLife[i], e = u < 0.22 ? u / 0.22 : 1, grow = shade ? 1.04 : 1, drop = shade ? 0.17 : 0, r, x, y, a, c, s, lx, ly, lr;
  e = e * (2 - e);
  if (u > 0.6) { r = (1 - u) / 0.4; e *= r * (2 - r); }
  r = vfxPtSize[i] * 0.5 * e;
  if (r < 0.5) return;
  a = vfxPtRot[i]; c = Math.cos(a); s = Math.sin(a);
  x = vfxPtX[i]; y = vfxPtY[i] - vfxPtZ[i] + r * drop; r *= grow;
  lr = r * 0.74; ctx.moveTo(x + lr, y); ctx.arc(x, y, lr, 0, VFXPT_TAU);
  lx = x + c * r * 0.62; ly = y + s * r * 0.2 + r * 0.08; lr = r * 0.52; ctx.moveTo(lx + lr, ly); ctx.arc(lx, ly, lr, 0, VFXPT_TAU);
  lx = x - c * r * 0.56 + s * r * 0.1; ly = y - s * r * 0.22; lr = r * 0.6; ctx.moveTo(lx + lr, ly); ctx.arc(lx, ly, lr, 0, VFXPT_TAU);
}
function vfxPtPathMist(ctx, i) { vfxPtMistLobes(ctx, i, 0); }
function vfxPtPathMistShade(ctx, i) { vfxPtMistLobes(ctx, i, 1); }

/* Dust: a small disc that spreads while a hole grows inside it, off-centre, until only a sliver is left.
   It is drawn twice, as mist is: first a little larger and lower in its second tone, then itself. What
   shows of the first is a darker edge under the puff and under the upper rim of its hole, and that edge
   is what lets pale dust be seen on a pale square. */
function vfxPtDustRing(ctx, i, shade) {
  var u = vfxPtAge[i] / vfxPtLife[i], r = vfxPtSize[i] * 0.5 * (0.45 + 0.75 * u * (2 - u)), rh = r * (0.12 + 0.87 * u), o = (r - rh) * 0.6;
  var x = vfxPtX[i], y = vfxPtY[i] - vfxPtZ[i], a = vfxPtRot[i], hx = x + Math.cos(a) * o, hy = y + Math.sin(a) * o, d;
  if (shade) { d = 0.5 + r * 0.1; y += d; hy += d; r += 0.4 + r * 0.05; }      // the hole keeps its size, so the edge is of even width all round it
  ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, VFXPT_TAU);
  ctx.moveTo(hx + rh, hy); ctx.arc(hx, hy, rh, 0, VFXPT_TAU, true);       // drawn the other way round: that is what makes it a hole
}
function vfxPtPathDust(ctx, i) { vfxPtDustRing(ctx, i, 0); }
function vfxPtPathDustShade(ctx, i) { vfxPtDustRing(ctx, i, 1); }
// Where a droplet landed: a flat ring that widens and thins. The board is seen from above at a slant, so it is an oval.
function vfxPtPathSplash(ctx, i) {
  var t0 = vfxPtAux[i], span = vfxPtLife[i] - t0, x = vfxPtX[i], y = vfxPtY[i], t, R, w;
  if (!(vfxPtFlag[i] & VFXPT_F_LANDED) || !(span > 1)) return;
  t = (vfxPtAge[i] - t0) / span; if (t < 0) t = 0;
  R = vfxPtSize[i] * (0.7 + 2.4 * t * (2 - t)); w = vfxPtSize[i] * 0.42 * (1 - t);
  if (w < 0.1) return;
  ctx.moveTo(x + R, y);
  if (ctx.ellipse) ctx.ellipse(x, y, R, R * 0.5, 0, 0, VFXPT_TAU, false); else ctx.arc(x, y, R, 0, VFXPT_TAU, false);
  R -= w; ctx.moveTo(x + R, y);          // the inner edge, drawn the other way round to cut the middle out
  if (ctx.ellipse) ctx.ellipse(x, y, R, R * 0.5, 0, 0, VFXPT_TAU, true); else ctx.arc(x, y, R, 0, VFXPT_TAU, true);
}
// The heart of a flame, for the glow layer: the bloom spreads it into the light the fire throws.
function vfxPtPathFlameCore(ctx, i) {
  var u = vfxPtAge[i] / vfxPtLife[i], r = vfxPtSize[i] * 0.34 * (1 - u), x = vfxPtX[i], y = vfxPtY[i] - vfxPtZ[i];
  if (r < 0.4) return;
  ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, VFXPT_TAU);
}
function vfxPtPathHalo(ctx, i) {             // the light of a glowing particle where no stamps can be made
  var k = vfxPtKind[i], u = vfxPtAge[i] / vfxPtLife[i], r = vfxPtSize[i] * VFXPT_DEF[k].halo * 0.2 * (1 - u * u), x = vfxPtX[i], y = vfxPtY[i] - vfxPtZ[i];
  if (r < 0.4 || (k === VFXPT_ARC && !vfxPtArcOn(i))) return;
  ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, VFXPT_TAU);
}
/* Plain bodies, used only where the stamps cannot be made: a disc, a chip of stone, a leaf. */
function vfxPtPathDot(ctx, i) {
  var k = vfxPtKind[i], u = vfxPtAge[i] / vfxPtLife[i], r = vfxPtSize[i] * 0.5, x = vfxPtX[i], y = vfxPtY[i] - vfxPtZ[i];
  if (k === VFXPT_DROPLET && (vfxPtFlag[i] & VFXPT_F_LANDED)) return;
  r *= k === VFXPT_EMBER ? 1 - u * u : u > 0.75 ? (1 - u) * 4 : 1;
  if (r < 0.15) return;
  ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, VFXPT_TAU);
}
function vfxPtPathChip(ctx, i) {
  var u = vfxPtAge[i] / vfxPtLife[i], r = vfxPtSize[i] * 0.5 * (u > 0.75 ? (1 - u) * 4 : 1), a = vfxPtRot[i], c = Math.cos(a) * r, s = Math.sin(a) * r;
  var x = vfxPtX[i], y = vfxPtY[i] - vfxPtZ[i];
  if (r < 0.2) return;
  ctx.moveTo(x + c, y + s); ctx.lineTo(x - s * 0.8, y + c * 0.8); ctx.lineTo(x - c * 0.9 - s * 0.3, y - s * 0.9 + c * 0.3); ctx.lineTo(x + s * 0.7, y - c * 0.7); ctx.closePath();
}
function vfxPtPathLeaf(ctx, i) {
  var u = vfxPtAge[i] / vfxPtLife[i], r = vfxPtSize[i] * 0.5 * (u < 0.1 ? u * 10 : u > 0.8 ? (1 - u) * 5 : 1), a = vfxPtRot[i], c = Math.cos(a), s = Math.sin(a);
  var w = r * 0.55 * (0.3 + 0.7 * Math.abs(Math.cos(vfxPtAux[i]))), x = vfxPtX[i], y = vfxPtY[i] - vfxPtZ[i];
  if (r < 0.2) return;
  ctx.moveTo(x + c * r, y + s * r); ctx.lineTo(x - s * w, y + c * w); ctx.lineTo(x - c * r, y - s * r); ctx.lineTo(x + s * w, y - c * w); ctx.closePath();
}

/* ---------- drawing: stamps, puffs, shadows ---------- */
// The shaded kinds, one copy each from the tinted pictures.
function vfxPtStamps(ctx, kind, layer) {
  var hi = vfxPtHigh, tick = (vfxPtCtx[3] / 48) & 65535, glint = (vfxPtCtx[3] / 90) & 65535, B = vfxPtBl, i, f, u, s, a, st, slot, rot, sq, c;
  if (!vfxPtKindN[kind]) return;
  vfxPtCtx[6] = -1;
  for (i = 0; i < hi; i++) {
    f = vfxPtFlag[i];
    if (!(f & VFXPT_F_ALIVE) || vfxPtKind[i] !== kind || ((f & VFXPT_F_BACK) ? 1 : 0) !== layer) continue;
    u = vfxPtAge[i] / vfxPtLife[i]; s = vfxPtSize[i]; a = 1; rot = 0; sq = 1; c = vfxPtC1[i];
    if (kind === VFXPT_SHARD) { st = 8; s *= 1.28 * (u > 0.75 ? (1 - u) * 4 : 1); rot = vfxPtRot[i]; }
    else if (kind === VFXPT_PETAL) { st = 6; s *= 1.28 * (u < 0.1 ? u * 10 : u > 0.8 ? (1 - u) * 5 : 1); rot = vfxPtRot[i]; sq = 0.3 + 0.7 * Math.abs(Math.cos(vfxPtAux[i])); }
    else if (kind === VFXPT_DROPLET) { if (f & VFXPT_F_LANDED) continue; st = 7; s *= 1.7 * (1 - 0.3 * u) * (u > 0.8 ? (1 - u) * 5 : 1); rot = Math.atan2(vfxPtVy[i] - vfxPtVz[i], vfxPtVx[i]); }      // one whose time runs out in the air shrinks away
    else if (kind === VFXPT_BEAD) { st = 9; s *= 1.33 * (u > 0.8 ? (1 - u) * 5 : 1); }
    else if (kind === VFXPT_EMBER) { st = 1; s *= 2.6 * (1 - u * u) * (0.82 + 0.36 * vfxPtHash(i, tick) / 65536); }      // a coal flickers as it cools
    else if (kind === VFXPT_FLECK) { st = 3 + (vfxPtSeed[i] & 65535) % 3; s *= 1.15 * (0.8 + 0.5 * (u < 0.25 ? u * 4 : 1)); rot = vfxPtRot[i]; a = u > 0.65 ? (1 - u) / 0.35 : 1; }      // ink spreads, then soaks away
    else { st = 1; s *= 1.9 * (u < 0.125 ? u * 8 : 1) * (1 - u * u); }                 // the head of a wisp
    if (s < 0.4 || a < 0.02) continue;
    slot = vfxPtTint(st, c);
    if (slot < 0) continue;
    B[0] = vfxPtX[i]; B[1] = vfxPtY[i] - vfxPtZ[i]; B[2] = s; B[3] = rot; B[4] = sq; B[5] = a;
    vfxPtBlit(ctx, vfxPtTintC, (slot & 7) * 64, (slot >> 3) * 64);
    /* One time in five a bead catches the light: a crisp four-pointed star over it, here in the picture
       itself. (Only as light in the glow layer it would be a soft patch, and on a pale square no more
       than a white smudge: light added to a pale colour has nowhere to go but white.) */
    if (kind === VFXPT_BEAD && vfxPtHash(i, glint) < 13107) {
      slot = vfxPtTint(2, vfxPtC2[i]);
      if (slot >= 0) { B[2] = s * 2.7; B[3] = 0.5; B[5] = 0.95; vfxPtBlit(ctx, vfxPtTintC, (slot & 7) * 64, (slot >> 3) * 64); }
    }
  }
  ctx.globalAlpha = vfxPtCtx[2];
}
/* Smoke and flame are drawn by vfxCelPuff from vfx-brush.js: a two-tone puff eaten away by growing holes.
   It is handed a generator that always starts from the particle's seed, so a puff's holes stay where
   they are from frame to frame. vfxPtPuff below is a plainer puff for when that file is not there. */
var vfxPtPuffO = { ink: "#1B1819", body: "#6E6763", shade: "#3F3A38", alpha: 1, seed: 0.5, rot: 0.5, flame: false, rng: vfxPtPuffRand };
function vfxPtPuff(ctx, x, y, r, erode, o) {
  var rh = r * (0.1 + 0.9 * erode), a = o.flame ? 1.5708 + o.rot : o.rot, off = (r - rh) * 0.55, hx = x - Math.cos(a) * off, hy = y - Math.abs(Math.sin(a)) * off, k;
  if (r < 0.5 || erode >= 1) return;
  k = erode < 0.7 ? 1 : (1 - erode) / 0.3;                    // the ink line goes first
  if (k > 0.1) {
    ctx.fillStyle = o.ink; ctx.beginPath(); ctx.moveTo(x + r + 1.4 * k, y); ctx.arc(x, y, r + 1.4 * k, 0, VFXPT_TAU);
    ctx.moveTo(hx + rh, hy); ctx.arc(hx, hy, rh, 0, VFXPT_TAU, true); ctx.fill();
  }
  ctx.fillStyle = o.shade; ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, VFXPT_TAU);
  ctx.moveTo(hx + rh, hy); ctx.arc(hx, hy, rh, 0, VFXPT_TAU, true); ctx.fill();
  // the lit side: a smaller disc pushed up and to the left, which leaves the shadow as a crescent below
  ctx.save(); ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, VFXPT_TAU); ctx.moveTo(hx + rh, hy); ctx.arc(hx, hy, rh, 0, VFXPT_TAU, true); ctx.clip();
  ctx.fillStyle = o.body; ctx.beginPath(); ctx.arc(x - r * 0.14, y - r * 0.2, r * 0.86, 0, VFXPT_TAU); ctx.fill();
  ctx.restore();
}
function vfxPtPuffs(ctx, kind, layer) {
  var hi = vfxPtHigh, tick = (vfxPtCtx[3] / 60) & 65535, o = vfxPtPuffO, fn = typeof vfxCelPuff === "function" ? vfxCelPuff : vfxPtPuff, i, f, u, r, er;
  o.flame = kind === VFXPT_FLAME;         // the brush has a taller shape for flames
  for (i = 0; i < hi; i++) {
    f = vfxPtFlag[i];
    if (!(f & VFXPT_F_ALIVE) || vfxPtKind[i] !== kind || ((f & VFXPT_F_BACK) ? 1 : 0) !== layer) continue;
    u = vfxPtAge[i] / vfxPtLife[i];
    if (kind === VFXPT_SMOKE) {           // smoke swells as it thins, and holds together for its first moments
      r = vfxPtSize[i] * 0.5 * (0.55 + 0.75 * u * (2 - u));
      er = u < 0.12 ? 0 : (u - 0.12) / 0.88; er = er * (0.4 + 0.6 * er);
    } else {                              // a flame shrinks as it burns out, and wavers
      r = vfxPtSize[i] * 0.5 * (1.05 - 0.5 * u) * (0.92 + 0.16 * vfxPtHash(i, tick) / 65536);
      er = u * Math.sqrt(u);
    }
    o.ink = vfxPtColors[vfxPtC3[i]]; o.body = vfxPtColors[vfxPtC1[i]]; o.shade = vfxPtColors[vfxPtC2[i]];
    o.seed = vfxPtSeed[i]; o.alpha = 1; vfxPtRs[2] = vfxPtSeed[i];
    // Smoke turns over freely. A flame stays upright: its turning only leans it from side to side.
    if (kind === VFXPT_SMOKE) o.rot = vfxPtRot[i]; else o.rot = Math.sin(vfxPtRot[i]) * 0.3;
    fn(ctx, vfxPtX[i], vfxPtY[i] - vfxPtZ[i], r, er, o);
  }
}
// What tells the eye that a shard is in the air: a flat shadow on the board that shrinks as it rises. One path for all.
function vfxPtShadows(ctx) {
  var hi = vfxPtHigh, i, k, u, s, rx, x, y;
  if (!vfxPtKindN[VFXPT_SHARD] && !vfxPtKindN[VFXPT_BEAD]) return;
  ctx.fillStyle = "rgba(10,12,16,0.3)"; ctx.beginPath();
  for (i = 0; i < hi; i++) {
    if (!(vfxPtFlag[i] & VFXPT_F_ALIVE)) continue;
    k = vfxPtKind[i];
    if (k !== VFXPT_SHARD && k !== VFXPT_BEAD) continue;
    u = vfxPtAge[i] / vfxPtLife[i]; s = vfxPtSize[i] * (u > 0.75 ? (1 - u) * 4 : 1);
    rx = s * 0.55 / (1 + vfxPtZ[i] * 0.02);
    if (rx < 0.4) continue;
    x = vfxPtX[i]; y = vfxPtY[i] + s * 0.32;
    ctx.moveTo(x + rx, y);
    if (ctx.ellipse) ctx.ellipse(x, y, rx, rx * 0.42, 0, 0, VFXPT_TAU, false); else ctx.arc(x, y, rx, 0, VFXPT_TAU, false);
  }
  ctx.fill();
}
// The soft light round everything that glows (sparks and trails are bright enough as they are).
function vfxPtHalos(ctx) {
  var hi = vfxPtHigh, tick = (vfxPtCtx[3] / 90) & 65535, B = vfxPtBl, i, f, k, u, s, a, slot, D;
  vfxPtCtx[6] = -1;
  for (i = 0; i < hi; i++) {
    f = vfxPtFlag[i];
    if ((f & 5) !== 5) continue;             // alive and glowing
    k = vfxPtKind[i];
    if (k === VFXPT_SPARK || (k === VFXPT_ARC && !vfxPtArcOn(i))) continue;
    D = VFXPT_DEF[k]; u = vfxPtAge[i] / vfxPtLife[i]; a = D.haloA * (1 - u); s = vfxPtSize[i] * D.halo;
    if (a < 0.02 || s < 0.5) continue;
    B[0] = vfxPtX[i]; B[1] = vfxPtY[i] - vfxPtZ[i]; B[2] = s; B[3] = 0; B[4] = 1; B[5] = a;
    slot = vfxPtTint(0, vfxPtC1[i]);
    if (slot >= 0) vfxPtBlit(ctx, vfxPtTintC, (slot & 7) * 64, (slot >> 3) * 64);
    if (k === VFXPT_BEAD && vfxPtHash(i, tick) < 13107) {         // the glint of a bead (see vfxPtStamps: the same moments), as a little light of its own
      slot = vfxPtTint(2, vfxPtC2[i]);
      B[2] = vfxPtSize[i] * 3.6; B[3] = 0.5; B[5] = 0.4;
      if (slot >= 0) vfxPtBlit(ctx, vfxPtTintC, (slot & 7) * 64, (slot >> 3) * 64);
    }
  }
  ctx.globalAlpha = vfxPtCtx[2];
}

/* ---------- drawing: the passes ---------- */
// One layer, from what lies lowest to what is brightest. layer 1: under the pieces, 0: over them.
function vfxPtLayer(ctx, layer, ready) {
  var base = ctx.globalAlpha;
  vfxPtCtx[2] = typeof base === "number" ? base : 1;
  vfxPtFill(ctx, VFXPT_MIST, layer, 1, vfxPtPathMistShade);
  vfxPtFill(ctx, VFXPT_MIST, layer, 0, vfxPtPathMist);
  if (vfxPtKindN[VFXPT_SMOKE]) vfxPtPuffs(ctx, VFXPT_SMOKE, layer);
  vfxPtFill(ctx, VFXPT_DUST, layer, 1, vfxPtPathDustShade);
  vfxPtFill(ctx, VFXPT_DUST, layer, 0, vfxPtPathDust);
  if (ready) vfxPtStamps(ctx, VFXPT_FLECK, layer); else vfxPtFill(ctx, VFXPT_FLECK, layer, 0, vfxPtPathDot);
  vfxPtFill(ctx, VFXPT_DROPLET, layer, 0, vfxPtPathSplash);
  vfxPtFill(ctx, -1, layer, 3, vfxPtPathTrail);
  vfxPtFill(ctx, VFXPT_WISP, layer, 1, vfxPtPathTrailCore);
  if (ready) { vfxPtStamps(ctx, VFXPT_SHARD, layer); vfxPtStamps(ctx, VFXPT_PETAL, layer); vfxPtStamps(ctx, VFXPT_DROPLET, layer); }
  else { vfxPtFill(ctx, VFXPT_SHARD, layer, 0, vfxPtPathChip); vfxPtFill(ctx, VFXPT_PETAL, layer, 0, vfxPtPathLeaf); vfxPtFill(ctx, VFXPT_DROPLET, layer, 0, vfxPtPathDot); }
  if (vfxPtKindN[VFXPT_FLAME]) vfxPtPuffs(ctx, VFXPT_FLAME, layer);
  if (ready) { vfxPtStamps(ctx, VFXPT_BEAD, layer); vfxPtStamps(ctx, VFXPT_EMBER, layer); }
  else { vfxPtFill(ctx, VFXPT_BEAD, layer, 0, vfxPtPathDot); vfxPtFill(ctx, VFXPT_EMBER, layer, 0, vfxPtPathDot); }
  vfxPtFill(ctx, VFXPT_SPARK, layer, 0, vfxPtPathSpark);
  vfxPtFill(ctx, VFXPT_SPARK, layer, 1, vfxPtPathSparkCore);
  vfxPtFill(ctx, VFXPT_ARC, layer, 0, vfxPtPathArc);
  vfxPtFill(ctx, VFXPT_ARC, layer, 1, vfxPtPathArcCore);
  if (ready) vfxPtStamps(ctx, VFXPT_WISP, layer); else vfxPtFill(ctx, VFXPT_WISP, layer, 1, vfxPtPathDot);
  ctx.globalAlpha = base;
}
// The glow layer: a copy of whatever shines. The core blurs this layer and adds it over the picture.
function vfxPtGlow(ctx, ready) {
  var base = ctx.globalAlpha, op = ctx.globalCompositeOperation;
  vfxPtCtx[2] = typeof base === "number" ? base : 1;
  vfxPtFill(ctx, -1, -1, 3, vfxPtPathTrail);
  vfxPtFill(ctx, VFXPT_FLAME, -1, 0, vfxPtPathFlameCore);
  vfxPtFill(ctx, VFXPT_SPARK, -1, 0, vfxPtPathSpark);
  vfxPtFill(ctx, VFXPT_ARC, -1, 0, vfxPtPathArc);
  ctx.globalCompositeOperation = "lighter";            // lights that overlap add up
  if (ready) vfxPtHalos(ctx);
  else { ctx.globalAlpha = vfxPtCtx[2] * 0.3; vfxPtFill(ctx, -2, -1, 0, vfxPtPathHalo); }
  ctx.globalCompositeOperation = op; ctx.globalAlpha = base;
}
function vfxParticlesDraw(L) {
  var back, front, glow, ready;
  if (!L || !vfxPtAliveN) return;
  back = L.back || null; front = L.front || null; glow = L.glow || null;
  if (!back && !front && !glow) return;
  vfxPtPixel(front || back || glow);
  ready = vfxStampReady();
  if (back || front) vfxPtShadows(back || front);      // shadows lie on the board, so under everything else
  if (back) vfxPtLayer(back, 1, ready);
  if (front) vfxPtLayer(front, 0, ready);
  if (glow) vfxPtGlow(glow, ready);
}

vfxParticlesClear(true);          // sets up the list of free slots; it only fills arrays, so it is safe wherever this file is loaded
