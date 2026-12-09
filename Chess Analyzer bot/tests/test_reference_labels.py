"""How closely the page's move classes agree with a reference review of the same games.

tests/reference_games.json holds a few real games (no names), the class Chessigma's review gave every move,
and what the site's own engine said about every position (recorded with tests/record_reference.js). The
page's analysis is run again on those recorded answers under Node (tests/app_logic.js), so a change to the
rules for classing moves can be measured here without an engine.

Run on its own to see the figures and every move the two disagree on, and to try settings out:
    python tests/test_reference_labels.py                    the rules as they are
    python tests/test_reference_labels.py MISTAKE=12         with a setting changed for this run
"""
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from test_app_logic import ask_page, needs_node  # noqa: E402

REFERENCE = json.loads((HERE / "reference_games.json").read_text(encoding="utf-8"))
NAMES = {"i": "inaccuracy", "m": "mistake", "x": "miss", "b": "blunder"}


def tier(letter):
    """0: nothing wrong with the move, 1: an inaccuracy, 2: a mistake, a miss or a blunder."""
    return 2 if letter in "mxb" else 1 if letter == "i" else 0


def page_reports(settings=None):
    """The page's report of every reference game, from the recorded engine answers."""
    job = [{"pgn": g["pgn"], "color": g["color"], "answers": g["answers"], "set": settings or {}} for g in REFERENCE["games"]]
    out = ask_page({"reference": job})["reference"]
    for game, got in zip(REFERENCE["games"], out):
        assert got["error"] == "", (game["id"], got["error"])
        got["report"]["judged"] = got["judged"]         # what each move was classed on, from the mover's side
    return [got["report"] for got in out]


def agreement(reports):
    """The page's classes next to the reference's, over all the games.
    tiers: moves both put on the same tier (see tier).   flagged: moves either of them calls bad.
    exact: of those, the moves both give the same name.   mine / theirs: how many of each name.
    off: every move they disagree on, as (game, ply, mine, theirs, the loss the reference saw)."""
    moves = tiers = flagged = exact = 0
    mine, theirs, off = dict.fromkeys("imxb", 0), dict.fromkeys("imxb", 0), []
    for game, report in zip(REFERENCE["games"], reports):
        want, got = game["chessigma"]["labels"], report["kinds"]
        assert len(want) == len(got), game["id"]
        for ply, (a, b) in enumerate(zip(got, want)):
            a, b = (a if a in "imxb" else "-"), (b if b in "imxb" else "-")
            moves += 1
            tiers += tier(a) == tier(b)
            if a != "-":
                mine[a] += 1
            if b != "-":
                theirs[b] += 1
            if a != "-" or b != "-":
                flagged += 1
                exact += a == b
            if a != b:
                off.append((game["id"], ply, a, b, game["chessigma"]["loss"][ply]))
    return {"moves": moves, "tiers": tiers, "flagged": flagged, "exact": exact, "mine": mine, "theirs": theirs, "off": off}


@needs_node
def test_every_reference_game_can_be_analysed_from_the_recorded_answers():
    reports = page_reports()
    assert len(reports) == len(REFERENCE["games"]) >= 3
    for game, report in zip(REFERENCE["games"], reports):
        assert len(report["kinds"]) == len(game["chessigma"]["labels"]) == len(game["chessigma"]["loss"])
        assert len(report["wp"]) == len(report["kinds"]) + 1
        assert len(report["judged"]) == len(report["kinds"])
        assert not game["pgn"].startswith("[") and "White " not in game["pgn"]          # the moves only: no names


@needs_node
def test_the_pages_classes_stay_close_to_the_reference():
    """Not a target to be met exactly: a floor, so that a change to the rules that moves the page away from
    the reference is noticed. Raise the figures when the rules get closer."""
    got = agreement(page_reports())
    assert got["moves"] == 235
    assert got["tiers"] >= FLOOR["tiers"], got["tiers"]
    assert got["exact"] >= FLOOR["exact"], (got["exact"], got["flagged"])
    for letter, most in MOST.items():
        assert got["mine"][letter] <= most, (NAMES[letter], got["mine"][letter], got["theirs"][letter])


# What the rules reach today (see the test above). Before the rules of 2026-12-09 (RULES 3) it was 217 moves
# on the same tier and 27 of 55 on the same name, with 15 inaccuracies and 17 misses against the reference's
# 8 and 14.
FLOOR = {"tiers": 221, "exact": 29}
MOST = {"x": 14, "i": 10}


def show(settings):
    reports = page_reports(settings)
    got = agreement(reports)
    print("settings:", settings or "as they are")
    print(f"same tier (fine / inaccuracy / worse): {got['tiers']} of {got['moves']} moves")
    print(f"same name, of the {got['flagged']} moves either calls bad: {got['exact']}")
    print("            " + "  ".join(f"{NAMES[k]:>10}" for k in "imxb"))
    print("page        " + "  ".join(f"{got['mine'][k]:>10}" for k in "imxb"))
    print("reference   " + "  ".join(f"{got['theirs'][k]:>10}" for k in "imxb"))
    by_id = {g["id"]: (g, r) for g, r in zip(REFERENCE["games"], reports)}
    for gid, ply, a, b, loss in got["off"]:
        game, report = by_id[gid]
        san = game["pgn"].split()
        san = [s for s in san if not s.endswith(".")][ply]
        seen = report["judged"][ply]
        print(f"  {gid} {ply // 2 + 1}{'.' if ply % 2 == 0 else '...'}{san:<7} page {NAMES.get(a, 'fine'):<10} reference {NAMES.get(b, 'fine'):<10} "
              f"page saw {seen['before']:.0f}>{seen['after']:.0f} (lost {seen['drop']:.1f}), reference lost {loss}")


if __name__ == "__main__":
    chosen = {}
    for word in sys.argv[1:]:
        name, _, value = word.partition("=")
        chosen[name] = float(value) if "." in value else int(value)
    show(chosen)
