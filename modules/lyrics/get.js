// get.js
const TIME_BRACKET = /\[(?:(\d{1,2}):)?(\d{1,3}):(\d{2})(?:[.,](\d{1,3}))?\]/g;
const TIME_BARE = /^\s*(?:(\d{1,2}):)?(\d{1,3}):(\d{2})(?:[.,](\d{1,3}))?(?=\s|$)/;
const WORD_TAG = /<\d{1,3}:\d{2}(?:[.,]\d{1,3})?>/g;

function toMs(h, m, s, f) {
  const ms = f ? Number(f.padEnd(3, "0").slice(0, 3)) : 0;
  return (Number(h || 0) * 3600 + Number(m) * 60 + Number(s)) * 1000 + ms;
}

/** Parse LRC-style text -> [{ time (ms), text }] sorted by time. */
function parseLrc(text) {
  if (!text) return [];
  const out = [];

  for (const line of String(text).replace(/\u0000/g, "").split(/\r?\n/)) {
    let stamps = [...line.matchAll(TIME_BRACKET)];
    let lyric;

    if (stamps.length) {
      lyric = line.replace(TIME_BRACKET, "");
    } else {
      const b = line.match(TIME_BARE);
      if (!b) continue;
      stamps = [b];
      lyric = line.slice(b[0].length);
    }

    lyric = lyric.replace(WORD_TAG, "").trim();
    for (const m of stamps) out.push({ time: toMs(m[1], m[2], m[3], m[4]), text: lyric });
  }
  return out.sort((a, b) => a.time - b.time);
}

/** Remove timestamps so unsynced display is clean. */
function stripTimestamps(text) {
  return String(text || "")
    .replace(/\u0000/g, "")
    .split(/\r?\n/)
    .map(l => l.replace(TIME_BRACKET, "").replace(TIME_BARE, "").replace(WORD_TAG, "").trimEnd())
    .join("\n")
    .trim();
}

async function getEmbeddedLyrics(input) {
  const mm = await import("music-metadata");
  let metadata;

  if ((typeof File !== "undefined" && input instanceof File) ||
      (typeof Blob !== "undefined" && input instanceof Blob)) {
    const buf = new Uint8Array(await input.arrayBuffer());
    metadata = await mm.parseBuffer(buf, { mimeType: input.type || undefined });
  } else if (typeof Buffer !== "undefined" && Buffer.isBuffer(input)) {
    metadata = await mm.parseBuffer(input);
  } else if (typeof input === "string") {
    metadata = await mm.parseFile(input);
  } else {
    throw new TypeError("Unsupported input type");
  }

  const plain = [];
  let synced = [];

  const addTag = v => {
    if (!v) return;
    if (typeof v === "string") { plain.push(v); return; }
    if (v.text) plain.push(v.text);
    // timeStampFormat 2 = milliseconds (1 = MPEG frames, can't convert)
    if (v.syncText?.length && v.timeStampFormat !== 1) {
      synced.push(...v.syncText.map(s => ({ time: s.timestamp, text: (s.text || "").trim() })));
    }
  };

  // 1) common.lyrics
  (metadata.common.lyrics || []).forEach(addTag);

  // 2) native tags (USLT / SYLT / Vorbis / MP4)
  if (!plain.length && !synced.length) {
    for (const tags of Object.values(metadata.native || {})) {
      for (const t of tags) {
        if (/^(SYLT|USLT|LYRICS|UNSYNCEDLYRICS|SYNCEDLYRICS|©lyr)$/i.test(t.id)) addTag(t.value);
      }
    }
  }

  // 3) timestamps written inside the text, e.g. [00:01:23] or [01:23.45]
  if (!synced.length) {
    for (const p of plain) {
      const parsed = parseLrc(p);
      if (parsed.length) { synced = parsed; break; }
    }
  }

  synced.sort((a, b) => a.time - b.time);

  const lyricsText = plain.filter(Boolean).join("\n\n").replace(/\u0000/g, "").trim();
  return { lyricsArray: plain, lyricsText, synced };
}

module.exports = { getEmbeddedLyrics, parseLrc, stripTimestamps };