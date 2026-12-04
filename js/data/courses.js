"use strict";
/* ---------- opening courses ----------
   Each line is standard opening theory, 6 to 8 moves deep, ending on your own move.
   color: the side you play. m: the moves. idea: what the line is about.
   style: [positional 1 .. 5 tactical, defensive 1 .. 5 aggressive, simple 1 .. 5 heavy on theory]. key: the position shown on the card. */
var COURSES = [
  { id: "italian", style: [3, 3, 2], key: "e4 e5 Nf3 Nc6 Bc4", name: "Italian Game", color: "w", about: "Fast development and pressure on f7. A good first opening with White.", lines: [
    { n: "Giuoco Piano: break in the centre", m: "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4 cxd4 Bb4+ Bd2 Bxd2+ Nbxd2", idea: "c3 prepares d4. After the bishop check you block with Bd2 and keep a strong pawn centre." },
    { n: "Giuoco Pianissimo: the slow build-up", m: "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O O-O Re1 a6 Bb3", idea: "You keep the centre closed with d3, castle, and tuck the bishop on b3 before pushing d4 later." },
    { n: "Two Knights: the Ng5 attack", m: "e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5 Bb5+ c6 dxc6 bxc6 Be2", idea: "Ng5 hits f7 at once. Black gives a pawn for activity; you take it and retreat the bishop safely." },
    { n: "Fried Liver Attack", m: "e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Nxd5 Nxf7 Kxf7 Qf3+ Ke6 Nc3", idea: "If Black recaptures on d5 with the knight, you sacrifice on f7 and drag the king into the centre." },
    { n: "Two Knights: quiet d3", m: "e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Be7 O-O O-O Re1 d6 c3", idea: "No early fireworks: you defend e4 with d3, castle and prepare d4 with c3 and Re1." },
    { n: "Evans Gambit", m: "e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4 c3 Ba5 d4 exd4 O-O", idea: "You give the b-pawn to win time for c3 and d4, then castle with a big lead in development." }
  ] },
  { id: "bishop", style: [5, 5, 3], key: "e4 e5 Bc4", name: "Bishop’s Opening", color: "w", about: "Aim at f7 on move two and keep your options open: the Urusov Gambit, a quiet d3 setup, or Vienna-style attacks.", lines: [
    { n: "Urusov Gambit: accepted", m: "e4 e5 Bc4 Nf6 d4 exd4 Nf3 Nxe4 Qxd4 Nf6 Nc3 Be7 Bg5 c6 O-O-O", idea: "You give a pawn to get every piece out with tempo. Queen in the centre, bishops aimed at the king, and castling long brings a rook to the d-file at once." },
    { n: "Urusov Gambit: ...Nc6", m: "e4 e5 Bc4 Nf6 d4 exd4 Nf3 Nc6 e5 d5 Bb5 Ne4 Nxd4 Bd7 Bxc6", idea: "If Black develops instead of grabbing e4, push e5. After ...d5 your bishop pins the knight and you win the d4 pawn back." },
    { n: "Urusov Gambit: ...Bc5", m: "e4 e5 Bc4 Nf6 d4 exd4 Nf3 Bc5 e5 d5 exf6 dxc4 Qe2+ Be6 fxg7", idea: "e5 hits the knight. In the wild trade that follows, the check on e2 and the pawn landing on g7 tear open Black’s kingside." },
    { n: "Urusov Gambit: ...d5", m: "e4 e5 Bc4 Nf6 d4 exd4 Nf3 d5 exd5 Bb4+ c3 Qe7+ Be2 dxc3 Nxc3", idea: "Black returns the pawn to free himself. You block the checks calmly and come out with easy development and an open game." },
    { n: "Urusov Gambit: declined with ...d6", m: "e4 e5 Bc4 Nf6 d4 exd4 Nf3 d6 Nxd4 Be7 Nc3 O-O O-O Nc6 Re1", idea: "If Black plays it safe, simply take back on d4. You get the freer position with more space in the centre." },
    { n: "Quiet d3: against ...c6 and ...d5", m: "e4 e5 Bc4 Nf6 d3 c6 Nf3 d5 Bb3 Bd6 Nc3 dxe4 Ng5 O-O Ncxe4", idea: "When Black builds a pawn centre, step back to b3 and attack it. Ng5 wins time on f7 before you recapture on e4." },
    { n: "Quiet d3: against ...Bc5", m: "e4 e5 Bc4 Nf6 d3 Bc5 Nf3 d6 c3 Nc6 O-O O-O Re1 a6 Bb3", idea: "A slow build-up: c3, castle, Re1 and Bb3. You are ready to push d4 at the right moment." },
    { n: "Quiet d3: against ...Be7", m: "e4 e5 Bc4 Nf6 d3 Nc6 Nf3 Be7 O-O O-O Bb3 d6 c3 Na5 Bc2", idea: "Keep your bishop: when the knight chases it from b3, drop back to c2, where it supports a later d4." },
    { n: "Against the copycat 2...Bc5", m: "e4 e5 Bc4 Bc5 c3 Nf6 d3 O-O Nf3 d6 O-O Bb6 Nbd2 c6 Bb3", idea: "c3 takes d4 away from Black and prepares your own d4. Develop the knight via d2 so it can head for f1 and g3." },
    { n: "Against 2...Nc6: Vienna setup", m: "e4 e5 Bc4 Nc6 Nc3 Nf6 d3 Na5 Nge2 Nxc4 dxc4 Bc5 O-O d6 Qd3", idea: "Black hunts your bishop, but the doubled c-pawns give you a firm grip on d5 and an open d-file." },
    { n: "Frankenstein-Dracula", m: "e4 e5 Bc4 Nf6 Nc3 Nxe4 Qh5 Nd6 Bb3 Nc6 Nb5 g6 Qf3 f5 Qd5", idea: "If Black takes on e4, Qh5 threatens mate on f7. The knight jump to b5 and the queen on d5 renew the threats and aim at c7." },
    { n: "Vienna style with f4", m: "e4 e5 Bc4 Nf6 Nc3 Nc6 d3 Bc5 f4 d6 Nf3 Bg4 Na4 Bb6 Nxb6", idea: "f4 opens the f-file for an attack. Black’s bishop on c5 stops you castling, so you remove it with Na4." },
    { n: "Against the Calabrese 2...f5", m: "e4 e5 Bc4 f5 d3 Nf6 f4 d6 Nf3 fxe4 dxe4 Bg4 fxe5 Bxf3 Qxf3", idea: "Don’t take on f5. Support e4 with d3 and hit back with f4: Black’s king is the one that ends up exposed." },
    { n: "Against 2...c6", m: "e4 e5 Bc4 c6 d4 d5 exd5 cxd5 Bb5+ Bd7 Bxd7+ Nxd7 dxe5 Nxe5 Ne2", idea: "Black wants ...d5 with tempo. Strike first with d4, trade bishops with check, and leave Black with an isolated d-pawn." },
    { n: "Against 2...d6", m: "e4 e5 Bc4 d6 Nf3 Be7 d4 exd4 Nxd4 Nf6 Nc3 O-O O-O Nc6 Re1", idea: "Against the passive ...d6, open the centre with d4. Your pieces come out to natural squares with more room." }
  ] },
  { id: "ruy", style: [2, 3, 5], key: "e4 e5 Nf3 Nc6 Bb5", name: "Ruy Lopez", color: "w", about: "Long-term pressure on e5 through the knight on c6. The classic 1.e4 e5 opening.", lines: [
    { n: "Closed: the main line", m: "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3", idea: "You keep the bishop with Ba4 and Bb3, protect e4 with Re1, and play c3 to prepare d4." },
    { n: "Berlin Defence: the endgame", m: "e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4 Nd6 Bxc6 dxc6 dxe5 Nf5 Qxd8+", idea: "Black takes e4; you open the centre with d4 and trade queens into an endgame where Black has lost castling." },
    { n: "Exchange Variation", m: "e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6 O-O f6 d4 exd4 Nxd4 c5 Nb3", idea: "You double Black’s pawns at once. With queens off, your healthy kingside majority can make a passed pawn." },
    { n: "Open Ruy Lopez", m: "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Nxe4 d4 b5 Bb3 d5 dxe5", idea: "When Black grabs e4, you strike with d4 at once and win the pawn back on e5." },
    { n: "Schliemann: calm d3", m: "e4 e5 Nf3 Nc6 Bb5 f5 d3 fxe4 dxe4 Nf6 O-O Bc5 Qd3 d6 Qc4", idea: "Against the wild ...f5 you simply support e4 with d3, castle, and aim the queen at the weakened diagonal." },
    { n: "Classical Defence", m: "e4 e5 Nf3 Nc6 Bb5 Bc5 O-O Nd4 Nxd4 Bxd4 c3 Bb6 d4 c6 Ba4", idea: "You trade the knight that jumps to d4, then gain time on the bishop with c3 and build the d4 centre." }
  ] },
  { id: "london", style: [1, 2, 1], key: "d4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2 e6 Ngf3", name: "London System", color: "w", about: "The same solid setup against almost anything: Bf4, e3, c3, Nf3, Bd3.", lines: [
    { n: "Against ...d5 and ...c5", m: "d4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2 e6 Ngf3 Bd6 Bg3 O-O Bd3", idea: "Bishop out before e3, a c3-d4-e3 pawn triangle, and Bg3 so a trade on g3 opens the h-file for you." },
    { n: "Against the King’s Indian setup", m: "d4 Nf6 Bf4 g6 Nf3 Bg7 e3 O-O Be2 d6 h3 c5 c3 Nc6 O-O", idea: "h3 gives the bishop a home on h2. You keep the centre solid and let Black come to you." },
    { n: "Against a mirror ...Bf5", m: "d4 d5 Bf4 Bf5 e3 e6 c4 c6 Nc3 Nf6 Qb3 Qb6 c5 Qxb3 axb3", idea: "When Black copies you, switch to c4 and Qb3. After the queen trade your open a-file gives queenside pressure." },
    { n: "Against early ...Qb6", m: "d4 d5 Bf4 c5 e3 Nc6 c3 Qb6 Qb3 Qxb3 axb3 cxd4 exd4 Bf5 Nd2", idea: "Black attacks b2; you answer with Qb3. If the queens come off, the open a-file and your compact pawns give you a pleasant endgame." },
    { n: "Against ...e6 and ...Bd6", m: "d4 d5 Bf4 Nf6 e3 e6 Nf3 Bd6 Bg3 O-O Nbd2 c5 c3 Nc6 Bd3", idea: "Don’t trade on d6 yourself. Keep the tension with Bg3 and finish the usual setup." }
  ] },
  { id: "qg", style: [2, 3, 4], key: "d4 d5 c4", name: "Queen’s Gambit", color: "w", about: "You offer the c-pawn to pull Black’s d-pawn away from the centre.", lines: [
    { n: "Declined: the main setup", m: "d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 Nbd7 Rc1 c6 Bd3", idea: "Pin the knight with Bg5, develop behind the pawns, and put the rook on the c-file before it opens." },
    { n: "Declined: Exchange Variation", m: "d4 d5 c4 e6 Nc3 Nf6 cxd5 exd5 Bg5 Be7 e3 O-O Bd3 Nbd7 Qc2", idea: "You fix the pawn structure early. Bd3 and Qc2 line up on h7 and prepare the minority attack with b4-b5." },
    { n: "Accepted: win the pawn back", m: "d4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4 c5 O-O a6 a4 Nc6 Qe2", idea: "Black can’t keep the pawn. You regain it with e3 and Bxc4, and a4 stops ...b5." },
    { n: "Accepted: punish the greedy ...b5", m: "d4 d5 c4 dxc4 e3 b5 a4 c6 axb5 cxb5 Qf3", idea: "If Black tries to hold c4 with ...b5, a4 breaks the chain and Qf3 attacks the rook in the corner." },
    { n: "Slav Defence", m: "d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5 e3 e6 Bxc4 Bb4 O-O", idea: "a4 stops Black holding the pawn with ...b5. You recapture on c4 and castle with a slight space advantage." },
    { n: "Albin Countergambit", m: "d4 d5 c4 e5 dxe5 d4 Nf3 Nc6 g3 Be6 Nbd2 Qd7 Bg2 O-O-O O-O", idea: "Take the pawn but never play e3 early. The bishop on g2 and quick castling make Black’s d-pawn a target." }
  ] },
  { id: "scotch", style: [4, 4, 2], key: "e4 e5 Nf3 Nc6 d4", name: "Scotch Game", color: "w", about: "Open the centre on move three and play with free pieces.", lines: [
    { n: "Classical: ...Bc5", m: "e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5 Be3 Qf6 c3 Nge7 Bc4 O-O O-O", idea: "Be3 and c3 hold the knight on d4 against the pressure from c5 and f6. Then you finish development." },
    { n: "Mieses: ...Nf6", m: "e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nxc6 bxc6 e5 Qe7 Qe2 Nd5 c4", idea: "You trade knights and push e5. The queens face each other on the e-file, then c4 chases the knight." },
    { n: "Scotch Gambit", m: "e4 e5 Nf3 Nc6 d4 exd4 Bc4 Nf6 e5 d5 Bb5 Ne4 Nxd4 Bd7 Bxc6", idea: "You delay taking on d4 to develop fast. After ...d5 the bishop pins the knight and you win the pawn back." },
    { n: "Steinitz: ...Qh4", m: "e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Qh4 Nc3 Bb4 Be2 Qxe4 Nb5", idea: "Black’s early queen raid wins a pawn but loses time. Nb5 threatens a fork on c7 and Black’s king gets stuck." }
  ] },
  { id: "sicilian", style: [5, 5, 5], key: "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6", name: "Sicilian Defence", color: "b", about: "Fight for the centre from the side with ...c5. Black’s most ambitious answer to 1.e4.", lines: [
    { n: "Najdorf", m: "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6 f3 Be7", idea: "...a6 keeps White’s pieces off b5. Then ...e5 kicks the knight and you develop behind a solid pawn on d6." },
    { n: "Dragon", m: "e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3 O-O Qd2 Nc6", idea: "The bishop on g7 breathes fire down the long diagonal. Castle quickly: White is coming with f3, Qd2 and h4." },
    { n: "Accelerated Dragon", m: "e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6 Nc3 Bg7 Be3 Nf6 Bc4 O-O Bb3 d6", idea: "You fianchetto before playing ...d6, keeping the option of ...d5 in one move if White is careless." },
    { n: "Against the Alapin (2.c3)", m: "e4 c5 c3 Nf6 e5 Nd5 d4 cxd4 Nf3 Nc6 cxd4 d6 Bc4 Nb6 Bb5 dxe5", idea: "Attack e4 at once with ...Nf6. The knight settles on d5 and ...d6 chips away at White’s advanced pawn." },
    { n: "Against the Smith-Morra Gambit", m: "e4 c5 d4 cxd4 c3 dxc3 Nxc3 Nc6 Nf3 d6 Bc4 e6 O-O Nf6 Qe2 Be7", idea: "Take the pawn and build a small, solid centre with ...d6 and ...e6. Develop calmly and keep the extra pawn." },
    { n: "Against an early Bc4", m: "e4 c5 Bc4 e6 Nf3 Nc6 Nc3 a6 a4 Nf6 d3 d5 exd5 exd5 Ba2 Be7", idea: "...e6 blunts the bishop straight away, and ...d5 comes with gain of time." }
  ] },
  { id: "french", style: [2, 2, 3], key: "e4 e6 d4 d5", name: "French Defence", color: "b", about: "A rock-solid pawn chain. You attack White’s centre with ...c5 and pressure d4.", lines: [
    { n: "Advance Variation", m: "e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6 Be2 cxd4 cxd4 Nh6 Nc3 Nf5", idea: "Everything aims at d4: the pawn on c5, the knight on c6, the queen on b6, and the knight heading for f5." },
    { n: "Exchange Variation", m: "e4 e6 d4 d5 exd5 exd5 Nf3 Nf6 Bd3 Bd6 O-O O-O Bg5 Bg4 Nbd2 Nbd7", idea: "The position is symmetrical, so develop actively and copy sensibly. Your bad bishop is free here." },
    { n: "Winawer", m: "e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3 Bxc3+ bxc3 Ne7 Qg4 Qc7 Qxg7 Rg8", idea: "You give the bishop to wreck White’s queenside pawns. If the queen grabs g7, your rook and queen get open lines." },
    { n: "Classical: Steinitz", m: "e4 e6 d4 d5 Nc3 Nf6 e5 Nfd7 f4 c5 Nf3 Nc6 Be3 cxd4 Nxd4 Bc5", idea: "The knight drops back to d7 to support ...c5. Then you pile up on d4 with knight and bishop." },
    { n: "Tarrasch", m: "e4 e6 d4 d5 Nd2 c5 exd5 exd5 Ngf3 Nc6 Bb5 Bd6 dxc5 Bxc5 O-O Ne7", idea: "You accept an isolated d-pawn in return for free, active pieces. ...Ne7 breaks the pin without doubling pawns." }
  ] },
  { id: "caro", style: [3, 1, 3], key: "e4 c6 d4 d5", name: "Caro-Kann Defence", color: "b", about: "Like the French, but your light bishop gets out before you play ...e6.", lines: [
    { n: "Advance Variation", m: "e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5 Be3 cxd4 Nxd4 Ne7 O-O Nbc6", idea: "Bishop out to f5 first, then ...e6 and ...c5 to attack the base of White’s pawn chain." },
    { n: "Classical", m: "e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7 h5 Bh7", idea: "The bishop develops with tempo on the knight. ...h6 gives it a retreat when White pushes the h-pawn." },
    { n: "Exchange Variation", m: "e4 c6 d4 d5 exd5 cxd5 Bd3 Nc6 c3 Nf6 Bf4 Bg4 Qb3 Qd7 Nd2 e6", idea: "Develop the bishop to g4 before ...e6. ...Qd7 covers b7 and keeps everything protected." },
    { n: "Panov Attack", m: "e4 c6 d4 d5 exd5 cxd5 c4 Nf6 Nc3 e6 Nf3 Bb4 cxd5 Nxd5 Bd2 Nc6", idea: "White plays for an isolated queen’s pawn. You blockade it with a knight on d5 and develop with ...Bb4." },
    { n: "Fantasy Variation (3.f3)", m: "e4 c6 d4 d5 f3 dxe4 fxe4 e5 Nf3 Bg4 Bc4 Nd7 O-O Ngf6 c3 Bd6", idea: "Punish f3 by striking back with ...e5 at once. White’s king is a little airy, so develop fast." },
    { n: "Two Knights", m: "e4 c6 Nc3 d5 Nf3 Bg4 h3 Bxf3 Qxf3 e6 d4 Nf6 Bd3 dxe4 Nxe4 Nxe4", idea: "You trade the bishop for the knight and set up with ...e6: a compact position with no weaknesses." }
  ] },
  { id: "e5", style: [3, 3, 3], key: "e4 e5 Nf3 Nc6", name: "1.e4 e5 with Black", color: "b", about: "Meet 1.e4 with 1...e5 and know what to do against each of White’s main tries.", lines: [
    { n: "Against the Italian", m: "e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O O-O Re1 a6 Bb3 Ba7", idea: "Mirror White’s calm development. ...a6 and ...Ba7 keep your bishop safe from d4 and b4 pushes." },
    { n: "Against the Ng5 attack", m: "e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5 Bb5+ c6 dxc6 bxc6 Be2 h6", idea: "Never recapture on d5 with the knight. ...Na5 hits the bishop, and you get quick development for the pawn." },
    { n: "Against the Ruy Lopez", m: "e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O", idea: "...a6 and ...b5 push the bishop back, ...Be7 and ...d6 hold e5, and you castle into a sound position." },
    { n: "Against the Scotch", m: "e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nxc6 bxc6 e5 Qe7 Qe2 Nd5 c4 Ba6", idea: "...Qe7 pins the e-pawn so your knight can sit on d5. ...Ba6 then pins the c4 pawn to White’s queen." },
    { n: "Against the King’s Gambit", m: "e4 e5 f4 exf4 Nf3 g5 h4 g4 Ne5 Nf6 Bc4 d5 exd5 Bd6 d4 Nh5", idea: "Take the pawn and hold it with ...g5. When h4 comes, push past with ...g4, then develop with ...Nf6, ...d5 and ...Bd6, hitting the knight on e5." },
    { n: "Against the Vienna Gambit", m: "e4 e5 Nc3 Nf6 f4 d5 fxe5 Nxe4 Nf3 Be7 d4 O-O Bd3 f5 exf6 Bxf6", idea: "Answer f4 with ...d5 in the centre. Your knight lands on e4 and ...f5 supports it." }
  ] },
  { id: "kid", style: [4, 5, 4], key: "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6", name: "King’s Indian Defence", color: "b", about: "Let White build a big centre, then attack it with ...e5 or ...c5 and play on the kingside.", lines: [
    { n: "Classical: main line", m: "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6 d5 Ne7", idea: "...e5 challenges the centre. When White closes it with d5, your knight goes to e7 and you prepare ...f5." },
    { n: "Classical: Exchange", m: "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 dxe5 dxe5 Qxd8 Rxd8", idea: "The queen trade is harmless. Your rook lands on d8 and the hole on d4 belongs to your pieces." },
    { n: "Sämisch", m: "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3 O-O Be3 c5 Nge2 Nc6 d5 Ne5", idea: "Against the f3 wall, strike with ...c5 at once. If White closes the centre with d5, your knight jumps to the fine e5 square." },
    { n: "Four Pawns Attack", m: "d4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f4 O-O Nf3 c5 d5 e6 Be2 exd5", idea: "White’s huge centre is a target. Hit it from the side with ...c5 and ...e6 and open the e-file." },
    { n: "Fianchetto Variation", m: "d4 Nf6 c4 g6 Nf3 Bg7 g3 O-O Bg2 d6 O-O Nbd7 Nc3 e5 e4 c6", idea: "Solid development with ...Nbd7 and ...e5. ...c6 controls d5 and gives your queen the c7 and b6 squares." },
    { n: "Against the London", m: "d4 Nf6 Bf4 g6 Nf3 Bg7 e3 O-O Be2 d6 h3 Nbd7 O-O Qe8 c4 e5", idea: "...Qe8 supports ...e5, which gains time by hitting the London bishop." }
  ] },
  { id: "qgd", style: [1, 2, 3], key: "d4 d5 c4 e6 Nc3 Nf6", name: "Against 1.d4: Queen’s Gambit Declined", color: "b", about: "Hold the centre with ...d5 and ...e6. Solid, classical, and hard to break down.", lines: [
    { n: "Tartakower setup", m: "d4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 h6 Bh4 b6 cxd5 Nxd5", idea: "...h6 asks the bishop a question and ...b6 gives your own bishop a square. Recapturing with the knight trades pieces and frees your game." },
    { n: "Exchange Variation", m: "d4 d5 c4 e6 Nc3 Nf6 cxd5 exd5 Bg5 c6 e3 Be7 Bd3 O-O Qc2 Nbd7", idea: "...c6 makes d5 rock solid. Develop simply; later ...Re8 and ...Nf8 guard your king." },
    { n: "Against the London", m: "d4 d5 Bf4 Nf6 e3 c5 c3 Nc6 Nd2 e6 Ngf3 Bd6 Bg3 O-O Bd3 b6", idea: "...c5 and ...Nc6 claim space, and ...Bd6 offers to trade White’s favourite bishop." },
    { n: "Slav Defence", m: "d4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5 e3 e6 Bxc4 Bb4 O-O O-O", idea: "You take on c4 so the bishop can come out to f5 before ...e6. A solid structure with every piece active." },
    { n: "Against the Catalan", m: "d4 d5 c4 e6 Nf3 Nf6 g3 Be7 Bg2 O-O O-O dxc4 Qc2 a6 Qxc4 b5", idea: "Take on c4, and when White’s queen recaptures, ...a6 and ...b5 gain time and free your bishop for b7." },
    { n: "Against the Bf4 line", m: "d4 d5 c4 e6 Nc3 Nf6 Nf3 Be7 Bf4 O-O e3 c5 dxc5 Bxc5 Qc2 Nc6", idea: "With no pin on your knight, strike with ...c5 at once and develop the knight to its best square." }
  ] },
  { id: "scandi", style: [3, 3, 1], key: "e4 d5", name: "Scandinavian Defence", color: "b", about: "Challenge e4 on move one. Little theory, clear plans.", lines: [
    { n: "Main line: ...Qa5", m: "e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 c6 Bc4 Bf5 Bd2 e6 Qe2 Bb4", idea: "The queen sidesteps to a5. ...c6 gives it a way home, and the bishop gets out to f5 before ...e6." },
    { n: "Modern: ...Qd6", m: "e4 d5 exd5 Qxd5 Nc3 Qd6 d4 Nf6 Nf3 c6 Ne5 Nbd7 Nc4 Qc7 Qf3 Nb6", idea: "From d6 the queen watches the centre. When the knight chases it, c7 is a safe home." },
    { n: "The 2...Nf6 line", m: "e4 d5 exd5 Nf6 d4 Nxd5 Nf3 Bg4 Be2 e6 O-O Be7 c4 Nb6 Nc3 O-O", idea: "Recapture with the knight instead of the queen, so White gains no time attacking it. Then simple development." },
    { n: "Against 3.Nf3", m: "e4 d5 exd5 Qxd5 Nf3 Bg4 Be2 Nc6 d4 O-O-O c4 Qf5 Be3 Bxf3 Bxf3 Nxd4", idea: "If White doesn’t chase the queen, castle long and aim everything at d4. The knight capture works thanks to a check on e6." }
  ] }
];

