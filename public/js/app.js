/**
 * Apple Music Free (YouTube Music Edition) - Main Application Controller & Views
 */

const App = (() => {
  const STORAGE_KEY = "apple_music_ytm_v1";

  const defaultStore = {
    theme: "light",
    vizMode: 0,
    favorites: [],
    savedAlbums: [
      "alb-eminem-show",
      "alb-eminem-mmlp",
      "alb-biggie-ready",
      "alb-biggie-life",
      "alb-queen-opera",
      "alb-queen-news",
      "alb-queen-game",
      "alb-lp-hybrid",
      "alb-lp-meteora",
      "alb-2pac-alleyez",
      "alb-nirvana-nevermind",
      "alb-dre-2001",
      "alb-coldplay-rush",
      "alb-coldplay-viva",
      "alb-u2-joshua",
      "alb-u2-achtung",
      "alb-enrique-euphoria",
      "alb-pitbull-planet",
      "alb-aha-hunting",
      "alb-tears-chair",
      "alb-mj-thriller",
      "alb-after-hours",
      "alb-ram",
      "alb-future-nostalgia",
    ],
    recentlyPlayed: [],
    playlists: [
      {
        id: "pl-chill-mix",
        name: "Late Night Vibes",
        description: "Curated synth-pop, R&B, and electronic tracks",
        tracks: [],
      },
    ],
  };

  let store = loadStore();
  let navHistory = [];
  let navIndex = -1;
  let currentRoute = { view: "home", param: null };
  let drawerMode = null; // null | 'queue' | 'lyrics'
  let fsTabMode = "lyrics"; // 'lyrics' | 'queue'
  let activeLyrics = { videoId: "", synced: false, lines: [], source: "", lastActiveIdx: -1 };
  let searchDebounce = null;
  let liveHomeShelves = null;
  let liveChartsShelves = null;

  function upgradeCachedArtwork(tracks) {
    if (!Array.isArray(tracks)) return [];
    const catalogTracks = Catalog.getAllTracks();
    return tracks.map((t) => {
      if (t.artwork && t.artwork.includes("i.ytimg.com")) {
        const match = catalogTracks.find(
          (c) => (c.videoId && c.videoId === t.videoId) || c.title.toLowerCase() === (t.title || "").toLowerCase()
        );
        if (match?.artwork) return { ...t, artwork: match.artwork };
      }
      return t;
    });
  }

  function loadStore() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const mergedSaved = Array.from(
          new Set([...(parsed.savedAlbums || []), ...defaultStore.savedAlbums])
        );
        return {
          ...defaultStore,
          ...parsed,
          savedAlbums: mergedSaved,
          recentlyPlayed: upgradeCachedArtwork(parsed.recentlyPlayed),
          favorites: upgradeCachedArtwork(parsed.favorites),
        };
      }
    } catch (_) {}
    return { ...defaultStore };
  }

  function saveStore() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    } catch (_) {}
  }

  function esc(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function toast(msg) {
    const c = document.getElementById("toastContainer");
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    c.appendChild(el);
    setTimeout(() => el.remove(), 2600);
  }

  function isFavorite(track) {
    if (!track) return false;
    return store.favorites.some(
      (f) => (f.videoId && f.videoId === track.videoId) || f.title === track.title
    );
  }

  function toggleFavorite(track) {
    if (!track) return;
    const idx = store.favorites.findIndex(
      (f) => (f.videoId && f.videoId === track.videoId) || f.title === track.title
    );
    if (idx >= 0) {
      store.favorites.splice(idx, 1);
      toast("Removed from Favorites");
    } else {
      store.favorites.unshift(track);
      toast("Added to Favorites");
    }
    saveStore();
    updateChrome(Player.getSnapshot());
    if (currentRoute.view === "favorites") renderCurrentView();
  }

  function isAlbumSaved(albumId) {
    return store.savedAlbums.includes(albumId);
  }

  function toggleSaveAlbum(albumId) {
    if (!albumId) return;
    const idx = store.savedAlbums.indexOf(albumId);
    if (idx >= 0) {
      store.savedAlbums.splice(idx, 1);
      toast("Removed from Library");
    } else {
      store.savedAlbums.unshift(albumId);
      toast("Added to Library");
    }
    saveStore();
    renderCurrentView();
  }

  function recordRecentlyPlayed(track) {
    if (!track) return;
    store.recentlyPlayed = [
      track,
      ...store.recentlyPlayed.filter(
        (t) => !(t.videoId && t.videoId === track.videoId) && t.title !== track.title
      ),
    ].slice(0, 24);
    saveStore();
  }

  function clearRecentlyPlayed() {
    store.recentlyPlayed = [];
    saveStore();
    toast("Cleared Recently Played");
    renderCurrentView();
  }

  function removeRecentlyPlayed(idx) {
    store.recentlyPlayed.splice(idx, 1);
    saveStore();
    renderCurrentView();
  }

  /* ---------------- Beat-Reactive Header Visualizer ---------------- */
  const VIZ_MODES = ["Segmented", "Dot Matrix", "Cubes", "Aurora", "Silk Wave"];
  let vizRafId = null;
  const vizBins = new Float32Array(40);
  const vizPeaks = new Float32Array(40);
  let vizPhase = 0;

  function renderHeaderVisualizerHtml() {
    const modeName = VIZ_MODES[store.vizMode || 0] || "Segmented";
    return `
      <div class="header-viz-pill" id="headerVizPill" title="Visualizer: ${esc(modeName)}">
        <button type="button" class="viz-chevron-btn" onclick="App.cycleVizMode(-1)" aria-label="Previous visualizer style" title="Previous style">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" width="12" height="12"><polyline points="15 18 9 12 15 6"/></svg>
        </button>
        <canvas id="headerVizCanvas" class="header-viz-canvas" aria-label="Music level visualizer (${esc(modeName)})"></canvas>
        <button type="button" class="viz-chevron-btn" onclick="App.cycleVizMode(1)" aria-label="Next visualizer style" title="Next style">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" width="12" height="12"><polyline points="9 18 15 12 9 6"/></svg>
        </button>
      </div>
    `;
  }

  function cycleVizMode(delta) {
    const cur = store.vizMode || 0;
    store.vizMode = (cur + delta + VIZ_MODES.length) % VIZ_MODES.length;
    saveStore();
    const pill = document.getElementById("headerVizPill");
    const canvas = document.getElementById("headerVizCanvas");
    if (pill) pill.title = `Visualizer: ${VIZ_MODES[store.vizMode]}`;
    if (canvas) canvas.setAttribute("aria-label", `Music level visualizer (${VIZ_MODES[store.vizMode]})`);
  }

  function startVisualizerLoop() {
    if (vizRafId) return;
    const draw = () => {
      vizRafId = requestAnimationFrame(draw);
      const canvas = document.getElementById("headerVizCanvas");
      if (!canvas) return;
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth || 168;
      const h = canvas.clientHeight || 34;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const ctx = canvas.getContext("2d");
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const snap = Player.getSnapshot();
      const fft = Player.getFrequencyData();
      const cs = getComputedStyle(document.documentElement);
      const accent = cs.getPropertyValue("--accent").trim() || "#c80019";
      const isDark = store.theme === "dark";
      const inactiveCol = isDark ? "rgba(255,255,255,0.12)" : "rgba(0,0,0,0.09)";

      vizPhase += snap.isPlaying ? 0.085 : 0.015;
      const count = 40;

      for (let i = 0; i < count; i++) {
        let target = 0.08;
        if (snap.isPlaying) {
          if (fft && fft.length > 0) {
            const binIdx = Math.min(fft.length - 1, Math.floor((i / count) * (fft.length * 0.78)));
            target = Math.max(0.12, Math.min(1, fft[binIdx] / 225));
          } else {
            const beat = Math.abs(Math.sin(vizPhase * 1.4 + i * 0.42));
            const sub = Math.abs(Math.cos(vizPhase * 0.9 - i * 0.28));
            target = 0.16 + 0.78 * (beat * 0.65 + sub * 0.35);
          }
        }
        vizBins[i] += (target - vizBins[i]) * (snap.isPlaying ? 0.32 : 0.12);
        if (vizBins[i] > vizPeaks[i]) vizPeaks[i] = vizBins[i];
        else vizPeaks[i] = Math.max(vizBins[i], vizPeaks[i] - 0.012);
      }

      const mode = (store.vizMode || 0) % VIZ_MODES.length;
      const dynCols = Math.max(12, Math.min(36, Math.floor(w / 12)));

      if (mode === 0) {
        // Segmented Bars (Coral-Orange -> Rose -> Violet)
        const grad = ctx.createLinearGradient(0, h, 0, 0);
        grad.addColorStop(0, isDark ? "#fb923c" : "#ea580c");
        grad.addColorStop(0.52, isDark ? "#ff375f" : "#e11d48");
        grad.addColorStop(1, isDark ? "#c084fc" : "#9333ea");
        const cols = dynCols;
        const rows = 6;
        const gapX = 3;
        const gapY = 2;
        const bw = (w - gapX * (cols - 1)) / cols;
        const bh = (h - gapY * (rows - 1)) / rows;
        for (let c = 0; c < cols; c++) {
          const lit = Math.round(vizBins[c] * rows);
          for (let r = 0; r < rows; r++) {
            const y = h - (r + 1) * bh - r * gapY;
            ctx.fillStyle = r < lit ? grad : inactiveCol;
            ctx.beginPath();
            ctx.roundRect(c * (bw + gapX), y, bw, bh, 1.5);
            ctx.fill();
          }
        }
      } else if (mode === 1) {
        // Dot Matrix (Teal -> Electric Blue -> Indigo)
        const grad = ctx.createLinearGradient(0, h, 0, 0);
        grad.addColorStop(0, isDark ? "#2dd4bf" : "#0d9488");
        grad.addColorStop(0.55, isDark ? "#38bdf8" : "#0284c7");
        grad.addColorStop(1, isDark ? "#818cf8" : "#4f46e5");
        const cols = dynCols;
        const rows = 6;
        const stepX = w / cols;
        const stepY = h / rows;
        const rad = Math.min(stepX, stepY) * 0.32;
        for (let c = 0; c < cols; c++) {
          const lit = Math.round(vizBins[c] * rows);
          for (let r = 0; r < rows; r++) {
            const cx = c * stepX + stepX / 2;
            const cy = h - (r * stepY + stepY / 2);
            ctx.fillStyle = r < lit ? grad : inactiveCol;
            ctx.beginPath();
            ctx.arc(cx, cy, rad, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else if (mode === 2) {
        // Cube Bars (Stacked beveled cubes + floating moving top plate)
        const grad = ctx.createLinearGradient(0, h, 0, 0);
        grad.addColorStop(0, isDark ? "#f472b6" : "#be185d");
        grad.addColorStop(0.55, isDark ? "#fb7185" : "#e11d48");
        grad.addColorStop(1, isDark ? "#fbbf24" : "#d97706");
        const cols = dynCols;
        const rows = 6;
        const gapX = 3;
        const gapY = 2;
        const cw = (w - gapX * (cols - 1)) / cols;
        const ch = (h - gapY * (rows - 1)) / rows;
        for (let c = 0; c < cols; c++) {
          const x = c * (cw + gapX);
          const lit = Math.round(vizBins[c] * rows);
          for (let r = 0; r < rows; r++) {
            const y = h - (r + 1) * ch - r * gapY;
            if (r < lit) {
              ctx.fillStyle = grad;
              ctx.beginPath();
              ctx.roundRect(x, y, cw, ch, 1.8);
              ctx.fill();
              ctx.fillStyle = "rgba(255,255,255,0.28)";
              ctx.fillRect(x + 1, y, cw - 2, 1);
            } else {
              ctx.fillStyle = inactiveCol;
              ctx.beginPath();
              ctx.roundRect(x, y, cw, ch, 1.8);
              ctx.fill();
            }
          }
          const peakRow = Math.min(rows - 1, Math.max(lit, Math.round(vizPeaks[c] * (rows - 1))));
          const py = h - (peakRow + 1) * ch - peakRow * gapY;
          ctx.fillStyle = isDark ? "#fde047" : "#b45309";
          ctx.beginPath();
          ctx.roundRect(x, Math.max(0, py - 2), cw, 2.2, 1);
          ctx.fill();
        }
      } else if (mode === 3) {
        // Aurora Mirror (Dual-symmetric glowing rounded capsules)
        const auroraGrad = ctx.createLinearGradient(0, 0, w, 0);
        auroraGrad.addColorStop(0, isDark ? "#38bdf8" : "#0284c7");
        auroraGrad.addColorStop(0.5, isDark ? "#a78bfa" : "#6d28d9");
        auroraGrad.addColorStop(1, isDark ? "#fb7185" : "#e11d48");
        const cols = dynCols;
        const gap = 3;
        const bw = (w - gap * (cols - 1)) / cols;
        const midY = h / 2;
        ctx.fillStyle = auroraGrad;
        for (let c = 0; c < cols; c++) {
          const bh = Math.max(4, vizBins[c] * (h - 4));
          ctx.beginPath();
          ctx.roundRect(c * (bw + gap), midY - bh / 2, bw, bh, bw / 2);
          ctx.fill();
        }
      } else {
        // Silk Wave (Emerald -> Sky Blue -> Violet)
        const waveGrad = ctx.createLinearGradient(0, 0, w, 0);
        waveGrad.addColorStop(0, isDark ? "#34d399" : "#059669");
        waveGrad.addColorStop(0.5, isDark ? "#38bdf8" : "#0284c7");
        waveGrad.addColorStop(1, isDark ? "#a78bfa" : "#6d28d9");
        const amp = snap.isPlaying
          ? 0.25 + 0.75 * (vizBins.reduce((a, b) => a + b, 0) / count)
          : 0.16;
        const strands = 5;
        for (let s = 0; s < strands; s++) {
          ctx.beginPath();
          ctx.strokeStyle = waveGrad;
          ctx.globalAlpha = (isDark ? 0.26 : 0.46) + (s / strands) * (isDark ? 0.64 : 0.5);
          ctx.lineWidth = isDark ? 1.25 : 1.55;
          for (let x = 0; x <= w; x += 4) {
            const norm = x / w;
            const env = Math.sin(norm * Math.PI);
            const y =
              h / 2 +
              Math.sin(norm * 8 + vizPhase * (1.2 + s * 0.15) + s * 0.65) *
                (h * 0.42 * amp * env);
            if (x === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
    };
    vizRafId = requestAnimationFrame(draw);
  }

  /* ---------------- Navigation ---------------- */
  function navigate(view, param = null, push = true) {
    currentRoute = { view, param };
    if (push) {
      navHistory = navHistory.slice(0, navIndex + 1);
      navHistory.push({ view, param });
      navIndex = navHistory.length - 1;
    }
    updateNavUI();
    const main = document.getElementById("mainContent");
    if (main) {
      main.classList.remove("view-animate");
      void main.offsetWidth;
      main.classList.add("view-animate");
    }
    renderCurrentView();
    document.getElementById("sidebar").classList.remove("open");
    document.getElementById("sidebarBackdrop")?.classList.add("hidden");
  }

  function goBack() {
    if (navIndex > 0) {
      navIndex -= 1;
      const r = navHistory[navIndex];
      navigate(r.view, r.param, false);
    }
  }

  function goForward() {
    if (navIndex + 1 < navHistory.length) {
      navIndex += 1;
      const r = navHistory[navIndex];
      navigate(r.view, r.param, false);
    }
  }

  function updateNavUI() {
    document.getElementById("navBackBtn").disabled = navIndex <= 0;
    document.getElementById("navForwardBtn").disabled = navIndex >= navHistory.length - 1;
    document.querySelectorAll(".nav-item").forEach((el) => {
      const r = el.dataset.route;
      const plId = el.dataset.playlistId;
      const active =
        (r && r === currentRoute.view) ||
        (plId && currentRoute.view === "playlist-detail" && currentRoute.param === plId);
      el.classList.toggle("active", Boolean(active));
    });
    const isLibRoute =
      currentRoute.view.startsWith("library-") ||
      currentRoute.view === "playlists" ||
      currentRoute.view === "playlist-detail" ||
      currentRoute.view === "favorites";
    document.querySelectorAll(".ios-tab").forEach((tab) => {
      const r = tab.dataset.iosRoute;
      const active = r === currentRoute.view || (r === "library-hub" && isLibRoute);
      tab.classList.toggle("active", active);
    });
  }

  function renderSidebarPlaylists() {
    const host = document.getElementById("sidebarUserPlaylists");
    host.innerHTML = store.playlists
      .map(
        (pl) => `
      <button class="nav-item" data-playlist-id="${esc(pl.id)}" onclick="App.navigate('playlist-detail', '${esc(pl.id)}')">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h11M3 10h11M3 14h7"/><path d="M16 18V8l5-1.5V16"/><circle cx="14" cy="18" r="2"/><circle cx="19" cy="16" r="2"/></svg>
        <span>${esc(pl.name)}</span>
      </button>
    `
      )
      .join("");
    updateNavUI();
  }

  /* ---------------- Shared Card & Track Renderers ---------------- */
  function renderMediaCard(item) {
    const isArtist = item.type === "artist";
    const clickAction =
      item.type === "artist"
        ? `App.navigate('artist', '${esc(item.browseId || item.localId || item.title)}')`
        : item.type === "playlist"
        ? `App.navigate('ytm-playlist', '${esc(item.browseId || item.id)}')`
        : item.type === "song" && item.videoId && !item.browseId
        ? `App.playSingle(${JSON.stringify(item).replace(/"/g, "&quot;")})`
        : `App.navigate('album', '${esc(item.browseId || item.id)}')`;

    const playAction =
      item.type === "song" && item.videoId
        ? `event.stopPropagation(); App.playSingle(${JSON.stringify(item).replace(/"/g, "&quot;")})`
        : item.browseId || item.id
        ? `event.stopPropagation(); App.playAlbumById('${esc(item.browseId || item.id)}', '${esc(item.type || "album")}')`
        : clickAction;

    return `
      <div class="media-card ${isArtist ? "artist-card" : ""}" onclick="${clickAction}">
        <div class="media-art-box ${isArtist ? "round" : ""}">
          <img src="${esc(item.artwork)}" alt="${esc(item.title)}" loading="lazy" onerror="this.src='data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 200 200%22%3E%3Crect width=%22200%22 height=%22200%22 fill=%22%232c2c2e%22/%3E%3C/svg%3E'" />
        </div>
        <div class="media-title">${esc(item.title || item.name)}</div>
        <div class="media-subtitle">${esc(item.artist || item.subtitle || (isArtist ? "Artist" : ""))}</div>
      </div>
    `;
  }

  function renderTrackRows(tracks, contextId = "list", showAlbum = true) {
    window.__trackContexts = window.__trackContexts || {};
    window.__trackContexts[contextId] = tracks;
    const snap = Player.getSnapshot();
    const curVid = snap.currentTrack?.videoId;
    const curTitle = snap.currentTrack?.title;

    return `
      <div class="track-list">
        ${tracks
          .map((t, i) => {
            const isPlaying = (t.videoId && t.videoId === curVid) || t.title === curTitle;
            const fav = isFavorite(t);
            return `
            <div class="track-row ${isPlaying ? "playing" : ""}" data-vid="${esc(t.videoId || "")}" data-title="${esc(t.title)}" ondblclick="App.playFromContext('${esc(contextId)}', ${i})">
              <div class="track-num" onclick="App.playFromContext('${esc(contextId)}', ${i})" style="cursor:pointer">
                ${isPlaying && snap.isPlaying ? "▶" : i + 1}
              </div>
              <img class="track-thumb" src="${esc(t.artwork)}" alt="" loading="lazy" onclick="App.playFromContext('${esc(contextId)}', ${i})" style="cursor:pointer" />
              <div class="track-main" onclick="App.playFromContext('${esc(contextId)}', ${i})" style="cursor:pointer">
                <div class="track-name">
                  <span>${esc(t.title)}</span>
                  ${t.explicit ? '<span class="explicit-tag">E</span>' : ""}
                </div>
                <div class="track-artist-sub">${esc(t.artist)}</div>
              </div>
              ${showAlbum ? `<div class="track-album-col">${esc(t.album?.title || t.album || "")}</div>` : `<div class="track-album-col"></div>`}
              <div class="track-duration">${esc(t.duration || "3:30")}</div>
              <div class="track-actions">
                <button class="icon-btn-xs" title="Favorite" aria-label="Favorite" onclick="App.toggleFavFromContext('${esc(contextId)}', ${i})" style="${fav ? "color:var(--accent)" : ""}">
                  <svg viewBox="0 0 24 24" fill="${fav ? "currentColor" : "none"}" stroke="currentColor" stroke-width="1.9" width="14" height="14"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
                </button>
                <button class="icon-btn-xs" title="Add to Playlist" aria-label="Add to Playlist" onclick="App.openAddToPlaylistModal('${esc(contextId)}', ${i})">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                </button>
                <button class="icon-btn-xs" title="Play Next" aria-label="Play Next" onclick="App.queueNextFromContext('${esc(contextId)}', ${i})">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" width="14" height="14"><polygon points="5 4 15 12 5 20 5 4" fill="currentColor" stroke="none"/><line x1="19" y1="5" x2="19" y2="19"/></svg>
                </button>
              </div>
            </div>
          `;
          })
          .join("")}
      </div>
    `;
  }

  /* ---------------- Screens ---------------- */
  async function renderCurrentView() {
    const main = document.getElementById("mainContent");
    const { view, param } = currentRoute;

    if (view === "home") {
      await renderHome(main);
    } else if (view === "browse") {
      await renderBrowse(main);
    } else if (view === "radio") {
      renderRadio(main);
    } else if (view === "search") {
      await renderSearch(main, param || "");
    } else if (view === "album" || view === "ytm-playlist") {
      await renderAlbumDetail(main, param, view === "ytm-playlist");
    } else if (view === "artist") {
      await renderArtistDetail(main, param);
    } else if (view === "library-hub") {
      renderLibraryHub(main);
    } else if (view === "library-recent") {
      renderLibraryRecent(main);
    } else if (view === "library-artists") {
      renderLibraryArtists(main);
    } else if (view === "library-albums") {
      renderLibraryAlbums(main);
    } else if (view === "library-songs") {
      renderLibrarySongs(main);
    } else if (view === "playlists") {
      renderPlaylistsView(main);
    } else if (view === "playlist-detail") {
      renderPlaylistDetail(main, param);
    } else if (view === "favorites") {
      renderFavoritesView(main);
    }
    main.scrollTop = 0;
  }

  async function renderHome(main) {
    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Home</h1>
          <p class="page-subtitle">Curated picks & trending releases</p>
        </div>
        ${renderHeaderVisualizerHtml()}
      </div>

      <section class="section-block">
        <div class="section-header"><h2 class="section-title">Top Picks for You</h2></div>
        <div class="hero-row">
          ${Catalog.CURATED_HEROES.map(
            (h) => `
            <div class="hero-card" onclick="App.navigate('album', '${esc(h.albumId)}')">
              <div class="hero-card-top">
                <div class="hero-card-eyebrow">${esc(h.eyebrow)}</div>
                <div class="hero-card-title">${esc(h.title)}</div>
                <div class="hero-card-sub">${esc(h.subtitle)}</div>
              </div>
              <div class="hero-card-media">
                <img src="${esc(h.artwork)}" alt="${esc(h.title)}" />
                <div class="hero-card-overlay">
                  <span>Listen Now</span>
                  <button class="card-play-fab" style="position:static;opacity:1;transform:none" onclick="event.stopPropagation(); App.playAlbumById('${esc(h.albumId)}')">
                    <svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18"><path d="M8 5v14l11-7z"/></svg>
                  </button>
                </div>
              </div>
            </div>
          `
          ).join("")}
        </div>
      </section>

      ${
        store.recentlyPlayed.length
          ? `
      <section class="section-block">
        <div class="section-header">
          <h2 class="section-title">Recently Played</h2>
          <button class="section-link" onclick="App.clearRecentlyPlayed()">Clear</button>
        </div>
        <div class="card-row">
          ${store.recentlyPlayed
            .slice(0, 10)
            .map((t, idx) => {
              const cardHtml = renderMediaCard({ ...t, type: "song" });
              return cardHtml.replace(
                "</div>\n        <div class=\"media-title\">",
                `<button class="card-remove-btn" onclick="event.stopPropagation(); App.removeRecentlyPlayed(${idx})" title="Remove from Recently Played" aria-label="Remove from Recently Played">&times;</button></div>\n        <div class="media-title">`
              );
            })
            .join("")}
        </div>
      </section>`
          : ""
      }

      <section class="section-block">
        <div class="section-header">
          <h2 class="section-title">Recommended Songs for You</h2>
          <button class="section-link" onclick="App.navigate('library-songs')">See All</button>
        </div>
        ${renderTrackRows(Catalog.getAllTracks().slice(0, 14), "home-rec-songs")}
      </section>

      <section class="section-block">
        <div class="section-header">
          <h2 class="section-title">Essential Albums</h2>
          <button class="section-link" onclick="App.navigate('library-albums')">See All</button>
        </div>
        <div class="card-row">
          ${Catalog.CURATED_ALBUMS.map((a) => renderMediaCard(a)).join("")}
        </div>
      </section>

      <div id="liveHomeContainer"></div>
    `;

    // Load live YouTube Music shelves asynchronously
    if (!liveHomeShelves) {
      const res = await Catalog.fetchHome();
      const pill = document.getElementById("ytmStatusPill");
      if (res.live && res.data?.shelves?.length) {
        liveHomeShelves = res.data.shelves;
        if (pill) {
          pill.classList.remove("offline");
          pill.querySelector(".status-text").textContent = "YouTube Music Live";
        }
      } else if (pill) {
        pill.classList.add("offline");
        pill.querySelector(".status-text").textContent = "Curated YTM Catalog";
      }
    }

    const container = document.getElementById("liveHomeContainer");
    if (container && liveHomeShelves) {
      container.innerHTML = liveHomeShelves
        .slice(0, 5)
        .map(
          (shelf) => `
        <section class="section-block">
          <div class="section-header"><h2 class="section-title">${esc(shelf.title)}</h2></div>
          <div class="card-row">
            ${shelf.items.map((item) => renderMediaCard(item)).join("")}
          </div>
        </section>
      `
        )
        .join("");
    }
  }

  async function renderBrowse(main) {
    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">New</h1>
          <p class="page-subtitle">Charts, New Releases & Categories</p>
        </div>
      </div>

      <section class="section-block">
        <div class="section-header"><h2 class="section-title">Browse by Genre & Mood</h2></div>
        <div class="genre-grid">
          ${Catalog.GENRES.map(
            (g) => `
            <div class="genre-tile" style="background:${g.gradient}" onclick="App.openGenreSearch('${esc(g.query)}')">
              <span>${esc(g.name)}</span>
            </div>
          `
          ).join("")}
        </div>
      </section>

      <section class="section-block">
        <div class="section-header"><h2 class="section-title">Top Songs</h2></div>
        ${renderTrackRows(Catalog.getAllTracks().slice(0, 10), "browse-top")}
      </section>

      <div id="liveChartsContainer"></div>
    `;

    if (!liveChartsShelves) {
      const res = await Catalog.fetchCharts();
      if (res.live && res.data?.shelves?.length) {
        liveChartsShelves = res.data.shelves;
      }
    }
    const container = document.getElementById("liveChartsContainer");
    if (container && liveChartsShelves) {
      container.innerHTML = liveChartsShelves
        .map(
          (shelf) => `
        <section class="section-block">
          <div class="section-header"><h2 class="section-title">${esc(shelf.title)}</h2></div>
          <div class="card-row">
            ${shelf.items.map((item) => renderMediaCard(item)).join("")}
          </div>
        </section>
      `
        )
        .join("");
    }
  }

  function renderRadio(main) {
    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Radio</h1>
          <p class="page-subtitle">Ad-free endless stations</p>
        </div>
      </div>
      <div class="hero-row">
        ${Catalog.RADIO_STATIONS.map(
          (st) => `
          <div class="hero-card" onclick="App.startRadioStation('${esc(st.id)}')">
            <div class="hero-card-top">
              <div class="hero-card-eyebrow">${esc(st.eyebrow)}</div>
              <div class="hero-card-title">${esc(st.title)}</div>
              <div class="hero-card-sub">${esc(st.subtitle)}</div>
            </div>
            <div class="hero-card-media" style="background:${st.gradient}">
              <div class="radio-station-visual">
                <div class="radio-station-logo">${esc(st.title.replace("Apple ", ""))}</div>
                <div class="radio-station-tag">${esc(st.eyebrow)}</div>
              </div>
              <div class="hero-card-overlay">
                <span>Tune In</span>
                <button class="card-play-fab" style="position:static;opacity:1;transform:none" aria-label="Play ${esc(st.title)}">
                  <svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18"><path d="M8 5v14l11-7z"/></svg>
                </button>
              </div>
            </div>
          </div>
        `
        ).join("")}
      </div>
    `;
  }

  async function renderSearch(main, query) {
    let host = document.getElementById("searchResultsHost");
    if (!host) {
      main.innerHTML = `
        <div class="page-header">
          <div>
            <h1 class="page-title" id="searchPageTitle">Search</h1>
            <p class="page-subtitle" id="searchPageSub">Search millions of songs, albums & artists</p>
          </div>
        </div>
        <div class="mobile-search-bar">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <input type="search" id="mobileSearchInput" enterkeyhint="search" placeholder="Artists, Songs, Lyrics, and More" value="${esc(query)}" autocomplete="off" />
          <button type="button" id="mobileClearSearchBtn" class="mobile-clear-btn ${query ? "" : "hidden"}" aria-label="Clear search">&times;</button>
        </div>
        <div id="searchResultsHost"></div>
      `;
      const mInp = document.getElementById("mobileSearchInput");
      const mClr = document.getElementById("mobileClearSearchBtn");
      mInp?.addEventListener("input", (e) => {
        const val = e.target.value;
        document.getElementById("globalSearchInput").value = val;
        document.getElementById("clearSearchBtn")?.classList.toggle("hidden", !val);
        mClr?.classList.toggle("hidden", !val);
        clearTimeout(searchDebounce);
        searchDebounce = setTimeout(() => navigate("search", val, false), 320);
      });
      mInp?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          clearTimeout(searchDebounce);
          navigate("search", mInp.value, false);
        }
      });
      mClr?.addEventListener("click", () => {
        if (mInp) {
          mInp.value = "";
          mInp.focus();
        }
        document.getElementById("globalSearchInput").value = "";
        document.getElementById("clearSearchBtn")?.classList.add("hidden");
        mClr.classList.add("hidden");
        navigate("search", "", false);
      });
      host = document.getElementById("searchResultsHost");
    } else {
      const mInp = document.getElementById("mobileSearchInput");
      const mClr = document.getElementById("mobileClearSearchBtn");
      if (mInp && mInp.value !== query) mInp.value = query;
      mClr?.classList.toggle("hidden", !query);
    }

    const titleEl = document.getElementById("searchPageTitle");
    const subEl = document.getElementById("searchPageSub");

    if (!query.trim()) {
      if (titleEl) titleEl.textContent = "Search";
      if (subEl) subEl.textContent = "Search millions of songs, albums & artists";
      host.innerHTML = `
        <div class="genre-grid">
          ${Catalog.GENRES.map(
            (g) => `
            <div class="genre-tile" style="background:${g.gradient}" onclick="App.openGenreSearch('${esc(g.query)}')">
              <span>${esc(g.name)}</span>
            </div>
          `
          ).join("")}
        </div>
      `;
      return;
    }

    if (titleEl) titleEl.textContent = `Search: "${query}"`;
    if (subEl) subEl.textContent = "Searching music library...";
    host.innerHTML = "";

    const res = await Catalog.search(query);
    if (currentRoute.view !== "search" || currentRoute.param !== query) return;

    if (titleEl) titleEl.textContent = `Results for "${query}"`;
    if (subEl) subEl.textContent = "Music Library";

    host.innerHTML = `
      ${
        res.songs?.length
          ? `<section class="section-block">
              <div class="section-header"><h2 class="section-title">Songs</h2></div>
              ${renderTrackRows(res.songs, "search-songs")}
            </section>`
          : ""
      }

      ${
        res.albums?.length
          ? `<section class="section-block">
              <div class="section-header"><h2 class="section-title">Albums</h2></div>
              <div class="card-row">${res.albums.map((a) => renderMediaCard(a)).join("")}</div>
            </section>`
          : ""
      }

      ${
        res.artists?.length
          ? `<section class="section-block">
              <div class="section-header"><h2 class="section-title">Artists</h2></div>
              <div class="card-row">${res.artists.map((a) => renderMediaCard({ ...a, type: "artist" })).join("")}</div>
            </section>`
          : ""
      }

      ${
        res.playlists?.length
          ? `<section class="section-block">
              <div class="section-header"><h2 class="section-title">Playlists</h2></div>
              <div class="card-row">${res.playlists.map((p) => renderMediaCard({ ...p, type: "playlist" })).join("")}</div>
            </section>`
          : ""
      }

      ${
        res.youtubeVideos?.length
          ? `<section class="section-block">
              <div class="section-header"><h2 class="section-title">Audio & Videos</h2></div>
              ${renderTrackRows(res.youtubeVideos, "search-ytweb")}
            </section>`
          : ""
      }

      ${
        !res.songs?.length && !res.albums?.length && !res.artists?.length && !res.youtubeVideos?.length
          ? `<p style="color:var(--text-secondary)">No results found for "${esc(query)}". Try another search.</p>`
          : ""
      }
    `;
  }

  async function renderAlbumDetail(main, id, isPlaylist = false) {
    main.innerHTML = `<p style="color:var(--text-secondary)">Loading ${isPlaylist ? "playlist" : "album"}...</p>`;
    const data = isPlaylist ? await Catalog.fetchPlaylist(id) : await Catalog.fetchAlbum(id);
    const albumId = data.id || data.browseId || id;
    const saved = isAlbumSaved(albumId);
    window.__activeDetailTracks = data.tracks || [];

    main.innerHTML = `
      <div class="detail-hero">
        <img class="detail-hero-art" src="${esc(data.artwork)}" alt="${esc(data.title)}" />
        <div class="detail-hero-info">
          <div class="detail-type">${isPlaylist ? "Playlist" : "Album"}</div>
          <h1 class="detail-title">${esc(data.title)}</h1>
          <div class="detail-artist" onclick="App.navigate('artist', '${esc(data.artist)}')">${esc(data.artist)}</div>
          <div class="detail-meta">${esc(data.genre || data.subtitle || "")} ${data.year ? "· " + esc(data.year) : ""} · ${data.tracks.length} Songs</div>
          <div class="detail-actions">
            <button class="btn-primary" onclick="Player.playList(window.__activeDetailTracks, 0)"><svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14"><path d="M8 5v14l11-7z"/></svg> Play</button>
            <button class="btn-secondary" onclick="Player.playList(window.__activeDetailTracks, 0, true)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg> Shuffle</button>
            <button class="btn-secondary" onclick="App.toggleSaveAlbum('${esc(albumId)}')">
              ${
                saved
                  ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="14" height="14"><polyline points="20 6 9 17 4 12"/></svg> In Library'
                  : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="14" height="14"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg> Add to Library'
              }
            </button>
          </div>
        </div>
      </div>
      ${renderTrackRows(data.tracks || [], "album-detail", false)}
    `;
  }

  async function renderArtistDetail(main, idOrName) {
    main.innerHTML = `<p style="color:var(--text-secondary)">Loading artist...</p>`;
    const artist = await Catalog.fetchArtist(idOrName);
    window.__activeArtistSongs = artist.songs || [];

    main.innerHTML = `
      <div class="detail-hero">
        <img class="detail-hero-art" style="border-radius:50%" src="${esc(artist.artwork)}" alt="${esc(artist.name)}" />
        <div class="detail-hero-info">
          <div class="detail-type">Artist</div>
          <h1 class="detail-title">${esc(artist.name)}</h1>
          <div class="detail-meta">${esc(artist.subscribers || "Featured Artist")}</div>
          <div class="detail-actions">
            <button class="btn-primary" onclick="Player.playList(window.__activeArtistSongs, 0)"><svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14"><path d="M8 5v14l11-7z"/></svg> Play Top Songs</button>
            <button class="btn-secondary" onclick="Player.playList(window.__activeArtistSongs, 0, true)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg> Shuffle</button>
          </div>
        </div>
      </div>

      ${
        artist.songs?.length
          ? `<section class="section-block">
              <div class="section-header"><h2 class="section-title">Top Songs</h2></div>
              ${renderTrackRows(artist.songs, "artist-songs")}
            </section>`
          : ""
      }

      ${
        artist.albums?.length
          ? `<section class="section-block">
              <div class="section-header"><h2 class="section-title">Albums</h2></div>
              <div class="card-row">${artist.albums.map((a) => renderMediaCard({ ...a, type: "album" })).join("")}</div>
            </section>`
          : ""
      }
    `;
  }

  function renderLibraryHub(main) {
    const saved = Catalog.CURATED_ALBUMS.filter((a) => store.savedAlbums.includes(a.id));
    const chevron = `<svg class="ios-library-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><polyline points="9 18 15 12 9 6"/></svg>`;
    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Library</h1>
        </div>
      </div>
      <div class="ios-library-list">
        <button class="ios-library-row" onclick="App.navigate('playlists')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/></svg>
          <span>Playlists</span>${chevron}
        </button>
        <button class="ios-library-row" onclick="App.navigate('library-artists')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M17 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2"/><circle cx="10" cy="7" r="4"/></svg>
          <span>Artists</span>${chevron}
        </button>
        <button class="ios-library-row" onclick="App.navigate('library-albums')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="4" y="4" width="16" height="16" rx="2"/><circle cx="12" cy="12" r="3"/></svg>
          <span>Albums</span>${chevron}
        </button>
        <button class="ios-library-row" onclick="App.navigate('library-songs')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>
          <span>Songs</span>${chevron}
        </button>
        <button class="ios-library-row" onclick="App.navigate('favorites')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
          <span>Favorite Songs</span>${chevron}
        </button>
      </div>
      <section class="section-block">
        <div class="section-header"><h2 class="section-title">Recently Added</h2></div>
        <div class="card-grid">
          ${saved.map((a) => renderMediaCard(a)).join("")}
        </div>
      </section>
    `;
  }

  function renderLibraryRecent(main) {
    const saved = Catalog.CURATED_ALBUMS.filter((a) => store.savedAlbums.includes(a.id));
    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Recently Added</h1>
          <p class="page-subtitle">${saved.length} albums in your library</p>
        </div>
      </div>
      <div class="card-grid">
        ${saved.map((a) => renderMediaCard(a)).join("")}
      </div>
    `;
  }

  function renderLibraryArtists(main) {
    const artists = Catalog.getAllArtists();
    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Artists</h1>
          <p class="page-subtitle">${artists.length} artists in your library</p>
        </div>
      </div>
      <div class="card-grid">
        ${artists
          .map((a) =>
            renderMediaCard({
              type: "artist",
              title: a.name,
              artist: `${a.albums.length} Album${a.albums.length > 1 ? "s" : ""}`,
              artwork: a.artwork,
              localId: a.name,
            })
          )
          .join("")}
      </div>
    `;
  }

  let cdStackIndex = 0;

  function setAlbumsView(mode) {
    store.albumsViewMode = mode;
    saveStore();
    renderCurrentView();
  }

  function renderLibraryAlbums(main) {
    const mode = store.albumsViewMode || "grid";
    const albums = Catalog.CURATED_ALBUMS;
    if (cdStackIndex >= albums.length) cdStackIndex = 0;

    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Albums</h1>
          <p class="page-subtitle">${albums.length} albums</p>
        </div>
        <div class="view-switcher" role="group" aria-label="Albums view mode">
          <button type="button" class="view-switch-btn ${mode === "grid" ? "active" : ""}" onclick="App.setAlbumsView('grid')" title="Grid View" aria-label="Grid View" aria-pressed="${mode === "grid"}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>
          </button>
          <button type="button" class="view-switch-btn ${mode === "stack" ? "active" : ""}" onclick="App.setAlbumsView('stack')" title="3D CD Stack View" aria-label="3D CD Stack View" aria-pressed="${mode === "stack"}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 12 12 17 22 12"/><polyline points="2 17 12 22 22 17"/></svg>
          </button>
        </div>
      </div>
      ${
        mode === "grid"
          ? `<div class="card-grid">${albums.map((a) => renderMediaCard(a)).join("")}</div>`
          : `
        <div class="cd-stack-wrap">
          <div class="cd-stack-stage" id="cdStackStage">
            ${albums
              .map(
                (a, idx) => `
              <div class="cd-stack-card" data-idx="${idx}" title="${esc(a.title)} — ${esc(a.artist)}">
                <img src="${esc(a.artwork)}" alt="${esc(a.title)}" loading="lazy" />
              </div>`
              )
              .join("")}
          </div>
          <div class="cd-stack-hud">
            <button type="button" class="viz-chevron-btn" id="cdPrevBtn" aria-label="Previous album">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="14" height="14"><polyline points="15 18 9 12 15 6"/></svg>
            </button>
            <div class="cd-stack-meta">
              <div class="cd-stack-title" id="cdHudTitle">${esc(albums[cdStackIndex].title)}</div>
              <div class="cd-stack-sub" id="cdHudSub">${esc(albums[cdStackIndex].artist)} · ${esc(albums[cdStackIndex].year || "")} · ${albums[cdStackIndex].tracks.length} Songs</div>
            </div>
            <button type="button" class="btn-primary" id="cdPlayBtn" style="padding:7px 14px;font-size:12.5px;">Play</button>
            <button type="button" class="viz-chevron-btn" id="cdNextBtn" aria-label="Next album">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="14" height="14"><polyline points="9 18 15 12 9 6"/></svg>
            </button>
          </div>
        </div>`
      }
    `;

    if (mode !== "stack") return;

    const stage = document.getElementById("cdStackStage");
    const cards = Array.from(stage.querySelectorAll(".cd-stack-card"));
    const updateStack = () => {
      cards.forEach((card, i) => {
        const diff = i - cdStackIndex;
        const abs = Math.abs(diff);
        const visible = abs <= 6;
        card.style.opacity = visible ? String(Math.max(0.15, 1 - abs * 0.14)) : "0";
        card.style.pointerEvents = visible ? "auto" : "none";
        card.style.zIndex = String(100 - abs);
        const tx = diff * 58;
        const ty = -diff * 18;
        const tz = -abs * 115;
        const ry = -26;
        const sc = i === cdStackIndex ? 1.06 : Math.max(0.72, 1 - abs * 0.05);
        card.style.transform = `translate3d(${tx}px, ${ty}px, ${tz}px) rotateY(${ry}deg) scale(${sc})`;
        card.classList.toggle("is-focus", i === cdStackIndex);
      });
      const cur = albums[cdStackIndex];
      document.getElementById("cdHudTitle").textContent = cur.title;
      document.getElementById("cdHudSub").textContent = `${cur.artist} · ${cur.year || ""} · ${cur.tracks.length} Songs`;
    };

    const stepStack = (delta) => {
      cdStackIndex = Math.max(0, Math.min(albums.length - 1, cdStackIndex + delta));
      updateStack();
    };

    cards.forEach((card) => {
      card.addEventListener("click", () => {
        const idx = Number(card.dataset.idx);
        if (idx === cdStackIndex) {
          navigate("album", albums[idx].id);
        } else {
          cdStackIndex = idx;
          updateStack();
        }
      });
    });

    let wheelLock = false;
    stage.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        if (wheelLock) return;
        const d = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
        if (Math.abs(d) < 8) return;
        wheelLock = true;
        stepStack(d > 0 ? 1 : -1);
        setTimeout(() => {
          wheelLock = false;
        }, 120);
      },
      { passive: false }
    );

    let dragStartX = null;
    stage.addEventListener("pointerdown", (e) => {
      dragStartX = e.clientX;
    });
    stage.addEventListener("pointerup", (e) => {
      if (dragStartX === null) return;
      const dx = e.clientX - dragStartX;
      dragStartX = null;
      if (Math.abs(dx) > 36) stepStack(dx < 0 ? 1 : -1);
    });

    document.getElementById("cdPrevBtn")?.addEventListener("click", () => stepStack(-1));
    document.getElementById("cdNextBtn")?.addEventListener("click", () => stepStack(1));
    document.getElementById("cdPlayBtn")?.addEventListener("click", () => {
      Player.playList(albums[cdStackIndex].tracks, 0);
    });

    updateStack();
  }

  let songsFilterText = "";
  let songsSortBy = "default";

  function renderLibrarySongs(main) {
    let songs = [...Catalog.getAllTracks()];
    if (songsFilterText.trim()) {
      const q = songsFilterText.toLowerCase();
      songs = songs.filter(
        (s) =>
          s.title.toLowerCase().includes(q) ||
          s.artist.toLowerCase().includes(q) ||
          (s.album || "").toLowerCase().includes(q)
      );
    }
    if (songsSortBy === "title") songs.sort((a, b) => a.title.localeCompare(b.title));
    else if (songsSortBy === "artist") songs.sort((a, b) => a.artist.localeCompare(b.artist));
    else if (songsSortBy === "album") songs.sort((a, b) => (a.album || "").localeCompare(b.album || ""));

    const sortLabels = { default: "Default", title: "Title", artist: "Artist", album: "Album" };
    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Songs</h1>
          <p class="page-subtitle">${songs.length} songs</p>
        </div>
        <button class="btn-primary" onclick="Player.playList(window.__trackContexts['lib-songs'] || Catalog.getAllTracks(), 0, true)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg> Shuffle All</button>
      </div>
      <div class="filter-bar">
        <input type="text" id="songsFilterInput" class="filter-input" placeholder="Filter in Songs..." value="${esc(songsFilterText)}" />
        <div class="sort-dropdown" id="songsSortDropdown">
          <button type="button" class="sort-dropdown-btn" id="songsSortBtn" aria-haspopup="listbox" aria-expanded="false">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><line x1="3" y1="6" x2="21" y2="6"/><line x1="6" y1="12" x2="18" y2="12"/><line x1="10" y1="18" x2="14" y2="18"/></svg>
            <span>Sort: ${sortLabels[songsSortBy] || "Default"}</span>
            <svg class="chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" width="13" height="13"><polyline points="6 9 12 15 18 9"/></svg>
          </button>
          <div class="sort-dropdown-menu hidden" id="songsSortMenu" role="listbox">
            ${Object.entries(sortLabels)
              .map(
                ([val, label]) => `
              <button type="button" class="sort-option ${songsSortBy === val ? "active" : ""}" data-sort="${val}" role="option" aria-selected="${songsSortBy === val}">
                <span>${label}</span>
                ${songsSortBy === val ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" width="13" height="13"><polyline points="20 6 9 17 4 12"/></svg>' : ""}
              </button>`
              )
              .join("")}
          </div>
        </div>
      </div>
      <div id="songsTableHost">${renderTrackRows(songs, "lib-songs")}</div>
    `;

    document.getElementById("songsFilterInput").addEventListener("input", (e) => {
      songsFilterText = e.target.value;
      const q = songsFilterText.toLowerCase().trim();
      let filtered = [...Catalog.getAllTracks()];
      if (q) {
        filtered = filtered.filter(
          (s) =>
            s.title.toLowerCase().includes(q) ||
            s.artist.toLowerCase().includes(q) ||
            (s.album || "").toLowerCase().includes(q)
        );
      }
      if (songsSortBy === "title") filtered.sort((a, b) => a.title.localeCompare(b.title));
      else if (songsSortBy === "artist") filtered.sort((a, b) => a.artist.localeCompare(b.artist));
      else if (songsSortBy === "album") filtered.sort((a, b) => (a.album || "").localeCompare(b.album || ""));
      document.getElementById("songsTableHost").innerHTML = renderTrackRows(filtered, "lib-songs");
      main.querySelector(".page-subtitle").textContent = `${filtered.length} songs`;
    });

    const sortDd = document.getElementById("songsSortDropdown");
    const sortBtn = document.getElementById("songsSortBtn");
    const sortMenu = document.getElementById("songsSortMenu");
    sortBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      const isOpen = sortMenu.classList.toggle("hidden") === false;
      sortDd.classList.toggle("open", isOpen);
      sortBtn.setAttribute("aria-expanded", String(isOpen));
    });
    sortMenu?.querySelectorAll(".sort-option").forEach((opt) => {
      opt.addEventListener("click", () => {
        songsSortBy = opt.dataset.sort;
        renderLibrarySongs(main);
      });
    });
    document.addEventListener(
      "click",
      (e) => {
        if (sortDd && !sortDd.contains(e.target)) {
          sortMenu?.classList.add("hidden");
          sortDd.classList.remove("open");
          sortBtn?.setAttribute("aria-expanded", "false");
        }
      },
      { once: false }
    );
  }

  function renderPlaylistsView(main) {
    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Playlists</h1>
          <p class="page-subtitle">${store.playlists.length} playlist${store.playlists.length === 1 ? "" : "s"}</p>
        </div>
        <button class="btn-primary" onclick="App.openNewPlaylistModal()">+ New Playlist</button>
      </div>
      <div class="card-grid">
        ${store.playlists
          .map((pl) => {
            const art = pl.tracks[0]?.artwork || Catalog.CURATED_ALBUMS[0].artwork;
            return `
            <div class="media-card" onclick="App.navigate('playlist-detail', '${esc(pl.id)}')">
              <div class="media-art-box">
                <img src="${esc(art)}" alt="${esc(pl.name)}" />
              </div>
              <div class="media-title">${esc(pl.name)}</div>
              <div class="media-subtitle">${pl.tracks.length} Songs</div>
            </div>`;
          })
          .join("")}
      </div>
    `;
  }

  function renderPlaylistDetail(main, playlistId) {
    const pl = store.playlists.find((p) => p.id === playlistId);
    if (!pl) {
      navigate("playlists");
      return;
    }
    const art = pl.tracks[0]?.artwork || Catalog.CURATED_ALBUMS[0].artwork;
    window.__activePlaylistTracks = pl.tracks;
    main.innerHTML = `
      <div class="detail-hero">
        <img class="detail-hero-art" src="${esc(art)}" alt="${esc(pl.name)}" />
        <div class="detail-hero-info">
          <div class="detail-type">Playlist</div>
          <h1 class="detail-title">${esc(pl.name)}</h1>
          <div class="detail-meta">${esc(pl.description || "Personal Playlist")} · ${pl.tracks.length} Songs</div>
          <div class="detail-actions">
            <button class="btn-primary" onclick="Player.playList(window.__activePlaylistTracks, 0)"><svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14"><path d="M8 5v14l11-7z"/></svg> Play</button>
            <button class="btn-secondary" onclick="Player.playList(window.__activePlaylistTracks, 0, true)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg> Shuffle</button>
            <button class="btn-secondary" onclick="App.deletePlaylist('${esc(pl.id)}')">Delete Playlist</button>
          </div>
        </div>
      </div>
      ${
        pl.tracks.length
          ? renderTrackRows(pl.tracks, `pl-${pl.id}`)
          : `<p style="color:var(--text-secondary)">This playlist is empty. Click "+" on any song to add it here.</p>`
      }
    `;
  }

  function renderFavoritesView(main) {
    window.__favTracks = store.favorites;
    main.innerHTML = `
      <div class="page-header">
        <div>
          <h1 class="page-title">Favorite Songs</h1>
          <p class="page-subtitle">${store.favorites.length} songs</p>
        </div>
        ${
          store.favorites.length
            ? `<button class="btn-primary" onclick="Player.playList(window.__favTracks, 0)">▶ Play All</button>`
            : ""
        }
      </div>
      ${
        store.favorites.length
          ? renderTrackRows(store.favorites, "fav-songs")
          : `<p style="color:var(--text-secondary)">Tap the ☆ star on any song to add it to your Favorites.</p>`
      }
    `;
  }

  /* ---------------- Drawer & Fullscreen Sync ---------------- */
  function renderQueueHtml(snap) {
    if (!snap.queue.length) {
      return `<p style="color:var(--text-secondary);font-size:13px;">Your Playing Next queue is empty.</p>`;
    }
    const current = snap.currentTrack;
    const upNext = snap.queue.slice(snap.currentIndex + 1);
    return `
      ${
        current
          ? `<div style="font-size:11px;font-weight:700;color:var(--text-tertiary);margin-bottom:8px;">NOW PLAYING</div>
             <div class="queue-item current">
               <img src="${esc(current.artwork)}" alt="" />
               <div class="queue-item-meta">
                 <div class="queue-item-title">${esc(current.title)}</div>
                 <div class="queue-item-sub">${esc(current.artist)}</div>
               </div>
             </div>`
          : ""
      }
      <div class="autoplay-row">
        <span style="font-size:11px;font-weight:700;color:var(--text-tertiary);">PLAYING NEXT (${upNext.length})</span>
        <button class="autoplay-btn ${snap.autoplay ? "active" : ""}" aria-pressed="${snap.autoplay}" onclick="Player.toggleAutoplay()" title="Autoplay similar songs">∞ Autoplay</button>
      </div>
      ${upNext
        .map(
          (t, i) => `
        <div class="queue-item" onclick="Player.playList(Player.getSnapshot().queue, ${snap.currentIndex + 1 + i})">
          <img src="${esc(t.artwork)}" alt="" />
          <div class="queue-item-meta">
            <div class="queue-item-title">${esc(t.title)}</div>
            <div class="queue-item-sub">${esc(t.artist)}</div>
          </div>
          <button class="icon-btn-xs" onclick="event.stopPropagation(); Player.removeFromQueue(${snap.currentIndex + 1 + i})">&times;</button>
        </div>`
        )
        .join("")}
    `;
  }

  function getActiveLyricIndex(snap) {
    if (!activeLyrics.lines.length) return -1;
    if (activeLyrics.synced) {
      let idx = -1;
      for (let i = 0; i < activeLyrics.lines.length; i++) {
        if (activeLyrics.lines[i].time <= snap.currentTime + 0.25) idx = i;
        else break;
      }
      return idx;
    }
    const progress = snap.duration > 0 ? snap.currentTime / snap.duration : 0;
    return Math.min(
      activeLyrics.lines.length - 1,
      Math.floor(progress * activeLyrics.lines.length)
    );
  }

  function renderLyricsHtml(snap) {
    const track = snap.currentTrack;
    if (!track) {
      return `<p style="color:var(--text-secondary)">Play a song to view lyrics.</p>`;
    }
    if (!activeLyrics.lines.length) {
      return `<div class="lyrics-container">
        <div class="lyric-line active">${esc(track.title)}</div>
        <div class="lyric-line">${esc(track.artist)}</div>
        <p style="color:var(--text-secondary);font-size:13px;margin-top:12px;">Lyrics are unavailable for this track.</p>
      </div>`;
    }
    const activeIdx = getActiveLyricIndex(snap);
    return `
      <div class="lyrics-container">
        ${activeLyrics.lines
          .map((line, i) => {
            const txt = typeof line === "string" ? line : line.text;
            const seekTo =
              typeof line === "object" && typeof line.time === "number"
                ? line.time
                : (i / activeLyrics.lines.length) * snap.duration;
            return `
          <div class="lyric-line ${i === activeIdx ? "active" : ""}" data-lyric-idx="${i}" onclick="Player.seek(${seekTo})">
            ${esc(txt)}
          </div>`;
          })
          .join("")}
        ${activeLyrics.source ? `<p style="font-size:11px;color:var(--text-tertiary);margin-top:16px;">${esc(activeLyrics.source)}</p>` : ""}
      </div>
    `;
  }

  function updateDrawerAndFullscreen(snap, timeOnly = false) {
    const activeIdx = getActiveLyricIndex(snap);
    const drawer = document.getElementById("rightDrawer");
    const body = document.getElementById("drawerBody");
    const fs = document.getElementById("fullscreenPlayer");
    const fsBody = document.getElementById("fsRightBody");

    if (timeOnly && activeIdx === activeLyrics.lastActiveIdx) {
      return;
    }
    activeLyrics.lastActiveIdx = activeIdx;

    if (drawerMode) {
      drawer.classList.remove("hidden");
      document.getElementById("tabQueueBtn").classList.toggle("active", drawerMode === "queue");
      document.getElementById("tabLyricsBtn").classList.toggle("active", drawerMode === "lyrics");
      body.innerHTML = drawerMode === "queue" ? renderQueueHtml(snap) : renderLyricsHtml(snap);
      if (drawerMode === "lyrics" && activeIdx >= 0) {
        body.querySelector(`.lyric-line[data-lyric-idx="${activeIdx}"]`)?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      }
    } else {
      drawer.classList.add("hidden");
    }

    if (!fs.classList.contains("hidden")) {
      fsBody.innerHTML = fsTabMode === "queue" ? renderQueueHtml(snap) : renderLyricsHtml(snap);
      if (fsTabMode === "lyrics" && activeIdx >= 0) {
        fsBody.querySelector(`.lyric-line[data-lyric-idx="${activeIdx}"]`)?.scrollIntoView({
          behavior: "smooth",
          block: "center",
        });
      }
    }
  }

  function updateChrome(snap) {
    const t = snap.currentTrack;
    const hasTrack = Boolean(t);

    document.getElementById("playIcon").classList.toggle("hidden", snap.isPlaying);
    document.getElementById("pauseIcon").classList.toggle("hidden", !snap.isPlaying);
    document.getElementById("fsPlayIcon").classList.toggle("hidden", snap.isPlaying);
    document.getElementById("fsPauseIcon").classList.toggle("hidden", !snap.isPlaying);
    document.getElementById("fullscreenPlayer")?.classList.toggle("is-playing", snap.isPlaying);
    document.getElementById("miniPlayIcon")?.classList.toggle("hidden", snap.isPlaying);
    document.getElementById("miniPauseIcon")?.classList.toggle("hidden", !snap.isPlaying);
    document.getElementById("iosMiniPlayIcon")?.classList.toggle("hidden", snap.isPlaying);
    document.getElementById("iosMiniPauseIcon")?.classList.toggle("hidden", !snap.isPlaying);

    document.getElementById("shuffleBtn").classList.toggle("active", snap.shuffle);
    document.getElementById("fsShuffleBtn").classList.toggle("active", snap.shuffle);
    document.getElementById("repeatBtn").classList.toggle("active", snap.repeat !== "off");
    document.getElementById("fsRepeatBtn").classList.toggle("active", snap.repeat !== "off");
    document.getElementById("repeatOneBadge").classList.toggle("hidden", snap.repeat !== "one");

    document.getElementById("volHighIcon").classList.toggle("hidden", snap.muted || snap.volume === 0);
    document.getElementById("volMuteIcon").classList.toggle("hidden", !snap.muted && snap.volume > 0);

    if (hasTrack) {
      document.getElementById("lcdArtwork").src = t.artwork || "";
      document.getElementById("lcdArtwork").classList.remove("hidden");
      document.getElementById("lcdPlaceholder").classList.add("hidden");
      document.getElementById("lcdTitle").textContent = t.title;
      document.getElementById("lcdSubtitle").textContent = `${t.artist}${t.album?.title || t.album ? " — " + (t.album?.title || t.album) : ""}`;
      const badge = document.getElementById("lcdQualityBadge");
      badge.classList.remove("hidden");
      badge.textContent = snap.adFreeActive ? "Lossless" : "HD Audio";

      document.getElementById("fsArtwork").src = t.artwork || "";
      document.getElementById("fsArtwork").classList.toggle("hidden", !t.artwork);
      document.getElementById("fsArtPlaceholder")?.classList.toggle("hidden", Boolean(t.artwork));
      document.getElementById("fsAmbientBg").style.backgroundImage = t.artwork ? `url('${t.artwork}')` : "";
      document.getElementById("fsTitle").textContent = t.title;
      document.getElementById("fsArtist").textContent = t.artist;

      document.getElementById("miniArtwork").src = t.artwork || "";
      document.getElementById("miniArtwork").classList.toggle("hidden", !t.artwork);
      document.getElementById("miniArtPlaceholder")?.classList.toggle("hidden", Boolean(t.artwork));
      document.getElementById("miniTitle").textContent = t.title;
      document.getElementById("miniArtist").textContent = t.artist;

      const iosArt = document.getElementById("iosMiniArtwork");
      if (iosArt) {
        iosArt.src = t.artwork || "";
        iosArt.classList.remove("hidden");
        document.getElementById("iosMiniPlaceholder")?.classList.add("hidden");
        document.getElementById("iosMiniTitle").textContent = t.title;
        document.getElementById("iosMiniArtist").textContent = t.artist;
      }

      const fav = isFavorite(t);
      document.getElementById("lcdFavBtn").style.color = fav ? "var(--accent)" : "";
      document.getElementById("fsFavBtn").style.color = fav ? "var(--accent)" : "";
    }

    // Sync active playing row highlight in current view
    document.querySelectorAll(".track-row").forEach((row, idx) => {
      const rVid = row.dataset.vid;
      const rTitle = row.dataset.title;
      const match = Boolean(t && ((rVid && rVid === t.videoId) || (rTitle && rTitle === t.title)));
      row.classList.toggle("playing", match);
      const numEl = row.querySelector(".track-num");
      if (numEl) numEl.textContent = match && snap.isPlaying ? "▶" : String(idx + 1);
    });

    updateTimeUI(snap);
    updateDrawerAndFullscreen(snap);
  }

  function updateTimeUI(snap) {
    const pct = snap.duration > 0 ? (snap.currentTime / snap.duration) * 100 : 0;
    document.getElementById("progressSlider").value = pct;
    document.getElementById("fsProgressSlider").value = pct;
    document.getElementById("timeElapsed").textContent = Player.formatTime(snap.currentTime);
    document.getElementById("timeRemaining").textContent = "-" + Player.formatTime(Math.max(0, snap.duration - snap.currentTime));
    document.getElementById("fsTimeElapsed").textContent = Player.formatTime(snap.currentTime);
    document.getElementById("fsTimeRemaining").textContent = "-" + Player.formatTime(Math.max(0, snap.duration - snap.currentTime));
    const iosProg = document.getElementById("iosMiniProgress");
    if (iosProg) iosProg.style.width = `${pct}%`;
  }

  /* ---------------- Actions ---------------- */
  function playSingle(track) {
    Player.playTrack(track);
  }

  async function playAlbumById(id, type = "album") {
    const data = type === "playlist" ? await Catalog.fetchPlaylist(id) : await Catalog.fetchAlbum(id);
    if (data.tracks?.length) {
      Player.playList(data.tracks, 0);
    }
  }

  function playFromContext(ctxId, idx) {
    const list = window.__trackContexts?.[ctxId];
    if (list && list[idx]) Player.playList(list, idx);
  }

  function toggleFavFromContext(ctxId, idx) {
    const list = window.__trackContexts?.[ctxId];
    if (list && list[idx]) {
      toggleFavorite(list[idx]);
      renderCurrentView();
    }
  }

  function queueNextFromContext(ctxId, idx) {
    const list = window.__trackContexts?.[ctxId];
    if (list && list[idx]) {
      Player.playNextInQueue(list[idx]);
      toast(`Playing "${list[idx].title}" next`);
    }
  }

  async function startRadioStation(stationId) {
    const st = Catalog.RADIO_STATIONS.find((s) => s.id === stationId);
    if (!st) return;
    toast(`Tuning into ${st.title}...`);
    const upnext = await Catalog.fetchUpNext(st.seedVideoId);
    if (upnext.length) {
      Player.playList(upnext, 0);
    } else {
      Player.playList(Catalog.getAllTracks(), 0, true);
    }
  }

  function openGenreSearch(query) {
    const input = document.getElementById("globalSearchInput");
    input.value = query;
    document.getElementById("clearSearchBtn").classList.remove("hidden");
    navigate("search", query);
  }

  /* ---------------- Modals ---------------- */
  function openModal(html) {
    const backdrop = document.getElementById("modalBackdrop");
    document.getElementById("modalCard").innerHTML = html;
    backdrop.classList.remove("hidden");
  }

  function closeModal() {
    document.getElementById("modalBackdrop").classList.add("hidden");
  }

  function openNewPlaylistModal() {
    openModal(`
      <h3>New Playlist</h3>
      <input type="text" id="newPlNameInput" class="modal-input" placeholder="Playlist name" autofocus />
      <div class="modal-actions">
        <button class="btn-secondary" onclick="App.closeModal()">Cancel</button>
        <button class="btn-primary" onclick="App.createPlaylist()">Create</button>
      </div>
    `);
    setTimeout(() => document.getElementById("newPlNameInput")?.focus(), 40);
  }

  function createPlaylist() {
    const name = document.getElementById("newPlNameInput")?.value.trim();
    if (!name) return;
    const pl = { id: "pl-" + Date.now(), name, description: "Custom Playlist", tracks: [] };
    store.playlists.push(pl);
    saveStore();
    renderSidebarPlaylists();
    closeModal();
    toast(`Created "${name}"`);
    navigate("playlist-detail", pl.id);
  }

  function deletePlaylist(id) {
    store.playlists = store.playlists.filter((p) => p.id !== id);
    saveStore();
    renderSidebarPlaylists();
    toast("Playlist deleted");
    navigate("playlists");
  }

  function openAddToPlaylistModal(ctxId, idx) {
    const track = window.__trackContexts?.[ctxId]?.[idx];
    if (!track) return;
    window.__pendingAddTrack = track;
    openModal(`
      <h3>Add to Playlist</h3>
      <p style="font-size:13px;color:var(--text-secondary);margin-bottom:12px;">${esc(track.title)} — ${esc(track.artist)}</p>
      <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:16px;">
        ${store.playlists
          .map(
            (pl) => `
          <button class="btn-secondary" style="justify-content:space-between" onclick="App.addTrackToPlaylist('${esc(pl.id)}')">
            <span>${esc(pl.name)}</span>
            <span style="color:var(--text-tertiary)">${pl.tracks.length} songs</span>
          </button>`
          )
          .join("")}
      </div>
      <div class="modal-actions">
        <button class="btn-secondary" onclick="App.closeModal()">Close</button>
      </div>
    `);
  }

  function addTrackToPlaylist(plId) {
    const pl = store.playlists.find((p) => p.id === plId);
    const track = window.__pendingAddTrack;
    if (pl && track) {
      if (!pl.tracks.some((t) => t.videoId === track.videoId && t.title === track.title)) {
        pl.tracks.push(track);
        saveStore();
        toast(`Added to "${pl.name}"`);
      } else {
        toast(`Already in "${pl.name}"`);
      }
    }
    closeModal();
  }

  function applyTheme(theme) {
    store.theme = theme;
    document.documentElement.setAttribute("data-theme", theme);
    const isDark = theme === "dark";
    document.getElementById("themeIconSun").classList.toggle("hidden", isDark);
    document.getElementById("themeIconMoon").classList.toggle("hidden", !isDark);
    const label = document.getElementById("themeLabel");
    if (label) label.textContent = isDark ? "Dark Mode" : "Light Mode";
    document.getElementById("themeToggleBtn")?.setAttribute("aria-checked", String(isDark));
    saveStore();
    const cur = Player.getSnapshot().currentTrack;
    if (cur) adaptThemeFromArtwork(cur.artwork, cur.title);
    else resetDynamicAccent();
  }

  /* ---------------- WCAG AA Dynamic Color Engine ---------------- */
  function hslToRgb(h, s, l) {
    const a = s * Math.min(l, 1 - l);
    const f = (n) => {
      const k = (n + h / 30) % 12;
      return Math.round(255 * (l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1)));
    };
    return [f(0), f(8), f(4)];
  }

  function rgbToHsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    let h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return [h, s, l];
  }

  function relLuminance(r, g, b) {
    const f = (v) => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  }

  function contrastRatio(rgb1, rgb2) {
    const l1 = relLuminance(...rgb1);
    const l2 = relLuminance(...rgb2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function ensureWcagColor(h, s, bgRgb, targetContrast = 4.8) {
    const bgLum = relLuminance(...bgRgb);
    const goLighter = bgLum < 0.5;
    let l = goLighter ? 0.62 : 0.42;
    for (let i = 0; i < 24; i++) {
      const rgb = hslToRgb(h, s, l);
      if (contrastRatio(rgb, bgRgb) >= targetContrast) return rgb;
      l = goLighter ? Math.min(0.92, l + 0.03) : Math.max(0.18, l - 0.03);
    }
    return hslToRgb(h, s, l);
  }

  function applyWcagAccent(r, g, b) {
    const [h, rawS] = rgbToHsl(r, g, b);
    const s = Math.max(0.58, Math.min(0.88, rawS || 0.72));
    const isDark = store.theme === "dark";
    const surfaceBg = isDark ? [30, 30, 34] : [245, 245, 249];
    const accentRgb = ensureWcagColor(h, s, surfaceBg, 4.9);
    const fillRgb = ensureWcagColor(h, Math.min(0.85, s), [255, 255, 255], 4.6);

    const root = document.documentElement.style;
    root.setProperty("--accent", `rgb(${accentRgb.join(",")})`);
    root.setProperty("--accent-hover", `rgb(${accentRgb.map((v) => Math.min(255, v + 14)).join(",")})`);
    root.setProperty("--accent-fill", `rgb(${fillRgb.join(",")})`);
    root.setProperty("--accent-soft", `rgba(${accentRgb.join(",")}, ${isDark ? 0.2 : 0.13})`);
    root.setProperty("--ambient-rgb", `${r}, ${g}, ${b}`);
  }

  function resetDynamicAccent() {
    const root = document.documentElement.style;
    ["--accent", "--accent-hover", "--accent-fill", "--accent-soft", "--ambient-rgb"].forEach((p) =>
      root.removeProperty(p)
    );
  }

  function adaptThemeFromArtwork(artworkUrl, fallbackKey = "") {
    if (!artworkUrl) {
      resetDynamicAccent();
      return;
    }
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = 24;
        c.height = 24;
        const ctx = c.getContext("2d");
        ctx.drawImage(img, 0, 0, 24, 24);
        const data = ctx.getImageData(0, 0, 24, 24).data;
        let bestR = 214, bestG = 24, bestB = 48, bestScore = -1;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i], g = data[i + 1], b = data[i + 2];
          const [, s, l] = rgbToHsl(r, g, b);
          const score = s * (1 - Math.abs(l - 0.5) * 1.4);
          if (score > bestScore) {
            bestScore = score;
            bestR = r; bestG = g; bestB = b;
          }
        }
        applyWcagAccent(bestR, bestG, bestB);
      } catch (_) {
        let hash = 0;
        for (let i = 0; i < fallbackKey.length; i++) hash = fallbackKey.charCodeAt(i) + ((hash << 5) - hash);
        const [r, g, b] = hslToRgb(Math.abs(hash) % 360, 0.72, 0.48);
        applyWcagAccent(r, g, b);
      }
    };
    img.onerror = () => resetDynamicAccent();
    img.src = artworkUrl;
  }

  /* ---------------- Init & Bindings ---------------- */
  function init() {
    applyTheme(store.theme || "light");
    renderSidebarPlaylists();
    Player.initYouTubeAPI();

    Player.subscribe(async (event, snap) => {
      if (event === "track" && snap.currentTrack) {
        recordRecentlyPlayed(snap.currentTrack);
        adaptThemeFromArtwork(snap.currentTrack.artwork, snap.currentTrack.title);
        activeLyrics = { videoId: snap.currentTrack.videoId, synced: false, lines: [], source: "", lastActiveIdx: -1 };
        updateChrome(snap);
        const lyr = await Catalog.fetchLyrics(
          snap.currentTrack.videoId,
          snap.currentTrack.title,
          snap.currentTrack.artist
        );
        if (Player.getSnapshot().currentTrack?.videoId === snap.currentTrack.videoId) {
          if (lyr.synced && lyr.lines?.length) {
            activeLyrics = {
              videoId: snap.currentTrack.videoId,
              synced: true,
              lines: lyr.lines,
              source: lyr.source,
              lastActiveIdx: -1,
            };
          } else if (lyr.lyrics) {
            activeLyrics = {
              videoId: snap.currentTrack.videoId,
              synced: false,
              lines: lyr.lyrics.split("\n").map((s) => ({ text: s.trim() })).filter((s) => s.text),
              source: lyr.source,
              lastActiveIdx: -1,
            };
          }
          updateDrawerAndFullscreen(Player.getSnapshot());
        }
      } else if (event === "time") {
        updateTimeUI(snap);
        if (drawerMode === "lyrics" || !document.getElementById("fullscreenPlayer").classList.contains("hidden")) {
          updateDrawerAndFullscreen(snap, true);
        }
      } else {
        updateChrome(snap);
      }
    });

    // Sidebar navigation
    document.querySelectorAll(".nav-item[data-route]").forEach((btn) => {
      btn.addEventListener("click", () => navigate(btn.dataset.route));
    });
    document.querySelectorAll(".ios-tab[data-ios-route]").forEach((tab) => {
      tab.addEventListener("click", () => navigate(tab.dataset.iosRoute));
    });
    document.getElementById("iosMiniPill")?.addEventListener("click", (e) => {
      if (e.target.closest("button")) return;
      document.getElementById("fullscreenPlayer").classList.remove("hidden");
      updateDrawerAndFullscreen(Player.getSnapshot());
    });
    document.getElementById("iosMiniPlayBtn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      Player.togglePlay();
    });
    document.getElementById("iosMiniNextBtn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      Player.next();
    });

    document.getElementById("navBackBtn").addEventListener("click", goBack);
    document.getElementById("navForwardBtn").addEventListener("click", goForward);
    document.getElementById("mobileMenuBtn").addEventListener("click", () => {
      const open = document.getElementById("sidebar").classList.toggle("open");
      document.getElementById("sidebarBackdrop")?.classList.toggle("hidden", !open);
    });
    document.getElementById("sidebarBackdrop")?.addEventListener("click", () => {
      document.getElementById("sidebar").classList.remove("open");
      document.getElementById("sidebarBackdrop").classList.add("hidden");
    });

    // Equalizer popover
    const eqBtn = document.getElementById("eqToggleBtn");
    const eqPop = document.getElementById("eqPopover");
    const renderEQPopover = () => {
      const cur = Player.getSnapshot().eqPreset;
      eqPop.innerHTML = `
        <div class="eq-popover-title">Equalizer (Ad-Free Audio)</div>
        ${Object.keys(Player.EQ_PRESETS)
          .map(
            (name) => `
          <button class="eq-option ${cur === name ? "active" : ""}" onclick="Player.applyEQPreset('${esc(name)}'); document.getElementById('eqPopover').classList.add('hidden');">
            <span>${esc(name)}</span>
            ${cur === name ? "<span>✓</span>" : ""}
          </button>`
          )
          .join("")}
      `;
    };
    eqBtn?.addEventListener("click", (e) => {
      e.stopPropagation();
      renderEQPopover();
      eqPop.classList.toggle("hidden");
    });
    document.addEventListener("click", (e) => {
      if (eqPop && !eqPop.contains(e.target) && e.target !== eqBtn) {
        eqPop.classList.add("hidden");
      }
    });

    // Search
    const searchInput = document.getElementById("globalSearchInput");
    const clearBtn = document.getElementById("clearSearchBtn");
    searchInput.addEventListener("input", (e) => {
      const val = e.target.value;
      clearBtn.classList.toggle("hidden", !val);
      clearTimeout(searchDebounce);
      searchDebounce = setTimeout(() => {
        navigate("search", val);
      }, 320);
    });
    clearBtn.addEventListener("click", () => {
      searchInput.value = "";
      clearBtn.classList.add("hidden");
      navigate("search", "");
    });

    // Playback controls
    document.getElementById("playPauseBtn").addEventListener("click", Player.togglePlay);
    document.getElementById("fsPlayPauseBtn").addEventListener("click", Player.togglePlay);
    document.getElementById("miniPlayBtn").addEventListener("click", Player.togglePlay);

    document.getElementById("nextBtn").addEventListener("click", Player.next);
    document.getElementById("fsNextBtn").addEventListener("click", Player.next);
    document.getElementById("miniNextBtn").addEventListener("click", Player.next);

    document.getElementById("prevBtn").addEventListener("click", Player.prev);
    document.getElementById("fsPrevBtn").addEventListener("click", Player.prev);
    document.getElementById("miniPrevBtn").addEventListener("click", Player.prev);

    document.getElementById("shuffleBtn").addEventListener("click", Player.toggleShuffle);
    document.getElementById("fsShuffleBtn").addEventListener("click", Player.toggleShuffle);

    document.getElementById("repeatBtn").addEventListener("click", Player.cycleRepeat);
    document.getElementById("fsRepeatBtn").addEventListener("click", Player.cycleRepeat);

    document.getElementById("muteBtn").addEventListener("click", Player.toggleMute);
    document.getElementById("volumeSlider").addEventListener("input", (e) => Player.setVolume(e.target.value));

    const handleSeek = (e) => {
      const snap = Player.getSnapshot();
      Player.seek((Number(e.target.value) / 100) * snap.duration);
    };
    document.getElementById("progressSlider").addEventListener("input", handleSeek);
    document.getElementById("fsProgressSlider").addEventListener("input", handleSeek);

    document.getElementById("lcdFavBtn").addEventListener("click", () => toggleFavorite(Player.getSnapshot().currentTrack));
    document.getElementById("fsFavBtn").addEventListener("click", () => toggleFavorite(Player.getSnapshot().currentTrack));

    // Drawers & Modals
    document.getElementById("queueToggleBtn").addEventListener("click", () => {
      drawerMode = drawerMode === "queue" ? null : "queue";
      updateDrawerAndFullscreen(Player.getSnapshot());
    });
    document.getElementById("lyricsToggleBtn").addEventListener("click", () => {
      drawerMode = drawerMode === "lyrics" ? null : "lyrics";
      updateDrawerAndFullscreen(Player.getSnapshot());
    });
    document.getElementById("tabQueueBtn").addEventListener("click", () => {
      drawerMode = "queue";
      updateDrawerAndFullscreen(Player.getSnapshot());
    });
    document.getElementById("tabLyricsBtn").addEventListener("click", () => {
      drawerMode = "lyrics";
      updateDrawerAndFullscreen(Player.getSnapshot());
    });
    document.getElementById("closeDrawerBtn").addEventListener("click", () => {
      drawerMode = null;
      updateDrawerAndFullscreen(Player.getSnapshot());
    });

    // Fullscreen & Mini Player
    const openFS = () => {
      document.getElementById("fullscreenPlayer").classList.remove("hidden");
      updateDrawerAndFullscreen(Player.getSnapshot());
    };
    const closeFS = () => {
      Player.setVideoMode(false);
      document.getElementById("fullscreenPlayer").classList.add("hidden");
    };
    document.getElementById("fullscreenBtn").addEventListener("click", openFS);
    document.getElementById("lcdArtBtn").addEventListener("click", openFS);
    document.getElementById("fsCloseBtn").addEventListener("click", closeFS);
    document.getElementById("fsLyricsTab").addEventListener("click", () => {
      fsTabMode = "lyrics";
      document.getElementById("fsLyricsTab").classList.add("active");
      document.getElementById("fsQueueTab").classList.remove("active");
      updateDrawerAndFullscreen(Player.getSnapshot());
    });
    document.getElementById("fsQueueTab").addEventListener("click", () => {
      fsTabMode = "queue";
      document.getElementById("fsQueueTab").classList.add("active");
      document.getElementById("fsLyricsTab").classList.remove("active");
      updateDrawerAndFullscreen(Player.getSnapshot());
    });

    document.getElementById("miniPlayerToggleBtn").addEventListener("click", () => {
      document.getElementById("miniPlayer").classList.toggle("hidden");
    });
    document.getElementById("miniCloseBtn").addEventListener("click", () => {
      document.getElementById("miniPlayer").classList.add("hidden");
    });

    document.getElementById("newPlaylistSidebarBtn").addEventListener("click", openNewPlaylistModal);
    document.getElementById("modalBackdrop").addEventListener("click", (e) => {
      if (e.target.id === "modalBackdrop") closeModal();
    });

    document.getElementById("themeToggleBtn").addEventListener("click", () => {
      applyTheme(store.theme === "dark" ? "light" : "dark");
    });

    // Keyboard shortcuts
    document.addEventListener("keydown", (e) => {
      const tag = document.activeElement?.tagName;
      if (e.key === "Escape") {
        closeFS();
        closeModal();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        searchInput.focus();
        return;
      }
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.code === "Space") {
        e.preventDefault();
        Player.togglePlay();
      } else if (e.key === "/") {
        e.preventDefault();
        searchInput.focus();
      }
    });

    navigate("home");
    startVisualizerLoop();
  }

  document.addEventListener("DOMContentLoaded", init);

  return {
    navigate,
    setAlbumsView,
    cycleVizMode,
    clearRecentlyPlayed,
    removeRecentlyPlayed,
    playSingle,
    playAlbumById,
    playFromContext,
    toggleFavFromContext,
    queueNextFromContext,
    toggleSaveAlbum,
    startRadioStation,
    openGenreSearch,
    openNewPlaylistModal,
    createPlaylist,
    deletePlaylist,
    openAddToPlaylistModal,
    addTrackToPlaylist,
    closeModal,
  };
})();
