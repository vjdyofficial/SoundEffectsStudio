const VISUALIZER_WORKER_CODE = `
const SPR_H = 256;

let canvas = null, ctx = null, W = 0, H = 0;
let onRecord = false;
let sprite = null;
let scopeWin = 512;   // samples shown in the scope: ~10 ms at 48 kHz (about 4-5 cycles of a 440 Hz sine)
const colors = {
  micDark: '#888', micLight: '#888',
  samplerDark: '#888', samplerLight: '#888',
  listenDark: '#888', listenLight: '#888', scopeColor: '#888', scopeColoronRecord: '#888'
};

function buildSprite() {
  sprite = new OffscreenCanvas(1, SPR_H);
  const g = sprite.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, SPR_H);
  grad.addColorStop(0,   onRecord ? colors.micDark     : colors.micLight);
  grad.addColorStop(0.5, onRecord ? colors.samplerDark : colors.samplerLight);
  grad.addColorStop(1,   onRecord ? colors.listenDark  : colors.listenLight);
  g.fillStyle = grad;
  g.fillRect(0, 0, 1, SPR_H);
}

function drawSpectrum(data) {
  ctx.clearRect(0, 0, W, H);
  if (!sprite) buildSprite();

  const n = data.length;
  const barWidth = W / n;
  const dw = barWidth + 2;

  for (let i = 0; i < n; i++) {
    const barHeight = (data[i] / 255) * H;
    if (barHeight < 0.5) continue;   // nothing visible, skip the draw call
    ctx.drawImage(sprite, 0, 0, 1, SPR_H, i * barWidth, H - barHeight, dw, barHeight);
  }
}

function drawScope(raw, peakgain = 1) {
  ctx.clearRect(0, 0, W, H);
  const len = raw.length;
  const win = Math.min(scopeWin, len >> 1);   // samples to show
  const gain = peakgain;

  const damping = 0.05 + Math.pow(1, 0.6);
  const hue = 180 * damping;
  const hueRecord = 10 + 170 * -damping;

  ctx.strokeStyle = onRecord
    ? colors.scopeColoronRecord
    : colors.scopeColor;
  ctx.lineWidth = 7.5;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // trigger: first rising zero-cross where a full window still fits (no wrap-around jump)
  let trigger = 0;
  const maxStart = len - win;
  for (let i = 1; i < maxStart; i++) {
    if (raw[i - 1] < 128 && raw[i] >= 128) { trigger = i; break; }
  }

  const amp = H * 0.46 * gain, mid = H / 2, xs = W / (win - 1);
  ctx.beginPath();
  for (let i = 0; i < win; i++) {
    const y = mid - ((raw[trigger + i] - 128) / 128) * amp;
    if (i === 0) ctx.moveTo(0, y); else ctx.lineTo(i * xs, y);
  }
  ctx.stroke();
}

// =====================================================================
//  Scrolling waveform + spectrogram (draw to the left, nothing dropped)
// =====================================================================
const HIST_WAVE = 32768;             // frames of waveform history
const SPEC_BUDGET = 8 * 1024 * 1024; // bytes of spectrogram history

let speed = 1;             // pixels per frame (fractional ok)
let specMode = 'default';  // 'default' (intensity colors) | 'colorize' (scope color)
let lastMode = '';         // what is currently on the canvas: scope | spectrum | wave | spectro
let lut = null;            // 256 packed RGBA colors for the spectrogram

const wave = {
  min: new Uint8Array(HIST_WAVE), max: new Uint8Array(HIST_WAVE),
  head: 0, count: 0, acc: 0, pMin: 255, pMax: 0
};
const spec = {
  n: 0, cap: 0, hist: null, head: 0, count: 0, acc: 0, pend: null,
  lo: null, hi: null, rowsH: 0
};

function scopeCol() { return onRecord ? colors.scopeColoronRecord : colors.scopeColor; }

let _cc = null;
function cssToRgb(color) {
  if (!_cc) _cc = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
  _cc.clearRect(0, 0, 1, 1);
  _cc.fillStyle = '#888';
  _cc.fillStyle = color;
  _cc.fillRect(0, 0, 1, 1);
  const d = _cc.getImageData(0, 0, 1, 1).data;
  return [d[0], d[1], d[2]];
}

function pack(r, g, b, a) { return ((a << 24) | (b << 16) | (g << 8) | r) >>> 0; }

const HEAT = [
  [0,    0,   0,   0],
  [0.15, 20,  0,   90],
  [0.35, 130, 0,   160],
  [0.55, 220, 30,  60],
  [0.75, 255, 150, 0],
  [0.9,  255, 235, 60],
  [1,    255, 255, 255]
];

function buildLut() {
  lut = new Uint32Array(256);
  if (specMode === 'colorize') {
    const c = cssToRgb(scopeCol());
    for (let v = 0; v < 256; v++) {
      lut[v] = pack(c[0], c[1], c[2], Math.round(255 * Math.pow(v / 255, 0.8)));
    }
  } else {
    for (let v = 0; v < 256; v++) {
      const t = v / 255;
      let s = 1;
      while (s < HEAT.length - 1 && t > HEAT[s][0]) s++;
      const a = HEAT[s - 1], b = HEAT[s];
      const f = (t - a[0]) / (b[0] - a[0]);
      lut[v] = pack(
        Math.round(a[1] + (b[1] - a[1]) * f),
        Math.round(a[2] + (b[2] - a[2]) * f),
        Math.round(a[3] + (b[3] - a[3]) * f),
        Math.min(255, v * 6)
      );
    }
  }
}

// shift the canvas left by k pixels and clear the strip on the right
function scrollLeft(k) {
  if (k >= W) { ctx.clearRect(0, 0, W, H); return; }
  ctx.globalCompositeOperation = 'copy';
  ctx.drawImage(canvas, k, 0, W - k, H, 0, 0, W - k, H);
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(W - k, 0, k, H);
}

// ---------------- waveform ----------------
// turns one frame (min/max) into 0..n pixel columns, merging frames when speed < 1
function waveAccumulate(mn, mx, out) {
  if (mn < wave.pMin) wave.pMin = mn;
  if (mx > wave.pMax) wave.pMax = mx;
  wave.acc += speed;
  if (wave.acc >= 1) {
    const k = Math.floor(wave.acc);
    wave.acc -= k;
    for (let j = 0; j < k; j++) out.push(wave.pMin, wave.pMax);
    wave.pMin = 255; wave.pMax = 0;
  }
}

function drawWaveCols(cols, start, count, x0) {
  ctx.fillStyle = scopeCol();
  const amp = H * 0.46, mid = H / 2;
  for (let j = 0; j < count; j++) {
    const i = (start + j) * 2;
    let y1 = mid - ((cols[i + 1] - 128) / 128) * amp;   // max = top
    let y2 = mid - ((cols[i]     - 128) / 128) * amp;   // min = bottom
    if (y2 - y1 < 1) { const c = (y1 + y2) / 2; y1 = c - 0.5; y2 = c + 0.5; }
    ctx.fillRect(x0 + j, y1, 1, y2 - y1);
  }
}

function flushWave(cols) {
  const k = cols.length >> 1, cnt = Math.min(k, W);
  scrollLeft(k);
  drawWaveCols(cols, k - cnt, cnt, W - cnt);
}

function replayWave() {
  ctx.clearRect(0, 0, W, H);
  wave.acc = 0; wave.pMin = 255; wave.pMax = 0;
  const cols = [];
  const frames = Math.min(wave.count, Math.ceil(W / speed) + 2);
  let idx = (wave.head - frames + HIST_WAVE) % HIST_WAVE;
  for (let i = 0; i < frames; i++) {
    waveAccumulate(wave.min[idx], wave.max[idx], cols);
    idx = (idx + 1) % HIST_WAVE;
  }
  const total = cols.length >> 1, cnt = Math.min(total, W);
  if (cnt > 0) drawWaveCols(cols, total - cnt, cnt, W - cnt);
}

function pushWave(data) {
  let mn = 255, mx = 0;
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    if (v < mn) mn = v;
    if (v > mx) mx = v;
  }
  wave.min[wave.head] = mn;
  wave.max[wave.head] = mx;
  wave.head = (wave.head + 1) % HIST_WAVE;
  if (wave.count < HIST_WAVE) wave.count++;

  if (lastMode !== 'wave') { lastMode = 'wave'; replayWave(); return; }
  const cols = [];
  waveAccumulate(mn, mx, cols);
  if (cols.length) flushWave(cols);
}

// ---------------- spectrogram ----------------
function buildRows() {
  const n = spec.n;
  spec.lo = new Uint16Array(H);
  spec.hi = new Uint16Array(H);
  spec.rowsH = H;
  for (let y = 0; y < H; y++) {
    const b0 = Math.floor(((H - 1 - y) / H) * n);   // low frequencies at the bottom
    let b1 = Math.floor(((H - y) / H) * n);
    if (b1 <= b0) b1 = b0 + 1;
    if (b1 > n) b1 = n;
    spec.lo[y] = b0; spec.hi[y] = b1;
  }
}

function buildSpecImage(cols, start, count) {
  if (!lut) buildLut();
  if (spec.rowsH !== H) buildRows();
  const img = new ImageData(count, H);
  const px = new Uint32Array(img.data.buffer);
  const colPx = new Uint32Array(H);
  let prev = null;
  for (let j = 0; j < count; j++) {
    const col = cols[start + j];
    if (col !== prev) {          // repeated columns (speed > 1) are computed once
      prev = col;
      for (let y = 0; y < H; y++) {
        let v = 0;
        for (let b = spec.lo[y], e = spec.hi[y]; b < e; b++) if (col[b] > v) v = col[b];
        colPx[y] = lut[v];
      }
    }
    for (let y = 0; y < H; y++) px[y * count + j] = colPx[y];
  }
  return img;
}

// turns one frame of bins into 0..n pixel columns, peak-merging frames when speed < 1
function specAccumulate(bins, out) {
  const pend = spec.pend, n = spec.n;
  for (let i = 0; i < n; i++) if (bins[i] > pend[i]) pend[i] = bins[i];
  spec.acc += speed;
  if (spec.acc >= 1) {
    const k = Math.floor(spec.acc);
    spec.acc -= k;
    const col = pend.slice();
    for (let j = 0; j < k; j++) out.push(col);
    pend.fill(0);
  }
}

function flushSpec(cols) {
  const k = cols.length, cnt = Math.min(k, W);
  if (k < W) scrollLeft(k);
  ctx.putImageData(buildSpecImage(cols, k - cnt, cnt), W - cnt, 0);
}

function replaySpectro() {
  ctx.clearRect(0, 0, W, H);
  if (!spec.hist || !spec.count) return;
  spec.acc = 0; spec.pend.fill(0);
  const n = spec.n, cols = [];
  const frames = Math.min(spec.count, Math.ceil(W / speed) + 2);
  let idx = (spec.head - frames + spec.cap) % spec.cap;
  for (let i = 0; i < frames; i++) {
    specAccumulate(spec.hist.subarray(idx * n, idx * n + n), cols);
    idx = (idx + 1) % spec.cap;
  }
  const cnt = Math.min(cols.length, W);
  if (cnt > 0) ctx.putImageData(buildSpecImage(cols, cols.length - cnt, cnt), W - cnt, 0);
}

function pushSpec(data) {
  const n = data.length;
  if (n !== spec.n) {            // new fft size: history of the old size is useless
    spec.n = n;
    spec.cap = Math.max(256, Math.min(4096, Math.floor(SPEC_BUDGET / n)));
    spec.hist = new Uint8Array(spec.cap * n);
    spec.head = 0; spec.count = 0; spec.acc = 0;
    spec.pend = new Uint8Array(n);
    spec.rowsH = 0;
    lastMode = '';               // forces a clean redraw below
  }
  spec.hist.set(data, spec.head * n);
  spec.head = (spec.head + 1) % spec.cap;
  if (spec.count < spec.cap) spec.count++;

  if (lastMode !== 'spectro') { lastMode = 'spectro'; replaySpectro(); return; }
  const cols = [];
  specAccumulate(data, cols);
  if (cols.length) flushSpec(cols);
}

// erase + redraw whatever scrolling view is on screen, from stored history
function redrawCurrent() {
  if (!ctx || W <= 0 || H <= 0) return;
  if (lastMode === 'wave') replayWave();
  else if (lastMode === 'spectro') replaySpectro();
}

onmessage = (e) => {
  const m = e.data;
  switch (m.type) {
    case 'init':
      canvas = m.canvas;
      W = canvas.width = m.w;
      H = canvas.height = m.h;
      ctx = canvas.getContext('2d');
      break;
    case 'resize':
      if (!canvas) break;
      W = canvas.width = m.w;
      H = canvas.height = m.h;
      redrawCurrent();
      break;
    case 'colors':
      Object.assign(colors, m.colors);
      sprite = null;
      lut = null;
      redrawCurrent();
      break;
    case 'rec':
      onRecord = m.on;
      sprite = null;
      lut = null;
      redrawCurrent();
      break;
    case 'scopeWindow':
      scopeWin = m.n;
      break;
    case 'speed':
      speed = Math.min(64, Math.max(0.05, +m.v || 1));
      redrawCurrent();
      break;
    case 'spectroColor':
      specMode = m.mode === 'colorize' ? 'colorize' : 'default';
      lut = null;
      redrawCurrent();
      break;
    case 'wave':
    case 'spectro':
      if (ctx && W > 0 && H > 0) {
        const d = new Uint8Array(m.buf, 0, m.len);
        if (m.type === 'wave') pushWave(d); else pushSpec(d);
      }
      postMessage({ buf: m.buf, pool: true }, [m.buf]);   // back to the pool
      break;
    case 'spectrum':
    case 'scope':
      if (ctx) {
        lastMode = m.type;
        const data = new Uint8Array(m.buf, 0, m.len);
        if (m.type === 'spectrum') drawSpectrum(data);
        else drawScope(data, m.p1, m.p2);
      }
      postMessage({ buf: m.buf }, [m.buf]);   // hand the buffer back
      break;
  }
};
`;

