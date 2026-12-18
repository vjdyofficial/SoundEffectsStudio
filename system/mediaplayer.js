const { get } = require("http");

const lyricsMgr = new LyricsManager();
const VideoBroadcast = new BroadcastChannel("videobroadcast");

window.SPEED_TIME = 0.25;
window.SPEED_INTERPOLATION = "linear";

function resizeImageFromBytes(data, format, size = 128) {
  return new Promise((resolve) => {
    try {
      const blob = new Blob([new Uint8Array(data)], { type: format });
      const url = URL.createObjectURL(blob);

      const img = new Image();

      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;

        const ctx = canvas.getContext("2d");
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";

        ctx.drawImage(img, 0, 0, size, size);

        const resized = canvas.toDataURL("image/jpeg", 0.7);

        URL.revokeObjectURL(url);
        resolve(resized);
      };

      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };

      img.src = url;
    } catch (e) {
      resolve(null);
    }
  });
}

let rpm = 33;

function getAudioMetadata(fileUrl, type) {
  return new Promise((resolve, reject) => {
    if (!fileUrl) {
      reject(new Error("No file URL provided"));
      return;
    }

    jsmediatags.read(fileUrl, {
      onSuccess: async (tag) => {
        try {
          let cover = null;
          let coverFull = null;

          if (tag.tags.picture) {
            const { data, format } = tag.tags.picture;

            // 🔥 create resized (fast UI)
            cover = await resizeImageFromBytes(data, format, 128);

            // 🧠 keep original (no resize, just encode once)
            const byteArray = new Uint8Array(data);
            const blob = new Blob([byteArray], { type: format });
            coverFull = URL.createObjectURL(blob); // ⚡ faster than base64
          }

          const def = (type === "VIDEO") ? "images/albumart-default_video.svg" : "images/albumart-default.svg";

          const meta = {
            TITLE:
              tag.tags.title || fileUrl.split(/[\\/]/).pop() || "Unknown Title",
            ARTIST: tag.tags.artist || "Unknown Artist",
            ALBUMARTIST: tag.tags.albumartist || "Unknown Artist",
            ALBUM: tag.tags.album || "Unknown Album",
            COVER: cover || def,
            COVER_FULL: coverFull || def,
            TRACK: tag.tags.track || "Unknown",
            YEAR: tag.tags.year || "Unknown",
            DATE: tag.tags.date || "Unknown",
            DISC: tag.tags.disc || "Unknown",
            GENRE: tag.tags.genre || "Unknown",
          };

          resolve(meta);
        } catch (err) {
          reject(err);
        }
      },

      onError: (error) => {
        reject(error);
      },
    });
  });
}

// ---------- cubic-bezier solver ----------
function cubicBezier(x1, y1, x2, y2) {
  // polynomial coefficients
  const cx = 3 * x1,
    bx = 3 * (x2 - x1) - cx,
    ax = 1 - cx - bx;
  const cy = 3 * y1,
    by = 3 * (y2 - y1) - cy,
    ay = 1 - cy - by;

  const sampleX = (t) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t) => ((ay * t + by) * t + cy) * t;
  const sampleDX = (t) => (3 * ax * t + 2 * bx) * t + cx;

  return (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;

    // 1) Newton-Raphson: fast, usually converges in 2-4 steps
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = sampleX(t) - x;
      if (Math.abs(err) < 1e-6) return sampleY(t);
      const d = sampleDX(t);
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }

    // 2) Bisection fallback: always converges
    let lo = 0,
      hi = 1,
      n = 0;
    t = x;
    while (lo < hi && n++ < 30) {
      const xx = sampleX(t);
      if (Math.abs(xx - x) < 1e-6) break;
      if (x > xx) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return sampleY(t);
  };
}

// ---------- presets ----------
const EASINGS = {
  linear: [0, 0, 1, 1],
  ease: [0.25, 0.1, 0.25, 1], // CSS "ease"
  cubic: [0.645, 0.045, 0.355, 1], // easeInOutCubic
  quart: [0.77, 0, 0.175, 1], // easeInOutQuart
  quint: [0.86, 0, 0.07, 1], // easeInOutQuint
};

const overshoot = (amount = 1.56) => ({
  x1: 0.34,
  y1: amount,
  x2: 0.64,
  y2: 1,
});

const backBoth = (pullback = 0.6, overshoot = 0.6) => ({
  x1: 0.68,
  y1: -pullback,
  x2: 0.32,
  y2: 1 + overshoot,
});

// string preset | {x1,y1,x2,y2} | function -> easing function
function resolveEasing(easing = "ease") {
  if (typeof easing === "function") return easing;

  if (typeof easing === "string") {
    const p = EASINGS[easing.trim().toLowerCase()];
    if (p) return cubicBezier(...p);
    console.warn(`Unknown easing "${easing}", using "ease"`);
    return cubicBezier(...EASINGS.ease);
  }

  if (
    easing &&
    ["x1", "y1", "x2", "y2"].every((k) => Number.isFinite(easing[k]))
  ) {
    const { x1, y1, x2, y2 } = easing;
    // x must stay in 0..1 for a valid time -> progress mapping; y may overshoot
    return cubicBezier(
      Math.min(1, Math.max(0, x1)),
      y1,
      Math.min(1, Math.max(0, x2)),
      y2,
    );
  }

  return cubicBezier(...EASINGS.ease);
}

// ---------- the glide ----------
function setPlaybackRateTarget(media, target, duration, easing = "ease") {
  const ease = resolveEasing(easing);
  const clamp = (v) => Math.min(16, Math.max(0.0625, v));

  const token = Symbol();
  media._rateToken = token; // cancels any earlier glide on this element

  const start = media.playbackRate;
  target = clamp(target);
  const t0 = performance.now();

  return (async () => {
    while (media._rateToken === token) {
      const p =
        duration <= 0
          ? 1
          : Math.min((performance.now() - t0) / (duration * 1000), 1);

      media.playbackRate = clamp(start + (target - start) * ease(p));

      if (p >= 1) break; // lands exactly on target
      await new Promise(requestAnimationFrame);
    }
  })();
}

const receiveFromConsole = new BroadcastChannel("sfx-analyze-info");

