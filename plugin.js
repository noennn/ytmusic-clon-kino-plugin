const WEB_KEY = "AIzaSyC9XL3ZjWddXya6X74dJoCTL-WEYFDNX30";
const VISIONOS_KEY = "AIzaSyB-63vPrdThhKuerbB2N_l7Kwwcxj6yUAc";
const UA = "Mozilla/5.0 (X11; Linux x86_64; rv:154.0) Gecko/20100101 Firefox/154.0";
const VISIONOS_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15";
const CLIENT_VERSION = "1.20261130.07.00";

function clean(s) {
  if (!s) return "";
  return String(s).replace(/<[^>]+>/g, " ").replace(/&#0?38;|&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/\s+/g, " ").trim();
}

function cookieHeader() {
  try {
    const v = kino.config.get("cookieHeader");
    return v ? String(v).trim() : "";
  } catch (e) {
    return "";
  }
}

let visitorDataCache = "";

async function innertube(path, body, useVisionos) {
  const key = useVisionos ? VISIONOS_KEY : WEB_KEY;
  const host = useVisionos ? "https://www.youtube.com" : "https://music.youtube.com";
  const headers = {
    "User-Agent": useVisionos ? VISIONOS_UA : UA,
    "Content-Type": "application/json",
    "Accept": "application/json",
    "Origin": useVisionos ? "https://www.youtube.com" : "https://music.youtube.com",
    "Referer": useVisionos ? "https://www.youtube.com/" : "https://music.youtube.com/",
    "X-YouTube-Client-Name": useVisionos ? "101" : "67",
    "X-YouTube-Client-Version": useVisionos ? "1.02" : CLIENT_VERSION,
    "X-Goog-Api-Key": key,
    "Accept-Language": "es-MX,es;q=0.9,en;q=0.7",
  };
  const cookie = cookieHeader();
  if (cookie) headers["Cookie"] = cookie;
  const r = await kino.fetch(host + "/youtubei/v1/" + path + "?key=" + key + "&prettyPrint=false", {
    method: "POST",
    maxBytes: 2000000,
    headers,
    body: JSON.stringify(body),
  });
  if (!r.ok) throw kino.error("unavailable", path + " http " + r.status);
  let data;
  try {
    data = r.json();
  } catch (e) {
    data = JSON.parse(r.text());
  }
  try {
    const vd = data && data.responseContext && data.responseContext.visitorData;
    if (vd) visitorDataCache = vd;
  } catch (e) {}
  return data;
}

async function innertubePlayer(body, clientName, clientVersion, clientNum, ua, key) {
  const headers = {
    "User-Agent": ua,
    "Content-Type": "application/json",
    "Accept": "application/json",
    "Origin": "https://www.youtube.com",
    "Referer": "https://www.youtube.com/",
    "X-YouTube-Client-Name": String(clientNum),
    "X-YouTube-Client-Version": clientVersion,
    "X-Goog-Api-Key": key,
    "Accept-Language": "en-US,en;q=0.9",
  };
  const cookie = cookieHeader();
  if (cookie) headers["Cookie"] = cookie;
  const r = await kino.fetch("https://www.youtube.com/youtubei/v1/player?key=" + key + "&prettyPrint=false", {
    method: "POST",
    maxBytes: 2000000,
    headers,
    body: JSON.stringify(body),
  });
  if (!r.ok) throw kino.error("unavailable", "player http " + r.status);
  try {
    return r.json();
  } catch (e) {
    return JSON.parse(r.text());
  }
}

function webContext() {
  return {
    context: {
      client: {
        clientName: "WEB_REMIX",
        clientVersion: CLIENT_VERSION,
        hl: "es",
        gl: "MX",
        platform: "DESKTOP",
      },
    },
  };
}

function runsText(runs) {
  if (!Array.isArray(runs)) return "";
  return runs.map((r) => (r && r.text) || "").join("");
}

function collectRenderers(node, out, depth) {
  if (!node || typeof node !== "object" || depth > 14) return;
  if (Array.isArray(node)) {
    for (const v of node) collectRenderers(v, out, depth + 1);
    return;
  }
  for (const key of ["musicResponsiveListItemRenderer", "musicTwoRowItemRenderer", "playlistPanelVideoRenderer"]) {
    if (node[key] && typeof node[key] === "object") out.push(node[key]);
  }
  for (const k of Object.keys(node)) collectRenderers(node[k], out, depth + 1);
}

function findThumbs(node, out, depth) {
  if (!node || typeof node !== "object" || depth > 8) return;
  if (Array.isArray(node)) {
    for (const v of node) findThumbs(v, out, depth + 1);
    return;
  }
  if (Array.isArray(node.thumbnails)) {
    for (const t of node.thumbnails) if (t && t.url) out.push(t.url);
  }
  for (const k of Object.keys(node)) findThumbs(node[k], out, depth + 1);
}

function thumbOf(renderer) {
  const thumbs = [];
  findThumbs(renderer, thumbs, 0);
  return thumbs.length ? thumbs[thumbs.length - 1] : "";
}

function hiThumb(url) {
  if (!url) return url;
  return url.replace(/=w\d+-h\d+[^"'\s]*$/, "=w1080-h1080-l90-rj").replace(/=s\d+[^"'\s]*$/, "=s1080");
}

function navIds(renderer) {
  const s = JSON.stringify(renderer || {});
  const vm = s.match(/"videoId":"([^"]+)"/);
  const bm = s.match(/"browseId":"([^"]+)"/);
  return { videoId: vm ? vm[1] : "", browseId: bm ? bm[1] : "" };
}

function flexText(renderer, idx) {
  const cols = renderer.flexColumns;
  if (!Array.isArray(cols) || !cols[idx]) return "";
  const col = cols[idx].musicResponsiveListItemFlexColumnRenderer;
  return col ? runsText(col.text && col.text.runs) : "";
}

function rendererToItem(renderer) {
  const { videoId, browseId } = navIds(renderer);
  const thumb = thumbOf(renderer);
  let title = "";
  let artist = "";
  if (renderer.flexColumns) {
    title = flexText(renderer, 0);
    const flexArtist = flexText(renderer, 1).replace(/•.*$/, "").trim();
    const label =
      renderer.overlay &&
      renderer.overlay.musicItemThumbnailOverlayRenderer &&
      renderer.overlay.musicItemThumbnailOverlayRenderer.content &&
      renderer.overlay.musicItemThumbnailOverlayRenderer.content.musicPlayButtonRenderer &&
      renderer.overlay.musicItemThumbnailOverlayRenderer.content.musicPlayButtonRenderer.accessibilityPlayData &&
      renderer.overlay.musicItemThumbnailOverlayRenderer.content.musicPlayButtonRenderer.accessibilityPlayData.accessibilityData &&
      renderer.overlay.musicItemThumbnailOverlayRenderer.content.musicPlayButtonRenderer.accessibilityPlayData.accessibilityData.label;
    const labelArtist = label && label.lastIndexOf(" - ") > 0 ? label.slice(label.lastIndexOf(" - ") + 3).trim() : "";
    const isTypeWord = /^(canción|video|álbum|playlist|artista|perfil|sencillo|ep|podcast)$/i.test(flexArtist);
    artist = isTypeWord || !flexArtist ? labelArtist : flexArtist;
  } else if (renderer.title) {
    title = runsText(renderer.title.runs);
    artist = renderer.subtitle ? runsText(renderer.subtitle.runs) : "";
  } else if (renderer.longBylineText) {
    title = runsText(renderer.title && renderer.title.runs);
    artist = runsText(renderer.longBylineText.runs);
  }
  title = clean(title);
  artist = clean(artist);
  if (!title) return null;
  if (videoId) {
    const artistBrowseM = JSON.stringify(renderer).match(/"browseId":"(UC[^"]+)"/);
    const trackArgs = { ref: videoId };
    if (artistBrowseM) trackArgs.artist = artistBrowseM[1];
    if (artist) trackArgs.artistName = artist;
    const item = {
      id: videoId,
      ref: videoId,
      title,
      kind: "music",
      artist: artist || undefined,
      poster: hiThumb(thumb) || undefined,
      backdrop: hiThumb(thumb) || undefined,
      ids: { youtube: videoId },
      open: { screen: { route: "track", args: trackArgs } },
    };
    if (artist) {
      item.badges = [artist.slice(0, 20)];
    }
    return item;
  }
  if (browseId) {
    const safeId = browseId.replace(/[^A-Za-z0-9._~-]+/g, "-").slice(0, 128) || "item";
    return {
      id: safeId,
      ref: browseId,
      title,
      kind: "series",
      poster: hiThumb(thumb) || undefined,
      backdrop: hiThumb(thumb) || undefined,
      open: { screen: { route: "artist", args: { browseId } } },
    };
  }
  return null;
}

