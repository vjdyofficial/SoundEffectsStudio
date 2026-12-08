class BandPeaksProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const { totalSamples, width, channelCount, sampleRate: sr, lowHz = 200, highHz = 2500 } =
      options.processorOptions;

    this.total = totalSamples;
    this.width = width;
    this.channels = channelCount;
    this.pos = 0;
    this.invBlock = width / totalSamples;
    this.done = false;

    this.aLow = 1 - Math.exp((-2 * Math.PI * lowHz) / sr);
    this.aHigh = 1 - Math.exp((-2 * Math.PI * highHz) / sr);

    // per-channel filter state and per-column accumulators
    this.lp1 = new Float32Array(channelCount);
    this.lp2 = new Float32Array(channelCount);
    this.min = [];
    this.max = [];
    this.sl = [];
    this.sm = [];
    this.sh = [];
    this.cnt = new Uint32Array(width);

    for (let ch = 0; ch < channelCount; ch++) {
      this.min.push(new Float32Array(width).fill(1));
      this.max.push(new Float32Array(width).fill(-1));
      this.sl.push(new Float32Array(width));
      this.sm.push(new Float32Array(width));
      this.sh.push(new Float32Array(width));
    }
  }

  process(inputs) {
    if (this.done) return false;
    const input = inputs[0];
    if (!input || !input.length) return true;

    const frames = input[0].length;
    const { aLow, aHigh, width } = this;

    for (let i = 0; i < frames; i++) {
      const globalIndex = this.pos + i;
      if (globalIndex >= this.total) break;
      const x = Math.min(width - 1, (globalIndex * this.invBlock) | 0);
      this.cnt[x]++;

      for (let ch = 0; ch < this.channels; ch++) {
        const s = input[ch] ? input[ch][i] : 0;

        if (s < this.min[ch][x]) this.min[ch][x] = s;
        if (s > this.max[ch][x]) this.max[ch][x] = s;

        const lp1 = (this.lp1[ch] += aLow * (s - this.lp1[ch]));
        const lp2 = (this.lp2[ch] += aHigh * (s - this.lp2[ch]));
        const low = lp1;
        const mid = lp2 - lp1;
        const high = s - lp2;

        this.sl[ch][x] += low * low;
        this.sm[ch][x] += mid * mid;
        this.sh[ch][x] += high * high;
      }
    }

    this.pos += frames;

    if (this.pos >= this.total) {
      this.done = true;
      const waveform2 = [];
      for (let ch = 0; ch < this.channels; ch++) {
        const points = new Array(width);
        for (let x = 0; x < width; x++) {
          const n = Math.max(1, this.cnt[x]);
          points[x] = {
            min: this.min[ch][x],
            max: this.max[ch][x],
            low: Math.sqrt(this.sl[ch][x] / n),
            mid: Math.sqrt(this.sm[ch][x] / n),
            high: Math.sqrt(this.sh[ch][x] / n),
          };
        }
        waveform2.push(points);
      }
      this.port.postMessage({ waveform2 });
      return false;
    }
    return true;
  }
}

registerProcessor("band-peaks", BandPeaksProcessor);