function getAudioSource(deckId) {
  const id = deckId;

  receiveFromConsole.addEventListener("message", (event) => {
    if (event.data.deck !== id) return; // only process if deck matches

    const { type, data, deck } = event.data;
    if (type === "audio-info") {
      const result = event.data;
      document.getElementById(`bpm${id}`).textContent = result.bpm
        ? `${result.bpm}`
        : "";
      document.getElementById(`key${id}`).textContent = result.key
        ? `- ${result.key}`
        : "";
      document.getElementById(`channellayout${id}`).textContent =
        result.channels ? `- ${getChannelCode(result.channels)}` : "";
    }
  });
}

const sendtoConsole = new BroadcastChannel("main-to-renderer");

function removeLyricsData(id) {
  const container = document.getElementById(`lyricsShow_${id}`);
  container.querySelectorAll('[data-lyrics="true"]').forEach(span => span.remove());
}

async function startLyricsData(file, id) {
    const result = await getEmbeddedLyrics(file);

    // pass synced too (SYLT / [hh:mm:ss] parsed in get.js)
    lyricsMgr.loadDeckLyrics(id, result.lyricsText, result.synced);

    const text = lyricsMgr.getLyricsText(id);   // clean text, no timestamps
    const entries = lyricsMgr.getEntries(id);   // [] when unsynced

    ipcRenderer.send("sendlyrics", id, text);

    const container = document.getElementById(`lyricsShow_${id}`);
    const media = document.getElementById(`media${id}`);

    if (!container || !media) return text;

    // always clear old markers, even if the new track is unsynced
    container.querySelectorAll('[data-lyrics="true"]')
        .forEach(span => span.remove());

    if (!lyricsMgr.isSynced(id)) return text; // nothing to place on the timeline

    // Wait for media metadata
    if (media.readyState < 1) {
        await new Promise(resolve => {
            media.addEventListener("loadedmetadata", resolve, { once: true });
        });
    }

    const duration = media.duration;
    if (!Number.isFinite(duration) || duration <= 0) {
        console.warn("Invalid media duration:", duration);
        return text;
    }

    const frag = document.createDocumentFragment();

    for (const entry of entries) {
        if (!entry.text) continue; // skip empty/instrumental stamps

        const time = Number(entry.time) / 1000; // ms -> s
        if (!Number.isFinite(time)) continue;

        const timePercent = Math.min(Math.max((time / duration) * 100, 0), 100);

        const span = document.createElement("span");
        span.dataset.lyrics = "true";
        span.textContent = entry.text;
        span.style.setProperty("--timepercent", `${timePercent}%`);
        frag.appendChild(span);
    }

    container.appendChild(frag);
    return text;
}


function showMediaInfo(deckAssignment) {
  const el = document.getElementById(`media${deckAssignment}`);

  if (!el) {
    alert(`Deck ${deckAssignment} not found.`);
    return;
  }

  const data = el.dataset;

  alert(
    `Title: ${data.title || "N/A"}\n` +
      `Artist: ${data.artist || "N/A"}\n` +
      `Album: ${data.album || "N/A"}\n` +
      `Track: ${data.track || "N/A"}\n` +
      `Year: ${data.year || "N/A"}\n` +
      `Genre: ${data.genre || "N/A"}`,
    `Metadata Info for Media ${deckAssignment}`,
  );
}

const deckhash = {
  1: "",
  2: "",
  A: "",
  B: "",
  C: "",
  D: "",
};

const deckname = {
  1: "Media",
  2: "Media",
  A: "Audio",
  B: "Audio",
  C: "Audio",
  D: "Audio",
};

const waveformChannel = new BroadcastChannel("waveform");

function getChannelLayoutName(channelCount) {
  switch (channelCount) {
    case 1:
      return "Mono";

    case 2:
      return "Stereo";

    case 3:
      return "Stereo+";

    case 4:
      return "Quad";

    case 5:
      return "5.0";

    case 6:
      return "5.1";

    case 7:
      return "6.1 SMPTE";

    case 8:
      return "7.1";

    default:
      if (channelCount > 8 && channelCount <= 32) {
        return "Surround+";
      }

      return "Unknown";
  }
}

function createWaveform(event) {
  const {
    waveform2,
    width,
    height,
    width2,
    height2,
    channelCount,
    id,
    canvasprocess,
    canvasprocess2,
  } = event.data;

  // Quiet = teal, loud = red. Change the hues to taste.
  const HUE_QUIET = 170;
  const HUE_LOUD = 0;
  const BOOST = 0.6; // below 1 lifts quiet parts so colors are visible

  function intensityColor(point) {
    const level = Math.min(
      1,
      Math.max(Math.abs(point.min), Math.abs(point.max)),
    );
    const t = Math.pow(level, BOOST);
    const hue = HUE_QUIET + (HUE_LOUD - HUE_QUIET) * t;
    const lightness = 35 + t * 30;
    return `hsl(${hue}, 100%, ${lightness}%)`;
  }

  // =========================
  // Canvas 1 - Normal waveform
  // =========================

  const ctx = document.getElementById(canvasprocess).getContext("2d");

  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = "#dfff93";

  const amp = height / 2;

  for (let channel = 0; channel < channelCount; channel++) {
    const channelData = waveform2[channel];
    if (!channelData) continue;
    for (let x = 0; x < width; x++) {
      const point = channelData[x];
      if (!point) continue;
      const { min, max } = point;
      ctx.fillRect(x, (1 + min) * amp, 1, Math.max(1, (max - min) * amp));
    }
  }

  // =========================================
  // Canvas 2 - Multichannel, colored by level
  // =========================================

  const ctx2 = document.getElementById(canvasprocess2).getContext("2d");

  ctx2.clearRect(0, 0, width2, height2);

  const amp2 = height2 / 2;
  const center = height2 / 2;

  for (let channel = 0; channel < channelCount; channel++) {
    const channelData = waveform2[channel];
    if (!channelData) continue;

    for (const [x, point] of channelData.entries()) {
      if (!point) continue;
      const { min, max } = point;

      ctx2.fillStyle = intensityColor(point);
      ctx2.fillRect(x, center + min * amp2, 1, Math.max(1, (max - min) * amp2));
    }
  }

  // =========================
  // Progress, BPM and key
  // =========================

  document.getElementById(`${canvasprocess}_progress`).dataset.mode = "hidden";
  document.getElementById(`${canvasprocess2}_progress`).dataset.mode = "hidden";

  const bpmAlt0 = event.data.bpm["bpm"];
  const bpmAlt1 = event.data.bpm.alternatives[0];
  const bpm = bpmAlt0 < 70 ? bpmAlt1 : bpmAlt0 > 180 ? bpmAlt0 / 2 : bpmAlt0;

  document.getElementById(`key-${id}`).textContent = event.data.key.tonicName;
  document.getElementById(`scale-${id}`).textContent = event.data.key.mode;
  document.getElementById(`bpm-${id}`).textContent = Number(bpm).toFixed(1);
}

