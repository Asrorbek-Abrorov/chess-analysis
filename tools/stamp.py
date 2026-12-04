"""Gives the site's files one version stamp, so a returning visitor's browser fetches the new files after an update.

    python tools/stamp.py            write the stamp
    python tools/stamp.py --check    only say whether the stamp is up to date (the tests run this)

Run it after changing any file under css/ or js/. The stamp is a short hash of all those files. It is written
in two places: SITE_VERSION in js/manifest.js, and the ?v=... on the css/ and js/ addresses in every page.
A browser keeps a file it has already fetched for a while; a new stamp makes a new address, so it fetches again.

What the stamp cannot do: the page itself is kept for a while too (about ten minutes on GitHub Pages). Until
the new page has reached a visitor they still get the old site, and a browser that holds only part of the old
files fetches the rest at the old addresses, where the new files now are. Reloading the page puts it right.
"""
import hashlib
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MANIFEST = ROOT / "js" / "manifest.js"
NOT_THE_SITE = {"design-preview", "Chess Analyzer bot", "tools", "node_modules"}      # folders whose pages are left alone
LEFT_BY_THE_COMPUTER = {"desktop.ini", "thumbs.db"}                                   # not the site's files, never published

VERSION = re.compile(rb'(var SITE_VERSION = ")([^"]*)(";)')
ADDRESS = re.compile(rb'((?:href|src)="(?:\.\./)*(?:css|js)/[^"?#]+)(\?v=[^"&#]*)?(")')


def site_files():
    """Every file under css/ and js/, in a fixed order. Files the computer itself leaves in a folder do not count."""
    return sorted((p for folder in ("css", "js") for p in (ROOT / folder).rglob("*")
                   if p.is_file() and not p.name.startswith(".") and p.name.lower() not in LEFT_BY_THE_COMPUTER),
                  key=lambda p: p.relative_to(ROOT).as_posix())


def pages():
    """Every HTML page of the site."""
    found = []
    for p in sorted(ROOT.rglob("*.html")):
        top = p.relative_to(ROOT).parts[0]
        if top not in NOT_THE_SITE and not top.startswith("."):
            found.append(p)
    return found


def stamp_of():
    """A short hash of the site's files. Line endings do not count, and neither does the stamp itself."""
    h = hashlib.sha256()
    for p in site_files():
        data = p.read_bytes().replace(b"\r\n", b"\n")
        if p == MANIFEST:
            data = VERSION.sub(rb"\1\3", data)
        h.update(p.relative_to(ROOT).as_posix().encode("utf-8") + b"\0" + data + b"\0")
    return h.hexdigest()[:10]


def stamped(path, stamp):
    """The file's bytes as they should be with this stamp."""
    data = path.read_bytes()
    if path == MANIFEST:
        if len(VERSION.findall(data)) != 1:
            sys.exit('js/manifest.js must have exactly one line  var SITE_VERSION = "...";')
        return VERSION.sub(lambda m: m.group(1) + stamp.encode() + m.group(3), data)
    return ADDRESS.sub(lambda m: m.group(1) + b"?v=" + stamp.encode() + m.group(3), data)


def main():
    check = "--check" in sys.argv[1:]
    stamp = stamp_of()
    stale = []
    for path in [MANIFEST] + pages():
        want = stamped(path, stamp)
        if want != path.read_bytes():
            stale.append(path.relative_to(ROOT).as_posix())
            if not check:
                path.write_bytes(want)
    if check and stale:
        print("The version stamp is out of date in: " + ", ".join(stale))
        print("Run:  python tools/stamp.py")
        return 1
    print("stamp %s: %s" % (stamp, "up to date" if not stale else "written to " + ", ".join(stale)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
