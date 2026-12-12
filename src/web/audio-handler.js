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

const Music5000SampleRate = 46875;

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

/**
 * The page's sound: the audio contexts and the worklet modules registered on them, which machines given the same one
 * share, each with its own sound chip and nodes. A machine made without one makes its own and closes it with itself;
 * one given it stops its own nodes and leaves it open. Says each change of its state as an AudioStateEvent.
 */
export class BeebAudio extends EventTarget {
    constructor() {
        super();
        const context = createAudioContext();
        /** Whether the browser has Web Audio but no worklets, which every sound here is made in. */
        this.noWorklet = !!context && !context.audioWorklet;
        if (this.noWorklet) context.close().catch(() => {});
        /** @type {AudioContext | null} the machines' sound chips', disc drives' and relays' context */
        this.context = this.noWorklet ? null : context;
        this._music5000Context = null;
        /** Each context's worklet modules, by URL. */
        this._modules = new Map();
        this._closed = false;
        this._onStateChange = () => this.dispatchEvent(new AudioStateEvent({ state: this.state, reason: this.reason }));
        this.context?.addEventListener("statechange", this._onStateChange);
    }

    /** An AudioState: `failed` with no Web Audio, or once closed. */
    get state() {
        if (this.noWorklet) return AudioState.noWorklet;
        if (this._closed) return AudioState.failed;
        const contexts = [this.context, this._music5000Context].filter(Boolean);
        if (contexts.length === 0 || contexts.some(({ state }) => state === "closed")) return AudioState.failed;
        return contexts.some(({ state }) => state === "suspended") ? AudioState.suspended : AudioState.running;
    }

    /** Why the state is `failed`. */
    get reason() {
        if (this._closed) return "The page closed its audio";
        if (!this.context && !this.noWorklet) return "This browser has no Web Audio";
        return this.state === AudioState.failed ? "Its audio context was closed" : undefined;
    }

    /** The Music 5000's context, at the board's own sample rate, made when a machine first fits one. */
    music5000Context() {
        if (!this._music5000Context && this.context && !this._closed) {
            const before = this.state;
            this._music5000Context = createAudioContext({ sampleRate: Music5000SampleRate });
            this._music5000Context.addEventListener("statechange", this._onStateChange);
            if (this.state !== before) this._onStateChange();
        }
        return this._music5000Context;
    }

    /** Registers a worklet module on `context` once, however many machines ask. */
    addModule(context, url) {
        if (!this._modules.has(context)) this._modules.set(context, new Map());
        const modules = this._modules.get(context);
        if (!modules.has(url)) {
            // A module that failed to load is asked for again by the next machine, rather than failing it too.
            const adding = context.audioWorklet.addModule(url).catch((error) => {
                modules.delete(url);
                throw error;
            });
            modules.set(url, adding);
        }
        return modules.get(url);
    }

    /** Resumes the contexts, which a browser allows only from a click or key; a refusal is left for the next. */
    async resume() {
        try {
            for (const context of [this.context, this._music5000Context]) if (context) await context.resume();
        } catch {
            // Autoplay policy prevented resume; will retry on next user gesture.
        }
    }

    close() {
        if (this._closed) return;
        this._closed = true;
        for (const context of [this.context, this._music5000Context])
            context?.close().catch((error) => console.error("Error closing audio context:", error));
    }
}

/** A BeebAudio for machines to share, which the page closes when it is done with them. */
export const createAudio = () => new BeebAudio();

