"""
Modern Magic Mirror - Local backend (Python, standard library only)

Provides:
- Static hosting for the frontend (index.html, styles.css, app.js)
- /api/news?category=domestic|global|sports  (fetches Google News RSS and returns JSON)
- /api/health

Run:
    python server.py
Then open:
    http://localhost:3000

No third-party packages required.
"""

from __future__ import annotations

import json
import mimetypes
import os
import sys
import threading
import time
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from html import unescape
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse
from urllib.request import Request, urlopen
import xml.etree.ElementTree as ET

PORT = int(os.environ.get("PORT", "3000"))
ROOT = Path(__file__).resolve().parent

# 1B: multiple sources per category (tried in order; results merged & deduped)
FEEDS = {
    "domestic": [
        "https://news.google.com/rss?hl=zh-TW&gl=TW&ceid=TW:zh-Hant",
        "https://news.ltn.com.tw/rss/all.xml",
        "https://udn.com/rssfeed/news/2/6638?ch=news",
    ],
    "global": [
        "https://news.google.com/rss?hl=en-US&gl=US&ceid=US:en",
        "https://feeds.bbci.co.uk/news/world/rss.xml",
    ],
    "sports": [
        "https://news.google.com/rss/headlines/section/topic/SPORTS?hl=zh-TW&gl=TW&ceid=TW:zh-Hant",
        "https://udn.com/rssfeed/news/2/7227?ch=news",
        "https://www.espn.com/espn/rss/news",
    ],
}

CATEGORY_LABEL = {
    "domestic": "國內",
    "global": "國際",
    "sports": "賽事",
}

# Demo score data (fallback). Can be replaced by real API/scraper later.
DEMO_SCORES = [
    {"league": "CPBL", "home": "統一獅", "away": "中信兄弟", "homeScore": 4, "awayScore": 2, "status": "已結束", "time": "今晚 18:35"},
    {"league": "NBA", "home": "Lakers", "away": "Warriors", "homeScore": 112, "awayScore": 108, "status": "已結束", "time": "Today 10:30"},
    {"league": "Premier League", "home": "Arsenal", "away": "Chelsea", "homeScore": 2, "awayScore": 1, "status": "已結束", "time": "Weekend"},
    {"league": "NPB", "home": "Giants", "away": "Tigers", "homeScore": 3, "awayScore": 5, "status": "進行中", "time": "18:00"},
]

CACHE_TTL_SECONDS = 5 * 60
_cache: dict[str, dict] = {}
_cache_lock = threading.Lock()


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def log(msg: str) -> None:
    print(msg, flush=True)


def json_bytes(data: object) -> bytes:
    return json.dumps(data, ensure_ascii=False).encode("utf-8")


def clean_text(value: str | None) -> str:
    if not value:
        return ""
    # ElementTree already unescapes XML entities; unescape HTML entities too.
    return unescape(value).strip()


def extract_source(item: ET.Element, title: str) -> str:
    # Google News RSS often has <source url="...">Source Name</source>
    source_el = item.find("source")
    if source_el is not None and source_el.text:
        return clean_text(source_el.text)

    # Fallback: parse "Title - Source"
    if " - " in title:
        return title.rsplit(" - ", 1)[-1].strip()
    return "Google News"


def clean_title(title: str, source: str) -> str:
    t = (title or "").strip()
    if not t:
        return ""
    suffix = f" - {source}"
    if source and t.lower().endswith(suffix.lower()):
        t = t[: -len(suffix)].strip()
    elif " - " in t:
        # fallback: remove last suffix if it matches common pattern
        t = t.rsplit(" - ", 1)[0].strip()
    return t


def format_pub_date(pub_date: str) -> str:
    if not pub_date:
        return "最新"
    try:
        dt = parsedate_to_datetime(pub_date)
        if dt is None:
            return "最新"
        # Convert to local time for display
        local_dt = dt.astimezone()
        return f"{local_dt.month}/{local_dt.day} {local_dt.hour:02d}:{local_dt.minute:02d}"
    except Exception:
        return "最新"


