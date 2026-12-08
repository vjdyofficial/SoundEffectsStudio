/*
 * BitCrusher(audioCtx, input, output)
 * AudioWorklet bitcrusher (bit depth + sample rate reduction + shape), loaded through a Blob URL.
 *
 * Usage:
 *   const bc = new BitCrusher(audioCtx, someNode, audioCtx.destination);
 *   await bc.ready;
 *   bc.unbypass();           // input -> processing -> output
 *   bc.setBits(12);          // 8..32 bits
 *   bc.setDownsample(8);     // 1..64 (hold each sample for N samples)
 *   bc.setShape('square');   // 'square' (default) | 'sine' | 'triangle' | 'saw'  (or 0..3)
 *   bc.setOutputGain(1);     // 0..1 = dry/wet mix (0 = raw input, 1 = crushed only)
 *   bc.bypass();             // input -> output directly
 */

const BITCRUSHER_WORKLET_CODE = `
class BitCrusherProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'bits',       defaultValue: 8, minValue: 8, maxValue: 32, automationRate: 'k-rate' },
      { name: 'downsample', defaultValue: 4, minValue: 1, maxValue: 64, automationRate: 'k-rate' },
      { name: 'gain',       defaultValue: 1, minValue: 0, maxValue: 1,  automationRate: 'k-rate' }
    ];
  }

  constructor(options) {
    super();
    const po = (options && options.processorOptions) || {};
    this.channels = po.channels || 8;
    this.held = new Float64Array(this.channels);
    this.prev = new Float64Array(this.channels);
    this.phase = 1;      // forces a fresh sample on the first frame
    this.shape = 0;      // 0 square, 1 sine, 2 triangle, 3 saw
    this.active = false;
    this.gainS = 1;
    this.port.onmessage = (e) => {
      const m = e.data;
      if (!m) return;
      if (m.type === 'active') {
        if (m.value && !this.active) this.clear();
        this.active = !!m.value;
      } else if (m.type === 'shape') {
        this.shape = m.value | 0;
      }
    };
  }

  clear() {
    this.held.fill(0);
    this.prev.fill(0);
    this.phase = 1;
  }

  process(inputs, outputs, parameters) {
    const out = outputs[0];
    if (!out || !out.length) return true;
    if (!this.active) return true; // outputs stay silent

    const inp = inputs[0] || [];
    const n = out[0].length;
    const chs = Math.min(this.channels, out.length);

    const bits   = parameters.bits[0];
    const factor = parameters.downsample[0];
    const gainT  = parameters.gain[0];
    const shape  = this.shape;

    // mid-rise quantizer: 2^bits levels across -1..1
    const step = 2 / Math.pow(2, bits);
    const invFactor = 1 / factor;
    const smooth = 0.002;

    for (let i = 0; i < n; i++) {
      this.gainS += (gainT - this.gainS) * smooth;

      // sample-and-hold clock
      this.phase += invFactor;
      const refresh = this.phase >= 1;
      if (refresh) this.phase -= 1;

      // blend weight between previous held value and new held value
      let w = 1;
      if (shape !== 0) {
        let t = this.phase + invFactor;       // position inside the hold period
        if (t > 1) t = 1;
        if (shape === 1)      w = 0.5 - 0.5 * Math.cos(Math.PI * t);  // sine
        else if (shape === 2) w = 1 - Math.abs(2 * t - 1);            // triangle
        else                  w = t;                                  // saw
      }

      const wetMix = this.gainS;        // crushed level
      const dryMix = 1 - wetMix;        // raw input level

      for (let c = 0; c < chs; c++) {
        const x = inp[c] ? inp[c][i] : 0;   // raw input

        if (refresh) {
          const xc = x > 1 ? 1 : (x < -1 ? -1 : x);
          this.prev[c] = this.held[c];
          this.held[c] = step * (Math.floor(xc / step) + 0.5);
        }

        const p = this.prev[c];
        const crushed = shape === 0 ? this.held[c] : p + (this.held[c] - p) * w;

        out[c][i] = x * dryMix + crushed * wetMix;
      }
    }

    return true;
  }
}
registerProcessor('bitcrusher-processor', BitCrusherProcessor);
`;