function itemsFromData(data) {
  const renderers = [];
  collectRenderers(data, renderers, 0);
  const out = [];
  const seen = new Set();
  for (const r of renderers) {
    const item = rendererToItem(r);
    if (!item || seen.has(item.ref)) continue;
    seen.add(item.ref);
    out.push(item);
  }
  return out;
}

function continuationOf(data) {
  const stack = [data];
  while (stack.length) {
    const o = stack.pop();
    if (!o || typeof o !== "object") continue;
    if (o.nextContinuationData && o.nextContinuationData.continuation) return o.nextContinuationData.continuation;
    for (const k of Object.keys(o)) stack.push(o[k]);
  }
  return null;
}

async function browseData(browseId, continuation) {
  const body = webContext();
  if (continuation) body.continuation = continuation;
  else body.browseId = browseId;
  return await innertube("browse", body, false);
}

const artistThumbCache = new Map();

async function enrichArtistBackdrops(items) {
  const byArtist = new Map();
  for (const it of items || []) {
    const aid = it && it.open && it.open.screen && it.open.screen.args && it.open.screen.args.artist;
    if (!aid) continue;
    if (!byArtist.has(aid)) byArtist.set(aid, []);
    byArtist.get(aid).push(it);
  }
  let n = 0;
  for (const [aid, list] of byArtist) {
    if (n >= 3) break;
    n++;
    try {
      let thumb = artistThumbCache.get(aid) || "";
      if (!thumb) {
        const adata = await browseData(aid, null);
        thumb = headerThumb(adata);
        if (thumb) artistThumbCache.set(aid, thumb);
      }
      if (thumb) for (const it of list) it.backdrop = hiThumb(thumb);
    } catch (e) {}
  }
  return items;
}

