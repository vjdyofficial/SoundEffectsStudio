// manager.js
const { parseLrc, stripTimestamps } = require("./get.js");

class LyricsManager {
  constructor() {
    this.decks = {}; // { deckId: { entries, text, plain } }
  }

  // synced = [{ time (ms), text }] from getEmbeddedLyrics (optional)
  loadDeckLyrics(deckId, lyricsText = "", synced = []) {
    const entries = Array.isArray(synced) && synced.length
      ? synced.map(s => ({ time: s.time, text: s.text })).sort((a, b) => a.time - b.time)
      : parseLrc(lyricsText);

    this.decks[deckId] = {
      entries,                              // empty if unsynced
      text: lyricsText || "",               // raw
      plain: stripTimestamps(lyricsText)    // clean, no timestamps
    };
  }

  isSynced(deckId) {
    return !!this.decks[deckId]?.entries.length;
  }

  // index of the line playing now, -1 if before first line / unsynced
  getCurrentIndex(deckId, currentTimeSeconds) {
    const entries = this.decks[deckId]?.entries;
    if (!entries?.length) return -1;
    const ms = currentTimeSeconds * 1000;
    let lo = 0, hi = entries.length - 1, found = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (entries[mid].time <= ms) { found = mid; lo = mid + 1; }
      else hi = mid - 1;
    }
    return found;
  }

  getCurrentLine(deckId, currentTimeSeconds) {
    const i = this.getCurrentIndex(deckId, currentTimeSeconds);
    return i >= 0 ? this.decks[deckId].entries[i] : null;
  }

  getEntries(deckId) {
    return this.decks[deckId]?.entries || [];
  }

  // clean text for unsynced display
  getLyricsText(deckId) {
    return this.decks[deckId]?.plain || "";
  }

  clearDeck(deckId) {
    delete this.decks[deckId];
  }
}

module.exports = LyricsManager;