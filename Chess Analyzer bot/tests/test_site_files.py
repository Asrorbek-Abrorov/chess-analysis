"""Tests for how the web app is put together: the list of its script files (js/manifest.js), the loader
that runs them on a page (js/site.js) and the version stamp on their addresses (tools/stamp.py).

The loader is run under Node with a stand-in page (tests/site_loader.js): no browser and no network.
Those tests are skipped when Node is not installed.

Run from the bot's folder:   python -m pytest tests -q
"""
import importlib.util
import json
import re
import subprocess
import sys

from test_app_logic import HERE, INDEX, NODE, SITE, needs_node, site_scripts

HOME = "https://chess.test/app/"           # where site_loader.js pretends the site is


def read(*parts):
    return SITE.joinpath(*parts).read_text(encoding="utf-8")


def version():
    return re.search(r'var SITE_VERSION = "([^"]*)";', read("js", "manifest.js")).group(1)


def play(*cases):
    """Run the loader once for each case and return what happened."""
    done = subprocess.run([NODE, str(HERE / "site_loader.js"), str(SITE)], input=json.dumps(cases).encode("utf-8"),
                          capture_output=True, timeout=60)
    assert done.returncode == 0, done.stderr.decode("utf-8", "replace")[-3000:]
    return json.loads(done.stdout.decode("utf-8"))


def files(answer, what):
    return [e["file"] for e in answer["log"] if e["what"] == what]


def first(answer, what):
    return next(e for e in answer["log"] if e["what"] == what)


# ---------- the list of files ----------

def test_the_list_names_every_script_file_once():
    listed = site_scripts()
    on_disk = sorted(p.relative_to(SITE / "js").as_posix() for p in (SITE / "js").rglob("*.js"))
    assert sorted(listed + ["manifest.js", "site.js"]) == on_disk
    assert len(set(listed)) == len(listed)
    assert listed[0] == "vendor/chess.js", "the app's code needs chess.js from its first lines"
    assert listed[-1] == "app/start.js", "the file that starts the app runs last"


def test_the_app_files_run_in_strict_mode():
    for name in site_scripts():
        if not name.startswith("vendor/"):
            assert read("js", name).startswith('"use strict";\n'), name


def test_the_start_code_is_in_the_start_file_alone():
    # the other tests run every file except the start file: the code under this heading draws the first screen
    heading = "/* ---------- start ---------- */"
    for name in site_scripts()[:-1]:
        assert heading not in read("js", name), name
    start = read("js", "app", "start.js")
    assert heading in start and "else { render(); followLaunch(); }" in start


def test_the_page_brings_in_its_code_through_the_loader():
    html, v = INDEX.read_text(encoding="utf-8"), version()
    head = html[:html.index("</head>")]
    # Telegram's script comes first because the loader reads its colour scheme; the stylesheet is in before
    # any script runs; the list is read before the loader that uses it
    wanted = ['<script src="https://telegram.org/js/telegram-web-app.js"></script>',
              '<link rel="stylesheet" href="css/app.css?v=%s">' % v,
              '<script src="js/manifest.js?v=%s"></script>' % v,
              '<script src="js/site.js?v=%s"></script>' % v]
    places = [head.index(line) for line in wanted]
    assert places == sorted(places)
    assert not re.search(r"<script(?![^>]*\bsrc=)", html), "the page should hold no script text of its own"
    assert "<style" not in html
    for mark in ('id="view"', 'id="tabs"', 'id="pdefs"'):
        assert mark in html[html.index("<body>"):]


def test_the_version_stamp_is_up_to_date():
    done = subprocess.run([sys.executable, str(SITE / "tools" / "stamp.py"), "--check"], capture_output=True, timeout=60)
    assert done.returncode == 0, (done.stdout + done.stderr).decode("utf-8", "replace")
    assert re.fullmatch(r"[0-9a-f]{10}", version())


def test_every_page_asks_for_its_styles_and_scripts_with_the_stamp():
    # tools/stamp.py stamps addresses written as href="css/..." or src="js/...". One written another way
    # (single quotes, ./css/...) would be left without a stamp while its own check stays green.
    spec = importlib.util.spec_from_file_location("site_stamp", SITE / "tools" / "stamp.py")
    stamp = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(stamp)
    pages, v = stamp.pages(), version()
    assert INDEX in pages
    for page_file in pages:
        for tag in re.findall(r"<(?:link|script)\b[^>]*>", page_file.read_text(encoding="utf-8"), re.I | re.S):
            for found in re.findall(r"""\b(?:href|src)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))""", tag, re.I):
                address = "".join(found)
                if not re.match(r"[a-z][a-z0-9+.-]*:|//", address, re.I) and re.search(r"(^|/)(css|js)/", address):
                    assert address.endswith("?v=" + v), "%s: %s" % (page_file.name, tag)


