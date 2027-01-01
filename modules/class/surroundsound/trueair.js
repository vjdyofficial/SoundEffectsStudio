class TrueAir {
  constructor(audioCtx, input, output, channels = 8) {
    this.audioCtx = audioCtx;
    this.input = input;
    this.output = output;
    this.channels = channels;
    this.dry = audioCtx.createGain();
    this.wet = audioCtx.createGain();
    this.splitter = audioCtx.createChannelSplitter(channels);
    this.merger = audioCtx.createChannelMerger(channels);
    this.splitFilters = [];
    this.exciters = [];
    this.cleanFilters = [];
    this.airFilters = [];
    this.isBypassed = true;
    this.processingConnected = false;
    this.wetOutputConnected = false;

    for (const gain of [this.dry, this.wet]) {
      gain.channelCount = channels;
      gain.channelCountMode = "explicit";
      gain.channelInterpretation = "discrete";
    }

    this.dry.connect(output);
    input.connect(this.dry);

    for (let channel = 0; channel < channels; channel += 1) {
      const splitFilter = audioCtx.createBiquadFilter();
      splitFilter.type = "highpass";
      splitFilter.frequency.value = 4000;
      splitFilter.Q.value = 0.707;

      const exciter = audioCtx.createWaveShaper();
      exciter.oversample = "4x";

      const cleanFilter = audioCtx.createBiquadFilter();
      cleanFilter.type = "highpass";
      cleanFilter.frequency.value = 6000;
      cleanFilter.Q.value = 0.707;

      const airFilter = audioCtx.createBiquadFilter();
      airFilter.type = "highshelf";
      airFilter.frequency.value = 10000;
      airFilter.gain.value = 3;

      this.splitter.connect(splitFilter, channel);
      splitFilter.connect(exciter);
      exciter.connect(cleanFilter);
      cleanFilter.connect(airFilter);
      airFilter.connect(this.merger, 0, channel);

      this.splitFilters.push(splitFilter);
      this.exciters.push(exciter);
      this.cleanFilters.push(cleanFilter);
      this.airFilters.push(airFilter);
    }

    this.merger.connect(this.wet);
    this.setDrive(0.5);
    this.setMix(0.35);
  }

  setCutoff(value) {
    const cutoff = Math.min(20000, Math.max(100, Number(value)));
    if (!Number.isFinite(cutoff)) return;
    this.splitFilters.forEach((filter) => {
      filter.frequency.value = cutoff;
    });
    this.cleanFilters.forEach((filter) => {
      filter.frequency.value = Math.min(20000, cutoff * 1.5);
    });
  }

  setDrive(value) {
    const drive = Math.min(1, Math.max(0, Number(value)));
    if (!Number.isFinite(drive)) return;
    const amount = 1 + drive * 8;
    const normalization = Math.tanh(amount);
    const curve = new Float32Array(2048);

    for (let index = 0; index < curve.length; index += 1) {
      const sample = (index / (curve.length - 1)) * 2 - 1;
      curve[index] = Math.tanh(amount * sample) / normalization;
    }

    this.exciters.forEach((exciter) => {
      exciter.curve = curve;
    });
  }

  setAir(value) {
    const gain = Math.min(12, Math.max(-12, Number(value)));
    if (!Number.isFinite(gain)) return;
    this.airFilters.forEach((filter) => {
      filter.gain.value = gain;
    });
  }

  setMix(value) {
    const mix = Math.min(1, Math.max(0, Number(value)));
    if (!Number.isFinite(mix)) return;
    this.mix = mix;
    this.wet.gain.setTargetAtTime(
      this.isBypassed ? 0 : mix,
      this.audioCtx.currentTime,
      0.01,
    );
    this.dry.gain.setTargetAtTime(1, this.audioCtx.currentTime, 0.01);
  }

  bypass() {
    if (this.isBypassed) return;
    this.isBypassed = true;
    this.wet.gain.setTargetAtTime(0, this.audioCtx.currentTime, 0.01);

    if (this.processingConnected) {
      this.input.disconnect(this.splitter);
      this.processingConnected = false;
    }
    if (this.wetOutputConnected) {
      this.wet.disconnect(this.output);
      this.wetOutputConnected = false;
    }
  }

  unbypass() {
    if (!this.isBypassed) return;
    this.isBypassed = false;
    this.input.connect(this.splitter);
    this.processingConnected = true;
    this.wet.connect(this.output);
    this.wetOutputConnected = true;
    this.wet.gain.setTargetAtTime(
      this.mix,
      this.audioCtx.currentTime,
      0.01,
    );
  }
}
