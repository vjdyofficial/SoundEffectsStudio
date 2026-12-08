class VUMeter {
  static VU_MIN = -20;
  static VU_MAX = 3;
  static SCALE = 120;                         // output range 0..120
  static ZERO_POS = Math.round(((0 - VUMeter.VU_MIN) / (VUMeter.VU_MAX - VUMeter.VU_MIN)) * VUMeter.SCALE); // 104 = black/red boundary
  static SUM_MODES = ["itu", "sum", "avg"];

  static #loaded = new WeakSet();

  static #workletCode = `
    class VUStereoProcessor extends AudioWorkletProcessor {
      constructor(options) {
        super();
        const o = options.processorOptions || {};
        this.channels = o.channels || 8;
        this.referenceDb = o.referenceDb ?? -18;
        this.coef = Math.exp(-1 / (sampleRate * (o.tau ?? 0.065))); // ~300 ms to 99%
        this.msgEvery = Math.round(sampleRate / (o.fps || 60));
        this.holdSamples = sampleRate * (o.peakHold ?? 1.5);
        this.fall = Math.pow(10, -(o.peakFall ?? 20) / 20 / sampleRate);

        this.gL = new Float32Array(8);
        this.gR = new Float32Array(8);
        this.setSum(o.sum || "itu", o.includeLFE ?? false);

        this.msL = 0; this.msR = 0;
        this.pkL = 0; this.pkR = 0;
        this.holdL = 0; this.holdR = 0;
        this.counter = 0;

        this.port.onmessage = ({ data }) => {
          if (data && data.type === "sum") this.setSum(data.mode, data.includeLFE);
        };
      }

      // Channel order: 0 L, 1 R, 2 C, 3 LFE, 4 SL, 5 SR, 6 RL, 7 RR
      setSum(mode, includeLFE) {
        const gL = this.gL, gR = this.gR;
        gL.fill(0); gR.fill(0);
        const k = Math.SQRT1_2; // -3 dB
        const lfe = includeLFE ? 1 : 0;

        if (mode === "sum") {
          // plain sum, all unity
          gL[0] = 1; gL[2] = 1; gL[4] = 1; gL[6] = 1; gL[3] = lfe;
          gR[1] = 1; gR[2] = 1; gR[5] = 1; gR[7] = 1; gR[3] = lfe;
        } else if (mode === "avg") {
          // normalised so the result never exceeds the loudest input
          const nL = 4 + lfe, nR = 4 + lfe;
          gL[0] = gL[2] = gL[4] = gL[6] = 1 / nL; gL[3] = lfe / nL;
          gR[1] = gR[2] = gR[5] = gR[7] = 1 / nR; gR[3] = lfe / nR;
        } else {
          // "itu": ITU-R BS.775 style, center and surrounds at -3 dB
          gL[0] = 1; gL[2] = k; gL[4] = k; gL[6] = k; gL[3] = k * lfe;
          gR[1] = 1; gR[2] = k; gR[5] = k; gR[7] = k; gR[3] = k * lfe;
        }
      }

      process(inputs) {
        const input = inputs[0];
        const n = (input && input[0] && input[0].length) || 128;
        const chs = input ? Math.min(input.length, this.channels, 8) : 0;
        const gL = this.gL, gR = this.gR;

        for (let i = 0; i < n; i++) {
          let l = 0, r = 0;
          for (let c = 0; c < chs; c++) {
            const x = input[c][i];
            l += gL[c] * x;
            r += gR[c] * x;
          }

          // VU ballistics on mean-square
          this.msL = this.coef * this.msL + (1 - this.coef) * l * l;
          this.msR = this.coef * this.msR + (1 - this.coef) * r * r;

          // Peak with hold, then falls at peakFall dB/s
          const al = Math.abs(l), ar = Math.abs(r);
          if (al >= this.pkL) { this.pkL = al; this.holdL = this.holdSamples; }
          else if (this.holdL > 0) this.holdL--;
          else this.pkL *= this.fall;

          if (ar >= this.pkR) { this.pkR = ar; this.holdR = this.holdSamples; }
          else if (this.holdR > 0) this.holdR--;
          else this.pkR *= this.fall;
        }

        this.counter += n;
        if (this.counter >= this.msgEvery) {
          this.counter = 0;
          const ref = this.referenceDb;
          this.port.postMessage({
            vuL: 10 * Math.log10(this.msL + 1e-12) - ref,
            vuR: 10 * Math.log10(this.msR + 1e-12) - ref,
            peakL: 20 * Math.log10(this.pkL + 1e-9) - ref,
            peakR: 20 * Math.log10(this.pkR + 1e-9) - ref,
          });
        }
        return true;
      }
    }
    registerProcessor("vu-stereo-meter", VUStereoProcessor);
  `;

  #audioCtx;
  #input;
  #node = null;
  #sink = null;
  #destroyed = false;
  #isReady = false;
  #sum;
  #includeLFE;
  #s = {
    vuDbL: VUMeter.VU_MIN, vuDbR: VUMeter.VU_MIN,
    peakDbL: VUMeter.VU_MIN, peakDbR: VUMeter.VU_MIN,
    levelL: 0, levelR: 0, peakL: 0, peakR: 0,
  };

  /**
   * @param {AudioContext} audioCtx
   * @param {AudioNode} input  8-channel node to measure
   * @param {object} [opts]
   * @param {"itu"|"sum"|"avg"} [opts.sum="itu"]  how 8 channels are downmixed to L/R
   * @param {boolean} [opts.includeLFE=false]
   * @param {number} [opts.referenceDb=-18]       dBFS that reads 0 VU
   * @param {number} [opts.fps=60]
   * @param {number} [opts.peakHold=1.5]          seconds
   * @param {number} [opts.peakFall=20]           dB/s after hold
   * @param {(m: VUMeter) => void} [opts.onUpdate]
   */
  constructor(audioCtx, input, opts = {}) {
    this.#audioCtx = audioCtx;
    this.#input = input;
    this.opts = {
      channels: 8,
      sum: "itu",
      includeLFE: false,
      referenceDb: -18,
      fps: 60,
      peakHold: 1.5,
      peakFall: 20,
      onUpdate: null,
      ...opts,
    };
    this.#sum = this.opts.sum;
    this.#includeLFE = this.opts.includeLFE;
    this.#init().catch((e) => console.error("[VUMeter] Setup failed:", e));
  }

  async #init() {
    const ctx = this.#audioCtx;

    if (!VUMeter.#loaded.has(ctx)) {
      const url = URL.createObjectURL(
        new Blob([VUMeter.#workletCode], { type: "text/javascript" })
      );
      try {
        await ctx.audioWorklet.addModule(url);
        VUMeter.#loaded.add(ctx);
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    if (this.#destroyed) return;

    const o = this.opts;
    this.#node = new AudioWorkletNode(ctx, "vu-stereo-meter", {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      channelCount: o.channels,
      channelCountMode: "explicit",
      channelInterpretation: "discrete",
      processorOptions: {
        channels: o.channels,
        sum: this.#sum,                 // current value, in case changeSum() ran early
        includeLFE: this.#includeLFE,
        referenceDb: o.referenceDb,
        fps: o.fps,
        peakHold: o.peakHold,
        peakFall: o.peakFall,
      },
    });

    this.#node.port.onmessage = ({ data }) => {
      const s = this.#s;
      s.vuDbL = data.vuL;     s.vuDbR = data.vuR;
      s.peakDbL = data.peakL; s.peakDbR = data.peakR;
      s.levelL = VUMeter.#toPos(data.vuL);
      s.levelR = VUMeter.#toPos(data.vuR);
      s.peakL = VUMeter.#toPos(data.peakL);
      s.peakR = VUMeter.#toPos(data.peakR);
      if (o.onUpdate) o.onUpdate(this);
    };
    this.#node.onprocessorerror = (e) =>
      console.error("[VUMeter] Processor error:", e);

    this.#input.connect(this.#node);
    this.#sink = ctx.createGain();
    this.#sink.gain.value = 0;
    this.#node.connect(this.#sink);
    this.#sink.connect(ctx.destination);
    this.#isReady = true;
  }

  static #toPos(db) {
    const { VU_MIN, VU_MAX } = VUMeter;
    return Math.min(1, Math.max(0, (db - VU_MIN) / (VU_MAX - VU_MIN)));
  }

  /**
   * Change how the 8 channels are summed into L/R.
   * @param {"itu"|"sum"|"avg"} mode
   *   "itu" = L + 0.707*(C + SL + RL), same for R (default)
   *   "sum" = plain sum of every channel on that side
   *   "avg" = same channels, normalised by their count
   * @param {boolean} [includeLFE]  omit to keep the current setting
   */
  changeSum(mode, includeLFE = this.#includeLFE) {
    if (!VUMeter.SUM_MODES.includes(mode)) {
      console.warn("[VUMeter] changeSum: unknown mode", mode);
      return;
    }
    this.#sum = mode;
    this.#includeLFE = !!includeLFE;
    if (this.#node) {
      this.#node.port.postMessage({ type: "sum", mode: this.#sum, includeLFE: this.#includeLFE });
    }
  }

  get sum() { return this.#sum; }
  get includeLFE() { return this.#includeLFE; }

  /** True once the worklet is loaded and connected. */
  get isReady() { return this.#isReady; }

  /** Bar values 0..120 (black up to ZERO_POS, red above). */
  get levelLVU() { return Math.round(this.#s.levelL * VUMeter.SCALE); }
  get levelRVU() { return Math.round(this.#s.levelR * VUMeter.SCALE); }
  /** Peak markers 0..120 (red above ZERO_POS). */
  get peakLVU() { return Math.round(this.#s.peakL * VUMeter.SCALE); }
  get peakRVU() { return Math.round(this.#s.peakR * VUMeter.SCALE); }

  /** Bar and peak values 0..1. */
  get levelL() { return this.#s.levelL; }
  get levelR() { return this.#s.levelR; }
  get peakL() { return this.#s.peakL; }
  get peakR() { return this.#s.peakR; }

  /** Readings in VU (dB relative to 0 VU). */
  get vuDbL() { return this.#s.vuDbL; }
  get vuDbR() { return this.#s.vuDbR; }
  get peakDbL() { return this.#s.peakDbL; }
  get peakDbR() { return this.#s.peakDbR; }

  /** Red-zone flags (above 0 VU). */
  get isRedL() { return this.#s.vuDbL > 0; }
  get isRedR() { return this.#s.vuDbR > 0; }
  get isPeakRedL() { return this.#s.peakDbL > 0; }
  get isPeakRedR() { return this.#s.peakDbR > 0; }

  get node() { return this.#node; }

  destroy() {
    this.#destroyed = true;
    this.#isReady = false;
    if (this.#node) {
      this.#node.port.onmessage = null;
      try { this.#input.disconnect(this.#node); } catch {}
      this.#node.disconnect();
      this.#node = null;
    }
    if (this.#sink) {
      this.#sink.disconnect();
      this.#sink = null;
    }
  }
}

// If you use ES modules: export default VUMeter;