waveformChannel.onmessage = (event) => {
  if (event.data.type === "errorload") {
    console.error("Waveform loading failed:", event.data.error);

    if (
      window.SFXSTUDIO_CODECFORMAT[id] == "ac3" ||
      window.SFXSTUDIO_CODECFORMAT[id] == "eac3" ||
      window.SFXSTUDIO_CODECFORMAT[id] == "truehd"
    ) {
      alert(
        event.data.error +
          " at " +
          deckname[id] +
          " Deck " +
          id +
          "\n\n" +
          "The following formats, including AC3, E-AC3, and TrueHD are part of Dolby Audio. \n" +
          "Chromium cannot support this type of audio codec due to Dolby licensing or lack of support. \n" +
          "Please use the supported format such as TrueSurround codec: FLAC. or any common formats. \n\n" +
          "The following media will now be ejected.",
        "Waveform Error",
      );

      document.getElementById("ejectBtn" + id).click();
    } else {
      snackbar(
        event.data.error + " at " + deckname[id] + " Deck " + id,
        "Waveform Error",
        5000,
      );
    }

    document.getElementById(`${canvasId}_progress`).dataset.mode = "hidden";

    document.getElementById(`${canvasId2}_progress`).dataset.mode = "hidden";

    return;
  }

  if (event.data.type !== "waveform") return;
  createWaveform(event);
};

async function StartWaveform(fileOrBlob, canvasId, canvasId2, id) {
  try {
    const canvas = document.getElementById(canvasId);
    if (!canvas) throw new Error("Canvas1 not found");

    const canvas2 = document.getElementById(canvasId2);
    if (!canvas2) throw new Error("Canvas2 not found");

    document.getElementById(`${canvasId}_progress`).dataset.mode =
      "intermediate";
    document.getElementById(`${canvasId2}_progress`).dataset.mode =
      "intermediate";

    waveformChannel.postMessage({
      type: "generate",
      src: new URL(fileOrBlob.replace(/#/g, "%23")).href,
      width: canvas.width,
      height: canvas.height,
      width2: canvas2.width,
      height2: canvas2.height,
      id: id,
      canvasprocess: canvasId,
      canvasprocess2: canvasId2,
    });
  } catch (err) {
    console.error("Failed to load:", err);
    snackbar(
      `Waveform and spectrogram cannot be created becuase: ${err}`,
      "Error!",
      5000,
    );
    document.getElementById(`${canvasId}_progress`).dataset.mode = "hidden";
    document.getElementById(`${canvasId2}_progress`).dataset.mode = "hidden";
  }
}

async function RemoveWaveform(canvasId, id) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) throw new Error("Canvas not found");
  const ctx = canvas.getContext("2d");
  deckhash[id] = "";
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  document.getElementById(`${canvasId}_progress`).dataset.mode = "hidden";
  document.getElementById("channels_" + id).textContent = "";

  document.getElementById(`key-${id}`).textContent = "--";
  document.getElementById(`scale-${id}`).textContent = "--";
  document.getElementById(`bpm-${id}`).textContent = "--";
}

const toggleLyricCheckbox = document.getElementById("toggleLyricCheckbox");

let letLyric = false;

function ToggleLyric() {
  letLyric = toggleLyricCheckbox.checked; // Uncheck the checkbox
  ipcRenderer.send("toggle-lyrics", letLyric);
  const text = letLyric
    ? "Embedded Lyrics Enabled."
    : "Embedded Lyrics disabled.";
  snackbar(text); // Show snackbar notification
  ipcRenderer.send('menuchecks', "EXTTV_ENABLED_LYRICS", letLyric);
}

toggleLyricCheckbox.addEventListener("change", () => {
  ToggleLyric();
});

// Global Cast Button and Cast Functions
const toggleExtBtn = document.getElementById(`toggleExtButton`);
let toggleExternal = false;

let toggleMedia = false;

let intervalId1 = null;

let video = document.getElementById(`media1`);
let subtitleIndex = 1;
let subtitleIndexdeck = 1;

// Start sending video state to visualizer
function startSending() {
  ipcRenderer.send("video-hidden", false);

  function sendState() {
    if (!toggleExternal) return;

    VideoBroadcast.postMessage({
      type: "VIDEO_STATE",
      src: video.currentSrc,
      playing: !video.paused,
      time: video.currentTime,
      stopped: video.ended,
      eject: !video.src,
      subtitle: subtitleIndex,
      deck: subtitleIndexdeck,
      speed: video.playbackRate,
    });
  }

  intervalId1 = setInterval(sendState, 16); // update every 1 second
}

// Stop sending
function stopSending() {
  clearInterval(intervalId1);
  intervalId1 = null;
  ipcRenderer.send("video-hidden", true);
}

function startCast(textdata) {
  toggleExternal = true;
  ipcRenderer.send('menuchecks', "EXTTV_ENABLED_CAST", toggleExternal);
  snackbar(textdata);
  startSending();
  document.getElementById(`castIcon`).src =
    `icons/monosource/cast_connected.svg`;
}

function stopCast(textdata) {
  toggleExternal = false;
  ipcRenderer.send('menuchecks', "EXTTV_ENABLED_CAST", toggleExternal);
  stopSending();
  snackbar(textdata);
  document.getElementById(`castIcon`).src = `icons/monosource/cast.svg`;
}

this.__casting = false;

window.SFXSTUDIO_CHANGE_OUTPUT = () => {
  if (!toggleMedia) {
    toggleMedia = true;
    video = document.getElementById(`media2`);
    subtitleIndex = 2;
    ipcRenderer.send("changingDeck", 2);
    subtitleIndexdeck = 2;
    snackbar(`Changed to <strong>Deck B</strong> as the Cast output`);
  } else if (toggleMedia) {
    toggleMedia = false;
    video = document.getElementById(`media1`);
    subtitleIndex = 1;
    subtitleIndexdeck = 1;
    ipcRenderer.send("changingDeck", 1);
    snackbar(`Changed to <strong>Deck A</strong> as the Cast output`);
  }

  ipcRenderer.send('menuchecks', "EXTTV_CAST_OUTPUT", toggleMedia);
}

