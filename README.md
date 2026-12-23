# Music Player

A Liquid Glass web music player with full-length ad-free audio streaming, synced LRC lyrics, dynamic WCAG AA album-adaptive theming, and responsive iOS/iPadOS/macOS 26 layouts.

## Running Locally

1. Create a virtual environment and install `yt-dlp` (or place `yt-dlp_macos` in `.venv/bin/`):
   ```bash
   python3 -m venv .venv
   .venv/bin/pip install yt-dlp
   ```
2. Start the local server:
   ```bash
   python3 server.py
   ```
3. Open `http://127.0.0.1:8765` in your browser.
