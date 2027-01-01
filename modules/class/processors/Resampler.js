const RESAMPLER_WORKLET_CODE = `
class ResamplerProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: "cutoff", defaultValue: 4595, minValue: 100, maxValue: 20000, automationRate: "k-rate" },
      { name: "drive", defaultValue: 0.5, minValue: 0, maxValue: 1, automationRate: "k-rate" },
      { name: "airBoost", defaultValue: 3, minValue: -12, maxValue: 12, automationRate: "k-rate" },
      { name: "mix", defaultValue: 0.2, minValue: 0, maxValue: 1, automationRate: "k-rate" }
    ];
  }

  constructor(options) {
    super();
    this.channels = options.processorOptions.channels || 8;
    this.lowpassState = new Float64Array(this.channels);
    this.airLowState = new Float64Array(this.channels);
    this.held = new Float64Array(this.channels);
    this.phase = 1;
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0] || [];
    const output = outputs[0];
    if (!output || !output.length) return true;

    const length = output[0].length;
    const cutoff = Math.min(parameters.cutoff[0], sampleRate * 0.49);
    const drive = parameters.drive[0];
    const airBoost = Math.pow(10, parameters.airBoost[0] / 20) - 1;
    const mix = parameters.mix[0];
    const lowpassCoefficient = 1 - Math.exp((-2 * Math.PI * cutoff) / sampleRate);
    const airCoefficient = 1 - Math.exp((-2 * Math.PI * 6000) / sampleRate);
    const sampleStep = Math.min(1, (cutoff * 2) / sampleRate);
    const driveGain = 1 + drive * 4;
    const driveNormalization = drive > 0 ? driveGain : 1;

    for (let frame = 0; frame < length; frame++) {
      this.phase += sampleStep;
      const refresh = this.phase >= 1;
      if (refresh) this.phase -= 1;

      for (let channel = 0; channel < output.length; channel++) {
        const sample = input[channel]?.[frame] || 0;
        this.lowpassState[channel] +=
          (sample - this.lowpassState[channel]) * lowpassCoefficient;

        if (refresh) {
          const filtered = this.lowpassState[channel];
          this.held[channel] =
            drive > 0
              ? Math.tanh(filtered * driveGain) / driveNormalization
              : filtered;
        }

        this.airLowState[channel] +=
          (this.held[channel] - this.airLowState[channel]) * airCoefficient;
        const highFrequency = this.held[channel] - this.airLowState[channel];
        const wet =
          this.held[channel] + highFrequency * airBoost;
        output[channel][frame] = sample * (1 - mix) + wet * mix;
      }
    }

    return true;
  }
}

registerProcessor("resampler-processor", ResamplerProcessor);
`;

const RESAMPLER_WORKLET_LOADS = new WeakMap();

function loadResamplerWorklet(audioCtx) {
  if (RESAMPLER_WORKLET_LOADS.has(audioCtx)) {
    return RESAMPLER_WORKLET_LOADS.get(audioCtx);
  }

  const blob = new Blob([RESAMPLER_WORKLET_CODE], {
    type: "application/javascript",
  });
  const url = URL.createObjectURL(blob);
  const loading = audioCtx.audioWorklet
    .addModule(url)
    .finally(() => URL.revokeObjectURL(url));
  RESAMPLER_WORKLET_LOADS.set(audioCtx, loading);
  return loading;
}

class ResamplerEffect {
  constructor(audioCtx, input, output, options = {}) {
    this.audioCtx = audioCtx;
    this.input = input;
    this.output = output;
    this.channels = options.channels || 8;
    this.node = null;
    this.isBypassed = true;
    this.directConnected = false;
    this.values = {
      cutoff: 4595,
      drive: 0.5,
      airBoost: 3,
      mix: 0.2,
    };

    this._connectDirect();
    this.ready = loadResamplerWorklet(audioCtx).then(() => {
      this.node = new AudioWorkletNode(audioCtx, "resampler-processor", {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [this.channels],
        channelCount: this.channels,
        channelCountMode: "explicit",
        channelInterpretation: "discrete",
        processorOptions: { channels: this.channels },
      });
      this.node.connect(this.output);
      for (const name of Object.keys(this.values)) this._applyParameter(name);
      if (!this.isBypassed) this._routeProcessing();
      return this;
    });
  }

  _connectDirect() {
    if (this.directConnected) return;
    this.input.connect(this.output);
    this.directConnected = true;
  }

  _disconnectDirect() {
    if (!this.directConnected) return;
    try {
      this.input.disconnect(this.output);
    } catch {}
    this.directConnected = false;
  }

  _routeProcessing() {
    if (!this.node) return;
    this._disconnectDirect();
    this.input.connect(this.node);
  }

  _applyParameter(name) {
    if (!this.node) return;
    this.node.parameters
      .get(name)
      .setTargetAtTime(this.values[name], this.audioCtx.currentTime, 0.01);
  }

  _set(name, value, min, max) {
    const number = Number(value);
    if (!Number.isFinite(number)) return;
    this.values[name] = Math.min(max, Math.max(min, number));
    this._applyParameter(name);
  }

  setCutoff(value) {
    this._set("cutoff", value, 100, 20000);
  }

  setDrive(value) {
    this._set("drive", value, 0, 1);
  }

  setAirBoost(value) {
    this._set("airBoost", value, -12, 12);
  }

  setMix(value) {
    this._set("mix", value, 0, 1);
  }

  bypass() {
    this.isBypassed = true;
    if (this.node) {
      try {
        this.input.disconnect(this.node);
      } catch {}
    }
    this._connectDirect();
  }

  unbypass() {
    this.isBypassed = false;
    this._routeProcessing();
  }

  destroy() {
    this.bypass();
    this._disconnectDirect();
    if (this.node) {
      this.node.disconnect();
      this.node = null;
    }
  }
}