window.SFXSTUDIO_CAST = () => {
  if (toggleVisualiserCheckbox.checked) {
    if (!toggleExternal) {
      const text = `External Casting started`;
      startCast(text, "Direct Video Broadcast System");
    } else if (toggleExternal) {
      const text = `External Casting stopped`;
      stopCast(text, "Direct Video Broadcast System");
    }
  } else {
    const text = `To use Direct Video Cast, turn on External TV in<br><code>View > External TV > Enable</code>`;
    snackbar(text);
  }
}

const captionText1 = document.getElementById("captionText1");
const captionText2 = document.getElementById("captionText2");
const captionText1_next = document.getElementById("captionText1_next");
const captionText2_next = document.getElementById("captionText2_next");
const track1 = document.getElementById("subtitleTrack1").track;
const track2 = document.getElementById("subtitleTrack2").track;
let lastSubtitle1 = "";
let lastSubtitle2 = "";

function disableAllTrackSub() {
  captionText1.textContent = "No active cue";
  captionText2.textContent = "No active cue";
  captionText1_next.textContent = "No next cue";
  captionText2_next.textContent = "No next cue";
  for (const t of document.getElementById("media1").textTracks)
    t.mode = "disabled";
  for (const t of document.getElementById("media2").textTracks)
    t.mode = "disabled";
  document.getElementById(`previewCaption_A`).textContent = "";
  document.getElementById(`previewCaption_B`).textContent = "";
}

function turnSubtitle() {
  document.getElementById("media1").textTracks[0].mode = "showing";
  document.getElementById("media2").textTracks[0].mode = "showing";
}

function setupSubtitle(src, value) {
  const track = document.getElementById(`subtitleTrack${value}`);

  // Clear subtitles if empty/null
  if (value === 0) {
    track.src = "";

    if (!src) {
      track.src = "";
      lastSubtitle1 = "";
      disableAllTrackSub();
      return;
    }

    // Prevent unnecessary reloads
    if (lastSubtitle1 === src) return;
    lastSubtitle1 = src;
    disableAllTrackSub();

    track.src = src;

    turnSubtitle();
  } else {
    track.src = "";

    if (!src) {
      track.src = "";
      lastSubtitle2 = "";
      disableAllTrackSub();
      return;
    }

    // Prevent unnecessary reloads
    if (lastSubtitle2 === src) return;
    lastSubtitle2 = src;
    disableAllTrackSub();

    track.src = src;

    turnSubtitle();
  }
}

function updateCaption(track, captionElement, captionElement_next, deckID) {
  track.addEventListener("cuechange", () => {
    const activeCue = track.activeCues[0];
    if (activeCue && track.mode !== "disabled") {
      const activeText = activeCue.text
        .replace(/\n/g, "<br>")
        .replace(/<b>/g, "<strong>")
        .replace(/<\/b>/g, "</strong>")
        .replace(/<i>/g, "<em>")
        .replace(/<\/i>/g, "</em>");

      captionElement.innerHTML = activeText;
      document.getElementById(`previewCaption_${deckID}`).textContent =
        activeText;

      const cues = track.cues;
      const currentIndex = Array.prototype.indexOf.call(cues, activeCue);
      const nextCue = cues[currentIndex + 1];

      if (nextCue && track.mode !== "disabled") {
        captionElement_next.innerHTML = nextCue.text
          .replace(/\n/g, "<br>")
          .replace(/<b>/g, "<strong>")
          .replace(/<\/b>/g, "</strong>")
          .replace(/<i>/g, "<em>")
          .replace(/<\/i>/g, "</em>");
      } else {
        captionElement_next.textContent = "No next cue";
      }
    } else {
      document.getElementById(`previewCaption_${deckID}`).textContent = "";
    }
  });
}

// Apply to both
updateCaption(track1, captionText1, captionText1_next, "A");
updateCaption(track2, captionText2, captionText2_next, "B");

function setupZoomSlider() {
  const slider = document.getElementById("zoomslider");
  slider.addEventListener("input", (e) => {
    const scaleValue = e.target.value;
    ["1", "2", "A", "B", "C", "D"].forEach((targetDivId) => {
      const targetDiv = document.getElementById("zoom_" + targetDivId);
      const initialScaleValue = e.target.value;
      targetDiv.style.cssText = `--zoom: ${initialScaleValue * 100}%;`;
    });
  });
}

setupZoomSlider();

/**
 * Click / drag on the zoom div to seek the media element.
 * getRange() returns the visible time window in seconds.
 * Without it, the div maps to the whole track (0 → duration).
 */
function setupSpectrogramSeek(zoomEl, getMedia, getRange) {
  if (!zoomEl) return;

  const seekFromEvent = (e) => {
    const media = getMedia();
    if (!media || !Number.isFinite(media.duration)) return;

    const rect = zoomEl.getBoundingClientRect();
    if (rect.width <= 0) return;

    const ratio = Math.min(Math.max((e.clientX - rect.left) / rect.width, 0), 1);

    const { start, end } = getRange
      ? getRange()
      : { start: 0, end: media.duration };

    const time = start + ratio * (end - start);
    media.currentTime = Math.min(Math.max(time, 0), media.duration);
  };

  zoomEl.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    zoomEl.setPointerCapture(e.pointerId); // keep receiving moves outside the div
    seekFromEvent(e);

    const onMove = (ev) => seekFromEvent(ev);
    const onUp = (ev) => {
      zoomEl.releasePointerCapture?.(ev.pointerId);
      zoomEl.removeEventListener("pointermove", onMove);
      zoomEl.removeEventListener("pointerup", onUp);
      zoomEl.removeEventListener("pointercancel", onUp);
    };

    zoomEl.addEventListener("pointermove", onMove);
    zoomEl.addEventListener("pointerup", onUp);
    zoomEl.addEventListener("pointercancel", onUp);
  });
}

