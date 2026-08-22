#!/usr/bin/env python3
"""Serve DevBox locally.

DevBox is plain HTML, CSS and ES modules — there is nothing to build. It only
needs a static file server because browsers refuse to load ES modules (and
WebCrypto) from `file://` URLs.

    python serve.py            # http://localhost:4321
    python serve.py --port 8080
    python serve.py --open     # also open a browser

Any other static server works just as well:

    npx serve .
    php -S localhost:4321
"""

from __future__ import annotations

import argparse
import functools
import http.server
import mimetypes
import os
import socketserver
import sys
import webbrowser

ROOT = os.path.dirname(os.path.abspath(__file__))

# Windows reads MIME types from the registry, where .js is often text/plain.
# That breaks ES module loading, so pin the types we care about.
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("text/javascript", ".mjs")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("application/json", ".json")
mimetypes.add_type("application/manifest+json", ".webmanifest")


class DevBoxHandler(http.server.SimpleHTTPRequestHandler):
    """Static handler with dev-friendly caching and a tighter CSP."""

    def end_headers(self) -> None:
        # Never cache during development; DevBox is small enough not to care.
        self.send_header("Cache-Control", "no-store, must-revalidate")
        # Everything DevBox needs is same-origin. `connect-src *` is required
        # because the HTTP tool sends requests to hosts you type in yourself.
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; "
            "script-src 'self' 'unsafe-inline'; "
            "style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data: blob:; "
            "font-src 'self'; "
            "connect-src *; "
            "object-src 'none'; "
            "base-uri 'none'; "
            "form-action 'none'; "
            "frame-ancestors 'none'",
        )
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def log_message(self, format: str, *args) -> None:  # noqa: A002
        status = args[1] if len(args) > 1 else ""
        if str(status).startswith("2") or str(status).startswith("3"):
            return  # only log problems
        sys.stderr.write("%s %s\n" % (self.address_string(), format % args))


class ReusableServer(socketserver.ThreadingTCPServer):
    allow_reuse_address = True
    daemon_threads = True


def main() -> int:
    parser = argparse.ArgumentParser(description="Serve DevBox on localhost.")
    parser.add_argument("--port", type=int, default=4321)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--open", action="store_true", help="open a browser window")
    args = parser.parse_args()

    handler = functools.partial(DevBoxHandler, directory=ROOT)
    try:
        with ReusableServer((args.host, args.port), handler) as httpd:
            url = f"http://{args.host}:{args.port}/"
            print(f"DevBox    {url}")
            print(f"tests     {url}tests/")
            print("Ctrl+C to stop")
            if args.open:
                webbrowser.open(url)
            httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nstopped")
    except OSError as error:
        print(f"Could not bind {args.host}:{args.port} — {error}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
