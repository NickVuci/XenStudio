"""Local development server for XenStudio (Python 3, standard library)."""
import argparse
import io
import json
import re
import subprocess
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
PAGE = "/apps/workstation/"


def build_identity():
    try:
        commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, stderr=subprocess.DEVNULL, text=True).strip()
        if not re.fullmatch(r"[0-9a-f]{40}", commit):
            return "source-unidentified"
        changed = subprocess.check_output(["git", "status", "--porcelain"], cwd=ROOT, stderr=subprocess.DEVNULL, text=True)
        return commit + ("-working-tree" if changed else "")
    except (OSError, subprocess.SubprocessError):
        return "source-unidentified"


def import_map():
    """Where the browser finds the libraries that the app imports by name: the entry points in their package.json files."""
    imports = {}
    for package in ("xencore", "@nickvuci/xensound", "xenroll"):
        entries = json.loads((ROOT / "node_modules" / package / "package.json").read_text("utf-8"))["exports"]
        for entry, file in entries.items():
            imports[(package + entry[1:]).replace("*", "")] = f"/node_modules/{package}{file[1:]}".replace("*", "")
    return json.dumps({"imports": imports})


class Handler(SimpleHTTPRequestHandler):
    # Do not depend on OS registry or system MIME mappings for JavaScript modules.
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".mjs": "text/javascript",
        ".js": "text/javascript",
        ".css": "text/css",
        ".html": "text/html",
        ".json": "application/json",
    }

    def send_head(self):
        if urlsplit(self.path).path.removesuffix("index.html") != PAGE:
            return super().send_head()
        page = (ROOT / PAGE.strip("/") / "index.html").read_bytes().replace(
            b'content="source-unidentified"', ('content="' + build_identity() + '"').encode()
        ).replace(b"</head>", ('<script type="importmap">' + import_map() + "</script>\n</head>").encode(), 1)
        self.send_response(200)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(page)))
        self.end_headers()
        return io.BytesIO(page)

    def end_headers(self):
        # Local development should never reuse a stale module from another branch.
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8000)
    args = parser.parse_args()
    if not (ROOT / "node_modules/xenroll").is_dir():
        parser.exit(1, "XenCore, XenSound and XenRoll are not installed yet. Run npm ci first.\n")
    handler = partial(Handler, directory=str(ROOT))
    # Restrict development server to this computer.
    with ThreadingHTTPServer(("127.0.0.1", args.port), handler) as server:
        print(
            f"http://127.0.0.1:{server.server_port}{PAGE}",
            flush=True,
        )
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