function setupMediaDeck(deckId) {
  function loopAToBInterval(audio, pointA, pointB, intervalMs = 20) {
    if (!Number.isFinite(pointA) || !Number.isFinite(pointB)) {
      snackbar("Loop markers must be valid", "Loop Marker");
      throw new Error("Loop markers must be valid");
    }

    if (pointA < 0 || pointB <= pointA) {
      snackbar("Point A must be less than Point B", "Loop Marker");
      throw new Error("Point A must be less than Point B");
    }

    if (Number.isFinite(audio.duration) && pointB > audio.duration) {
      snackbar("Loop Point B exceeds the media duration", "Loop Marker");
      throw new Error("Loop Point B exceeds the media duration");
    }

    snackbar("Loop enabled and will set to loop markers", "Loop Marker");

    audio.currentTime = pointA;

    // Starting the marker loop must also continue playback from Point A.
    const playPromise = audio.play();
    if (playPromise?.catch) {
      playPromise.catch((error) => {
        console.error("Unable to start A-B loop playback:", error);
      });
    }

    const intervalId = setInterval(() => {
      // Reset only after reaching Point B. The <= Point A check caused
      // the loop to continuously reset and appear stuck at the beginning.
      if (audio.currentTime >= pointB) {
        audio.currentTime = pointA;
      }
    }, intervalMs);

    // return cleanup function
    return () => {
      snackbar("Loop by marker has been disabled", "Loop Marker");
      clearInterval(intervalId);
    };
  }

  const currentMediaEl = document.getElementById(`media${deckId}`);
  const toggleLoopBtn = document.getElementById(`toggleLoopButton${deckId}`);
  const playPauseBtn = document.getElementById(`playPauseBtn${deckId}`);
  const stopBtn = document.getElementById(`stopBtn${deckId}`);
  const ejectBtn = document.getElementById(`ejectBtn${deckId}`);
  const lyricsBtn = document.querySelector(`[data-name="Lyrics ${deckId}"]`);
  const progress = document.getElementById(`progress${deckId}`);
  const timeDisplay = document.getElementById(`timeDisplay${deckId}`);
  const fileDropDiv = document.getElementById(`filedropforDeck${deckId}`);
  const loopIcon = document.getElementById(`loopIcon${deckId}`);
  const playbackIcon = document.getElementById(`playbackIcon${deckId}`);
  const speed = document.getElementById(`speed${deckId}`);
  const speedValue = document.getElementById(`speedValueText_${deckId}`);
  const spans = document.querySelectorAll(`#timestamps_${deckId} span`);

  const divisions = 5;

  function updateTimestamps() {
    const duration = currentMediaEl.duration;
    if (!duration || isNaN(duration)) return;

    const step = duration / divisions;

    spans.forEach((span, index) => {
      const time = step * index;
      span.textContent = formatTime(time).replace("Infinity:NaN", "--");
      span.dataset.time = time;
    });
  }

  function removeTimestamps() {
    spans.forEach((span, index) => {
      span.textContent = "";
      span.dataset.time = "";
    });
  }

  let currentUrl = null;
  let scanner = null;

  function RemoveTagtoTitle(deckAssignment) {
    document.getElementById(`title_${deckAssignment}`).textContent = ``;
    document.getElementById(`artist_${deckAssignment}`).textContent = ``;
    document.getElementById(`album_${deckAssignment}`).textContent = ``;
    const el = document.getElementById(`mediaArtAlbum_${deckAssignment}`);
    el.dataset.source = "";
    el.style.setProperty("--source32", ``);

    document.getElementById(`media${deckAssignment}`).dataset.title = "";
    document.getElementById(`media${deckAssignment}`).dataset.artist = "";
    document.getElementById(`media${deckAssignment}`).dataset.album = "";
    document.getElementById(`media${deckAssignment}`).dataset.track = "";
    document.getElementById(`media${deckAssignment}`).dataset.year = "";
    document.getElementById(`media${deckAssignment}`).dataset.genre = "";
  }

  function GetFilenametoTitle(filePath, deckAssignment) {
    const fileName = filePath.split(/[\\/]/).pop();
    const ext = "." + fileName.split(".").pop().toLowerCase();

    document.getElementById(`title_${deckAssignment}`).textContent =
      `${fileName}`;
    document.getElementById(`artist_${deckAssignment}`).textContent =
      `${getMimeTypeFromExt(ext)}`;
    document.getElementById(`album_${deckAssignment}`).textContent = ``;
    const el = document.getElementById(`mediaArtAlbum_${deckAssignment}`);
    el.dataset.source = "";
    el.style.setProperty("--source32", ``);

    document.getElementById(`media${deckAssignment}`).dataset.title =
      `${filePath.name}`;
    document.getElementById(`media${deckAssignment}`).dataset.artist = "";
    document.getElementById(`media${deckAssignment}`).dataset.album = "";
    document.getElementById(`media${deckAssignment}`).dataset.track = "";
    document.getElementById(`media${deckAssignment}`).dataset.year = "";
    document.getElementById(`media${deckAssignment}`).dataset.date = "";
    document.getElementById(`media${deckAssignment}`).dataset.genre = "";
  }

  function getTagtoTitle(currentURI, deckAssignment) {
    document.getElementById(`title_${deckAssignment}`).textContent = String(
      currentURI.split(/[\\/]/).pop(),
    );
    document.getElementById(`artist_${deckAssignment}`).textContent =
      `Getting metadata...`;
    document.getElementById(`album_${deckAssignment}`).textContent = ``;

    getAudioMetadata(currentURI, (currentMediaEl.tagName))
      .then((meta) => {
        document.getElementById(`title_${deckAssignment}`).textContent =
          meta.TITLE;
        document.getElementById(`artist_${deckAssignment}`).textContent =
          meta.ARTIST;
        document.getElementById(`album_${deckAssignment}`).textContent =
          meta.ALBUM;
        const el = document.getElementById(`mediaArtAlbum_${deckAssignment}`);
        el.dataset.source = meta.COVER_FULL;
        el.style.setProperty("--source32", `url(${meta.COVER})`);

        document.getElementById(`media${deckAssignment}`).dataset.title =
          meta.TITLE;
        document.getElementById(`media${deckAssignment}`).dataset.artist =
          meta.ARTIST;
        document.getElementById(`media${deckAssignment}`).dataset.album =
          meta.ALBUM;
        document.getElementById(`media${deckAssignment}`).dataset.track =
          meta.TRACK;
        document.getElementById(`media${deckAssignment}`).dataset.year =
          meta.YEAR;
        document.getElementById(`media${deckAssignment}`).dataset.genre =
          meta.GENRE;
      })
      .catch((err) => {
        GetFilenametoTitle(currentURI, deckAssignment);
      });
  }

  function formatTime(seconds) {
    if (isNaN(seconds)) return "00:00:00";
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    if (h > 0) {
      return `${h.toString().padStart(2, "0")}:${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
    }
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
  }

  getAudioSource(deckId);

  // Loop button
  toggleLoopBtn.addEventListener("click", () => {
    currentMediaEl.loop = !currentMediaEl.loop;

    if (currentMediaEl.loop) {
      snackbar(`Media Loop enabled`);
      toggleLoopBtn.title = "Disable Loop";
      toggleLoopBtn.setAttribute("aria-details", "onActive");
      loopIcon.src = `icons/monosource/repeat_one.svg`;
    } else {
      snackbar(`Media Loop disabled`);
      toggleLoopBtn.title = "Enable Loop";
      toggleLoopBtn.setAttribute("aria-details", "onInactive");
      loopIcon.src = `icons/monosource/repeat.svg`;
    }
  });

  async function openAndLoadFile(file) {
    return new Promise((resolve, reject) => {
      if (!file) return reject("No file selected");

      currentMediaEl.pause();
      currentMediaEl.currentTime = 0;

      currentMediaEl.removeAttribute("src");
      currentMediaEl.load();

      currentMediaEl.src = new URL(file.replace(/#/g, "%23")).href;
      setSpeed();
      currentMediaEl.addEventListener(
        "loadeddata",
        () => {
          timeDisplay.textContent = `00:00${currentMediaEl.duration === Infinity ? "" : ` / ${formatTime(currentMediaEl.duration)}`}`;
          updateTimestamps();

          resolve(currentMediaEl);
        },
        { once: true },
      );
    });
  }

  window.MEDIAIMPORT_FUNCTION[deckId] = openAndLoadFile;

  let lrcEntries;

  async function setSpeed() {
    currentMediaEl.preservesPitch = preservesPitchGlobal;
    await setPlaybackRateTarget(
      currentMediaEl,
      parseFloat(speed.value),
      window.SPEED_TIME,
      window.SPEED_INTERPOLATION,
    );
  }

  const inputsubBTN = document.getElementById(`subtitleFile${deckId}_btn`);

  speed.oninput = () => {
    speedValue.textContent = `${Number(speed.value).toFixed(2)}x`;
  };

  speed.onchange = () => {
    setSpeed();
  };

  speed.ondblclick = () => {
    speed.value = 1;
    speedValue.textContent = `${Number(speed.value).toFixed(2)}x`;
    setSpeed();
  };

  function updateCurrentTime() {
    const hasDuration = Number.isFinite(currentMediaEl.duration);

    if (hasDuration) {
      progress.disabled = false;
      updateTimestamps();
      document.getElementById(`audioWaveTime_media${deckId}`).style.visibility =
        "visible";
      document.getElementById(`spec_media${deckId}`).style.visibility =
        "visible";
    } else {
      progress.disabled = true;
      document.getElementById(`audioWaveTime_media${deckId}`).style.visibility =
        "hidden";
      document.getElementById(`spec_media${deckId}`).style.visibility =
        "hidden";
    }

    const current = formatTime(currentMediaEl.currentTime);

    const total = hasDuration
      ? ` / ${formatTime(currentMediaEl.duration)}`
      : "";

    return `${current}${total}`;
  }

  async function importMediaFile(file) {
    RemoveTagtoTitle(deckId);
    if (file) {
      setTimeout(() => {
        getTagtoTitle(file, deckId);
      }, 100);
      openAndLoadFile(file).finally(() => {
        // const isFlac = path.extname(String(currentMediaEl.src)).toLowerCase() === '.flac';

        if (currentMediaEl.duration <= 7200) {
          StartWaveform(
            file,
            `audioWaveTime_media${deckId}`,
            `spec_media${deckId}`,
            deckId,
          )
            .then(() => {})
            .catch((err) => {
              console.error(err);
              RemoveWaveform(`audioWaveTime_media${deckId}`, deckId);
            });
        } else {
          snackbar(
            "Audio duration exceeds 2 hours, skipping waveform generation.",
          );
        }
        lrcEntries = startLyricsData(file, deckId);

        showStats(
          normalizePath(currentMediaEl.src),
          document.getElementById("Deck" + deckId + "Info"),
          deckId,
        );
      });
    }
  }

  document.getElementById(`clickImportMedia${deckId}`).onclick = () => {
    importMediaFile(file, deckId);
    targetID = `filedropforDeck${deckId}`;
    closeImportDialog(true);
  };

  playPauseBtn.onclick = () => {
    if (!currentMediaEl.src) return;

    if (currentMediaEl.currentTime >= currentMediaEl.duration) {
      currentMediaEl.currentTime = 0;
    }

    if (currentMediaEl.paused) {
      currentMediaEl.play();
    } else {
      currentMediaEl.pause();
    }
  };

  function stopMedia() {
    if (!currentMediaEl.src) return;
    currentMediaEl.pause();
    currentMediaEl.currentTime = 0;
  }

  stopBtn.onclick = stopMedia;

  let previousLine;

  ejectBtn.onclick = () => {
    if (!currentMediaEl.src) return;

    currentMediaEl.pause();
    currentMediaEl.currentTime = 0;

    if (currentUrl) {
      URL.revokeObjectURL(currentUrl);
      currentUrl = null;
      ipcRenderer.send("removelyrics", deckId);
    }

    currentMediaEl.removeAttribute("src");
    currentMediaEl.load();
    RemoveTagtoTitle(deckId);
    playbackIcon.src = `icons/monosource/play_arrow.svg`;
    playPauseBtn.title = "Play";
    speed.value = 1;
    isAudio = false;
    progress.value = 0;
    timeDisplay.textContent = "00:00 / 00:00";
    cancelAnimationFrame(rafId);

    document.getElementById("Deck" + deckId + "Info").textContent =
      `No active streams found.`;
  };

  lyricsBtn.addEventListener("click", () => {
    ipcRenderer.send("open_lyrics", deckId);
  });

  isEditingLoopMark = false;

  document.getElementById(`progress_selectloopA_${deckId}`).step = 0.01;
  document.getElementById(`progress_selectloopB_${deckId}`).step = 0.01;

  document
    .getElementById(`progress_selectloopA_${deckId}`)
    .addEventListener("change", () => {
      const loopA = parseFloat(
        document.getElementById(`progress_selectloopA_${deckId}`).value,
      );
      const loopB = parseFloat(
        document.getElementById(`progress_selectloopB_${deckId}`).value,
      );

      if (loopA >= loopB) {
        document.getElementById(`progress_selectloopA_${deckId}`).value =
          Math.max(0, loopB - 15);
        settoloopSelection();
      }
    });

  document
    .getElementById(`progress_selectloopB_${deckId}`)
    .addEventListener("change", () => {
      const loopA = parseFloat(
        document.getElementById(`progress_selectloopA_${deckId}`).value,
      );
      const loopB = parseFloat(
        document.getElementById(`progress_selectloopB_${deckId}`).value,
      );

      if (loopB <= loopA) {
        document.getElementById(`progress_selectloopB_${deckId}`).value =
          Math.min(512, loopA + 15);
        settoloopSelection();
      }
    });

  function settoloopSelection() {
    document
      .getElementById(`loopselection${deckId}`)
      .style.setProperty(
        "--start-portion",
        `${(document.getElementById(`progress_selectloopA_${deckId}`).value / 512) * 100}%`,
      );
    document
      .getElementById(`loopselection${deckId}`)
      .style.setProperty(
        "--end-portion",
        `${(document.getElementById(`progress_selectloopB_${deckId}`).value / 512) * 100}%`,
      );
  }

  document.getElementById(`progress_selectloopA_${deckId}`).oninput = () => {
    settoloopSelection();
  };

  document.getElementById(`progress_selectloopB_${deckId}`).oninput = () => {
    settoloopSelection();
  };

  settoloopSelection();

  document.getElementById(`loopmark-a_${deckId}`).onclick = () => {
    document.getElementById(`progress_selectloopA_${deckId}`).value =
      (currentMediaEl.currentTime / currentMediaEl.duration) * 512;
    settoloopSelection();
  };

  document.getElementById(`loopmark-b_${deckId}`).onclick = () => {
    document.getElementById(`progress_selectloopB_${deckId}`).value =
      (currentMediaEl.currentTime / currentMediaEl.duration) * 512;
    settoloopSelection();
  };

  document.getElementById(`loopmark-select_${deckId}`).onclick = () => {
    if (!isEditingLoopMark) {
      isEditingLoopMark = true;
      snackbar("Loop Mark editing enabled.", "Loop Mark Editing");
      document.getElementById(`loopselection${deckId}`).hidden = false;
      document.getElementById(`progress_selectloopA_${deckId}`).hidden = false;
      document.getElementById(`progress_selectloopB_${deckId}`).hidden = false;
    } else {
      isEditingLoopMark = false;
      snackbar("Loop Mark editing disabled.", "Loop Mark Editing");
      document.getElementById(`loopselection${deckId}`).hidden = true;
      document.getElementById(`progress_selectloopA_${deckId}`).hidden = true;
      document.getElementById(`progress_selectloopB_${deckId}`).hidden = true;
    }
  };

  isLooping = false;
  let stopLoop;

  document.getElementById(`loopmark-start_${deckId}`).onclick = () => {
    if (!isLooping) {
      stopLoop = loopAToBInterval(
        document.getElementById(`media${deckId}`),
        (document.getElementById(`progress_selectloopA_${deckId}`).value /
          512) *
          currentMediaEl.duration,
        (document.getElementById(`progress_selectloopB_${deckId}`).value /
          512) *
          currentMediaEl.duration,
          100
      );
      isLooping = true;
    } else {
      if (typeof stopLoop === "function") stopLoop();
      isLooping = false;
    }
  };

  currentMediaEl.addEventListener("pause", () => {
    playbackIcon.src = `icons/monosource/play_arrow.svg`;
    playPauseBtn.title = "Play";
    ipcRenderer.send(`show-lyrics-media${deckId}`, "");

    const el = document.getElementById("mediaArtAlbum_" + deckId);
    el.dataset.playing = false;

    document.getElementById(`previewLyrics_${deckId}`).textContent = ``;
    previousLine = "";
    cancelAnimationFrame(rafId);
  });

  currentMediaEl.addEventListener("error", (e) => {
    ejectBtn.click();
    alert(
      "An error occured while importing and decoding the audio due to" +
        " unsupported codec, file has been moved or deleted, corrupted binary data or" +
        " buffering issues. Please try a different media or try to import again.",
      "Audio Error!",
    );
    setTimeout(() => {
      RemoveTagtoTitle(deckId);
    }, 1500);
  });

  currentMediaEl.addEventListener("play", () => {
    playbackIcon.src = `icons/monosource/pause.svg`;
    playPauseBtn.title = "Pause";
    const el = document.getElementById("mediaArtAlbum_" + deckId);
    el.dataset.playing = true;

    function getMetadata(dataset, pronoun = "from") {
      const test =
        currentMediaEl.dataset[dataset] != "" ||
        currentMediaEl.dataset.artist.toLowerCase().includes("unknown");
      const text = test ? ` ${pronoun} ${currentMediaEl.dataset[dataset]}` : ``;
      return text;
    }

    rafId = requestAnimationFrame(syncSlider);
  });

  let progressDisable = false;
  let rafId;
  let lastFrameTime = 0;
  const frameInterval = 1000 / 24; // 60fps limit
  const zoomParent = document.getElementById(`zoomparent_${deckId}`);
  setupZoomSlider(`zoomslider_${deckId}`, `zoom_${deckId}`);

  function syncSlider() {
    if (currentMediaEl.duration) {
      if (!progressDisable) {
        progress.value =
          (currentMediaEl.currentTime / currentMediaEl.duration) * 512;

        const percent =
          (currentMediaEl.currentTime / currentMediaEl.duration) * 100;
        zoomParent.style.setProperty("--time", `${percent}%`);
      }
    }
    rafId = requestAnimationFrame(syncSlider);
  }

  // Update progress + time
  currentMediaEl.addEventListener("timeupdate", () => {
    if (currentMediaEl.duration) {
      if (!progressDisable) {
        timeDisplay.textContent = updateCurrentTime();

        // during playback
        const recentline = lyricsMgr.getCurrentLine(
          deckId,
          currentMediaEl.currentTime,
        );

        if (recentline) {
          if (previousLine !== recentline) {
            previousLine = recentline;
            ipcRenderer.send(
              `show-lyrics-media${deckId}`,
              `<strong>Audio ${deckId}</strong>: ${recentline.text}`,
            );
            document.getElementById(`previewLyrics_${deckId}`).textContent =
              recentline.text;
          }
        } else {
          if (previousLine !== null) {
            previousLine = null;
            document.getElementById(`previewLyrics_${deckId}`).textContent = ``;
            ipcRenderer.send(`show-lyrics-media${deckId}`, ``);
          }
        }
      }
    }
  });

  // Dragging updates UI only
  progress.oninput = (e) => {
    if (currentMediaEl.duration) {
      progressDisable = true;
      timeDisplay.textContent = updateCurrentTime();
      const percent =
        (Number(progress.value) / Number(progress.max || 512)) * 100;
      zoomParent.style.setProperty("--time", `${percent}%`);
    }
  };

  function finishSeeking(slider) {
    if (!Number.isFinite(currentMediaEl.duration)) {
      progressDisable = false;
      return;
    }

    currentMediaEl.currentTime =
      (Number(slider.value) / 512) * currentMediaEl.duration;
    progress.value = slider.value;
    progressDisable = false;
    timeDisplay.textContent = updateCurrentTime();
  }

  // Update media when drag ends
  progress.onchange = () => {
    finishSeeking(progress);
  };
  
  ["pointerup", "pointercancel", "keyup", "blur"].forEach((eventName) => {
    progress.addEventListener(eventName, () => progressDisable = false);
  });

  document.getElementById(`audioWaveTime_media${deckId}`).style.visibility =
    "hidden";
  document.getElementById(`spec_media${deckId}`).style.visibility = "hidden";

  progress.disabled = true;

  const observer = new MutationObserver((mutations) => {
    mutations.forEach((mutation) => {
      ipcRenderer.send(`show-lyrics-media${deckId}`, "");
      document.getElementById(`previewLyrics_${deckId}`).textContent = "";
      previousLine = "";

      document.getElementById(`progress_selectloopA_${deckId}`).value = 0;
      document.getElementById(`progress_selectloopB_${deckId}`).value = 512;
      settoloopSelection();

      if (isLooping) {
        if (typeof stopLoop === "function") stopLoop();
        isLooping = false;
      }

      if (mutation.type === "attributes" && mutation.attributeName === "src") {
        playbackIcon.src = `icons/monosource/play_arrow.svg`;
        RemoveWaveform(`audioWaveTime_media${deckId}`, deckId);
        RemoveWaveform(`spec_media${deckId}`, deckId);

        if (!currentMediaEl.src) {
          document.getElementById(
            `audioWaveTime_media${deckId}`,
          ).style.visibility = "hidden";
          document.getElementById(`spec_media${deckId}`).style.visibility =
            "hidden";
          removeTimestamps();
          removeLyricsData(deckId);
          progress.disabled = true;
        } else {
          document.getElementById(
            `audioWaveTime_media${deckId}`,
          ).style.visibility = "visible";
          document.getElementById(`spec_media${deckId}`).style.visibility =
            "visible";
          progress.disabled = false;
        }
      }
    });
  });

  observer.observe(currentMediaEl, { attributes: true });

  currentMediaEl.addEventListener("ended", () => {
    playbackIcon.src = `icons/monosource/replay.svg`;
    const text = `${document.getElementById(`title_${deckId}`).textContent} from Audio Deck ${deckId} ended`;
    ipcRenderer.send("show-text", text);

    const el = document.getElementById("mediaArtAlbum_" + deckId);
    el.dataset.playing = false;
    timeDisplay.textContent = `00:00${currentMediaEl.duration === Infinity ? "" : ` / ${formatTime(currentMediaEl.duration)}`}`;
    cancelAnimationFrame(rafId);
  });

  function seekBy(seconds) {
  const el = currentMediaEl;
  if (!el) return;

  const duration = Number.isFinite(el.duration) ? el.duration : Infinity;
    el.currentTime = Math.min(Math.max(el.currentTime + seconds, 0), duration);
  }

  const jumpback1m      = document.getElementById("jumpback1m_" + deckId);
  const jumpback10s     = document.getElementById("jumpback10s_" + deckId);
  const jumpforward10s  = document.getElementById("jumpforward10s_" + deckId);

  if (jumpback1m)     jumpback1m.onclick     = () => currentMediaEl.currentTime = 0;
  if (jumpback10s)    jumpback10s.onclick    = () => seekBy(-10);
  if (jumpforward10s) jumpforward10s.onclick = () => seekBy(10);

  const zoomEl = document.getElementById("zoom_" + deckId);   // div#zoom_A.monosource_spectrogram_range_zoom

  // whole track
  setupSpectrogramSeek(zoomEl, () => currentMediaEl);

  // or with a zoomed window (seconds)
  setupSpectrogramSeek(zoomEl, () => currentMediaEl, () => ({}));
}

setupMediaDeck("A");
setupMediaDeck("B");
setupMediaDeck("C");
setupMediaDeck("D");
setupMediaDeck("1");
setupMediaDeck("2");

[
  "mediaArtAlbum_A",
  "mediaArtAlbum_B",
  "mediaArtAlbum_C",
  "mediaArtAlbum_D",
  "mediaArtAlbum_1",
  "mediaArtAlbum_2",
].forEach((id) => {
  const el = document.getElementById(id);
  if (!el) return;

  el.addEventListener("click", (e) => {
    let src = "";
    src = e.target.dataset.source || "images/albumart-default.svg";
    ipcRenderer.send("open-image-viewer", {
      src: src,
    });
  });
});

document
  .getElementById("toggleVisualiserCheckbox")
  .addEventListener("change", (e) => {
    if (e.target.checked == false && toggleExternal) {
      const text = `External Casting stopped because the External TV has been disabled.`;
      stopCast(text);
    }

    ipcRenderer.send('menuchecks', "EXTTV_ENABLED", e.target.checked);
  });