def parse_rss(xml_bytes: bytes, category: str) -> list[dict]:
    items: list[dict] = []
    try:
        root = ET.fromstring(xml_bytes)
    except ET.ParseError:
        return items

    # RSS 2.0: /channel/item
    channel = root.find("channel")
    if channel is None:
        # Sometimes Atom or unexpected structure; try to find items anywhere
        item_nodes = root.findall(".//item")
    else:
        item_nodes = channel.findall("item")

    tag = "sport" if category == "sports" else ("global" if category == "global" else "local")

    for item in item_nodes[:12]:
        title_raw = clean_text(item.findtext("title"))
        link = clean_text(item.findtext("link"))
        pub_date = clean_text(item.findtext("pubDate"))
        source = extract_source(item, title_raw)
        title = clean_title(title_raw, source)

        if not title:
            continue

        items.append(
            {
                "source": source or "Google News",
                "time": format_pub_date(pub_date),
                "tag": tag,
                "title": title,
                "url": link,
            }
        )

    return items


def fetch_feed(category: str) -> dict:
    feed_urls = FEEDS.get(category)
    if not feed_urls:
        raise ValueError("Unknown category")
    if isinstance(feed_urls, str):
        feed_urls = [feed_urls]

    now = time.time()
    with _cache_lock:
        cached = _cache.get(category)
        if cached and (now - cached["ts"] < CACHE_TTL_SECONDS):
            data = dict(cached["data"])
            data["cached"] = True
            return data

    merged: list[dict] = []
    seen: set[str] = set()
    errors: list[str] = []

    for feed_url in feed_urls:
        try:
            req = Request(
                feed_url,
                headers={
                    "User-Agent": "ModernMagicMirror/1.0 (+local-python)",
                    "Accept": "application/rss+xml, application/xml, text/xml, */*",
                },
            )
            with urlopen(req, timeout=10) as resp:
                xml_bytes = resp.read()
            items = parse_rss(xml_bytes, category)
            for item in items:
                key = (item.get("url") or item.get("title") or "").strip().lower()
                if not key or key in seen:
                    continue
                seen.add(key)
                merged.append(item)
        except Exception as e:
            errors.append(f"{feed_url}: {e}")
            continue

    payload = {
        "ok": len(merged) > 0,
        "category": category,
        "label": CATEGORY_LABEL.get(category, category),
        "updatedAt": now_iso(),
        "count": len(merged),
        "items": merged[:12],
        "sourcesUsed": max(0, len(feed_urls) - len(errors)),
        "cached": False,
    }
    if errors and not merged:
        payload["error"] = "All sources failed"

    with _cache_lock:
        _cache[category] = {"ts": now, "data": payload}

    return payload


def safe_static_path(url_path: str) -> Path | None:
    # Map "/" to index.html
    path = url_path.split("?", 1)[0].split("#", 1)[0]
    if path == "/":
        path = "/index.html"

    # Normalize and prevent path traversal
    requested = (ROOT / path.lstrip("/")).resolve()
    try:
        requested.relative_to(ROOT)
    except ValueError:
        return None
    return requested


