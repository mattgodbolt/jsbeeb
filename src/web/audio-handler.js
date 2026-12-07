import { FakeSoundChip, SoundChip, AtomSoundChip } from "../soundchip.js";
import { DdNoise, FakeDdNoise } from "../ddnoise.js";
import { RelayNoise, FakeRelayNoise } from "../relaynoise.js";
import { Music5000, FakeMusic5000 } from "../music5000.js";
import { DefaultTargetLatencyMs } from "../audio-latency.js";
import { createAudioContext } from "./audio-utils.js";
import { toggle } from "./dom-utils.js";

import rendererUrl from "./audio-renderer.js?worker&url";
import music5000WorkletUrl from "../music5000-worklet.js?worker&url";

// Skips plot as the milliseconds skipped, on the lead scale; stalls as a fixed spike.
const StallSpikeHeight = 20;

// Nobody is watching an unfocused window, so its sound can run far behind
// the picture, deep enough to ride out the browser starving the tab.
const UnfocusedLatencyMs = 200;

export const AudioState = Object.freeze({
    running: "running",
    suspended: "suspended",
    failed: "failed",
    noWorklet: "no-worklet",
});

/** What the sound is doing: a state of AudioState, and for `failed`, why. */
export class AudioStateEvent extends Event {
    static type = "audiostate";

    constructor({ state, reason }) {
        super(AudioStateEvent.type);
        /** @type {string} */
        this.state = state;
        /** @type {string | undefined} */
        this.reason = reason;
    }
}

export class AudioHandler {
    /**
     * @param {object} options
     * @param {(state: (typeof AudioState)[keyof typeof AudioState], reason?: string) => void} [options.onAudioState]
     * told the status each time it is checked, and once if the sound cannot start; a browser without Web Audio at all
     * is reported only by `failure`
     * @param {(notice: { message: string, title: string, quietKey: string }) => void} [options.onNotice]
     * @param {boolean} [options.muted] make no sound: no audio context is made
     */
    constructor({
        onAudioState = () => {},
        onNotice = () => {},
        statsNode,
        audioOutput,
        audioFilterFreq,
        audioFilterQ,
        speakerAmount,
        audioLatencyMs,
        noSeek,
        cpuSpeed,
        isAtom,
        audioBoard,
        hasMusic5000,
        muted = false,
    }) {
        this.cpuSpeed = cpuSpeed;
        this.isAtom = isAtom;
        this.audioBoard = audioBoard;
        this.audioLatencyMs = audioLatencyMs ?? DefaultTargetLatencyMs;
        this.windowFocused = document.hasFocus();
        this.onAudioState = onAudioState;
        this.onNotice = onNotice;
        this.noAudio = false;
        this.disposed = false;
        /** Why there is no sound, set before `ready` resolves, or null; a context that is only suspended is not one. */
        this.failure = null;
        this.stats = {};
        this.eventCounts = { stall: 0, skip: 0, leadMinMs: Infinity };
        this._chipEvents = [];
        this._chipStateStale = false;
        this._channelMutes = null;
        if (statsNode) {
            this._initStats(statsNode).catch((error) => {
                console.error("Unable to initialise audio stats", error);
                this.stats = {};
                toggle(statsNode, false);
            });
        }
        this.audioContext = muted ? null : createAudioContext();
        this._jsAudioNode = null;
        let setup = Promise.resolve();
        const onEvent = (event) => {
            if (event.kind === "progress") this.flushChipEvents();
            else this._chipEvents.push(event);
        };
        const realChip = () =>
            this.isAtom
                ? new AtomSoundChip(null, { cpuSpeed: this.cpuSpeed, onEvent })
                : new SoundChip(null, { onEvent });
        if (this.audioContext && this.audioContext.audioWorklet) {
            this.audioContext.onstatechange = () => this.checkStatus();
            this.soundChip = realChip();
            // Master gain node for all sample-based audio (disc, relay, etc.).
            this.masterGain = this.audioContext.createGain();
            this.masterGain.connect(this.audioContext.destination);
            this.ddNoise = noSeek ? new FakeDdNoise() : new DdNoise(this.audioContext, this.masterGain);
            this.relayNoise = new RelayNoise(this.audioContext, this.masterGain);
            setup = this._setup({ audioOutput, audioFilterFreq, audioFilterQ, speakerAmount }).catch((error) =>
                this._audioUnavailable(error),
            );
        } else {
            if (!this.audioContext && !muted) this.failure = "This browser has no Web Audio";
            if (this.audioContext && !this.audioContext.audioWorklet) {
                this.audioContext = null;
                this.noAudio = true;
                console.log("Unable to initialise audio: no audio worklet API");
                this._warnNoWorklet();
            }
            // Muted keeps the real chip, whose events are dropped unheard, so its saved state restores where there
            // is sound.
            this.noAudio ||= muted;
            this.soundChip = muted ? realChip() : new FakeSoundChip();
            this.ddNoise = new FakeDdNoise();
            this.relayNoise = new FakeRelayNoise();
        }

        /** How the sound came up, `ok`, `unavailable` or `muted`, once its output is set up or known never to be. */
        this.ready = setup.then(() => {
            if (muted) return "muted";
            return this.noAudio || !this.audioContext ? "unavailable" : "ok";
        });

        this.audioContextM5000 = null;
        this._music5000workletnode = null;
        this.music5000 = hasMusic5000 ? this._createMusic5000() : new FakeMusic5000();
    }