// one addModule per AudioContext (registerProcessor throws on duplicates)
const _bitcrusherModuleLoaded = new WeakMap();

function _loadBitCrusherModule(audioCtx) {
  if (_bitcrusherModuleLoaded.has(audioCtx)) return _bitcrusherModuleLoaded.get(audioCtx);
  const blob = new Blob([BITCRUSHER_WORKLET_CODE], { type: 'application/javascript' });
  const url = URL.createObjectURL(blob);
  const p = audioCtx.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
  _bitcrusherModuleLoaded.set(audioCtx, p);
  return p;
}

const BITCRUSHER_SHAPES = { square: 0, sine: 1, triangle: 2, saw: 3 };

class BitCrusher {
  constructor(audioCtx, input, output, options = {}) {
    this.audioCtx = audioCtx;
    this.input = input;
    this.output = output;
    this.channels = options.channels || 8;

    this.node = null;
    this.isBypassed = true;
    this._directConnected = false;

    // values (applied once the node exists)
    this.values = {
      bits: 8,
      downsample: 4,
      gain: 1
    };
    this.shape = 'square';

    // start bypassed so audio flows right away
    this._connectDirect();

    this.ready = _loadBitCrusherModule(audioCtx).then(() => {
      this.node = new AudioWorkletNode(audioCtx, 'bitcrusher-processor', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [this.channels],
        channelCount: this.channels,
        channelCountMode: 'explicit',
        channelInterpretation: 'discrete',
        processorOptions: { channels: this.channels }
      });
      this.node.connect(this.output);
      for (const k in this.values) this._applyParam(k);
      this._applyShape();
      if (!this.isBypassed) this._routeProcessing();
      return this;
    });
  }

  // ---- routing ----
  _connectDirect() {
    if (this._directConnected) return;
    this.input.connect(this.output);
    this._directConnected = true;
  }
  _disconnectDirect() {
    if (!this._directConnected) return;
    try { this.input.disconnect(this.output); } catch (e) {}
    this._directConnected = false;
  }
  _routeProcessing() {
    this._disconnectDirect();
    this.input.connect(this.node);
    this.node.port.postMessage({ type: 'active', value: true });
  }

  // Bypass: input -> output
  bypass() {
    this.isBypassed = true;
    if (this.node) {
      try { this.input.disconnect(this.node); } catch (e) {}
      this.node.port.postMessage({ type: 'active', value: false });
    }
    this._connectDirect();
  }

  // Unbypass: input -> processing -> output
  unbypass() {
    this.isBypassed = false;
    if (this.node) this._routeProcessing();
    // otherwise applied when the module finishes loading
  }

  // ---- params ----
  _applyParam(name) {
    if (!this.node) return;
    const p = this.node.parameters.get(name);
    p.setTargetAtTime(this.values[name], this.audioCtx.currentTime, 0.01);
  }
  _applyShape() {
    if (!this.node) return;
    this.node.port.postMessage({ type: 'shape', value: BITCRUSHER_SHAPES[this.shape] });
  }
  _set(name, v, lo, hi) {
    this.values[name] = Math.min(hi, Math.max(lo, v));
    this._applyParam(name);
  }

  setBits(v)        { this._set('bits', v, 8, 32); }        // bit depth
  setDownsample(v)  { this._set('downsample', v, 1, 64); }  // hold each sample N samples
  setOutputGain(v)  { this._set('gain', v, 0, 1); }         // 0..1 = dry/wet mix
  setWet(v)         { this.setOutputGain(v); }              // alias (wet = output gain = mix)

  // 'square' | 'sine' | 'triangle' | 'saw' (or 0..3)
  setShape(s) {
    if (typeof s === 'number') s = Object.keys(BITCRUSHER_SHAPES)[s | 0];
    if (!(s in BITCRUSHER_SHAPES)) s = 'square';
    this.shape = s;
    this._applyShape();
  }

  destroy() {
    this.bypass();
    this._disconnectDirect();
    if (this.node) {
      try { this.node.disconnect(); } catch (e) {}
      this.node = null;
    }
  }
}