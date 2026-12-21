"""Local HTTP server for Apple Music Free (YouTube Music Edition)."""

import json
import mimetypes
import os
import sys
import threading
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import ytm_client

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))
PUBLIC_DIR = os.path.join(ROOT_DIR, "public")


class MusicAppHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args) -> None:
        # Concise request logging
        sys.stdout.write(f"[server] {self.address_string()} - {format % args}\n")
        sys.stdout.flush()

    def _send_json(self, data: dict, status: int = 200) -> None:
        body = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _send_file(self, filepath: str) -> None:
        if not os.path.isfile(filepath):
            self.send_error(404, "File not found")
            return
        mime, _ = mimetypes.guess_type(filepath)
        if filepath.endswith(".js"):
            mime = "application/javascript; charset=utf-8"
        elif filepath.endswith(".css"):
            mime = "text/css; charset=utf-8"
        elif filepath.endswith(".svg"):
            mime = "image/svg+xml"
        elif not mime:
            mime = "application/octet-stream"

        with open(filepath, "rb") as f:
            content = f.read()

        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(content)))
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        qs = urllib.parse.parse_qs(parsed.query)

        if path == "/api/health":
            self._send_json({"ok": True, "service": "apple-music-ytm"})
            return

        if path.startswith("/api/ytm/"):
            self._handle_ytm(path, qs)
            return

        # Serve static files from public/
        rel_path = path.lstrip("/") or "index.html"
        safe_path = os.path.normpath(os.path.join(PUBLIC_DIR, rel_path))
        if not safe_path.startswith(PUBLIC_DIR):
            self.send_error(403, "Forbidden")
            return
        if os.path.isdir(safe_path):
            safe_path = os.path.join(safe_path, "index.html")
        if not os.path.exists(safe_path):
            safe_path = os.path.join(PUBLIC_DIR, "index.html")
        self._send_file(safe_path)

    def _handle_ytm(self, path: str, qs: dict) -> None:
        try:
            if path == "/api/ytm/home":
                self._send_json({"ok": True, "data": ytm_client.get_home()})
            elif path == "/api/ytm/charts":
                self._send_json({"ok": True, "data": ytm_client.get_charts()})
            elif path == "/api/ytm/search":
                q = qs.get("q", [""])[0].strip()
                flt = qs.get("filter", [None])[0]
                if not q:
                    self._send_json({"ok": True, "data": {"songs": [], "albums": [], "artists": [], "playlists": []}})
                    return
                self._send_json({"ok": True, "data": ytm_client.search(q, flt)})
            elif path == "/api/ytm/album":
                bid = qs.get("id", [""])[0].strip()
                if not bid:
                    self._send_json({"ok": False, "error": "Missing album id"}, 400)
                    return
                self._send_json({"ok": True, "data": ytm_client.get_album(bid)})
            elif path == "/api/ytm/playlist":
                bid = qs.get("id", [""])[0].strip()
                if not bid:
                    self._send_json({"ok": False, "error": "Missing playlist id"}, 400)
                    return
                self._send_json({"ok": True, "data": ytm_client.get_playlist(bid)})
            elif path == "/api/ytm/artist":
                bid = qs.get("id", [""])[0].strip()
                if not bid:
                    self._send_json({"ok": False, "error": "Missing artist id"}, 400)
                    return
                self._send_json({"ok": True, "data": ytm_client.get_artist(bid)})
            elif path == "/api/ytm/upnext":
                vid = qs.get("videoId", [""])[0].strip()
                if not vid:
                    self._send_json({"ok": False, "error": "Missing videoId"}, 400)
                    return
                self._send_json({"ok": True, "data": ytm_client.get_up_next(vid)})
            elif path == "/api/ytm/lyrics":
                vid = qs.get("videoId", [""])[0].strip()
                title = qs.get("title", [""])[0].strip()
                artist = qs.get("artist", [""])[0].strip()
                if not vid and not title:
                    self._send_json({"ok": False, "error": "Missing videoId or title"}, 400)
                    return
                self._send_json({"ok": True, "data": ytm_client.get_lyrics(vid, title, artist)})
            elif path == "/api/ytm/artwork":
                title = qs.get("title", [""])[0].strip()
                artist = qs.get("artist", [""])[0].strip()
                etype = qs.get("type", ["song"])[0].strip()
                fb = qs.get("fallback", [""])[0].strip()
                art = ytm_client.resolve_official_artwork(title, artist, etype) or fb
                if not art:
                    self.send_error(404, "Artwork not found")
                    return
                self.send_response(302)
                self.send_header("Location", art)
                self.send_header("Cache-Control", "public, max-age=86400")
                self.end_headers()
                return
            elif path == "/api/ytm/prefetch":
                vid = qs.get("videoId", [""])[0].strip()
                if vid:
                    threading.Thread(
                        target=ytm_client.ensure_media_cached, args=(vid, False), daemon=True
                    ).start()
                self._send_json({"ok": True})
            elif path == "/api/ytm/preview":
                title = qs.get("title", [""])[0].strip()
                artist = qs.get("artist", [""])[0].strip()
                self._send_json({"ok": True, "data": ytm_client.get_preview_audio(title, artist)})
            elif path == "/api/ytm/stream":
                vid = qs.get("videoId", [""])[0].strip()
                if not vid:
                    self._send_json({"ok": False, "error": "Missing videoId"}, 400)
                    return
                self._send_json({"ok": True, "data": ytm_client.get_audio_stream(vid)})
            elif path == "/api/ytm/audio":
                vid = qs.get("videoId", [""])[0].strip()
                if not vid:
                    self.send_error(400, "Missing videoId")
                    return
                self._proxy_media(vid, video=False)
                return
            elif path == "/api/ytm/video":
                vid = qs.get("videoId", [""])[0].strip()
                if not vid:
                    self.send_error(400, "Missing videoId")
                    return
                self._proxy_media(vid, video=True)
                return
            else:
                self._send_json({"ok": False, "error": "Unknown endpoint"}, 404)
        except Exception as exc:
            self._send_json({"ok": False, "fallback": True, "error": str(exc)}, 200)

    def _proxy_media(self, video_id: str, video: bool = False) -> None:
        cached = ytm_client.ensure_media_cached(video_id, video=video)
        if not cached:
            self.send_error(404, "Media stream unavailable")
            return

        cache_file, ctype = cached
        total = os.path.getsize(cache_file)
        if total <= 0:
            self.send_error(404, "Media stream empty")
            return

        start = 0
        end = total - 1
        has_range = False
        range_hdr = self.headers.get("Range", "")
        if range_hdr.startswith("bytes="):
            has_range = True
            parts = range_hdr[6:].split("-", 1)
            if parts[0].strip().isdigit():
                start = int(parts[0].strip())
            if len(parts) > 1 and parts[1].strip().isdigit():
                end = min(int(parts[1].strip()), total - 1)

        if start >= total:
            self.send_error(416, "Requested Range Not Satisfiable")
            return

        length = max(0, end - start + 1)
        self.send_response(206 if has_range else 200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(length))
        if has_range:
            self.send_header("Content-Range", f"bytes {start}-{end}/{total}")
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            with open(cache_file, "rb") as cf:
                cf.seek(start)
                remaining = length
                while remaining > 0:
                    buf = cf.read(min(65536, remaining))
                    if not buf:
                        break
                    self.wfile.write(buf)
                    remaining -= len(buf)
        except (BrokenPipeError, ConnectionResetError):
            pass


def main() -> None:
    port = int(os.environ.get("PORT", "8765"))
    server = ThreadingHTTPServer(("127.0.0.1", port), MusicAppHandler)
    print(f"Apple Music (YouTube Music Free) running at http://127.0.0.1:{port}")
    sys.stdout.flush()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down...")
        server.shutdown()


if __name__ == "__main__":
    main()
