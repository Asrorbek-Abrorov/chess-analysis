"""Writes the page of every section (games/, train/ ...) from the first page, index.html.

    python tools/pages.py            write the pages
    python tools/pages.py --check    only say whether they are in step with index.html (the tests run this)

Every section's page is index.html with three things changed: the section named on the <html> tag, the title,
and "../" in front of the css/ and js/ addresses. Change index.html, then run this, then tools/stamp.py.
A new section needs a line in PAGES below (and in SECTIONS and PAGE_TAB in js/app/shell.js).
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INDEX = ROOT / "index.html"
SHELL = ROOT / "js" / "app" / "shell.js"

# folder: (the section on <html>, the page under it, the title)
PAGES = {
    "games": ("games", "", "Games"),
    "games/add": ("games", "add", "Add a game"),
    "review": ("review", "", "Review"),
    "play": ("play", "", "Play"),
    "analysis": ("analysis", "", "Analysis board"),
    "train": ("train", "", "Train"),
    "openings": ("openings", "", "Openings"),
    "stats": ("stats", "", "Stats"),
    "scout": ("scout", "", "Scout"),
    "settings": ("settings", "", "Settings"),
}
HTML_TAG = b'<html lang="en" data-page="home">'
TITLE = b"<title>Chess analysis</title>"


def page_of(first, folder):
    """The bytes of one section's page."""
    name, sub, title = PAGES[folder]
    up = b"../" * (folder.count("/") + 1)
    tag = b'<html lang="en" data-page="' + name.encode() + b'"' + (b' data-sub="' + sub.encode() + b'"' if sub else b"") + b">"
    out = first.replace(HTML_TAG, tag).replace(TITLE, b"<title>" + title.encode("utf-8") + " · Chess analysis".encode("utf-8") + b"</title>")
    return out.replace(b'href="css/', b'href="' + up + b"css/").replace(b'src="js/', b'src="' + up + b"js/")


def main():
    check = "--check" in sys.argv[1:]
    first = INDEX.read_bytes()
    if first.count(HTML_TAG) != 1 or first.count(TITLE) != 1:
        sys.exit("index.html must have the lines  %s  and  %s" % (HTML_TAG.decode(), TITLE.decode()))
    # every section the site knows must have a page, or its address is a 404
    known = re.search(r"var PAGE_TAB = \{([^}]*)\}", SHELL.read_text(encoding="utf-8"))
    missing = [k for k in re.findall(r"(\w+):", known.group(1) if known else "") if k != "home" and k not in PAGES]
    if missing:
        sys.exit("tools/pages.py has no page for: " + ", ".join(missing))
    stale = []
    for folder in PAGES:
        path, want = ROOT / folder / "index.html", page_of(first, folder)
        if not path.is_file() or path.read_bytes() != want:
            stale.append(folder + "/index.html")
            if not check:
                path.parent.mkdir(parents=True, exist_ok=True)
                path.write_bytes(want)
    if check and stale:
        print("Not in step with index.html: " + ", ".join(stale))
        print("Run:  python tools/pages.py")
        return 1
    print("pages: " + ("up to date" if not stale else "written " + ", ".join(stale)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