class Visualizer {
  constructor(canvas) {
    if (!canvas.transferControlToOffscreen) {
      throw new Error('OffscreenCanvas is not supported in this browser');
    }
    this.canvas = canvas;
    this._buf = null;
    this._busy = false;
    this._pool = [];   // buffers for waveform / spectrogram (queued, never dropped)

    this._url = URL.createObjectURL(
      new Blob([VISUALIZER_WORKER_CODE], { type: 'application/javascript' })
    );
    this.worker = new Worker(this._url);
    this.worker.onmessage = (e) => {
      const d = e.data;
      if (d.pool) { if (this._pool.length < 32) this._pool.push(d.buf); }
      else { this._buf = d.buf; this._busy = false; }
    };

    const w = canvas.width, h = canvas.height;   // read before transferring
    const off = canvas.transferControlToOffscreen();
    this.worker.postMessage({ type: 'init', canvas: off, w, h }, [off]);
  }

  // { micDark, micLight, samplerDark, samplerLight, listenDark, listenLight, scopeColor, scopeColoronRecord }
  setColors(colors) { this.worker.postMessage({ type: 'colors', colors }); }

  setRecording(on) { this.worker.postMessage({ type: 'rec', on: !!on }); }

  // use this instead of setting canvas.width / canvas.height
  resize(w, h) { this.worker.postMessage({ type: 'resize', w, h }); }