# ---------- the loader ----------

@needs_node
def test_the_files_run_one_at_a_time_in_the_listed_order():
    answer, listed, v = play({})[0], site_scripts(), version()
    assert files(answer, "run") == listed
    assert answer["told"] is None
    steps = [(e["what"], e["file"]) for e in answer["log"] if e["what"] in ("add", "run")]
    assert steps == [step for name in listed for step in (("add", name), ("run", name))]      # the next file is added only after the one before it has run
    asked = {e["file"]: e["address"] for e in answer["log"] if e["what"] == "ask"}
    added = {e["file"]: e["address"] for e in answer["log"] if e["what"] == "add"}
    assert asked == added == {name: "%sjs/%s?v=%s" % (HOME, name, v) for name in listed}      # one address, so one download serves both


@needs_node
def test_the_files_download_side_by_side_and_a_slow_one_holds_up_only_what_follows_it():
    answer, listed = play({"slow": {"core/board.js": 300}})[0], site_scripts()
    assert files(answer, "run") == listed
    ran = {e["file"]: e["t"] for e in answer["log"] if e["what"] == "run"}
    at = listed.index("core/board.js")
    assert {e["t"] for e in answer["log"] if e["what"] == "ask"} == {0}        # every file is asked for at the start
    assert all(ran[name] < 300 for name in listed[:at])                        # the files before it do not wait for it
    assert ran["core/board.js"] == 300
    # the files after it arrived long ago: each runs as soon as its turn comes
    assert [ran[name] for name in listed[at + 1:]] == list(range(301, 301 + len(listed) - at - 1))


@needs_node
def test_nothing_runs_before_the_page_is_read():
    answer = play({"dom": 500})[0]
    assert first(answer, "ask")["t"] == 0                                       # the downloads do not wait for the page
    assert first(answer, "add")["t"] == 500 and files(answer, "run") == site_scripts()
    assert [e["what"] for e in answer["log"] if e["what"] in ("dom", "add")][0] == "dom"


@needs_node
def test_a_file_that_fails_is_fetched_again():
    answer, listed = play({"fail": {"core/board.js": 2}})[0], site_scripts()
    assert files(answer, "run") == listed and answer["told"] is None
    tries = [e["address"] for e in answer["log"] if e["what"] == "add" and e["file"] == "core/board.js"]
    assert [a.split("?v=" + version())[1] for a in tries] == ["", "&retry=1", "&retry=2"]
    assert files(answer, "lost") == ["core/board.js", "core/board.js"]
    # the files after it are asked for at their usual address, the one they were fetched ahead from
    assert not [e for e in answer["log"] if e["what"] == "add" and e["file"] != "core/board.js" and "&retry=" in e["address"]]


@needs_node
def test_a_file_that_never_arrives_stops_the_app_and_the_visitor_is_told():
    answer, listed = play({"fail": {"core/board.js": "always"}})[0], site_scripts()
    assert files(answer, "run") == listed[:listed.index("core/board.js")]       # nothing after it is run
    assert files(answer, "add")[-3:] == ["core/board.js"] * 3
    assert answer["told"] == {"text": "Part of the app did not load. Check your connection and try again.", "role": "alert", "button": "Reload"}
    assert answer["reloads"] == 1                                               # the button loads the page again


@needs_node
def test_light_or_dark_is_picked_the_way_the_app_picks_it():
    # the theme button's choice comes first, then Telegram when the page is open inside it, then the device.
    # Telegram's script is on the page outside Telegram too, and reports "light" there: that must not count.
    cases = [({"dark": True}, "dark"), ({"dark": False}, "light"),
             ({"dark": True, "telegram": "light", "inside": True}, "light"), ({"dark": False, "telegram": "dark", "inside": True}, "dark"),
             ({"dark": True, "telegram": "light"}, "dark"), ({"dark": True, "telegram": "", "inside": True}, "dark"),
             ({"dark": True, "saved": "light"}, "light"), ({"dark": False, "telegram": "light", "inside": True, "saved": "dark"}, "dark")]
    assert [a["theme"] for a in play(*[c for c, _ in cases])] == [want for _, want in cases]
    # the loader and applyTheme() must go on making the same choice
    rule = ('saved === "dark" || saved === "light" ? saved === "dark" : tg && tg.initData && tg.colorScheme ? tg.colorScheme === "dark" '
            ': window.matchMedia("(prefers-color-scheme: dark)").matches')
    assert rule in read("js", "site.js") and rule in read("js", "core", "telegram.js")


