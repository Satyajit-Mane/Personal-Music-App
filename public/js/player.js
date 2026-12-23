/**
 * Ad-Free Audio & YouTube Music Playback Engine.
 * 1. Primary: Direct ad-free audio stream via /api/ytm/audio (zero YouTube ads) + Web Audio EQ.
 * 2. Secondary: youtube-nocookie.com IFrame (used for Music Video mode or stream fallback).
 * 3. Offline/Resilience: Smooth playback timer fallback.
 */

const Player = (() => {
  const EQ_PRESETS = {
    Flat: [0, 0, 0, 0, 0],
    "Bass Booster": [6, 4, 0, 0, 0],
    "Vocal Booster": [-2, 1, 5, 4, 1],
    Electronic: [4, 2, -1, 3, 5],
    "Late Night": [3, 2, 1, 0, -2],
    Rock: [4, 2, -1, 3, 4],
    Jazz: [3, 1, 2, 2, 3],
  };

  const state = {
    queue: [],
    history: [],
    currentIndex: -1,
    isPlaying: false,
    currentTime: 0,
    duration: 210,
    volume: 80,
    muted: false,
    shuffle: false,
    repeat: "off", // 'off' | 'all' | 'one'
    autoplay: true,
    videoMode: false,
    adFreeActive: false,
    eqPreset: "Flat",
    ytReady: false,
    ytFailed: false,
  };

  let audioEl = null;
  let audioCtx = null;
  let analyserNode = null;
  let freqData = null;
  let eqFilters = [];
  let ytPlayer = null;
  let tickTimer = null;
  let playSeq = 0;
  const listeners = new Set();

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function emit(event = "state") {
    listeners.forEach((fn) => fn(event, getSnapshot()));
  }

  function parseDuration(str) {
    if (!str || typeof str !== "string") return 210;
    const parts = str.split(":").map(Number);
    if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
      return parts[0] * 60 + parts[1];
    }
    if (parts.length === 3) {
      return parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    return 210;
  }

  function formatTime(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}:${rem < 10 ? "0" : ""}${rem}`;
  }

  function ensureAudioEl() {
    if (audioEl) return audioEl;
    audioEl = document.createElement("video");
    audioEl.crossOrigin = "anonymous";
    audioEl.preload = "auto";
    audioEl.playsInline = true;
    audioEl.volume = state.muted ? 0 : state.volume / 100;
    const host = document.getElementById("ytHiddenHost");
    if (host) host.appendChild(audioEl);

    audioEl.addEventListener("loadedmetadata", () => {
      if (audioEl.duration && !isNaN(audioEl.duration) && isFinite(audioEl.duration)) {
        state.duration = audioEl.duration;
        emit("time");
      }
    });
    audioEl.addEventListener("timeupdate", () => {
      if (state.adFreeActive) {
        state.currentTime = audioEl.currentTime;
        emit("time");
      }
    });
    audioEl.addEventListener("ended", () => {
      if (state.adFreeActive) {
        handleTrackEnd();
      }
    });
    audioEl.addEventListener("play", () => {
      if (state.adFreeActive) {
        state.isPlaying = true;
        emit("state");
      }
    });
    audioEl.addEventListener("pause", () => {
      if (state.adFreeActive && !audioEl.ended) {
        state.isPlaying = false;
        emit("state");
      }
    });
    audioEl.addEventListener("error", async () => {
      if (state.adFreeActive) {
        const cur = getCurrentTrack();
        if (cur && !cur._triedAltYtm && cur.title) {
          cur._triedAltYtm = true;
          try {
            const q = encodeURIComponent(`${cur.title} ${cur.artist || ""} official audio`.trim());
            const res = await fetch(`/api/ytm/search?q=${q}`);
            const json = await res.json();
            const candidates = [
              ...(json?.data?.songs || []),
              ...(json?.data?.youtubeVideos || []),
            ].filter((c) => c.videoId && c.videoId !== cur.videoId);
            if (candidates.length > 0) {
              cur.videoId = candidates[0].videoId;
              audioEl.src = `/api/ytm/audio?videoId=${encodeURIComponent(cur.videoId)}`;
              audioEl.play().catch(() => {});
              return;
            }
          } catch (_) {}
        }
        state.adFreeActive = false;
        if (cur && state.ytReady && ytPlayer && cur.videoId) {
          try {
            if (!state.muted) {
              ytPlayer.unMute();
              ytPlayer.setVolume(state.volume);
            }
            ytPlayer.loadVideoById(cur.videoId);
          } catch (_) {}
        }
      }
    });

    return audioEl;
  }

  function initEqualizer() {
    if (audioCtx || !audioEl) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      audioCtx = new Ctx();
      const source = audioCtx.createMediaElementSource(audioEl);
      const freqs = [60, 230, 910, 3600, 14000];
      eqFilters = freqs.map((freq, idx) => {
        const filter = audioCtx.createBiquadFilter();
        filter.type = idx === 0 ? "lowshelf" : idx === freqs.length - 1 ? "highshelf" : "peaking";
        filter.frequency.value = freq;
        filter.Q.value = 1.0;
        filter.gain.value = 0;
        return filter;
      });
      source.connect(eqFilters[0]);
      for (let i = 0; i < eqFilters.length - 1; i++) {
        eqFilters[i].connect(eqFilters[i + 1]);
      }
      analyserNode = audioCtx.createAnalyser();
      analyserNode.fftSize = 64;
      analyserNode.smoothingTimeConstant = 0.78;
      freqData = new Uint8Array(analyserNode.frequencyBinCount);
      eqFilters[eqFilters.length - 1].connect(analyserNode);
      analyserNode.connect(audioCtx.destination);
      applyEQPreset(state.eqPreset);
    } catch (_) {
      // Web Audio EQ optional
    }
  }

  function getFrequencyData() {
    if (!analyserNode || !freqData || !state.isPlaying) return null;
    try {
      analyserNode.getByteFrequencyData(freqData);
      return freqData;
    } catch (_) {
      return null;
    }
  }

  function applyEQPreset(name) {
    state.eqPreset = name;
    if (name !== "Flat") {
      initEqualizer();
      if (audioCtx && audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
      }
    }
    const gains = EQ_PRESETS[name] || EQ_PRESETS.Flat;
    eqFilters.forEach((f, i) => {
      f.gain.value = gains[i] || 0;
    });
    emit("state");
  }

  function initYouTubeAPI() {
    ensureAudioEl();
    if (window.YT && window.YT.Player) {
      createYTPlayer();
      return;
    }
    window.onYouTubeIframeAPIReady = () => {
      createYTPlayer();
    };
    const tag = document.createElement("script");
    tag.src = "https://www.youtube.com/iframe_api";
    tag.async = true;
    tag.onerror = () => {
      state.ytFailed = true;
    };
    document.head.appendChild(tag);
  }

  async function playPreviewFallback(cur) {
    if (!cur) return false;
    try {
      const qs = `title=${encodeURIComponent(cur.title || "")}&artist=${encodeURIComponent(cur.artist || "")}`;
      const res = await fetch(`/api/ytm/preview?${qs}`);
      const json = await res.json();
      if (json?.ok && json.data?.url) {
        state.adFreeActive = true;
        const el = ensureAudioEl();
        el.volume = state.muted ? 0 : state.volume / 100;
        el.src = json.data.url;
        await el.play();
        emit("state");
        return true;
      }
    } catch (_) {}
    return false;
  }

  function createYTPlayer() {
    const host = document.getElementById("ytHiddenHost");
    if (!host) return;
    const div = document.createElement("div");
    div.id = "ytPlayerEl";
    host.appendChild(div);

    try {
      ytPlayer = new window.YT.Player("ytPlayerEl", {
        height: "200",
        width: "240",
        host: "https://www.youtube.com",
        playerVars: {
          autoplay: 1,
          controls: 0,
          disablekb: 1,
          enablejsapi: 1,
          modestbranding: 1,
          origin: window.location.origin,
          rel: 0,
          playsinline: 1,
        },
        events: {
          onReady: () => {
            state.ytReady = true;
            if (state.muted) {
              ytPlayer.mute();
            } else {
              ytPlayer.unMute();
              ytPlayer.setVolume(state.volume);
            }
            const cur = getCurrentTrack();
            if (cur && state.isPlaying && cur.videoId) {
              ytPlayer.loadVideoById(cur.videoId);
            }
          },
          onStateChange: (e) => {
            if (e.data === window.YT.PlayerState.PLAYING) {
              state.isPlaying = true;
              state.ytFailed = false;
              if (!state.muted) {
                try {
                  ytPlayer.unMute();
                  ytPlayer.setVolume(state.volume);
                } catch (_) {}
              }
              const d = ytPlayer.getDuration();
              if (d > 0) state.duration = d;
              startTick();
              emit("state");
            } else if (e.data === window.YT.PlayerState.PAUSED) {
              state.isPlaying = false;
              stopTick();
              emit("state");
            } else if (e.data === window.YT.PlayerState.ENDED) {
              handleTrackEnd();
            }
          },
          onError: async () => {
            const cur = getCurrentTrack();
            if (cur && cur.fallbackVideoId && !cur._triedFallback) {
              cur._triedFallback = true;
              try {
                ytPlayer.loadVideoById(cur.fallbackVideoId);
                return;
              } catch (_) {}
            }
            if (cur && !cur._triedSearchFallback) {
              cur._triedSearchFallback = true;
              try {
                const q = encodeURIComponent(`${cur.title} ${cur.artist} official audio`);
                const res = await fetch(`/api/ytm/search?q=${q}`);
                const json = await res.json();
                const candidates = [
                  ...(json?.data?.youtubeVideos || []),
                  ...(json?.data?.songs || []),
                ].filter((c) => c.videoId && c.videoId !== cur.videoId);
                if (candidates.length > 0) {
                  cur.videoId = candidates[0].videoId;
                  ytPlayer.loadVideoById(cur.videoId);
                  return;
                }
              } catch (_) {}
            }
            if (await playPreviewFallback(cur)) return;
            state.ytFailed = true;
            state.isPlaying = false;
            stopTick();
            emit("state");
          },
        },
      });
    } catch (_) {
      state.ytFailed = true;
    }
  }

  function startTick() {
    stopTick();
    tickTimer = setInterval(() => {
      if (!state.isPlaying || (state.adFreeActive && !state.videoMode)) return;
      if (state.ytReady && !state.ytFailed && ytPlayer && typeof ytPlayer.getCurrentTime === "function") {
        try {
          const t = ytPlayer.getCurrentTime();
          const d = ytPlayer.getDuration();
          if (d > 0) state.duration = d;
          if (!isNaN(t)) state.currentTime = t;
        } catch (_) {
          state.currentTime += 0.5;
        }
      } else {
        state.currentTime += 0.5;
        if (state.currentTime >= state.duration) {
          handleTrackEnd();
          return;
        }
      }
      emit("time");
    }, 500);
  }

  function stopTick() {
    if (tickTimer) {
      clearInterval(tickTimer);
      tickTimer = null;
    }
  }

  function getCurrentTrack() {
    if (state.currentIndex < 0 || state.currentIndex >= state.queue.length) return null;
    return state.queue[state.currentIndex];
  }

  function updateMediaSession(track) {
    if (!("mediaSession" in navigator) || !track) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist || "YouTube Music",
        album: track.album?.title || track.album || "",
        artwork: track.artwork ? [{ src: track.artwork, sizes: "544x544", type: "image/jpeg" }] : [],
      });
      navigator.mediaSession.setActionHandler("play", togglePlay);
      navigator.mediaSession.setActionHandler("pause", togglePlay);
      navigator.mediaSession.setActionHandler("previoustrack", prev);
      navigator.mediaSession.setActionHandler("nexttrack", next);
    } catch (_) {}
  }

  function loadAndPlayCurrent() {
    const track = getCurrentTrack();
    if (!track) return;
    ++playSeq;

    state.ytFailed = false;
    state.adFreeActive = false;
    state.currentTime = 0;
    state.duration = parseDuration(track.duration);
    state.isPlaying = true;
    stopTick();

    if (audioEl) {
      audioEl.pause();
      audioEl.removeAttribute("src");
    }

    updateMediaSession(track);
    emit("track");

    // 1. Primary: Stream full-length ad-free YouTube audio directly from same-origin /api/ytm/audio
    if (track.videoId) {
      state.adFreeActive = true;
      emit("track");
      const el = ensureAudioEl();
      initEqualizer();
      if (audioCtx && audioCtx.state === "suspended") {
        audioCtx.resume().catch(() => {});
      }
      el.volume = state.muted ? 0 : state.volume / 100;
      const endpoint = state.videoMode ? "/api/ytm/video" : "/api/ytm/audio";
      el.src = `${endpoint}?videoId=${encodeURIComponent(track.videoId)}`;
      const playPromise = el.play();
      if (playPromise && typeof playPromise.catch === "function") {
        playPromise.catch(() => {
          state.adFreeActive = false;
          if (state.ytReady && ytPlayer && track.videoId) {
            try {
              ytPlayer.loadVideoById(track.videoId);
            } catch (_) {
              playPreviewFallback(track);
            }
          } else {
            playPreviewFallback(track);
          }
        });
      }
      // Pre-cache next track in queue so skipping has zero lag
      const nextTrack = state.queue[state.currentIndex + 1];
      if (nextTrack?.videoId) {
        fetch(`/api/ytm/prefetch?videoId=${encodeURIComponent(nextTrack.videoId)}`).catch(() => {});
      }
      return;
    }

    playPreviewFallback(track);
  }

  function playTrack(track, contextList = null) {
    if (!track) return;
    if (Array.isArray(contextList) && contextList.length > 0) {
      state.queue = contextList.map((t) => ({ ...t }));
      const idx = state.queue.findIndex(
        (t) => (t.videoId && t.videoId === track.videoId) || t.title === track.title
      );
      state.currentIndex = idx >= 0 ? idx : 0;
    } else {
      const existing = state.queue.findIndex(
        (t) => (t.videoId && t.videoId === track.videoId) || t.title === track.title
      );
      if (existing >= 0) {
        state.currentIndex = existing;
      } else {
        state.queue.splice(state.currentIndex + 1, 0, { ...track });
        state.currentIndex = state.currentIndex + 1;
      }
    }
    loadAndPlayCurrent();
  }

  function playList(tracks, startIndex = 0, shuffleStart = false) {
    if (!tracks || !tracks.length) return;
    let list = tracks.map((t) => ({ ...t }));
    if (shuffleStart) {
      state.shuffle = true;
      list = list.sort(() => Math.random() - 0.5);
    }
    state.queue = list;
    state.currentIndex = Math.min(startIndex, list.length - 1);
    loadAndPlayCurrent();
  }

  function togglePlay() {
    const track = getCurrentTrack();
    if (!track) {
      const all = Catalog.getAllTracks();
      if (all.length) playList(all, 0);
      return;
    }
    if (state.adFreeActive && !state.videoMode && audioEl) {
      if (state.isPlaying) {
        audioEl.pause();
        state.isPlaying = false;
      } else {
        if (audioCtx && audioCtx.state === "suspended") audioCtx.resume().catch(() => {});
        audioEl.play().catch(() => {});
        state.isPlaying = true;
      }
      emit("state");
      return;
    }

    if (state.isPlaying) {
      state.isPlaying = false;
      if (state.ytReady && !state.ytFailed && ytPlayer) {
        try { ytPlayer.pauseVideo(); } catch (_) {}
      }
      stopTick();
    } else {
      state.isPlaying = true;
      if (state.ytReady && !state.ytFailed && ytPlayer) {
        try { ytPlayer.playVideo(); } catch (_) {}
      }
      startTick();
    }
    emit("state");
  }

  function next() {
    if (!state.queue.length) return;
    const cur = getCurrentTrack();
    if (cur) state.history.unshift(cur);

    if (state.shuffle && state.queue.length > 1) {
      let nextIdx = state.currentIndex;
      while (nextIdx === state.currentIndex) {
        nextIdx = Math.floor(Math.random() * state.queue.length);
      }
      state.currentIndex = nextIdx;
      loadAndPlayCurrent();
      return;
    }

    if (state.currentIndex + 1 < state.queue.length) {
      state.currentIndex += 1;
      loadAndPlayCurrent();
    } else if (state.repeat === "all") {
      state.currentIndex = 0;
      loadAndPlayCurrent();
    } else if (state.autoplay && cur?.videoId) {
      Catalog.fetchUpNext(cur.videoId).then((upnext) => {
        const fresh = upnext.filter(
          (u) => !state.queue.some((q) => q.videoId === u.videoId)
        );
        if (fresh.length) {
          state.queue.push(...fresh);
          state.currentIndex += 1;
          loadAndPlayCurrent();
        } else {
          state.isPlaying = false;
          stopTick();
          emit("state");
        }
      });
    } else {
      state.isPlaying = false;
      stopTick();
      emit("state");
    }
  }

  function prev() {
    if (state.currentTime > 3) {
      seek(0);
      return;
    }
    if (state.currentIndex > 0) {
      state.currentIndex -= 1;
      loadAndPlayCurrent();
    } else {
      seek(0);
    }
  }

  function handleTrackEnd() {
    if (state.repeat === "one") {
      seek(0);
      if (state.adFreeActive && audioEl) {
        audioEl.play().catch(() => {});
      } else if (state.ytReady && !state.ytFailed && ytPlayer) {
        try { ytPlayer.playVideo(); } catch (_) {}
      }
      return;
    }
    next();
  }

  function seek(seconds) {
    state.currentTime = Math.max(0, Math.min(seconds, state.duration));
    if (state.adFreeActive && !state.videoMode && audioEl) {
      try { audioEl.currentTime = state.currentTime; } catch (_) {}
    } else if (state.ytReady && !state.ytFailed && ytPlayer && typeof ytPlayer.seekTo === "function") {
      try { ytPlayer.seekTo(state.currentTime, true); } catch (_) {}
    }
    emit("time");
  }

  function setVolume(val) {
    state.volume = Math.max(0, Math.min(100, Number(val)));
    if (state.volume > 0 && state.muted) state.muted = false;
    if (audioEl) audioEl.volume = state.muted ? 0 : state.volume / 100;
    if (state.ytReady && ytPlayer && typeof ytPlayer.setVolume === "function") {
      try {
        if (state.muted) ytPlayer.mute();
        else {
          ytPlayer.unMute();
          ytPlayer.setVolume(state.volume);
        }
      } catch (_) {}
    }
    emit("state");
  }

  function toggleMute() {
    state.muted = !state.muted;
    if (audioEl) audioEl.volume = state.muted ? 0 : state.volume / 100;
    if (state.ytReady && ytPlayer && typeof ytPlayer.setVolume === "function") {
      try {
        if (state.muted) ytPlayer.mute();
        else {
          ytPlayer.unMute();
          ytPlayer.setVolume(state.volume);
        }
      } catch (_) {}
    }
    emit("state");
  }

  function toggleShuffle() {
    state.shuffle = !state.shuffle;
    emit("state");
  }

  function cycleRepeat() {
    const order = ["off", "all", "one"];
    state.repeat = order[(order.indexOf(state.repeat) + 1) % order.length];
    emit("state");
  }

  function toggleAutoplay() {
    state.autoplay = !state.autoplay;
    emit("state");
  }

  function addToQueue(track) {
    state.queue.push({ ...track });
    emit("queue");
  }

  function playNextInQueue(track) {
    state.queue.splice(state.currentIndex + 1, 0, { ...track });
    emit("queue");
  }

  function removeFromQueue(idx) {
    if (idx === state.currentIndex) return;
    if (idx < state.currentIndex) state.currentIndex -= 1;
    state.queue.splice(idx, 1);
    emit("queue");
  }

  function setVideoMode(enabled) {
    state.videoMode = enabled;
    const mount = document.getElementById("ytPlayerMount");
    const host = document.getElementById("ytHiddenHost");
    const art = document.getElementById("fsArtwork");
    const btn = document.getElementById("fsToggleVideoBtn");
    if (art) art.classList.toggle("hidden", enabled);
    if (btn) btn.classList.toggle("active", enabled);

    const el = ensureAudioEl();
    const cur = getCurrentTrack();

    if (mount && host) {
      if (enabled) {
        mount.classList.remove("hidden");
        mount.appendChild(el);
        if (cur?.videoId) {
          const resumeAt = state.currentTime || 0;
          const wasPlaying = state.isPlaying;
          state.adFreeActive = true;
          el.src = `/api/ytm/video?videoId=${encodeURIComponent(cur.videoId)}`;
          const onReadySeek = () => {
            if (resumeAt > 0 && isFinite(el.duration)) {
              el.currentTime = Math.min(resumeAt, el.duration);
            }
            if (wasPlaying) el.play().catch(() => {});
            el.removeEventListener("loadedmetadata", onReadySeek);
          };
          el.addEventListener("loadedmetadata", onReadySeek);
          if (wasPlaying) el.play().catch(() => {});
        }
      } else {
        mount.classList.add("hidden");
        host.appendChild(el);
      }
    }
    emit("state");
  }

  function getSnapshot() {
    return {
      ...state,
      currentTrack: getCurrentTrack(),
    };
  }

  return {
    EQ_PRESETS,
    initYouTubeAPI,
    subscribe,
    playTrack,
    playList,
    togglePlay,
    next,
    prev,
    seek,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    toggleAutoplay,
    applyEQPreset,
    addToQueue,
    playNextInQueue,
    removeFromQueue,
    setVideoMode,
    getSnapshot,
    getFrequencyData,
    formatTime,
  };
})();