export async function search(query) {
  const q = query && typeof query === "object" ? query.q : query;
  const term = q ? String(q).trim() : "";
  if (!term) {
    const data = await browseData("FEmusic_home", null);
    return await enrichArtistBackdrops(itemsFromData(data).slice(0, 24));
  }
  const body = webContext();
  body.query = term;
  body.params = "EgWkaHJlYXN1bHRzEGgIARAAGAA%3D";
  const data = await innertube("search", body, false);
  return await enrichArtistBackdrops(itemsFromData(data));
}

export async function home() {
  const rows = [];
  try {
    const data = await browseData("FEmusic_home", null);
    const items = await enrichArtistBackdrops(itemsFromData(data).slice(0, 24));
    if (items.length) rows.push({ id: "home", title: "Inicio", ref: "FEmusic_home", items });
  } catch (e) {}
  try {
    const data = await browseData("FEmusic_charts", null);
    const items = await enrichArtistBackdrops(itemsFromData(data).filter((x) => x.kind === "music").slice(0, 24));
    if (items.length) rows.push({ id: "charts", title: "Popular", ref: "FEmusic_charts", items });
  } catch (e) {}
  return rows;
}

export async function browse(ref, cursor) {
  const browseId = String(ref || "FEmusic_home");
  const data = await browseData(browseId.replace(/^.*browseId=/, ""), cursor || null);
  return { items: await enrichArtistBackdrops(itemsFromData(data)), next: continuationOf(data) };
}

function headerThumb(data) {
  const stack = [data];
  while (stack.length) {
    const o = stack.pop();
    if (!o || typeof o !== "object") continue;
    const h = o.musicDetailHeaderRenderer || o.musicImmersiveHeaderRenderer;
    if (h) {
      const thumbs = [];
      findThumbs(h, thumbs, 0);
      if (thumbs.length) return thumbs[thumbs.length - 1];
    }
    for (const k of Object.keys(o)) stack.push(o[k]);
  }
  return "";
}