class Handler(BaseHTTPRequestHandler):
    server_version = "ModernMagicMirrorPython/1.0"

    def _send_bytes(self, status: int, body: bytes, content_type: str, extra_headers: dict | None = None) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET,OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Cache-Control", "no-store")
        if extra_headers:
            for k, v in extra_headers.items():
                self.send_header(k, v)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def _send_json(self, status: int, data: object) -> None:
        self._send_bytes(status, json_bytes(data), "application/json; charset=utf-8")

    def _send_text(self, status: int, text: str, content_type: str = "text/plain; charset=utf-8") -> None:
        self._send_bytes(status, text.encode("utf-8"), content_type)

    def do_OPTIONS(self) -> None:  # noqa: N802
        self._send_bytes(204, b"", "text/plain; charset=utf-8")

    def do_HEAD(self) -> None:  # noqa: N802
        self.do_GET()

    def do_GET(self) -> None:  # noqa: N802
        parsed = urlparse(self.path)

        if parsed.path.startswith("/api/"):
            self.handle_api(parsed)
            return

        self.handle_static(parsed.path)

    def handle_api(self, parsed) -> None:
        if parsed.path == "/api/health":
            self._send_json(200, {"ok": True, "service": "modern-magic-mirror", "time": now_iso(), "backend": "python"})
            return

        if parsed.path == "/api/news":
            qs = parse_qs(parsed.query)
            category = (qs.get("category", ["domestic"])[0] or "domestic").lower().strip()
            if category not in FEEDS:
                self._send_json(400, {"ok": False, "error": "Invalid category. Use domestic|global|sports"})
                return
            try:
                data = fetch_feed(category)
                self._send_json(200, data)
            except Exception as e:
                log(f"[/api/news] error ({category}): {e}")
                self._send_json(
                    200,
                    {
                        "ok": False,
                        "category": category,
                        "label": CATEGORY_LABEL.get(category, category),
                        "updatedAt": now_iso(),
                        "error": "Failed to fetch feed",
                        "items": [],
                    },
                )
            return

        if parsed.path == "/api/scores":
            # Demo/pluggable scoreboard endpoint.
            # You can replace DEMO_SCORES with real API/scraper results.
            self._send_json(200, {
                "ok": True,
                "updatedAt": now_iso(),
                "source": "demo",
                "items": DEMO_SCORES,
                "note": "示範比分資料；可在 server.py 接上真實賽事 API/爬蟲。"
            })
            return

        self._send_json(404, {"ok": False, "error": "Not found"})

    def handle_static(self, url_path: str) -> None:
        file_path = safe_static_path(url_path)
        if file_path is None:
            self._send_text(403, "Forbidden")
            return

        if not file_path.exists() or not file_path.is_file():
            self._send_text(404, "Not Found")
            return

        content_type, _ = mimetypes.guess_type(str(file_path))
        if not content_type:
            content_type = "application/octet-stream"
        # Ensure charset for common text types
        if content_type.startswith("text/") or content_type == "application/javascript":
            content_type = f"{content_type}; charset=utf-8"

        try:
            body = file_path.read_bytes()
        except OSError:
            self._send_text(500, "Internal Server Error")
            return

        # no-store for html, short cache for assets
        cache_control = "no-store" if file_path.suffix.lower() == ".html" else "public, max-age=300"
        self._send_bytes(200, body, content_type, extra_headers={"Cache-Control": cache_control})

    def log_message(self, fmt: str, *args) -> None:
        # Quieter, cleaner log
        msg = fmt % args
        log(f"[server] {self.address_string()} - {msg}")


def run() -> None:
    # Make sure common types are known on Windows
    mimetypes.add_type("text/css", ".css")
    mimetypes.add_type("application/javascript", ".js")
    mimetypes.add_type("application/json", ".json")
    mimetypes.add_type("image/svg+xml", ".svg")

    server = ThreadingHTTPServer(("0.0.0.0", PORT), Handler)
    log(f"Modern Magic Mirror (Python) running at http://localhost:{PORT}")
    log("Endpoints:")
    log(f"  - http://localhost:{PORT}/")
    log(f"  - http://localhost:{PORT}/api/health")
    log(f"  - http://localhost:{PORT}/api/news?category=domestic")
    log(f"  - http://localhost:{PORT}/api/news?category=global")
    log(f"  - http://localhost:{PORT}/api/news?category=sports")
    log("Press Ctrl+C to stop.")

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        log("\nShutting down...")
    finally:
        server.server_close()


if __name__ == "__main__":
    run()
