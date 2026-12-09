class ReverseStereo {
    constructor(audioContext, channels = 8) {
        this.context = audioContext;
        this.channels = channels;
        this.enabled = true;

        this.input = this.context.createGain();
        this.output = this.context.createGain();

        this.splitter = this.context.createChannelSplitter(channels);

        this.normal = this.context.createChannelMerger(channels);
        this.reversed = this.context.createChannelMerger(channels);

        const mapping = [1, 0, 2, 3, 5, 4, 7, 6];

        this.input.connect(this.splitter);

        for (let i = 0; i < channels; i++) {
            // Normal routing
            this.splitter.connect(this.normal, i, i);

            // Reversed routing
            this.splitter.connect(
                this.reversed,
                mapping[i] ?? i,
                i
            );
        }

        this.normal.connect(this.output);
        this.reversed.connect(this.output);

        this.normalGain = this.context.createGain();
        this.reverseGain = this.context.createGain();

        this.normal.disconnect();
        this.reversed.disconnect();

        this.normal.connect(this.normalGain);
        this.reversed.connect(this.reverseGain);

        this.normalGain.connect(this.output);
        this.reverseGain.connect(this.output);

        this.reverse(false);
    }

    reverse(enabled = true) {
        this.enabled = Boolean(enabled);

        const now = this.context.currentTime;
        const duration = 0.01;

        this.normalGain.gain.setTargetAtTime(
            this.enabled ? 0 : 1,
            now,
            duration
        );

        this.reverseGain.gain.setTargetAtTime(
            this.enabled ? 1 : 0,
            now,
            duration
        );

        return this.enabled;
    }

    connect(destination) {
        this.output.connect(destination);
        return destination;
    }

    disconnect() {
        this.input.disconnect();
        this.output.disconnect();
        this.splitter.disconnect();
        this.normal.disconnect();
        this.reversed.disconnect();
        this.normalGain.disconnect();
        this.reverseGain.disconnect();
    }
}