    _warnNoWorklet() {
        this.failure = "No audio worklet API was found";
        this.onAudioState(AudioState.noWorklet);
    }

    // The Music 5000 gets its own context, running at the board's own sample rate.
    _createMusic5000() {
        if (!this.audioContext?.audioWorklet) return new FakeMusic5000();
        const context = createAudioContext({ sampleRate: 46875 });
        this.audioContextM5000 = context;
        context.onstatechange = () => this.checkStatus();
        context.audioWorklet
            .addModule(music5000WorkletUrl)
            .then(() => {
                this._music5000workletnode = new AudioWorkletNode(context, "music5000", {
                    outputChannelCount: [2],
                    processorOptions: { targetLatencyMs: this._targetLatencyMs() },
                });
                this._music5000workletnode.connect(context.destination);
            })
            .catch((error) => {
                if (this.disposed) return;
                console.error("Unable to initialise Music 5000 audio", error);
                this.onNotice({
                    message: `The Music 5000 will be silent: its audio could not be started (${error?.message ?? error}). Reloading the page may help.`,
                    title: "Music 5000",
                    quietKey: "quietMusic5000Audio",
                });
            });
        return new Music5000((buffer) => this._onBufferMusic5000(buffer));
    }

    // Lazily load smoothie and set up the audio stats chart.
    async _initStats(statsNode) {
        const { SmoothieChart, TimeSeries } = await import("smoothie");
        if (this.disposed) return;
        this._TimeSeries = TimeSeries;
        this.chart = new SmoothieChart({
            tooltip: true,
            labels: { precision: 0 },
            yRangeFunction: (range) => {
                return { min: 0, max: range.max };
            },
        });
        this._addStat("leadMs", { strokeStyle: "rgb(51,126,108)" });
        this._addStat("stall", { strokeStyle: "rgb(220,50,50)", lineWidth: 2 });
        this._addStat("skip", { strokeStyle: "rgb(120,80,200)", lineWidth: 2 });
        this.chart.streamTo(statsNode, 100);
    }

    async _setup({ audioOutput, audioFilterFreq, audioFilterQ, speakerAmount }) {
        await this.audioContext.audioWorklet.addModule(rendererUrl);
        this._jsAudioNode = new AudioWorkletNode(this.audioContext, "sound-chip-processor", {
            processorOptions: {
                targetLatencyMs: this._targetLatencyMs(),
                isAtom: this.isAtom,
                cpuSpeed: this.cpuSpeed,
                audioBoard: this.audioBoard,
                audioOutput,
                audioFilterFreq,
                audioFilterQ,
                speakerAmount,
            },
        });
        this._jsAudioNode.connect(this.audioContext.destination);
        if (!this.soundChip.enabled) this._setEnabled(false);
        if (this._channelMutes) this.setChannelMutes(this._channelMutes);
        this._jsAudioNode.port.onmessage = (event) => {
            const now = Date.now();
            if (event.data.event) {
                this._onAudioEvent(now, event.data);
                return;
            }
            this.eventCounts.leadMinMs = Math.min(this.eventCounts.leadMinMs, event.data.leadMinMs);
            for (const stat of Object.keys(event.data)) {
                if (this.stats[stat]) this.stats[stat].append(now, event.data[stat]);
            }
        };
    }

    _onAudioEvent(now, { event, count }) {
        this.eventCounts[event] += count;
        const series = this.stats[event];
        if (!series) return;
        series.append(now - 1, 0);
        series.append(now, event === "stall" ? StallSpikeHeight : count);
        series.append(now + 1, 0);
    }

    _targetLatencyMs() {
        return this.windowFocused ? this.audioLatencyMs : UnfocusedLatencyMs;
    }

    _setEnabled(enabled) {
        this._jsAudioNode?.port.postMessage({ command: "setEnabled", enabled });
    }

