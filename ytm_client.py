"""Lightweight YouTube Music Innertube API client using Python stdlib."""

import concurrent.futures
import json
import os
import re
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional

INNERTUBE_BASE = "https://music.youtube.com/youtubei/v1"
DEFAULT_CONTEXT = {
    "client": {
        "clientName": "WEB_REMIX",
        "clientVersion": "1.20241120.01.00",
        "hl": "en",
        "gl": "US",
    }
}
HEADERS = {
    "Content-Type": "application/json",
    "User-Agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
    ),
    "Origin": "https://music.youtube.com",
    "Referer": "https://music.youtube.com/",
}

_CACHE: Dict[str, tuple] = {}
CACHE_TTL = 300  # 5 minutes


_LOW_QUALITY_KEYWORDS = (
    "episode",
    "podcast",
    "reaction",
    "karaoke",
    "8d audio",
    "slowed",
    "reverb",
    "nightcore",
    "1 hour",
    "10 hours",
    "unboxing",
    "interview",
    "trailer",
    "#shorts",
    "shorts",
    "ringtone",
    "status video",
    "whatsapp status",
)


def _is_high_quality_item(item: Optional[Dict[str, Any]]) -> bool:
    """Filter out podcasts, low-quality reuploads, shorts, and items missing artwork."""
    if not item:
        return False
    title = (item.get("title") or "").lower()
    subtitle = (item.get("subtitle") or "").lower()
    artwork = item.get("artwork") or ""
    if not title or not artwork:
        return False
    combined = f"{title} {subtitle}"
    if any(kw in combined for kw in _LOW_QUALITY_KEYWORDS):
        return False
    return True


def _cache_get(key: str) -> Optional[Any]:
    entry = _CACHE.get(key)
    if entry and (time.time() - entry[0]) < CACHE_TTL:
        return entry[1]
    return None


def _cache_set(key: str, value: Any) -> Any:
    _CACHE[key] = (time.time(), value)
    return value