function findHeaderTitle(data) {
  const stack = [data];
  while (stack.length) {
    const o = stack.pop();
    if (!o || typeof o !== "object") continue;
    const h = o.musicDetailHeaderRenderer || o.musicImmersiveHeaderRenderer;
    if (h && h.title && h.title.runs) return clean(runsText(h.title.runs));
    for (const k of Object.keys(o)) stack.push(o[k]);
  }
  return "";
}

function firstArtistArgs(songs) {
  for (const s of songs || []) {
    const a = s && s.open && s.open.screen && s.open.screen.args;
    if (a && a.artist) return a;
  }
  return null;
}

export async function episodes(ref) {
  const browseId = String(ref || "");
  if (/^[A-Za-z0-9_-]{11}$/.test(browseId)) {
    let title = "Pista";
    let thumb = "";
    let vdAuthor = "";
    let vdChannelId = "";
    try {
      const body = webContext();
      body.videoId = browseId;
      const data = await innertube("player", body, false);
      const vd = (data && data.videoDetails) || {};
      if (vd.title) title = vd.title;
      vdAuthor = vd.author || "";
      vdChannelId = vd.channelId || "";
      const thumbs = vd.thumbnail && vd.thumbnail.thumbnails;
      if (Array.isArray(thumbs) && thumbs.length) thumb = thumbs[thumbs.length - 1].url || "";
    } catch (e) {}
    const eps = [{ season: 1, number: 1, ref: browseId, title, still: thumb || undefined }];
    let artistBackdrop = "";
    try {
      const channelId = vdChannelId;
      if (channelId) {
        const adata = await browseData(channelId, null);
        artistBackdrop = headerThumb(adata);
      }
    } catch (e) {}
    let related = [];
    try {
      const nbody = webContext();
      nbody.videoId = browseId;
      const ndata = await innertube("next", nbody, false);
      related = itemsFromData(ndata).filter((x) => x.kind === "music" && x.ref !== browseId).slice(0, 8);
    } catch (e) {}
    if (!related.length) {
      try {
        const author = (vdAuthor || "").trim();
        if (author) {
          const sbody = webContext();
          sbody.query = author;
          sbody.params = "EgWkaHJlYXN1bHRzEGgIARAAGAA%3D";
          const sdata = await innertube("search", sbody, false);
          related = itemsFromData(sdata).filter((x) => x.kind === "music" && x.ref !== browseId).slice(0, 8);
        }
      } catch (e) {}
    }
    related.forEach((s, i) => {
      eps.push({ season: 1, number: i + 2, ref: s.ref, title: s.title, still: s.poster });
    });
    return {
      series: {
        title,
        poster: hiThumb(thumb) || undefined,
        backdrop: hiThumb(artistBackdrop || thumb) || undefined,
      },
      episodes: eps,
    };
  }
  const data = await browseData(browseId, null);
  const songs = itemsFromData(data).filter((x) => x.kind === "music");
  const title = findHeaderTitle(data) || browseId;
  const cover = headerThumb(data);
  let backdrop = cover;
  const aa = firstArtistArgs(songs);
  if (aa && aa.artist && aa.artist !== browseId) {
    try {
      const adata = await browseData(aa.artist, null);
      backdrop = headerThumb(adata) || cover;
    } catch (e) {}
  }
  return {
    series: { title, poster: hiThumb(cover) || undefined, backdrop: hiThumb(backdrop) || undefined },
    episodes: songs.map((s, i) => ({
      season: 1,
      number: i + 1,
      ref: s.ref,
      title: s.title,
      still: s.poster,
    })),
  };
}

