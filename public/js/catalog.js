/**
 * Catalog & YouTube Music API layer.
 * Connects to /api/ytm/* for live YouTube Music libraries, albums, artists, and search,
 * with a rich built-in YouTube Music catalog for instant load & offline resilience.
 */

const Catalog = (() => {
  const thumb = (videoId) => `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

  const GENRES = [
    { id: "pop", name: "Pop", gradient: "linear-gradient(135deg, #ff2d55, #ff6b8b)", query: "Top Pop Hits" },
    { id: "hiphop", name: "Hip-Hop", gradient: "linear-gradient(135deg, #ff9500, #ff5e3a)", query: "Hip Hop Rap Hits" },
    { id: "rnb", name: "R&B", gradient: "linear-gradient(135deg, #af52de, #5856d6)", query: "R&B Soul Essentials" },
    { id: "rock", name: "Rock", gradient: "linear-gradient(135deg, #d70015, #5e0b15)", query: "Rock Classics & Alternative" },
    { id: "electronic", name: "Electronic", gradient: "linear-gradient(135deg, #00c7be, #007aff)", query: "Electronic Dance Music" },
    { id: "indie", name: "Indie", gradient: "linear-gradient(135deg, #30d158, #1f7a44)", query: "Indie Alternative" },
    { id: "chill", name: "Chill", gradient: "linear-gradient(135deg, #5ac8fa, #007aff)", query: "Chill Lofi Beats" },
    { id: "workout", name: "Fitness", gradient: "linear-gradient(135deg, #ff3b30, #ff9500)", query: "Workout Energy Mix" },
    { id: "jazz", name: "Jazz", gradient: "linear-gradient(135deg, #8e6e53, #3d2c2e)", query: "Modern Jazz Essentials" },
    { id: "classical", name: "Classical", gradient: "linear-gradient(135deg, #636366, #2c2c2e)", query: "Classical Essentials" },
    { id: "latin", name: "Latino", gradient: "linear-gradient(135deg, #ff2d55, #af52de)", query: "Latin Hits" },
    { id: "focus", name: "Focus", gradient: "linear-gradient(135deg, #32ade6, #5856d6)", query: "Deep Focus Instrumental" },
  ];

  const RADIO_STATIONS = [
    {
      id: "radio-am1",
      title: "Music 1",
      subtitle: "Global Hits & New Music Live",
      eyebrow: "LIVE RADIO",
      gradient: "linear-gradient(135deg, #fa243c, #7b1fa2)",
      artwork: thumb("4NRXx6U8ABQ"),
      seedVideoId: "4NRXx6U8ABQ",
      query: "Today's Biggest Hits",
    },
    {
      id: "radio-hits",
      title: "Music Hits",
      subtitle: "80s, 90s, 2000s & Today's Favorites",
      eyebrow: "LIVE RADIO",
      gradient: "linear-gradient(135deg, #007aff, #5856d6)",
      artwork: thumb("fHI8X4OXluQ"),
      seedVideoId: "fHI8X4OXluQ",
      query: "All Time Pop Hits",
    },
    {
      id: "radio-chill",
      title: "Music Chill",
      subtitle: "Lo-Fi, Ambient & Late Night R&B",
      eyebrow: "24/7 STREAM",
      gradient: "linear-gradient(135deg, #00c7be, #30b0c7)",
      artwork: thumb("jfKfPfyJRdk"),
      seedVideoId: "jfKfPfyJRdk",
      query: "Chill Beats Lofi",
    },
    {
      id: "radio-club",
      title: "Music Club",
      subtitle: "Electronic, House & Dancefloor Mixes",
      eyebrow: "DJ MIXES",
      gradient: "linear-gradient(135deg, #ff9500, #ff2d55)",
      artwork: thumb("IcrbM1l_BoI"),
      seedVideoId: "IcrbM1l_BoI",
      query: "Electronic Dance Mix",
    },
  ];

  const ART = {
    eminemShow: "https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/dd/5c/e6/dd5ce621-f7d2-f767-7a08-e7a7eaa7870b/00602537526994.rgb.jpg/1000x1000bb.jpg",
    eminemMmlp: "https://is1-ssl.mzstatic.com/image/thumb/Music128/v4/ea/ac/03/eaac03e5-8e9d-847e-d5b9-af7dee6a970b/00606949063221.rgb.jpg/1000x1000bb.jpg",
    biggieReady: "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/f8/6a/3d/f86a3db0-d518-cd49-c0c9-25e767ae0a6d/075679456861.jpg/1000x1000bb.jpg",
    biggieLife: "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/d0/9d/c8/d09dc822-43c6-b392-7980-ab492aa9a257/dj.bywycbiu.jpg/1000x1000bb.jpg",
    queenOpera: "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/dd/86/92/dd86925d-484d-8ee7-3985-ef3264214269/602527644264.jpg/1000x1000bb.jpg",
    queenNews: "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/ec/17/d8/ec17d8f4-09bb-282b-6e01-8b03c95bc318/602527717470.jpg/1000x1000bb.jpg",
    queenGame: "https://is1-ssl.mzstatic.com/image/thumb/Music221/v4/0e/93/88/0e9388c0-c842-56dc-311c-417e9c07db85/602527717517.jpg/1000x1000bb.jpg",
    lpHybrid: "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/53/a7/7f/53a77fab-c54c-a57b-8130-248fc12d0c80/093624948995.jpg/1000x1000bb.jpg",
    lpMeteora: "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/13/44/05/134405bd-9e27-a678-8953-b5f724201f95/093624948988.jpg/1000x1000bb.jpg",
    tupacAllEyez: "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/55/e5/7c/55e57cf2-8325-a088-7d54-3aeedad1143f/21UM1IM16263.rgb.jpg/1000x1000bb.jpg",
    nirvanaNevermind: "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/19/7a/58/197a5870-618b-446f-a193-ca4a84502adc/190295781163.jpg/1000x1000bb.jpg",
    dre2001: "https://is1-ssl.mzstatic.com/image/thumb/Music118/v4/27/6b/4c/276b4c69-99cb-6209-2fd8-3edd17ccfd06/00602517641228.rgb.jpg/1000x1000bb.jpg",
    coldplayRush: "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/b9/b4/2a/b9b42ad1-1e25-5096-da43-497a247e69a3/190295978051.jpg/1000x1000bb.jpg",
    coldplayViva: "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/52/aa/85/52aa851f-15b7-6322-f91f-df84b15b7b19/190295978044.jpg/1000x1000bb.jpg",
    u2Joshua: "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/8f/e2/c3/8fe2c384-f6cb-9af7-371d-2b6a9b204e59/17UMGIM79292.rgb.jpg/1000x1000bb.jpg",
    u2Achtung: "https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/fe/5e/4f/fe5e4f79-c74f-c39e-39dc-4c8a952b9665/17UMGIM98829.rgb.jpg/1000x1000bb.jpg",
    enriqueEuphoria: "https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/a5/84/90/a58490c6-5dad-2663-7f44-d15fdbeba0d0/00602527419923.rgb.jpg/1000x1000bb.jpg",
    enriqueEscape: "https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/b0/58/5e/b0585e4d-e16d-dece-a9a8-d5c9f33bbd45/06UMGIM07696.rgb.jpg/1000x1000bb.jpg",
    pitbullPlanet: "https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/35/98/11/3598119a-5248-b35a-4d4f-8b8c141d7f8d/mzi.mwslkhwt.jpg/1000x1000bb.jpg",
    ahaHunting: "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/0b/5b/69/0b5b6991-cd46-7222-fca7-680b17318721/603497888191.jpg/1000x1000bb.jpg",
    tearsChair: "https://is1-ssl.mzstatic.com/image/thumb/Music211/v4/74/41/43/744143ae-afad-8380-106e-1c1bc48922e4/14UMGIM34762.rgb.jpg/1000x1000bb.jpg",
    mjThriller: "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/32/4f/fd/324ffda2-9e51-8f6a-0c2d-c6fd2b41ac55/074643811224.jpg/1000x1000bb.jpg",
    afterHours: "https://is1-ssl.mzstatic.com/image/thumb/Music125/v4/2b/b9/fe/2bb9fef5-d7f3-8345-25a9-db0e79fde4e4/20UMGIM11048.rgb.jpg/1000x1000bb.jpg",
    ram: "https://is1-ssl.mzstatic.com/image/thumb/Music115/v4/e8/43/5f/e8435ffa-b6b9-b171-40ab-4ff3959ab661/886443919266.jpg/1000x1000bb.jpg",
    futureNostalgia: "https://is1-ssl.mzstatic.com/image/thumb/Music116/v4/e9/c5/a8/e9c5a8a0-d698-137b-2e85-cf3a8d9548f8/190295303372.jpg/1000x1000bb.jpg",
    currents: "https://is1-ssl.mzstatic.com/image/thumb/Music124/v4/64/48/5c/64485cc9-968c-68cc-764e-9a7c71733def/00602567155454.rgb.jpg/1000x1000bb.jpg",
  };

  const CURATED_ALBUMS = [
    {
      id: "alb-eminem-show",
      browseId: "",
      type: "album",
      title: "The Eminem Show",
      artist: "Eminem",
      year: "2002",
      genre: "Hip-Hop",
      artwork: ART.eminemShow,
      tracks: [
        { videoId: "pyb13N80DZQ", title: "Without Me", artist: "Eminem", album: "The Eminem Show", duration: "4:52", explicit: true, artwork: ART.eminemShow },
        { videoId: "Pi3_Zs-oRUo", title: "Till I Collapse (feat. Nate Dogg)", artist: "Eminem", album: "The Eminem Show", duration: "4:58", explicit: true, artwork: ART.eminemShow },
        { videoId: "D4hAVemuQXY", title: "Sing for the Moment", artist: "Eminem", album: "The Eminem Show", duration: "5:26", explicit: true, artwork: ART.eminemShow },
      ],
    },
    {
      id: "alb-eminem-mmlp",
      browseId: "",
      type: "album",
      title: "The Marshall Mathers LP",
      artist: "Eminem",
      year: "2000",
      genre: "Hip-Hop",
      artwork: ART.eminemMmlp,
      tracks: [
        { videoId: "7u1Jj6aRIec", title: "Stan (feat. Dido)", artist: "Eminem", album: "The Marshall Mathers LP", duration: "6:44", explicit: true, artwork: ART.eminemMmlp },
        { videoId: "eJO5HU_7_1w", title: "The Real Slim Shady", artist: "Eminem", album: "The Marshall Mathers LP", duration: "4:29", explicit: true, artwork: ART.eminemMmlp },
        { videoId: "xFYQQPAOz7Y", title: "Lose Yourself", artist: "Eminem", album: "8 Mile", duration: "5:28", explicit: true, artwork: ART.eminemMmlp },
      ],
    },
    {
      id: "alb-biggie-ready",
      browseId: "",
      type: "album",
      title: "Ready to Die",
      artist: "The Notorious B.I.G.",
      year: "1994",
      genre: "90s Hip-Hop Classic",
      artwork: ART.biggieReady,
      tracks: [
        { videoId: "_JZom_gVfuw", title: "Juicy", artist: "The Notorious B.I.G.", album: "Ready to Die", duration: "4:13", explicit: true, artwork: ART.biggieReady },
        { videoId: "phaJXp_zMYM", title: "Big Poppa", artist: "The Notorious B.I.G.", album: "Ready to Die", duration: "4:22", explicit: true, artwork: ART.biggieReady },
      ],
    },
    {
      id: "alb-biggie-life",
      browseId: "",
      type: "album",
      title: "Life After Death",
      artist: "The Notorious B.I.G.",
      year: "1997",
      genre: "90s Hip-Hop Classic",
      artwork: ART.biggieLife,
      tracks: [
        { videoId: "eaPzCHEQExs", title: "Hypnotize", artist: "The Notorious B.I.G.", album: "Life After Death", duration: "3:51", explicit: true, artwork: ART.biggieLife },
        { videoId: "ss142Aix2Bo", title: "Mo Money Mo Problems (feat. Puff Daddy & Mase)", artist: "The Notorious B.I.G.", album: "Life After Death", duration: "4:18", explicit: true, artwork: ART.biggieLife },
      ],
    },
    {
      id: "alb-queen-opera",
      browseId: "",
      type: "album",
      title: "A Night at the Opera",
      artist: "Queen",
      year: "1975",
      genre: "Classic Rock",
      artwork: ART.queenOpera,
      tracks: [
        { videoId: "fJ9rUzIMcZQ", title: "Bohemian Rhapsody", artist: "Queen", album: "A Night at the Opera", duration: "6:00", explicit: false, artwork: ART.queenOpera },
        { videoId: "MHi9mKq0slA", title: "Don't Stop Me Now", artist: "Queen", album: "Jazz", duration: "3:31", explicit: false, artwork: ART.queenOpera },
      ],
    },
    {
      id: "alb-queen-news",
      browseId: "",
      type: "album",
      title: "News of the World",
      artist: "Queen",
      year: "1977",
      genre: "Classic Rock",
      artwork: ART.queenNews,
      tracks: [
        { videoId: "-tJYN-eG1zk", title: "We Will Rock You", artist: "Queen", album: "News of the World", duration: "2:15", explicit: false, artwork: ART.queenNews },
        { videoId: "04854XqcfCY", title: "We Are the Champions", artist: "Queen", album: "News of the World", duration: "3:05", explicit: false, artwork: ART.queenNews },
      ],
    },
    {
      id: "alb-queen-game",
      browseId: "",
      type: "album",
      title: "The Game",
      artist: "Queen",
      year: "1980",
      genre: "Classic Rock",
      artwork: ART.queenGame,
      tracks: [
        { videoId: "OdurVND-DSs", title: "Another One Bites the Dust", artist: "Queen", album: "The Game", duration: "3:50", explicit: false, artwork: ART.queenGame },
      ],
    },
    {
      id: "alb-lp-hybrid",
      browseId: "",
      type: "album",
      title: "Hybrid Theory",
      artist: "Linkin Park",
      year: "2000",
      genre: "Alternative Rock / Nu-Metal",
      artwork: ART.lpHybrid,
      tracks: [
        { videoId: "eVTXPUF4Oz4", title: "In the End", artist: "Linkin Park", album: "Hybrid Theory", duration: "3:39", explicit: false, artwork: ART.lpHybrid },
        { videoId: "Gd9OhYroLN0", title: "Crawling", artist: "Linkin Park", album: "Hybrid Theory", duration: "3:37", explicit: false, artwork: ART.lpHybrid },
      ],
    },
    {
      id: "alb-lp-meteora",
      browseId: "",
      type: "album",
      title: "Meteora",
      artist: "Linkin Park",
      year: "2003",
      genre: "Alternative Rock",
      artwork: ART.lpMeteora,
      tracks: [
        { videoId: "vuFdq_jWeko", title: "Numb", artist: "Linkin Park", album: "Meteora", duration: "3:08", explicit: false, artwork: ART.lpMeteora },
        { videoId: "LYU-8IFcDPw", title: "Faint", artist: "Linkin Park", album: "Meteora", duration: "2:49", explicit: false, artwork: ART.lpMeteora },
      ],
    },
    {
      id: "alb-2pac-alleyez",
      browseId: "",
      type: "album",
      title: "All Eyez on Me",
      artist: "2Pac",
      year: "1996",
      genre: "90s Hip-Hop Classic",
      artwork: ART.tupacAllEyez,
      tracks: [
        { videoId: "J7_bMdYfSws", title: "California Love (feat. Dr. Dre)", artist: "2Pac", album: "All Eyez on Me", duration: "4:46", explicit: true, artwork: ART.tupacAllEyez },
      ],
    },
    {
      id: "alb-nirvana-nevermind",
      browseId: "",
      type: "album",
      title: "Nevermind",
      artist: "Nirvana",
      year: "1991",
      genre: "Grunge / Rock",
      artwork: ART.nirvanaNevermind,
      tracks: [
        { videoId: "JyGNABrosb8", title: "Smells Like Teen Spirit", artist: "Nirvana", album: "Nevermind", duration: "5:02", explicit: false, artwork: ART.nirvanaNevermind },
      ],
    },
    {
      id: "alb-dre-2001",
      browseId: "",
      type: "album",
      title: "2001",
      artist: "Dr. Dre",
      year: "1999",
      genre: "Hip-Hop",
      artwork: ART.dre2001,
      tracks: [
        { videoId: "_CL6n0FJZpk", title: "Still D.R.E. (feat. Snoop Dogg)", artist: "Dr. Dre", album: "2001", duration: "4:51", explicit: true, artwork: ART.dre2001 },
      ],
    },
    {
      id: "alb-coldplay-rush",
      browseId: "",
      type: "album",
      title: "A Rush of Blood to the Head",
      artist: "Coldplay",
      year: "2002",
      genre: "Alternative Rock",
      artwork: ART.coldplayRush,
      tracks: [
        { videoId: "PFW2uSCZ0uE", title: "Clocks", artist: "Coldplay", album: "A Rush of Blood to the Head", duration: "5:09", explicit: false, artwork: ART.coldplayRush },
        { videoId: "RB-RcX5DS5A", title: "The Scientist", artist: "Coldplay", album: "A Rush of Blood to the Head", duration: "4:26", explicit: false, artwork: ART.coldplayRush },
      ],
    },
    {
      id: "alb-coldplay-viva",
      browseId: "",
      type: "album",
      title: "Viva La Vida or Death and All His Friends",
      artist: "Coldplay",
      year: "2008",
      genre: "Alternative / Pop Rock",
      artwork: ART.coldplayViva,
      tracks: [
        { videoId: "dvgZkm1xWPE", title: "Viva La Vida", artist: "Coldplay", album: "Viva La Vida", duration: "4:03", explicit: false, artwork: ART.coldplayViva },
        { videoId: "1G4isv_Fylg", title: "Paradise", artist: "Coldplay", album: "Mylo Xyloto", duration: "4:21", explicit: false, artwork: ART.coldplayViva },
      ],
    },
    {
      id: "alb-u2-joshua",
      browseId: "",
      type: "album",
      title: "The Joshua Tree",
      artist: "U2",
      year: "1987",
      genre: "Rock Classic",
      artwork: ART.u2Joshua,
      tracks: [
        { videoId: "ujNeHIo7oTE", title: "With or Without You", artist: "U2", album: "The Joshua Tree", duration: "4:53", explicit: false, artwork: ART.u2Joshua },
        { videoId: "WfunypXsBO4", title: "Where the Streets Have No Name", artist: "U2", album: "The Joshua Tree", duration: "5:37", explicit: false, artwork: ART.u2Joshua },
      ],
    },
    {
      id: "alb-u2-achtung",
      browseId: "",
      type: "album",
      title: "Achtung Baby",
      artist: "U2",
      year: "1991",
      genre: "Alternative Rock",
      artwork: ART.u2Achtung,
      tracks: [
        { videoId: "ftjEcrrf7r0", title: "One", artist: "U2", album: "Achtung Baby", duration: "4:34", explicit: false, artwork: ART.u2Achtung },
      ],
    },
    {
      id: "alb-enrique-euphoria",
      browseId: "",
      type: "album",
      title: "Euphoria",
      artist: "Enrique Iglesias",
      year: "2010",
      genre: "Latin Pop / Dance",
      artwork: ART.enriqueEuphoria,
      tracks: [
        { videoId: "r_a75To0efE", title: "I Like It (feat. Pitbull)", artist: "Enrique Iglesias", album: "Euphoria", duration: "3:52", explicit: false, artwork: ART.enriqueEuphoria },
        { videoId: "b8I-7Wk_Vbc", title: "Bailando (feat. Descemer Bueno & Gente De Zona)", artist: "Enrique Iglesias", album: "Sex and Love", duration: "4:32", explicit: false, artwork: ART.enriqueEuphoria },
      ],
    },
    {
      id: "alb-enrique-escape",
      browseId: "",
      type: "album",
      title: "Escape",
      artist: "Enrique Iglesias",
      year: "2001",
      genre: "Pop",
      artwork: ART.enriqueEscape,
      tracks: [
        { videoId: "koJlIGDImiU", title: "Hero", artist: "Enrique Iglesias", album: "Escape", duration: "4:23", explicit: false, artwork: ART.enriqueEscape },
      ],
    },
    {
      id: "alb-pitbull-planet",
      browseId: "",
      type: "album",
      title: "Planet Pit",
      artist: "Pitbull",
      year: "2011",
      genre: "Dance / Pop Rap",
      artwork: ART.pitbullPlanet,
      tracks: [
        { videoId: "EPo5wWmKEaI", title: "Give Me Everything (feat. Ne-Yo, Afrojack & Nayer)", artist: "Pitbull", album: "Planet Pit", duration: "4:27", explicit: false, artwork: ART.pitbullPlanet },
        { videoId: "SmM0653YvXU", title: "Rain Over Me (feat. Marc Anthony)", artist: "Pitbull", album: "Planet Pit", duration: "3:54", explicit: false, artwork: ART.pitbullPlanet },
      ],
    },
    {
      id: "alb-aha-hunting",
      browseId: "",
      type: "album",
      title: "Hunting High and Low",
      artist: "a-ha",
      year: "1985",
      genre: "80s Synth-Pop · Retro",
      artwork: ART.ahaHunting,
      tracks: [
        { videoId: "MIgK3zOk0zg", title: "Take On Me", artist: "a-ha", album: "Hunting High and Low", duration: "3:49", explicit: false, artwork: ART.ahaHunting },
      ],
    },
    {
      id: "alb-tears-chair",
      browseId: "",
      type: "album",
      title: "Songs from the Big Chair",
      artist: "Tears for Fears",
      year: "1985",
      genre: "80s New Wave · Retro",
      artwork: ART.tearsChair,
      tracks: [
        { videoId: "SFU1GeGFpzY", title: "Everybody Wants to Rule the World", artist: "Tears for Fears", album: "Songs from the Big Chair", duration: "4:11", explicit: false, artwork: ART.tearsChair },
      ],
    },
    {
      id: "alb-mj-thriller",
      browseId: "",
      type: "album",
      title: "Thriller",
      artist: "Michael Jackson",
      year: "1982",
      genre: "Pop · Retro Classic",
      artwork: ART.mjThriller,
      tracks: [
        { videoId: "Zi_XLOBDo_Y", title: "Billie Jean", artist: "Michael Jackson", album: "Thriller", duration: "4:56", explicit: false, artwork: ART.mjThriller },
        { videoId: "oRdxUFDoQe0", title: "Beat It", artist: "Michael Jackson", album: "Thriller", duration: "4:59", explicit: false, artwork: ART.mjThriller },
      ],
    },
    {
      id: "alb-after-hours",
      browseId: "",
      type: "album",
      title: "After Hours",
      artist: "The Weeknd",
      year: "2020",
      genre: "R&B / Synth-Pop",
      artwork: ART.afterHours,
      tracks: [
        { videoId: "fHI8X4OXluQ", title: "Blinding Lights", artist: "The Weeknd", album: "After Hours", duration: "3:20", explicit: false, artwork: ART.afterHours },
        { videoId: "XXYlFu3uK5o", title: "Save Your Tears", artist: "The Weeknd", album: "After Hours", duration: "3:35", explicit: false, artwork: ART.afterHours },
        { videoId: "1DpH-icPpl0", title: "Heartless", artist: "The Weeknd", album: "After Hours", duration: "3:18", explicit: true, artwork: ART.afterHours },
      ],
    },
    {
      id: "alb-ram",
      browseId: "",
      type: "album",
      title: "Random Access Memories",
      artist: "Daft Punk",
      year: "2013",
      genre: "Electronic / Disco",
      artwork: ART.ram,
      tracks: [
        { videoId: "5NV6Rdv1a3I", title: "Get Lucky (feat. Pharrell Williams)", artist: "Daft Punk", album: "Random Access Memories", duration: "4:08", explicit: false, artwork: ART.ram },
        { videoId: "a5uQMwRMHcs", title: "Instant Crush (feat. Julian Casablancas)", artist: "Daft Punk", album: "Random Access Memories", duration: "5:37", explicit: false, artwork: ART.ram },
      ],
    },
    {
      id: "alb-future-nostalgia",
      browseId: "",
      type: "album",
      title: "Future Nostalgia",
      artist: "Dua Lipa",
      year: "2020",
      genre: "Pop / Dance",
      artwork: ART.futureNostalgia,
      tracks: [
        { videoId: "oygrmJFKYZY", title: "Don't Start Now", artist: "Dua Lipa", album: "Future Nostalgia", duration: "3:03", explicit: false, artwork: ART.futureNostalgia },
        { videoId: "TUVcZfQe-Kw", title: "Levitating", artist: "Dua Lipa", album: "Future Nostalgia", duration: "3:23", explicit: false, artwork: ART.futureNostalgia },
      ],
    },
    {
      id: "alb-currents",
      browseId: "",
      type: "album",
      title: "Currents",
      artist: "Tame Impala",
      year: "2015",
      genre: "Indie / Psychedelic",
      artwork: ART.currents,
      tracks: [
        { videoId: "sBzrzS1Ag_g", title: "The Less I Know the Better", artist: "Tame Impala", album: "Currents", duration: "3:36", explicit: true, artwork: ART.currents },
        { videoId: "pFxdKI24g8k", title: "Let It Happen", artist: "Tame Impala", album: "Currents", duration: "7:47", explicit: false, artwork: ART.currents },
      ],
    },
  ];

  const CURATED_HEROES = [
    {
      eyebrow: "TOP PICK FOR YOU",
      title: "The Eminem Show",
      subtitle: "Eminem · Hip-Hop Classic",
      albumId: "alb-eminem-show",
      artwork: ART.eminemShow,
    },
    {
      eyebrow: "ESSENTIAL ROCK",
      title: "Hybrid Theory",
      subtitle: "Linkin Park · Alternative Rock",
      albumId: "alb-lp-hybrid",
      artwork: ART.lpHybrid,
    },
    {
      eyebrow: "TIMELESS LEGENDS",
      title: "A Night at the Opera",
      subtitle: "Queen · Classic Rock",
      albumId: "alb-queen-opera",
      artwork: ART.queenOpera,
    },
  ];

  let searchController = null;

  async function apiGet(url, signal = undefined) {
    try {
      const res = await fetch(url, signal ? { signal } : undefined);
      const json = await res.json();
      if (json && json.ok && json.data) {
        return { live: true, data: json.data };
      }
    } catch (_) {
      // Fall back to curated catalog
    }
    return { live: false, data: null };
  }

  async function fetchHome() {
    const res = await apiGet("/api/ytm/home");
    return res;
  }

  async function fetchCharts() {
    return apiGet("/api/ytm/charts");
  }

  async function search(query, filter = "") {
    if (searchController) {
      try { searchController.abort(); } catch (_) {}
    }
    searchController = new AbortController();
    const q = encodeURIComponent(query);
    const f = filter ? `&filter=${encodeURIComponent(filter)}` : "";
    const res = await apiGet(`/api/ytm/search?q=${q}${f}`, searchController.signal);
    if (res.live) return res.data;

    // Local fallback search across curated albums & tracks
    const lq = query.toLowerCase();
    const songs = [];
    const albums = [];
    const artistsMap = new Map();

    for (const alb of CURATED_ALBUMS) {
      if (alb.title.toLowerCase().includes(lq) || alb.artist.toLowerCase().includes(lq) || alb.genre.toLowerCase().includes(lq)) {
        albums.push(alb);
      }
      if (alb.artist.toLowerCase().includes(lq)) {
        artistsMap.set(alb.artist, { type: "artist", title: alb.artist, artist: alb.artist, artwork: alb.artwork, localId: alb.artist });
      }
      for (const tr of alb.tracks) {
        if (tr.title.toLowerCase().includes(lq) || tr.artist.toLowerCase().includes(lq) || alb.title.toLowerCase().includes(lq)) {
          songs.push(tr);
        }
      }
    }
    return {
      query,
      songs,
      albums,
      artists: Array.from(artistsMap.values()),
      playlists: [],
    };
  }

  async function fetchAlbum(idOrBrowseId) {
    const local = CURATED_ALBUMS.find((a) => a.id === idOrBrowseId);
    if (local) return local;
    const res = await apiGet(`/api/ytm/album?id=${encodeURIComponent(idOrBrowseId)}`);
    if (res.live) return res.data;
    return CURATED_ALBUMS[0];
  }

  async function fetchPlaylist(browseId) {
    const res = await apiGet(`/api/ytm/playlist?id=${encodeURIComponent(browseId)}`);
    if (res.live) return res.data;
    return CURATED_ALBUMS[0];
  }

  async function fetchArtist(idOrName) {
    if (idOrName.startsWith("UC")) {
      const res = await apiGet(`/api/ytm/artist?id=${encodeURIComponent(idOrName)}`);
      if (res.live) return res.data;
    }
    const matchingAlbums = CURATED_ALBUMS.filter(
      (a) => a.artist.toLowerCase() === idOrName.toLowerCase()
    );
    const allTracks = matchingAlbums.flatMap((a) => a.tracks);
    return {
      name: matchingAlbums[0]?.artist || idOrName,
      subscribers: "Featured Artist",
      artwork: matchingAlbums[0]?.artwork || thumb("4NRXx6U8ABQ"),
      songs: allTracks.length ? allTracks : CURATED_ALBUMS[0].tracks,
      albums: matchingAlbums.length ? matchingAlbums : CURATED_ALBUMS.slice(0, 3),
      singles: [],
      related: [],
    };
  }

  async function fetchUpNext(videoId) {
    const res = await apiGet(`/api/ytm/upnext?videoId=${encodeURIComponent(videoId)}`);
    if (res.live && Array.isArray(res.data)) return res.data;
    return getAllTracks().filter((t) => t.videoId !== videoId).slice(0, 8);
  }

  async function fetchLyrics(videoId, title = "", artist = "") {
    const qs = `videoId=${encodeURIComponent(videoId || "")}&title=${encodeURIComponent(title || "")}&artist=${encodeURIComponent(artist || "")}`;
    const res = await apiGet(`/api/ytm/lyrics?${qs}`);
    if (res.live && (res.data?.synced || res.data?.lyrics)) return res.data;
    return { synced: false, lines: [], lyrics: "", source: "" };
  }

  function getAllTracks() {
    return CURATED_ALBUMS.flatMap((a) => a.tracks);
  }

  function getAllArtists() {
    const map = new Map();
    for (const alb of CURATED_ALBUMS) {
      if (!map.has(alb.artist)) {
        map.set(alb.artist, { name: alb.artist, artwork: alb.artwork, albums: [alb] });
      } else {
        map.get(alb.artist).albums.push(alb);
      }
    }
    return Array.from(map.values());
  }

  return {
    GENRES,
    RADIO_STATIONS,
    CURATED_ALBUMS,
    CURATED_HEROES,
    fetchHome,
    fetchCharts,
    search,
    fetchAlbum,
    fetchPlaylist,
    fetchArtist,
    fetchUpNext,
    fetchLyrics,
    getAllTracks,
    getAllArtists,
  };
})();