@needs_node
def test_without_the_list_of_files_the_visitor_is_told():
    answer = play({"noList": True, "dark": True})[0]
    assert answer["told"] and answer["told"]["button"] == "Reload"
    assert answer["theme"] == "dark" and not files(answer, "ask") and not files(answer, "add")


@needs_node
def test_a_lost_stylesheet_is_fetched_again_before_any_script_runs():
    ours = {"href": HOME + "css/app.css?v=1", "lost": True}
    theirs = {"href": "https://fonts.test/css2?family=Any", "lost": True}
    back, gone, fine = play({"styles": [ours, theirs]}, {"styles": [ours], "styleFails": True},
                            {"styles": [{"href": ours["href"], "lost": False}]})
    again = [e for e in back["log"] if e["what"] == "style"]
    assert [e["address"] for e in again] == [ours["href"] + "&retry=1"]         # only this site's own stylesheet
    assert back["log"].index(again[0]) < back["log"].index(first(back, "add")) and files(back, "run") == site_scripts()
    assert gone["told"] and not files(gone, "add")
    assert not [e for e in fine["log"] if e["what"] == "style"] and files(fine, "run") == site_scripts()
    # the other shapes a lost stylesheet has in a browser; and a page opened from disk, where none can be read
    unread, none, disk = play({"styles": [dict(ours, lost="unread")]}, {"styles": [dict(ours, lost="none")]},
                              {"styles": [{"href": ours["href"], "lost": False}], "protocol": "file:"})
    for answer in (unread, none):
        assert [e["address"] for e in answer["log"] if e["what"] == "style"] == [ours["href"] + "&retry=1"]
    assert not [e for e in disk["log"] if e["what"] == "style"] and files(disk, "run") == site_scripts()


@needs_node
def test_a_browser_that_cannot_fetch_ahead_still_runs_the_files_in_order():
    answer = play({"preload": False})[0]
    assert not files(answer, "ask") and files(answer, "run") == site_scripts() and answer["told"] is None


@needs_node
def test_telegram_is_told_the_app_is_ready_only_when_the_last_file_has_run():
    # core/telegram.js calls ready() while it loads; inside Telegram that call is what shows the app
    fine, lost, early, no_list, outside = play(
        {"telegram": "dark"}, {"telegram": "light", "fail": {"core/board.js": "always"}},
        {"telegram": "light", "fail": {"vendor/chess.js": "always"}}, {"telegram": "", "noList": True}, {})
    whats = [e["what"] for e in fine["log"]]
    assert whats.count("ready") == 1 and whats[-1] == "ready" and whats[-2] == "run"
    assert fine["log"][-2]["file"] == "app/start.js"
    for answer in (lost, early, no_list):                                       # a file is missing: the message has to be seen
        whats = [e["what"] for e in answer["log"]]
        assert whats.count("ready") == 1 and whats.index("told") < whats.index("ready")
    assert all(a["readyIsBack"] for a in (fine, lost, early, no_list))          # afterwards ready() is Telegram's own again
    assert "ready" not in [e["what"] for e in outside["log"]] and files(outside, "run") == site_scripts()


# ---------- the pages ----------

def test_every_section_has_a_page_in_step_with_the_first_page():
    # tools/pages.py writes games/, train/ ... from index.html. A change made to index.html alone, or a section
    # added to the frame without a page of its own, would otherwise go unnoticed until its address is opened.
    done = subprocess.run([sys.executable, str(SITE / "tools" / "pages.py"), "--check"], capture_output=True, timeout=60)
    assert done.returncode == 0, (done.stdout + done.stderr).decode("utf-8", "replace")
    for name in ("404.html", ".nojekyll"):          # the page for a wrong address, and the file that has GitHub publish every folder as it is
        assert (SITE / name).is_file(), name