  // fewer samples = more zoomed in (fewer cycles), more samples = more cycles
  setScopeWindow(n) { this.worker.postMessage({ type: 'scopeWindow', n }); }

  // scroll speed of waveform + spectrogram, in pixels per draw call (default 1).
  // fractional ok: below 1, several frames are merged into one pixel column.
  // changing it erases the canvas and redraws it from history at the new speed.
  setSpeed(v) { this.worker.postMessage({ type: 'speed', v }); }
  speed(v) { this.setSpeed(v); }

  // 'default' = intensity colors, 'colorize' = scope color (brightness = intensity)
  changeSpectroColor(mode) {
    this.worker.postMessage({ type: 'spectroColor', mode: mode === 'colorize' ? 'colorize' : 'default' });
  }

  // frequency data (getByteFrequencyData)
  drawSpectrum(data) { this._send('spectrum', data, {}); }

  // time-domain data (getByteTimeDomainData)
  drawScope(data, peak1, peak2) {
    this._send('scope', data, { p1: peak1 || 0, p2: peak2 || 0 });
  }

  // scrolling waveform, time-domain data (getByteTimeDomainData). every call is drawn.
  drawWaveform(data) { this._sendQueued('wave', data); }

  // scrolling spectrogram, frequency data (getByteFrequencyData). every call is drawn.
  drawSpectrogram(data) { this._sendQueued('spectro', data); }

  _send(type, data, extra) {
    if (this._busy) return;   // worker is still drawing: skip this frame
    if (!this._buf || this._buf.byteLength < data.length) {
      this._buf = new ArrayBuffer(data.length);
    }
    new Uint8Array(this._buf, 0, data.length).set(data);

    const buf = this._buf;
    this._buf = null;
    this._busy = true;
    this.worker.postMessage({ type, buf, len: data.length, ...extra }, [buf]);
  }

  // never skips: every frame is queued to the worker in order
  _sendQueued(type, data) {
    let buf = null;
    while (this._pool.length) {
      const b = this._pool.pop();
      if (b.byteLength >= data.length) { buf = b; break; }
    }
    if (!buf) buf = new ArrayBuffer(data.length);
    new Uint8Array(buf, 0, data.length).set(data);
    this.worker.postMessage({ type, buf, len: data.length }, [buf]);
  }

  destroy() {
    this.worker.terminate();
    URL.revokeObjectURL(this._url);
  }
}