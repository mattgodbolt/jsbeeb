/* global sampleRate, registerProcessor, AudioWorkletProcessor */
import { SoundRenderer } from "../sound/renderer.js";

class BBCSoundProcessor extends AudioWorkletProcessor {
    constructor(options) {
        super(options);
        this.renderer = new SoundRenderer(sampleRate, options?.processorOptions);
        this.stopped = false;
        this.port.onmessage = (event) => {
            const message = event.data;
            if (!message) return;
            if (message.command === "stop") {
                this.stopped = true;
                return;
            }
            this.renderer.applyCommand(message);
        };
    }

    process(_inputs, outputs) {
        if (this.stopped) return false;
        const output = outputs[0];
        const first = output?.[0];
        if (!first) return true;
        this.renderer.render(first);
        for (let ch = 1; ch < output.length; ++ch) output[ch].set(first);
        return true;
    }
}

registerProcessor("bbc-sound-processor", BBCSoundProcessor);