def _post(endpoint: str, payload: Dict[str, Any], timeout: int = 8) -> Dict[str, Any]:
    url = f"{INNERTUBE_BASE}/{endpoint}?prettyPrint=false"
    body = json.dumps({"context": DEFAULT_CONTEXT, **payload}).encode("utf-8")
    req = urllib.request.Request(url, data=body, headers=HEADERS, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _get_text(obj: Any) -> str:
    if not obj:
        return ""
    if isinstance(obj, str):
        return obj
    if "simpleText" in obj:
        return obj["simpleText"]
    runs = obj.get("runs")
    if isinstance(runs, list):
        return "".join(r.get("text", "") for r in runs)
    return ""


def resolve_official_artwork(title: str, artist: str = "", entity: str = "song") -> str:
    """Fetch clean 1000x1000 square official album art via iTunes Search API."""
    clean_title = re.sub(r"\s*[\(\[].*?[\)\]]", "", title or "").strip()
    clean_artist = (artist or "").split("•")[0].split(",")[0].split("-")[0].strip()
    q = f"{clean_title} {clean_artist}".strip()
    if not q:
        return ""
    cache_key = f"art:{entity}:{q.lower()}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached
    try:
        ent = "album" if entity == "album" else "song"
        url = f"https://itunes.apple.com/search?term={urllib.parse.quote(q)}&entity={ent}&limit=1"
        req = urllib.request.Request(url, headers={"User-Agent": HEADERS["User-Agent"]})
        with urllib.request.urlopen(req, timeout=4) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        results = data.get("results", [])
        if results and results[0].get("artworkUrl100"):
            art = results[0]["artworkUrl100"].replace("100x100bb", "1000x1000bb")
            return _cache_set(cache_key, art)
    except Exception:
        pass
    return _cache_set(cache_key, "")


def _attach_artwork_proxy(items: List[Dict[str, Any]], entity: str = "song") -> List[Dict[str, Any]]:
    """Point search item artwork to non-blocking /api/ytm/artwork resolver."""
    for it in items:
        fb = it.get("artwork") or ""
        t = urllib.parse.quote(it.get("title") or "")
        a = urllib.parse.quote(it.get("artist") or "")
        fb_q = urllib.parse.quote(fb)
        it["artwork"] = f"/api/ytm/artwork?title={t}&artist={a}&type={entity}&fallback={fb_q}"
    return items


def _best_thumb(thumbnails: Optional[List[Dict[str, Any]]], size: int = 544) -> str:
    if not thumbnails:
        return ""
    url = thumbnails[-1].get("url", "")
    if "lh3.googleusercontent.com" in url or "yt3.ggpht.com" in url or "yt3.googleusercontent.com" in url:
        if "=w" in url:
            base = url.split("=w")[0]
            return f"{base}=w{size}-h{size}-l90-rj"
    return url


def _extract_flex_runs(renderer: Dict[str, Any], idx: int) -> List[Dict[str, Any]]:
    cols = renderer.get("flexColumns", [])
    if idx < len(cols):
        col = cols[idx].get("musicResponsiveListItemFlexColumnRenderer", {})
        return col.get("text", {}).get("runs", [])
    return []


def _parse_list_item(item: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    r = item.get("musicResponsiveListItemRenderer")
    if not r:
        return None

    thumbs = (
        r.get("thumbnail", {})
        .get("musicThumbnailRenderer", {})
        .get("thumbnail", {})
        .get("thumbnails", [])
    )
    artwork = _best_thumb(thumbs, 544)

    title_runs = _extract_flex_runs(r, 0)
    title = "".join(x.get("text", "") for x in title_runs).strip()
    if not title:
        return None

    subtitle_runs = _extract_flex_runs(r, 1)
    subtitle_parts = [x.get("text", "") for x in subtitle_runs]
    subtitle = "".join(subtitle_parts).strip()

    # Determine videoId or browseId
    video_id = (
        r.get("playlistItemData", {}).get("videoId")
        or r.get("overlay", {})
        .get("musicItemThumbnailOverlayRenderer", {})
        .get("content", {})
        .get("musicPlayButtonRenderer", {})
        .get("playNavigationEndpoint", {})
        .get("watchEndpoint", {})
        .get("videoId")
    )
    browse_endpoint = r.get("navigationEndpoint", {}).get("browseEndpoint", {})
    browse_id = browse_endpoint.get("browseId", "")
    page_type = (
        browse_endpoint.get("browseEndpointContextSupportedConfigs", {})
        .get("browseEndpointContextMusicConfig", {})
        .get("pageType", "")
    )

    # Extract artist / album / duration from subtitle runs
    artists = []
    album = None
    duration = ""
    item_type = "song"

    if page_type == "MUSIC_PAGE_TYPE_ALBUM" or browse_id.startswith("MPREb_"):
        item_type = "album"
    elif page_type == "MUSIC_PAGE_TYPE_ARTIST" or browse_id.startswith("UC"):
        item_type = "artist"
    elif page_type == "MUSIC_PAGE_TYPE_PLAYLIST" or browse_id.startswith("VL"):
        item_type = "playlist"

    for run in subtitle_runs:
        text = run.get("text", "").strip()
        if not text or text in ("•", ", ", "&"):
            continue
        nav = run.get("navigationEndpoint", {}).get("browseEndpoint", {})
        run_page_type = (
            nav.get("browseEndpointContextSupportedConfigs", {})
            .get("browseEndpointContextMusicConfig", {})
            .get("pageType", "")
        )
        run_browse_id = nav.get("browseId", "")
        if run_page_type == "MUSIC_PAGE_TYPE_ARTIST" or run_browse_id.startswith("UC"):
            artists.append({"name": text, "id": run_browse_id})
        elif run_page_type == "MUSIC_PAGE_TYPE_ALBUM" or run_browse_id.startswith("MPREb_"):
            album = {"title": text, "id": run_browse_id}
        elif ":" in text and all(p.isdigit() for p in text.split(":")):
            duration = text

    if not artists and subtitle_parts:
        clean_parts = [p.strip() for p in "".join(subtitle_parts).split("•")]
        for part in clean_parts:
            if part.lower() in ("song", "video", "album", "single", "ep", "playlist", "artist"):
                if part.lower() in ("album", "single", "ep"):
                    item_type = "album"
                elif part.lower() == "playlist":
                    item_type = "playlist"
                elif part.lower() == "artist":
                    item_type = "artist"
                continue
            if ":" in part and all(p.isdigit() for p in part.split(":")):
                duration = part
                continue
            if not artists and part:
                artists.append({"name": part, "id": ""})

    # Fixed columns sometimes hold duration in album/playlist tracks
    if not duration:
        for fc in r.get("fixedColumns", []):
            txt = _get_text(
                fc.get("musicResponsiveListItemFixedColumnRenderer", {}).get("text")
            )
            if ":" in txt:
                duration = txt.strip()
                break

    explicit = any(
        b.get("musicInlineBadgeRenderer", {}).get("icon", {}).get("iconType")
        == "MUSIC_EXPLICIT_BADGE"
        for b in r.get("badges", [])
    )

    return {
        "type": item_type,
        "title": title,
        "subtitle": subtitle,
        "videoId": video_id or "",
        "browseId": browse_id,
        "artwork": artwork,
        "artists": artists,
        "artist": ", ".join(a["name"] for a in artists) if artists else subtitle.split("•")[0].strip(),
        "album": album,
        "duration": duration or "3:30",
        "explicit": explicit,
    }


def _parse_two_row_item(item: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    r = item.get("musicTwoRowItemRenderer")
    if not r:
        return None
    title = _get_text(r.get("title"))
    if not title:
        return None
    subtitle = _get_text(r.get("subtitle"))
    thumbs = (
        r.get("thumbnailRenderer", {})
        .get("musicThumbnailRenderer", {})
        .get("thumbnail", {})
        .get("thumbnails", [])
    )
    artwork = _best_thumb(thumbs, 544)

    nav = r.get("navigationEndpoint", {})
    browse_ep = nav.get("browseEndpoint", {})
    watch_ep = nav.get("watchEndpoint", {})
    browse_id = browse_ep.get("browseId", "")
    video_id = watch_ep.get("videoId", "")
    page_type = (
        browse_ep.get("browseEndpointContextSupportedConfigs", {})
        .get("browseEndpointContextMusicConfig", {})
        .get("pageType", "")
    )

    item_type = "album"
    if video_id and not browse_id:
        item_type = "song"
    elif page_type == "MUSIC_PAGE_TYPE_ARTIST" or browse_id.startswith("UC"):
        item_type = "artist"
    elif page_type == "MUSIC_PAGE_TYPE_PLAYLIST" or browse_id.startswith("VL") or browse_id.startswith("RDCLAK"):
        item_type = "playlist"

    return {
        "type": item_type,
        "title": title,
        "subtitle": subtitle,
        "artist": subtitle.split("•")[-1].strip() if "•" in subtitle else subtitle,
        "videoId": video_id,
        "browseId": browse_id,
        "artwork": artwork,
    }


def search(query: str, filter_type: Optional[str] = None) -> Dict[str, Any]:
    cache_key = f"search:{query}:{filter_type or 'all'}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    params_map = {
        "songs": "EgWKAQIIAWoKEAMQBBAJEAoQBQ%3D%3D",
        "albums": "EgWKAQIYAWoKEAMQBBAJEAoQBQ%3D%3D",
        "artists": "EgWKAQIgAWoKEAMQBBAJEAoQBQ%3D%3D",
        "playlists": "EgeKAQQoAEABagoQAxAEEAkQChAF",
    }
    payload: Dict[str, Any] = {"query": query}
    if filter_type in params_map:
        payload["params"] = urllib.parse.unquote(params_map[filter_type])

    data = _post("search", payload)
    tabs = (
        data.get("contents", {})
        .get("tabbedSearchResultsRenderer", {})
        .get("tabs", [])
    )
    sections = []
    if tabs:
        sections = (
            tabs[0]
            .get("tabRenderer", {})
            .get("content", {})
            .get("sectionListRenderer", {})
            .get("contents", [])
        )

    songs, albums, artists, playlists = [], [], [], []
    top_result = None

    for sec in sections:
        card = sec.get("musicCardShelfRenderer")
        if card:
            title = _get_text(card.get("title"))
            subtitle = _get_text(card.get("subtitle"))
            thumbs = (
                card.get("thumbnail", {})
                .get("musicThumbnailRenderer", {})
                .get("thumbnail", {})
                .get("thumbnails", [])
            )
            on_tap = card.get("onTap", {})
            top_result = {
                "title": title,
                "subtitle": subtitle,
                "artwork": _best_thumb(thumbs, 544),
                "videoId": on_tap.get("watchEndpoint", {}).get("videoId", ""),
                "browseId": on_tap.get("browseEndpoint", {}).get("browseId", ""),
            }
            continue

        # Handle direct itemSectionRenderer wrapping musicResponsiveListItemRenderer or musicShelfRenderer
        item_sec = sec.get("itemSectionRenderer")
        if item_sec:
            for c in item_sec.get("contents", []):
                if "musicShelfRenderer" in c:
                    sec = c
                    break
                parsed = _parse_list_item(c)
                if parsed:
                    t = parsed["type"]
                    if t == "album":
                        albums.append(parsed)
                    elif t == "artist":
                        artists.append(parsed)
                    elif t == "playlist":
                        playlists.append(parsed)
                    else:
                        songs.append(parsed)
            if "musicShelfRenderer" not in sec:
                continue

        shelf = sec.get("musicShelfRenderer")
        if not shelf:
            continue
        shelf_title = _get_text(shelf.get("title")).lower()
        for raw_item in shelf.get("contents", []):
            parsed = _parse_list_item(raw_item)
            if not parsed:
                continue
            if "song" in shelf_title or "video" in shelf_title:
                parsed["type"] = "song"
                songs.append(parsed)
            elif "album" in shelf_title:
                parsed["type"] = "album"
                albums.append(parsed)
            elif "artist" in shelf_title:
                parsed["type"] = "artist"
                artists.append(parsed)
            elif "playlist" in shelf_title:
                parsed["type"] = "playlist"
                playlists.append(parsed)
            else:
                t = parsed["type"]
                if t == "album":
                    albums.append(parsed)
                elif t == "artist":
                    artists.append(parsed)
                elif t == "playlist":
                    playlists.append(parsed)
                else:
                    songs.append(parsed)

    yt_videos = []
    try:
        yt_videos = search_youtube_web(query)
    except Exception:
        yt_videos = []

    clean_songs = [x for x in songs if _is_high_quality_item(x)][:20]
    clean_albums = [x for x in albums if _is_high_quality_item(x)][:15]
    clean_artists = [x for x in artists if _is_high_quality_item(x)][:12]
    clean_playlists = [x for x in playlists if _is_high_quality_item(x)][:12]
    clean_videos = [x for x in yt_videos if _is_high_quality_item(x)][:16]

    _attach_artwork_proxy(clean_songs, "song")
    _attach_artwork_proxy(clean_albums, "album")
    _attach_artwork_proxy(clean_videos, "song")

    result = {
        "query": query,
        "topResult": top_result,
        "songs": clean_songs,
        "albums": clean_albums,
        "artists": clean_artists,
        "playlists": clean_playlists,
        "youtubeVideos": clean_videos,
    }
    return _cache_set(cache_key, result)


def search_youtube_web(query: str) -> List[Dict[str, Any]]:
    """Search the full YouTube catalog (official audio, covers, live, remixes)."""
    cache_key = f"ytweb:{query}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    payload = {
        "context": {
            "client": {
                "clientName": "WEB",
                "clientVersion": "2.20241120.01.00",
                "hl": "en",
                "gl": "US",
            }
        },
        "query": query,
    }
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        "https://www.youtube.com/youtubei/v1/search?prettyPrint=false",
        data=body,
        headers={
            "Content-Type": "application/json",
            "User-Agent": HEADERS["User-Agent"],
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=8) as resp:
        data = json.loads(resp.read().decode("utf-8"))

    secs = (
        data.get("contents", {})
        .get("twoColumnSearchResultsRenderer", {})
        .get("primaryContents", {})
        .get("sectionListRenderer", {})
        .get("contents", [])
    )
    items = []
    for s in secs:
        for c in s.get("itemSectionRenderer", {}).get("contents", []):
            vr = c.get("videoRenderer")
            if not vr or not vr.get("videoId"):
                continue
            vid = vr["videoId"]
            title = _get_text(vr.get("title"))
            channel = _get_text(vr.get("ownerText")) or _get_text(vr.get("shortBylineText"))
            duration = _get_text(vr.get("lengthText")) or "3:30"
            thumbs = vr.get("thumbnail", {}).get("thumbnails", [])
            artwork = thumbs[-1].get("url", "") if thumbs else f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"
            items.append(
                {
                    "type": "song",
                    "title": title,
                    "artist": channel,
                    "subtitle": f"{channel} · YouTube",
                    "videoId": vid,
                    "browseId": "",
                    "artwork": artwork,
                    "duration": duration,
                    "explicit": False,
                }
            )
    return _cache_set(cache_key, items)


def get_home() -> Dict[str, Any]:
    cached = _cache_get("home")
    if cached is not None:
        return cached

    data = _post("browse", {"browseId": "FEmusic_home"})
    tabs = (
        data.get("contents", {})
        .get("singleColumnBrowseResultsRenderer", {})
        .get("tabs", [])
    )
    sections_raw = []
    if tabs:
        sections_raw = (
            tabs[0]
            .get("tabRenderer", {})
            .get("content", {})
            .get("sectionListRenderer", {})
            .get("contents", [])
        )

    shelves = []
    for sec in sections_raw:
        carousel = sec.get("musicCarouselShelfRenderer")
        if not carousel:
            continue
        header = _get_text(
            carousel.get("header", {})
            .get("musicCarouselShelfBasicHeaderRenderer", {})
            .get("title")
        )
        items = []
        for raw in carousel.get("contents", []):
            parsed = _parse_two_row_item(raw) or _parse_list_item(raw)
            if _is_high_quality_item(parsed):
                items.append(parsed)
        if header and items:
            shelves.append({"title": header, "items": items})

    return _cache_set("home", {"shelves": shelves})


def get_charts() -> Dict[str, Any]:
    cached = _cache_get("charts")
    if cached is not None:
        return cached

    data = _post("browse", {"browseId": "FEmusic_charts"})
    tabs = (
        data.get("contents", {})
        .get("singleColumnBrowseResultsRenderer", {})
        .get("tabs", [])
    )
    sections_raw = []
    if tabs:
        sections_raw = (
            tabs[0]
            .get("tabRenderer", {})
            .get("content", {})
            .get("sectionListRenderer", {})
            .get("contents", [])
        )

    shelves = []
    for sec in sections_raw:
        carousel = sec.get("musicCarouselShelfRenderer")
        if not carousel:
            continue
        header = _get_text(
            carousel.get("header", {})
            .get("musicCarouselShelfBasicHeaderRenderer", {})
            .get("title")
        )
        items = []
        for raw in carousel.get("contents", []):
            parsed = _parse_two_row_item(raw) or _parse_list_item(raw)
            if _is_high_quality_item(parsed):
                items.append(parsed)
        if header and items:
            shelves.append({"title": header, "items": items})

    return _cache_set("charts", {"shelves": shelves})


def get_album(browse_id: str) -> Dict[str, Any]:
    cache_key = f"album:{browse_id}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    data = _post("browse", {"browseId": browse_id})
    two_col = data.get("contents", {}).get("twoColumnBrowseResultsRenderer", {})

    title = ""
    subtitle = ""
    second_subtitle = ""
    artwork = ""
    tracks = []

    if two_col:
        tabs = two_col.get("tabs", [])
        if tabs:
            sec_list = (
                tabs[0]
                .get("tabRenderer", {})
                .get("content", {})
                .get("sectionListRenderer", {})
                .get("contents", [])
            )
            for s in sec_list:
                hdr = s.get("musicResponsiveHeaderRenderer")
                if hdr:
                    title = _get_text(hdr.get("title"))
                    subtitle = _get_text(hdr.get("subtitle"))
                    second_subtitle = _get_text(hdr.get("secondSubtitle"))
                    thumbs = (
                        hdr.get("thumbnail", {})
                        .get("musicThumbnailRenderer", {})
                        .get("thumbnail", {})
                        .get("thumbnails", [])
                    )
                    artwork = _best_thumb(thumbs, 800)

        sec_col = (
            two_col.get("secondaryContents", {})
            .get("sectionListRenderer", {})
            .get("contents", [])
        )
        for s in sec_col:
            shelf = s.get("musicShelfRenderer") or s.get("musicPlaylistShelfRenderer")
            if not shelf:
                continue
            for idx, raw in enumerate(shelf.get("contents", []), 1):
                parsed = _parse_list_item(raw)
                if parsed:
                    if not parsed["artwork"]:
                        parsed["artwork"] = artwork
                    if not parsed["artist"] and subtitle:
                        parsed["artist"] = subtitle.split("•")[-1].strip()
                    parsed["trackNumber"] = idx
                    tracks.append(parsed)

    artist_name = subtitle.split("•")[-1].strip() if "•" in subtitle else subtitle
    year = ""
    for part in subtitle.split("•"):
        p = part.strip()
        if p.isdigit() and len(p) == 4:
            year = p

    result = {
        "browseId": browse_id,
        "title": title or "Album",
        "artist": artist_name,
        "subtitle": subtitle,
        "secondSubtitle": second_subtitle,
        "year": year,
        "artwork": artwork,
        "tracks": tracks,
    }
    return _cache_set(cache_key, result)


def get_playlist(browse_id: str) -> Dict[str, Any]:
    if not browse_id.startswith("VL") and not browse_id.startswith("RD"):
        browse_id = f"VL{browse_id}"
    return get_album(browse_id)


def get_artist(browse_id: str) -> Dict[str, Any]:
    cache_key = f"artist:{browse_id}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    data = _post("browse", {"browseId": browse_id})
    header = data.get("header", {}).get("musicImmersiveHeaderRenderer") or data.get(
        "header", {}
    ).get("musicVisualHeaderRenderer", {})

    name = _get_text(header.get("title"))
    description = _get_text(header.get("description"))
    subs = _get_text(
        header.get("subscriptionButton", {})
        .get("subscribeButtonRenderer", {})
        .get("subscriberCountText")
    )
    thumbs = (
        header.get("thumbnail", {})
        .get("musicThumbnailRenderer", {})
        .get("thumbnail", {})
        .get("thumbnails", [])
    )
    artwork = _best_thumb(thumbs, 1000)

    tabs = (
        data.get("contents", {})
        .get("singleColumnBrowseResultsRenderer", {})
        .get("tabs", [])
    )
    sections = []
    if tabs:
        sections = (
            tabs[0]
            .get("tabRenderer", {})
            .get("content", {})
            .get("sectionListRenderer", {})
            .get("contents", [])
        )

    songs, albums, singles, related = [], [], [], []
    for sec in sections:
        shelf = sec.get("musicShelfRenderer")
        if shelf:
            for raw in shelf.get("contents", []):
                p = _parse_list_item(raw)
                if p:
                    songs.append(p)
        carousel = sec.get("musicCarouselShelfRenderer")
        if carousel:
            hdr = _get_text(
                carousel.get("header", {})
                .get("musicCarouselShelfBasicHeaderRenderer", {})
                .get("title")
            ).lower()
            items = []
            for raw in carousel.get("contents", []):
                p = _parse_two_row_item(raw)
                if p:
                    items.append(p)
            if "album" in hdr:
                albums.extend(items)
            elif "single" in hdr:
                singles.extend(items)
            elif "fans might also like" in hdr or "related" in hdr:
                related.extend(items)

    result = {
        "browseId": browse_id,
        "name": name or "Artist",
        "description": description,
        "subscribers": subs,
        "artwork": artwork,
        "songs": songs[:15],
        "albums": albums,
        "singles": singles,
        "related": related,
    }
    return _cache_set(cache_key, result)


def get_up_next(video_id: str) -> List[Dict[str, Any]]:
    cache_key = f"upnext:{video_id}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    data = _post("next", {"videoId": video_id, "isAudioOnly": True})
    tabs = (
        data.get("contents", {})
        .get("singleColumnMusicWatchNextResultsRenderer", {})
        .get("tabbedRenderer", {})
        .get("watchNextTabbedResultsRenderer", {})
        .get("tabs", [])
    )
    tracks = []
    if tabs:
        contents = (
            tabs[0]
            .get("tabRenderer", {})
            .get("content", {})
            .get("musicQueueRenderer", {})
            .get("content", {})
            .get("playlistPanelRenderer", {})
            .get("contents", [])
        )
        for item in contents:
            p = item.get("playlistPanelVideoRenderer")
            if not p:
                continue
            vid = p.get("videoId", "")
            title = _get_text(p.get("title"))
            byline = _get_text(p.get("longBylineText"))
            duration = _get_text(p.get("lengthText"))
            thumbs = p.get("thumbnail", {}).get("thumbnails", [])
            if vid and title:
                tracks.append(
                    {
                        "type": "song",
                        "videoId": vid,
                        "title": title,
                        "artist": byline.split("•")[0].strip(),
                        "subtitle": byline,
                        "duration": duration or "3:30",
                        "artwork": _best_thumb(thumbs, 544),
                    }
                )
    return _cache_set(cache_key, tracks)


def _parse_lrc(lrc_text: str) -> List[Dict[str, Any]]:
    lines = []
    pattern = re.compile(r"\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)")
    for raw in (lrc_text or "").splitlines():
        m = pattern.match(raw.strip())
        if not m:
            continue
        mins = int(m.group(1))
        secs = float(m.group(2))
        txt = m.group(3).strip()
        if txt:
            lines.append({"time": round(mins * 60 + secs, 2), "text": txt})
    return lines


def get_lyrics(video_id: str, title: str = "", artist: str = "") -> Dict[str, Any]:
    clean_title = re.sub(r"\s*[\(\[].*?[\)\]]", "", title or "").strip()
    clean_artist = (artist or "").split("•")[0].split(",")[0].strip()
    cache_key = f"lyrics:{video_id}:{clean_title.lower()}:{clean_artist.lower()}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    # 1. Try synced LRC lyrics via lrclib.net
    if clean_title:
        try:
            q_params = urllib.parse.urlencode(
                {"track_name": clean_title, "artist_name": clean_artist}
            )
            req = urllib.request.Request(
                f"https://lrclib.net/api/search?{q_params}",
                headers={"User-Agent": "MusicApp/1.0"},
            )
            with urllib.request.urlopen(req, timeout=5) as resp:
                hits = json.loads(resp.read().decode("utf-8"))
            if not hits and clean_artist:
                q_fallback = urllib.parse.urlencode({"q": f"{clean_title} {clean_artist}"})
                req2 = urllib.request.Request(
                    f"https://lrclib.net/api/search?{q_fallback}",
                    headers={"User-Agent": "MusicApp/1.0"},
                )
                with urllib.request.urlopen(req2, timeout=5) as resp2:
                    hits = json.loads(resp2.read().decode("utf-8"))
            if isinstance(hits, list) and hits:
                def _score_hit(h: Dict[str, Any]) -> tuple:
                    ht = (h.get("trackName") or "").lower().strip()
                    ha = (h.get("artistName") or "").lower().strip()
                    exact_t = 1 if ht == clean_title.lower() else 0
                    exact_a = 1 if (clean_artist.lower() in ha or ha in clean_artist.lower()) else 0
                    has_sync = 1 if h.get("syncedLyrics") else 0
                    not_remix = 0 if any(w in ht for w in ("remix", "live", "karaoke", "cover", "sped up")) else 1
                    return (exact_t, exact_a, not_remix, has_sync)

                hits_sorted = sorted(hits, key=_score_hit, reverse=True)
                best = hits_sorted[0]
                if best.get("syncedLyrics"):
                    parsed = _parse_lrc(best["syncedLyrics"])
                    if parsed:
                        return _cache_set(
                            cache_key,
                            {
                                "synced": True,
                                "lines": parsed,
                                "lyrics": "",
                                "source": "Synced Lyrics",
                            },
                        )
                if best.get("plainLyrics"):
                    return _cache_set(
                        cache_key,
                        {
                            "synced": False,
                            "lines": [],
                            "lyrics": best["plainLyrics"],
                            "source": "Lyrics",
                        },
                    )
        except Exception:
            pass

    # 2. Fallback to YouTube Music untimed lyrics
    if not video_id:
        return _cache_set(cache_key, {"synced": False, "lines": [], "lyrics": "", "source": ""})

    data = _post("next", {"videoId": video_id, "isAudioOnly": True})
    tabs = (
        data.get("contents", {})
        .get("singleColumnMusicWatchNextResultsRenderer", {})
        .get("tabbedRenderer", {})
        .get("watchNextTabbedResultsRenderer", {})
        .get("tabs", [])
    )
    lyrics_browse_id = ""
    if len(tabs) > 1:
        lyrics_browse_id = (
            tabs[1]
            .get("tabRenderer", {})
            .get("endpoint", {})
            .get("browseEndpoint", {})
            .get("browseId", "")
        )

    if not lyrics_browse_id:
        return _cache_set(cache_key, {"synced": False, "lines": [], "lyrics": "", "source": ""})

    browse_data = _post("browse", {"browseId": lyrics_browse_id})
    sec = (
        browse_data.get("contents", {})
        .get("sectionListRenderer", {})
        .get("contents", [])
    )
    lyrics_text = ""
    source = ""
    for s in sec:
        lr = s.get("musicDescriptionShelfRenderer")
        if lr:
            lyrics_text = _get_text(lr.get("description"))
            source = _get_text(lr.get("footer"))
            break

    return _cache_set(
        cache_key,
        {"synced": False, "lines": [], "lyrics": lyrics_text, "source": source},
    )


def get_preview_audio(title: str, artist: str = "") -> Dict[str, Any]:
    """Resolve a reliable AAC previewUrl via iTunes Search API as fallback."""
    clean_title = re.sub(r"\s*[\(\[].*?[\)\]]", "", title or "").strip()
    clean_artist = (artist or "").split("•")[0].split(",")[0].strip()
    q = f"{clean_title} {clean_artist}".strip()
    if not q:
        return {"url": ""}
    cache_key = f"preview:{q.lower()}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached
    try:
        url = f"https://itunes.apple.com/search?term={urllib.parse.quote(q)}&entity=song&limit=1"
        req = urllib.request.Request(url, headers={"User-Agent": HEADERS["User-Agent"]})
        with urllib.request.urlopen(req, timeout=5) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        results = data.get("results", [])
        if results and results[0].get("previewUrl"):
            return _cache_set(cache_key, {"url": results[0]["previewUrl"]})
    except Exception:
        pass
    return {"url": ""}


def _find_yt_dlp() -> str:
    base = os.path.dirname(os.path.abspath(__file__))
    for name in ("yt-dlp_macos", "yt-dlp"):
        p = os.path.join(base, ".venv", "bin", name)
        if os.path.isfile(p):
            return p
    return "yt-dlp"


def ensure_media_cached(video_id: str, video: bool = False) -> Optional[tuple]:
    """Download full-length ad-free audio/video to local cache via yt-dlp_macos android_sdkless."""
    cache_dir = "/tmp/ytm_media_cache"
    os.makedirs(cache_dir, exist_ok=True)
    suffix = "v" if video else "a"
    cache_file = os.path.join(cache_dir, f"{video_id}_{suffix}.bin")
    meta_file = cache_file + ".meta"

    if os.path.isfile(cache_file) and os.path.getsize(cache_file) > 10000 and os.path.isfile(meta_file):
        with open(meta_file, "r", encoding="utf-8") as mf:
            return cache_file, (mf.read().strip() or ("video/mp4" if video else "audio/webm"))

    yt_dlp_bin = _find_yt_dlp()
    tmp_file = os.path.join(cache_dir, f"{video_id}_{suffix}.tmp.{os.getpid()}")
    fmt = "b[ext=mp4]/b" if video else "ba[acodec=opus]/ba[ext=m4a]/ba/b"
    for client in ("android_sdkless", "mediaconnect"):
        try:
            proc = subprocess.run(
                [
                    yt_dlp_bin,
                    "--extractor-args",
                    f"youtube:player_client={client}",
                    "-f",
                    fmt,
                    "--no-warnings",
                    "--no-part",
                    "--force-overwrites",
                    "-o",
                    tmp_file,
                    f"https://www.youtube.com/watch?v={video_id}",
                ],
                capture_output=True,
                text=True,
                timeout=25,
            )
            if proc.returncode == 0 and os.path.isfile(tmp_file) and os.path.getsize(tmp_file) > 10000:
                with open(tmp_file, "rb") as f:
                    head = f.read(16)
                if head.startswith(b"\x1a\x45\xdf\xa3"):
                    ctype = "video/webm" if video else "audio/webm"
                else:
                    ctype = "video/mp4" if video else "audio/mp4"
                os.replace(tmp_file, cache_file)
                with open(meta_file, "w", encoding="utf-8") as mf:
                    mf.write(ctype)
                return cache_file, ctype
        except Exception:
            pass
    if os.path.exists(tmp_file):
        try:
            os.remove(tmp_file)
        except OSError:
            pass
    return None


def get_audio_stream(video_id: str) -> Dict[str, Any]:
    """Resolve an ad-free audio/media stream URL via local yt-dlp android_sdkless client."""
    cache_key = f"stream:{video_id}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    yt_dlp_bin = _find_yt_dlp()

    try:
        proc = subprocess.run(
            [
                yt_dlp_bin,
                "--extractor-args",
                "youtube:player_client=android_sdkless,android_vr",
                "-f",
                "ba/b",
                "--no-warnings",
                "-g",
                f"https://www.youtube.com/watch?v={video_id}",
            ],
            capture_output=True,
            text=True,
            timeout=15,
        )
        stream_url = (proc.stdout or "").strip().splitlines()[0] if proc.stdout else ""
        if stream_url.startswith("http"):
            return _cache_set(
                cache_key,
                {
                    "url": stream_url,
                    "mimeType": "audio/mp4",
                    "adFree": True,
                },
            )
    except Exception:
        pass

    return {"url": "", "adFree": False}


def get_video_stream(video_id: str) -> Dict[str, Any]:
    """Resolve an ad-free combined MP4 video+audio stream URL via yt-dlp android client."""
    cache_key = f"video:{video_id}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    yt_dlp_bin = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".venv", "bin", "yt-dlp")
    if not os.path.isfile(yt_dlp_bin):
        yt_dlp_bin = "yt-dlp"

    try:
        proc = subprocess.run(
            [
                yt_dlp_bin,
                "--extractor-args",
                "youtube:player_client=android_vr,android",
                "-f",
                "b[ext=mp4]/b",
                "--no-warnings",
                "-g",
                f"https://www.youtube.com/watch?v={video_id}",
            ],
            capture_output=True,
            text=True,
            timeout=15,
        )
        stream_url = (proc.stdout or "").strip().splitlines()[0] if proc.stdout else ""
        if stream_url.startswith("http"):
            return _cache_set(
                cache_key,
                {
                    "url": stream_url,
                    "mimeType": "video/mp4",
                    "adFree": True,
                },
            )
    except Exception:
        pass

    return {"url": "", "adFree": False}