export class AudioHandler {
    /**
     * @param {object} options
     * @param {(state: (typeof AudioState)[keyof typeof AudioState], reason?: string) => void} [options.onAudioState]
     * told the status each time it is checked, and once if the sound cannot start; a browser without Web Audio at all
     * is reported only by `failure`
     * @param {(notice: { message: string, title: string, quietKey: string }) => void} [options.onNotice]
     * @param {boolean} [options.muted] make no sound: no audio context is made, or used
     * @param {BeebAudio} [options.audio] the contexts to make sound on, shared as BeebAudio says; else its own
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
        audio,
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
        this.mutedByPage = false;
        if (statsNode) {
            this._initStats(statsNode).catch((error) => {
                console.error("Unable to initialise audio stats", error);
                this.stats = {};
                toggle(statsNode, false);
            });
        }
        this._ownsAudio = !muted && !audio;
        this.audio = muted ? null : (audio ?? new BeebAudio());
        this.audioContext = this.audio && this.audio.state !== AudioState.failed ? this.audio.context : null;
        this._checkStatus = () => this.checkStatus();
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
        if (this.audioContext) {
            this.audio.addEventListener(AudioStateEvent.type, this._checkStatus);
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
            if (this.audio && !this.audio.noWorklet) this.failure = this.audio.reason;
            if (this.audio?.noWorklet) {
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
            return this.failure ? "unavailable" : "ok";
        });

        this.audioContextM5000 = null;
        this._music5000workletnode = null;
        this.music5000 = hasMusic5000 ? this._createMusic5000() : new FakeMusic5000();
    }

    _warnNoWorklet() {
        this.failure = "No audio worklet API was found";
        this.onAudioState(AudioState.noWorklet);
    }

    _createMusic5000() {
        const context = this.audioContext && this.audio.music5000Context();
        if (!context) return new FakeMusic5000();
        this.audioContextM5000 = context;
        this.audio
            .addModule(context, music5000WorkletUrl)
            .then(() => {
                if (this._stopped) return;
                this._music5000workletnode = new AudioWorkletNode(context, "music5000", {
                    outputChannelCount: [2],
                    processorOptions: { targetLatencyMs: this._targetLatencyMs() },
                });
                this._music5000workletnode.connect(context.destination);
            })
            .catch((error) => {
                if (this._stopped) return;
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
        await this.audio.addModule(this.audioContext, rendererUrl);
        if (this._stopped) return this._audioUnavailable();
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
        if (!this._audible) this._setEnabled(false);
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

    /** Whether the sound ended, by disposal or by the page closing its audio, while something was still loading. */
    get _stopped() {
        return this.disposed || this.audio.state === AudioState.failed;
    }

    _audioUnavailable(error) {
        if (this.disposed) return;
        if (this._stopped) {
            // The audio's own event reports this, and may be still to come.
            this.failure = this.audio.reason;
            return;
        }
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
            if (this.noAudio || this.failure) this._chipEvents = [];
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

    /** Does nothing while the page mutes the sound, so that a page may keep its context suspended then. */
    async tryResume() {
        if (this.mutedByPage || this.disposed) return;
        await this.audio?.resume();
    }

    _onBufferMusic5000(buffer) {
        if (this.audioContextM5000?.state !== "running" || !this._audible) return;
        if (this._music5000workletnode)
            this._music5000workletnode.port.postMessage({ command: "samples", samples: buffer });
    }

    checkStatus() {
        if (this.noAudio || !this.audio?.context) return;
        this.onAudioState(this.audio.state, this.audio.reason);
    }

    async initialise() {
        await this.ddNoise.initialise();
        await this.relayNoise.initialise();
    }

    /** Keeps it silent, or not, whether or not the machine runs. */
    setMutedByPage(muted) {
        this.mutedByPage = muted;
        this.tryResume();
        this._setEnabled(this._audible);
        this._setGain();
    }

    get _audible() {
        return this.soundChip.enabled && !this.mutedByPage;
    }

    _setGain() {
        if (this.masterGain) this.masterGain.gain.value = this._audible ? 1 : 0;
    }

    // The emulator is stopping, so no tick will ship its last writes; send them now.
    mute() {
        this.soundChip.mute();
        this._setEnabled(false);
        this.flushChipEvents();
        this._setGain();
    }

    unmute() {
        this.soundChip.unmute();
        this.flushChipEvents();
        this._setEnabled(this._audible);
        this._setGain();
    }

    /** Stops its worklets and the drive motor and takes them off the contexts, closing those if they are its own. */
    dispose() {
        this.disposed = true;
        this.chart?.stop();
        this.audio?.removeEventListener(AudioStateEvent.type, this._checkStatus);
        this.ddNoise?.spinDown();
        for (const node of [this._jsAudioNode, this._music5000workletnode]) {
            if (!node) continue;
            node.port.onmessage = null;
            node.port.postMessage({ command: "stop" });
            node.disconnect();
        }
        this.masterGain?.disconnect();
        if (this._ownsAudio) this.audio.close();
    }
}