    /** Leaves the chip's channels muted out of what is heard, by channel: tones 0 to 2, then noise. */
    setChannelMutes(muted) {
        this._channelMutes = muted;
        this._jsAudioNode?.port.postMessage({ command: "setChannelMutes", muted });
    }

    setAudioOutput(audioOutput) {
        this._jsAudioNode?.port.postMessage({ command: "setAudioOutput", audioOutput });
    }

    setSpeakerAmount(speakerAmount) {
        this._jsAudioNode?.port.postMessage({ command: "setSpeakerAmount", speakerAmount });
    }

    // Returns how far ahead of the sound the picture should now run, in ms.
    setWindowFocused(focused) {
        this.windowFocused = focused;
        const targetLatencyMs = this._targetLatencyMs();
        for (const node of [this._jsAudioNode, this._music5000workletnode])
            node?.port.postMessage({ command: "setTargetLatency", targetLatencyMs });
        return targetLatencyMs - this.audioLatencyMs;
    }

    takeEventCounts() {
        const counts = this.eventCounts;
        this.eventCounts = { stall: 0, skip: 0, leadMinMs: Infinity };
        return counts;
    }

    _audioUnavailable(error) {
        if (this.disposed) return;
        console.error("Unable to initialise audio", error);
        this.noAudio = true;
        const reason = error?.message ?? error;
        this.failure = `The audio system could not be started (${reason})`;
        this.onAudioState(AudioState.failed, reason);
    }

    _addStat(stat, info) {
        const timeSeries = new this._TimeSeries();
        this.stats[stat] = timeSeries;
        info.tooltipLabel = stat;
        this.chart.addTimeSeries(timeSeries, info);
    }

    // Ships the chip's state changes since the last call, and how far the
    // emulator has got, so the worklet knows its lead even when nothing changed.
    flushChipEvents() {
        if (!this._jsAudioNode) {
            // Until the worklet is built its events wait for it, but one that could not be built never takes them.
            if (this.noAudio) this._chipEvents = [];
            return;
        }
        // A suspended worklet does not drain its port, so nothing is sent to it; the chip's registers go across whole
        // when it runs, in place of the events it missed.
        if (this.audioContext.state !== "running") {
            this._chipEvents = [];
            this._chipStateStale = true;
            return;
        }
        if (this._chipStateStale) {
            this._chipStateStale = false;
            this._chipEvents = [
                { cycle: this.soundChip.scheduler.epoch, kind: "state", value: this.soundChip.snapshotState() },
            ];
        }
        this._jsAudioNode.port.postMessage({
            command: "produced",
            upTo: this.soundChip.scheduler.epoch,
            events: this._chipEvents,
        });
        this._chipEvents = [];
    }

    // Recent browsers, particularly Safari and Chrome, require a user interaction in order to enable sound playback.
    // Errors are swallowed — resume() can fail due to autoplay policy and callers can't do anything about it.
    async tryResume() {
        try {
            if (this.audioContext) await this.audioContext.resume();
            if (this.audioContextM5000) await this.audioContextM5000.resume();
        } catch {
            // Autoplay policy prevented resume; will retry on next user gesture.
        }
    }

    _onBufferMusic5000(buffer) {
        if (this.audioContextM5000?.state !== "running") return;
        if (this._music5000workletnode)
            this._music5000workletnode.port.postMessage({ command: "samples", samples: buffer });
    }

    checkStatus() {
        if (this.noAudio) return;
        if (!this.audioContext && !this.audioContextM5000) return;
        const suspended =
            (this.audioContext && this.audioContext.state === "suspended") ||
            (this.audioContextM5000 && this.audioContextM5000.state === "suspended");
        this.onAudioState(suspended ? AudioState.suspended : AudioState.running);
    }

    async initialise() {
        await this.ddNoise.initialise();
        await this.relayNoise.initialise();
    }

    // The emulator is stopping, so no tick will ship its last writes; send them now.
    mute() {
        this.soundChip.mute();
        this._setEnabled(false);
        this.flushChipEvents();
        if (this.masterGain) this.masterGain.gain.value = 0;
    }

    unmute() {
        this.soundChip.unmute();
        this.flushChipEvents();
        this._setEnabled(true);
        if (this.masterGain) this.masterGain.gain.value = 1;
    }

    /** Closes the audio contexts and stops the stats chart. */
    dispose() {
        this.disposed = true;
        this.chart?.stop();
        for (const context of [this.audioContext, this.audioContextM5000]) {
            if (!context) continue;
            context.onstatechange = null;
            context.close().catch((error) => console.error("Error closing audio context:", error));
        }
    }
}