function videoIdOf(ref) {
  const s = String(ref || "");
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  try {
    const u = new URL(s);
    return u.searchParams.get("v") || "";
  } catch (e) {
    const m = s.match(/[?&]v=([A-Za-z0-9_-]{11})/) || s.match(/([A-Za-z0-9_-]{11})(?:[?&#]|$)/);
    return m ? m[1] : s;
  }
}

async function fetchVisitorData() {
  if (visitorDataCache) return visitorDataCache;
  try {
    const r = await kino.fetch("https://music.youtube.com/", {
      maxBytes: 2000000,
      headers: { "User-Agent": UA, "Accept-Language": "es-MX,es;q=0.9" },
    });
    if (r.ok) {
      const m = r.text().match(/"VISITOR_DATA":"([^"]+)"/);
      if (m) visitorDataCache = m[1];
    }
  } catch (e) {}
  return visitorDataCache || "";
}

export async function resolve(ref) {
  const videoId = videoIdOf(ref);
  if (!videoId) throw kino.error("unavailable", "no video id");
  const vd = (await fetchVisitorData()) || visitorDataCache || "";
  const clients = [
    {
      name: "VISIONOS",
      version: "1.02",
      num: 101,
      key: VISIONOS_KEY,
      ua: VISIONOS_UA,
      client: {
        clientName: "VISIONOS",
        clientVersion: "1.02",
        deviceMake: "Apple",
        deviceModel: "RealityDevice17,1",
        userAgent: VISIONOS_UA,
        osName: "visionOS",
        osVersion: "26.5.23O471",
        hl: "en",
        gl: "US",
        timeZone: "UTC",
        utcOffsetMinutes: 0,
        visitorData: vd || undefined,
      },
    },
    {
      name: "TVHTML5",
      version: "7.20260616.12.00",
      num: 7,
      key: "AIzaSyA8eiZmM1FaDVjRy-df2KTyQ_vz_yYM39w",
      ua: "Mozilla/5.0 (SMART-TV; Linux; Tizen 8.0) AppleWebkit/538.1 (KHTML, like Gecko) SamsungBrowser/4.1 TV Safari/538.1",
      client: {
        clientName: "TVHTML5",
        clientVersion: "7.20260616.12.00",
        userAgent: "Mozilla/5.0 (SMART-TV; Linux; Tizen 8.0) AppleWebkit/538.1 (KHTML, like Gecko) SamsungBrowser/4.1 TV Safari/538.1",
        hl: "en",
        gl: "US",
        visitorData: vd || undefined,
      },
    },
    {
      name: "ANDROID_VR",
      version: "1.65.10",
      num: 28,
      key: "AIzaSyA8eiZmM1FaDVjRy-df2KTyQ_vz_yYM39w",
      ua: "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
      client: {
        clientName: "ANDROID_VR",
        clientVersion: "1.65.10",
        deviceMake: "Oculus",
        deviceModel: "Quest 3",
        osName: "Android",
        osVersion: "12L",
        androidSdkVersion: 32,
        userAgent: "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
        hl: "en",
        gl: "US",
        timeZone: "UTC",
        utcOffsetMinutes: 0,
        visitorData: vd || undefined,
      },
    },
  ];
  const streamHeaders = {
    "User-Agent": VISIONOS_UA,
    "Referer": "https://www.youtube.com/",
    "Origin": "https://www.youtube.com",
  };
  const candidates = [];
  let lastStatus = "";
  for (const c of clients) {
    const body = {
      context: { client: c.client },
      videoId,
      playbackContext: { contentPlaybackContext: { vis: 0, splay: false, lactMilliseconds: "-1" } },
      racyCheckOk: true,
      contentCheckOk: true,
    };
    try {
      const d = await innertubePlayer(body, c.name, c.version, c.num, c.ua, c.key);
      const fmts = (d && d.streamingData && d.streamingData.adaptiveFormats) || [];
      const audios = fmts.filter((f) => (f.mimeType || "").indexOf("audio/") === 0 && f.url);
      audios.sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
      if (audios.length) candidates.push(audios[0]);
      lastStatus = (d && d.playabilityStatus && d.playabilityStatus.status) || lastStatus;
      if (candidates.length >= 2) break;
    } catch (e) {}
  }
  if (!candidates.length) {
    if (lastStatus === "LOGIN_REQUIRED") throw kino.error("unavailable", "login requerido: pega las cookies en la pantalla Cuenta");
    throw kino.error("unavailable", "sin audio disponible");
  }
  let best = candidates[0];
  for (const cand of candidates) {
    try {
      const r = await kino.fetch(cand.url, {
        maxBytes: 262144,
        headers: { ...streamHeaders, "Range": "bytes=0-262143" },
      });
      if (r.ok) {
        best = cand;
        break;
      }
    } catch (e) {}
  }
  return {
    url: best.url,
    mime: (best.mimeType || "audio/mp4").split(";")[0],
    headers: streamHeaders,
    label: "Audio " + Math.round((best.bitrate || 0) / 1000) + " kbps",
  };
}

async function trackScreen(videoId, artistBrowseId, artistName) {
  let title = videoId;
  let artist = "";
  let thumb = "";
  try {
    const pbody = webContext();
    pbody.videoId = videoId;
    const pdata = await innertube("player", pbody, false);
    const vd = (pdata && pdata.videoDetails) || {};
    title = vd.title || title;
    artist = vd.author || "";
    const thumbs = vd.thumbnail && vd.thumbnail.thumbnails;
    if (Array.isArray(thumbs) && thumbs.length) thumb = thumbs[thumbs.length - 1].url || "";
  } catch (e) {}
  let related = [];
  try {
    const nbody = webContext();
    nbody.videoId = videoId;
    const ndata = await innertube("next", nbody, false);
    related = itemsFromData(ndata).filter((x) => x.kind === "music" && x.ref !== videoId).slice(0, 8);
    if (!thumb && related.length && related[0].poster) thumb = related[0].poster;
  } catch (e) {}
  if (!related.length && artist) {
    try {
      const sbody = webContext();
      sbody.query = artist;
      sbody.params = "EgWkaHJlYXN1bHRzEGgIARAAGAA%3D";
      const sdata = await innertube("search", sbody, false);
      related = itemsFromData(sdata).filter((x) => x.kind === "music" && x.ref !== videoId).slice(0, 8);
    } catch (e) {}
  }
  const children = [{ type: "Text", text: title, style: "h1" }];
  if (artistBrowseId) {
    try {
      const adata = await browseData(artistBrowseId, null);
      const artistThumb = headerThumb(adata);
      if (artistThumb) children.push({ type: "Image", url: hiThumb(artistThumb), width: 320, height: 200, borderRadius: "small" });
    } catch (e) {}
  }
  if (thumb) children.push({ type: "Image", url: hiThumb(thumb), width: 320, height: 200, borderRadius: "small" });
  if (artist) children.push({ type: "Text", text: "⭐ " + artist });
  if (artistBrowseId) {
    children.push({
      type: "Button",
      label: "⭐ " + (artistName || artist || "Artista"),
      onTap: { go: { screen: { route: "artist", args: { browseId: artistBrowseId } } } },
    });
  }
  children.push({
    type: "Button",
    label: "▶ Reproducir",
    variant: "primary",
    onTap: { go: { title: { ref: videoId, kind: "music", id: videoId, title } } },
  });
  if (related.length) {
    children.push({ type: "titleRail", title: "Tracks relacionados", items: related });
  }
  return { type: "SingleChildScrollView", children: [{ type: "Column", padding: 16, gap: 12, children }] };
}

async function artistScreen(browseId) {
  const data = await browseData(browseId, null);
  let title = findHeaderTitle(data) || "";
  if (!title) {
    const stack = [data];
    while (stack.length && !title) {
      const o = stack.pop();
      if (!o || typeof o !== "object") continue;
      const h = o.musicImmersiveHeaderRenderer;
      if (h && h.title && h.title.runs) title = clean(runsText(h.title.runs));
      for (const k of Object.keys(o)) stack.push(o[k]);
    }
  }
  if (!title) title = browseId;
  let cover = "";
  try {
    cover = headerThumb(data);
  } catch (e) {}
  const songs = itemsFromData(data).filter((x) => x.kind === "music");
  if (!cover && songs.length && songs[0].poster) cover = songs[0].poster;
  const safeId = browseId.replace(/[^A-Za-z0-9._~-]+/g, "-").slice(0, 128) || "item";
  const children = [{ type: "Text", text: title, style: "h1" }];
  if (cover) children.push({ type: "Image", url: hiThumb(cover), width: 320, height: 200, borderRadius: "small" });
  const aa = firstArtistArgs(songs);
  if (aa && aa.artist && aa.artist !== browseId) {
    children.push({
      type: "Button",
      label: "⭐ " + (aa.artistName || "Artista"),
      onTap: { go: { screen: { route: "artist", args: { browseId: aa.artist } } } },
    });
  }
  children.push({
    type: "Button",
    label: "▶ Abrir",
    variant: "primary",
    onTap: { go: { title: { ref: browseId, kind: "series", id: safeId, title } } },
  });
  if (songs.length) {
    children.push({ type: "titleRail", title: "Tracks", items: songs.slice(0, 12) });
  }
  return { type: "SingleChildScrollView", children: [{ type: "Column", padding: 16, gap: 12, children }] };
}

export async function screen({ route, args } = {}) {
  const p = (route && route.params) || {};
  const trackRef =
    p.ref ||
    (p.args && p.args.ref) ||
    (args && args.ref) ||
    ((route && route.args && route.args.ref) || "");
  if (trackRef && /^[A-Za-z0-9_-]{11}$/.test(String(trackRef))) {
    const artistId = p.artist || (p.args && p.args.artist) || (args && args.artist) || "";
    const artistName = p.artistName || (p.args && p.args.artistName) || (args && args.artistName) || "";
    return await trackScreen(trackRef, artistId, artistName);
  }
  const browseId =
    p.browseId ||
    (p.args && p.args.browseId) ||
    (args && args.browseId) ||
    ((route && route.args && route.args.browseId) || "");
  if (browseId) return await artistScreen(String(browseId));
  const cookie = cookieHeader();
  const children = [
    { type: "Text", text: "YouTube Music", style: "h1" },
    {
      type: "Text",
      text: cookie
        ? "Cuenta vinculada (cookies guardadas). La música suena en segundo plano y la carátula del artista se usa de fondo en el reproductor."
        : "Sin cuenta. Escanea el QR con tu celular, inicia sesión con tu Google ahí (MicroG/navegador del celular) y pega las cookies en Ajustes del plugin (campo «Cookies»).",
    },
    {
      type: "Text",
      text: "Kino no abre el navegador en el TV (muestra un QR). Inicia sesión con Google desde tu celular o con MicroG y pega las cookies (SID, SAPISID, __Secure-3PSID) en Ajustes del plugin, campo «Cookies».",
    },
    {
      type: "QrImage",
      value: "https://accounts.google.com/ServiceLogin?continue=https%3A%2F%2Fmusic.youtube.com",
    },
    {
      type: "Text",
      text: "Sin cookies también puedes escuchar: se usa un cliente de TV anónimo. Con cookies se activa tu biblioteca y listas.",
      style: "caption",
      color: "muted",
    },
  ];
  return { type: "Column", padding: 16, gap: 12, children };
}

export async function screenEvent() {
  return null;
}

let panelArtist = { browseId: "", name: "" };

export async function panel(context = {}) {
  const videoId = videoIdOf(context.ref || "");
  let artist = "";
  panelArtist = { browseId: "", name: "" };
  try {
    const body = webContext();
    body.videoId = videoId;
    const data = await innertube("player", body, false);
    const vd = (data && data.videoDetails) || {};
    artist = vd.author || "";
    const micro = data && data.microformat && data.microformat.playerMicroformatRenderer;
    const channelId = (micro && micro.externalChannelId) || vd.channelId || "";
    panelArtist = { browseId: channelId, name: artist };
  } catch (e) {}
  const elements = [];
  if (artist) elements.push({ type: "section", title: "⭐ " + artist, text: "Toca para abrir su ficha con todos sus tracks." });
  const artistButton = { type: "button", key: "artist", label: "⭐ " + (artist || "Artista") };
  if (panelArtist.browseId) {
    artistButton.go = { screen: { route: "artist", args: { browseId: panelArtist.browseId } } };
  }
  elements.push(artistButton);
  if (videoId) elements.push({ type: "episodes", ref: videoId });
  return { presentation: "panel", title: "Artista y relacionados", elements };
}

export async function panelAction(event, context = {}) {
  if (event && event.key === "artist") {
    if (panelArtist.browseId) {
      return { go: { screen: { route: "artist", args: { browseId: panelArtist.browseId } } } };
    }
    return { go: { screen: { route: "track", args: { ref: videoIdOf(context.ref || "") } } } };
  }
  return null;
}

export async function playerEvent() {
  return null;
}
