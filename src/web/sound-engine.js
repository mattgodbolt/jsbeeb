// High-level standalone BBC Micro sound controller (WebAudio AudioWorklet and headless rendering).

import { AudioBoards, DefaultAudioBoard, DefaultAudioOutput, ResamplerTaps, isAudioOutput } from "../audio-output.js";
import { requireEnvelopeNumber } from "../sound/mos-engine.js";
import { SoundRenderer } from "../sound/renderer.js";
import { frequencyToPeriod, noiseByte, requireChannel, toneBytes, volumeByte } from "../sound/sn76489.js";
import { encodeExilePulseSample, encodePcmToSnSpeech, unpackSpeech4Bit } from "../sound/speech.js";
import { createAudioContext } from "./audio-utils.js";

const DefaultHeadlessSampleRate = 48000;
const DefaultSpeech4BitRate = 6000;
const DefaultPcmRate = 8000;
const MaxPendingCommands = 4096;
const MuteRampSeconds = 0.005;
const WorkletProcessorName = "bbc-sound-processor";
const DefaultWorkletUrl = new URL("../../public/worklets/bbc-sound.js", import.meta.url).href;

/**
 * Standalone BBC Micro SN76489, MOS SOUND/ENVELOPE and sampled speech engine.
 * Runs inside an AudioWorklet in browsers, or synchronously via {@link renderSamples} when `headless: true`.
 */
export class SoundEngine {
    /**
     * @param {object} [options]
     * @param {string} [options.output="speaker"] one of AudioOutputs
     * @param {string} [options.board="bbc"] one of AudioBoards
     * @param {number} [options.speakerAmount=1] 0..1 Master 128 speaker EQ amount
     * @param {number} [options.masterGain=1] output gain multiplier
     * @param {number} [options.resamplerTaps=201] odd Kaiser sinc kernel length
     * @param {number} [options.filterHz] board low-pass corner override in Hz
     * @param {number} [options.filterQ] board low-pass Q override
     * @param {boolean} [options.headless=false] render offline without Web Audio
     * @param {number} [options.sampleRate=48000] output sample rate when `headless` is true
     * @param {import("./audio-handler.js").BeebAudio} [options.audio] shared BeebAudio from createAudio()
     * @param {AudioContext} [options.audioContext] existing Web Audio context (caller retains ownership)
     * @param {string} [options.workletUrl] URL of the built bbc-sound worklet script
     */
    constructor({
        output = DefaultAudioOutput,
        board = DefaultAudioBoard,
        speakerAmount = 1,
        masterGain = 1,
        resamplerTaps = ResamplerTaps,
        filterHz,
        filterQ,
        headless = false,
        sampleRate = DefaultHeadlessSampleRate,
        audio = null,
        audioContext = null,
        workletUrl = DefaultWorkletUrl,
    } = {}) {
        if (!isAudioOutput(output)) throw new Error(`Unknown audio output "${output}"`);
        if (!AudioBoards[board]) throw new Error(`Unknown audio board "${board}"`);
        if (!Number.isFinite(speakerAmount))
            throw new RangeError(`Expected finite speakerAmount, got ${speakerAmount}`);
        if (!Number.isFinite(masterGain)) throw new RangeError(`Expected finite masterGain, got ${masterGain}`);
        if (!Number.isInteger(resamplerTaps) || resamplerTaps < 1 || resamplerTaps % 2 === 0)
            throw new RangeError(`Expected positive odd resamplerTaps, got ${resamplerTaps}`);

        this._rendererOptions = { output, board, speakerAmount, masterGain, resamplerTaps, filterHz, filterQ };
        this._headless = Boolean(headless);
        this._audio = audio;
        this._externalContext = audioContext;
        this._workletUrl = workletUrl;

        this._context = null;
        this._ownsContext = false;
        this._gainNode = null;
        this._workletNode = null;
        this._renderer = null;
        this._pending = [];
        this._startPromise = null;
        this._ready = false;
        this._destroyed = false;
        this._muted = false;
        this._speechId = 1;

        if (this._headless) {
            this._renderer = new SoundRenderer(sampleRate, this._rendererOptions);
            this._ready = true;
        }
    }

    /** The AudioContext in use, or null when headless or before start(). */
    get audioContext() {
        return this._context;
    }

    get ready() {
        return this._ready;
    }

    get muted() {
        return this._muted;
    }

    /** Initialises the AudioWorklet (call from a user gesture in browsers) or resumes a suspended context. */
    start() {
        if (this._destroyed) return Promise.reject(new Error("SoundEngine has been destroyed"));
        if (this._headless) return Promise.resolve();
        if (this._ready) {
            this._resumeContext();
            return Promise.resolve();
        }
        if (this._startPromise) {
            this._resumeContext();
            return this._startPromise;
        }
        this._startPromise = this._startWorklet();
        return this._startPromise;
    }

    async _startWorklet() {
        let context = null;
        let ownsContext = false;
        let gainNode = null;
        try {
            if (this._audio) {
                if (this._audio.noWorklet) throw new Error("No audio worklet API was found");
                if (!this._audio.context) throw new Error(this._audio.reason ?? "This browser has no Web Audio");
                context = this._audio.context;
            } else if (this._externalContext) {
                context = this._externalContext;
            } else {
                context = createAudioContext();
                if (!context) throw new Error("This browser has no Web Audio");
                ownsContext = true;
            }
            if (!context.audioWorklet) throw new Error("No audio worklet API was found");

            this._context = context;
            this._ownsContext = ownsContext;
            this._resumeContext();

            if (this._audio) await this._audio.addModule(context, this._workletUrl);
            else await context.audioWorklet.addModule(this._workletUrl);

            if (this._destroyed) return;

            gainNode = context.createGain();
            gainNode.gain.value = this._muted ? 0 : 1;
            gainNode.connect(context.destination);

            const workletNode = new AudioWorkletNode(context, WorkletProcessorName, {
                numberOfInputs: 0,
                numberOfOutputs: 1,
                outputChannelCount: [2],
                processorOptions: this._rendererOptions,
            });
            workletNode.connect(gainNode);

            this._gainNode = gainNode;
            this._workletNode = workletNode;
            this._ready = true;
            this._flushPending();
        } catch (error) {
            gainNode?.disconnect();
            if (ownsContext && !this._destroyed) context?.close().catch(() => {});
            this._context = null;
            this._ownsContext = false;
            this._startPromise = null;
            throw error;
        }
    }

    _resumeContext() {
        if (this._audio) {
            this._audio.resume();
        } else if (this._context?.state === "suspended") {
            this._context.resume().catch(() => {});
        }
    }

    _send(message, transfer) {
        if (this._destroyed) return;
        if (this._workletNode) {
            if (transfer) this._workletNode.port.postMessage(message, transfer);
            else this._workletNode.port.postMessage(message);
        } else if (this._renderer) {
            this._renderer.applyCommand(message);
        } else {
            this._pending.push({ message, transfer });
            if (this._pending.length > MaxPendingCommands) this._pending.shift();
        }
    }

    _flushPending() {
        const queued = this._pending;
        this._pending = [];
        for (const item of queued) this._send(item.message, item.transfer);
    }

    /** Renders `numSamples` mono samples synchronously in headless mode. */
    renderSamples(numSamples) {
        if (!this._renderer) throw new Error("renderSamples() requires headless mode");
        if (!Number.isInteger(numSamples) || numSamples < 0)
            throw new RangeError(`Expected non-negative integer numSamples, got ${numSamples}`);
        const out = new Float32Array(numSamples);
        this._renderer.render(out);
        return out;
    }

    /** Writes a raw SN76489 byte immediately. */
    poke(byte) {
        this._send({ command: "poke", byte: byte & 0xff });
    }

    /** Schedules a raw SN76489 write `delaySec` seconds from now. */
    pokeAt(delaySec, byte) {
        this._send({ command: "pokeAt", delaySec, byte: byte & 0xff });
    }

    /**
     * Replays cycle-stamped or delay-stamped SN76489 writes.
     * Accepts `{ cycles, bytes }`, `Array<[cycle, byte]>`, or `Array<{ cycle?, delaySec?, byte?, value? }>`.
     */
    playRegisterStream(pokes) {
        if (pokes?.cycles instanceof Uint32Array && pokes?.bytes instanceof Uint8Array) {
            // Copy before transferring so the caller can replay the same stream safely.
            const cycles = pokes.cycles.slice();
            const bytes = pokes.bytes.slice();
            this._send({ command: "playRegisterStream", pokes: { cycles, bytes } }, [cycles.buffer, bytes.buffer]);
        } else {
            this._send({ command: "playRegisterStream", pokes });
        }
    }

    /** Sets 10-bit tone period (0..1023) on SN76489 tone channel 0..2. */
    setTonePeriod(channel, period, delaySec = 0) {
        for (const b of toneBytes(channel, period)) {
            if (delaySec > 0) this.pokeAt(delaySec, b);
            else this.poke(b);
        }
    }

    /** Sets tone frequency in Hz on SN76489 tone channel 0..2. */
    setFrequency(channel, hz, delaySec = 0) {
        this.setTonePeriod(channel, frequencyToPeriod(hz), delaySec);
    }

    /** Sets 4-bit attenuation (0 loudest, 15 silent) on SN76489 channel 0..3. */
    setVolume(channel, attenuation, delaySec = 0) {
        const b = volumeByte(channel, attenuation);
        if (delaySec > 0) this.pokeAt(delaySec, b);
        else this.poke(b);
    }

    /** Configures SN76489 noise channel (white/periodic, rate 0..3). */
    setNoise(white, rate, delaySec = 0) {
        const b = noiseByte(white, rate);
        if (delaySec > 0) this.pokeAt(delaySec, b);
        else this.poke(b);
    }

    /** Defines BBC MOS envelope 1..16 using the 14 BBC BASIC ENVELOPE parameters. */
    defineEnvelope(n, t, pi1, pi2, pi3, pn1, pn2, pn3, aa, ad, as, ar, ala, ald) {
        requireEnvelopeNumber(n);
        this._send({
            command: "defineEnvelope",
            n,
            t,
            pi1,
            pi2,
            pi3,
            pn1,
            pn2,
            pn3,
            aa,
            ad,
            as,
            ar,
            ala,
            ald,
        });
    }

    /** Triggers or queues a BBC MOS SOUND command. */
    sound(channel, amp, pitch, duration) {
        this._send({ command: "sound", channel, amp, pitch, duration });
    }

    /** Flushes one BBC MOS channel (0..3), or all four if omitted. */
    flush(channel) {
        if (channel !== undefined && channel !== null) requireChannel(channel);
        this._send({ command: "flush", channel });
    }

    /** Plays 4-bit SN76489 sampled speech on ultrasonic carrier tone channel(s). */
    playSpeech4Bit(nibbles, options = {}) {
        const sampleRate = options.sampleRate ?? DefaultSpeech4BitRate;
        if (!Number.isFinite(sampleRate) || sampleRate <= 0)
            throw new RangeError(`Expected positive speech sampleRate, got ${sampleRate}`);
        const { data, channels } = unpackSpeech4Bit(nibbles, options);
        return this._sendSpeechStream(data, channels, sampleRate, options);
    }

    /** Plays 8-bit unsigned or Float32 PCM quantized through the SN76489 attenuation table. */
    playPcm(samples, options = {}) {
        const sampleRate = options.sampleRate ?? DefaultPcmRate;
        if (!Number.isFinite(sampleRate) || sampleRate <= 0)
            throw new RangeError(`Expected positive speech sampleRate, got ${sampleRate}`);
        const { data, channels } = encodePcmToSnSpeech(samples, options);
        return this._sendSpeechStream(data, channels, sampleRate, options);
    }

    _sendSpeechStream(data, channels, sampleRate, { carrierPeriod = 1, loop = false }) {
        if (!Number.isFinite(carrierPeriod))
            throw new RangeError(`Expected finite carrierPeriod, got ${carrierPeriod}`);
        const id = this._speechId++;
        this._send(
            {
                command: "startSpeech",
                stream: { id, data, channels, sampleRate, carrierPeriod, loop: Boolean(loop) },
            },
            [data.buffer],
        );
        return id;
    }

    /** Plays a BBC Micro Exile Sideways RAM pulse-duration RLE speech sample, returning its duration in seconds. */
    playExilePulseSample(sampleBytes, options = {}) {
        const { cycles, bytes, durationSec } = encodeExilePulseSample(sampleBytes, options);
        this._send({ command: "playRegisterStream", pokes: { cycles, bytes } }, [cycles.buffer, bytes.buffer]);
        return durationSec;
    }

    /** Stops active speech playback on `channel` (0..3), or all speech streams if omitted. */
    stopSpeech(channel) {
        if (channel !== undefined && channel !== null) requireChannel(channel);
        this._send({ command: "stopSpeech", channel });
    }

    /** Switches the analog filter stage ("speaker", "board", or "off"). */
    setAudioOutput(output) {
        if (!isAudioOutput(output)) throw new Error(`Unknown audio output "${output}"`);
        this._rendererOptions.output = output;
        this._send({ command: "setAudioOutput", output });
    }

    /** Adjusts Master 128 internal speaker EQ amount (0 flat, 1 authentic speaker). */
    setSpeakerAmount(amount) {
        if (!Number.isFinite(amount)) throw new RangeError(`Expected finite speakerAmount, got ${amount}`);
        this._rendererOptions.speakerAmount = amount;
        this._send({ command: "setSpeakerAmount", amount });
    }

    /** Selects the BBC board filter ("bbc" or "compact"). */
    setBoard(board) {
        if (!AudioBoards[board]) throw new Error(`Unknown audio board "${board}"`);
        this._rendererOptions.board = board;
        this._send({ command: "setBoard", board });
    }

    /** Sets the linear output gain multiplier. */
    setMasterGain(gain) {
        if (!Number.isFinite(gain)) throw new RangeError(`Expected finite masterGain, got ${gain}`);
        this._rendererOptions.masterGain = gain;
        this._send({ command: "setMasterGain", gain });
    }

    /** Mutes or unmutes individual SN76489 channels `[tone0, tone1, tone2, noise]`. */
    setChannelMutes(muted) {
        this._send({ command: "setChannelMutes", muted: Array.from({ length: 4 }, (_, i) => Boolean(muted?.[i])) });
    }

    /** Mutes or unmutes overall output without losing chip state. */
    setMuted(muted) {
        this._muted = Boolean(muted);
        if (this._gainNode && this._context) {
            const target = this._muted ? 0 : 1;
            const now = this._context.currentTime;
            this._gainNode.gain.cancelScheduledValues(now);
            this._gainNode.gain.setValueAtTime(this._gainNode.gain.value, now);
            this._gainNode.gain.linearRampToValueAtTime(target, now + MuteRampSeconds);
        }
        this._send({ command: "setEnabled", enabled: !this._muted });
    }

    /** Silences all channels and cancels scheduled pokes, active MOS notes and speech, keeping defined envelopes. */
    silence() {
        this._send({ command: "silence" });
    }

    /** Hard-resets the chip, MOS state and envelopes, scheduled pokes, speech streams, and filter history. */
    reset() {
        this._send({ command: "reset" });
    }

    /** Stops the AudioWorklet, disconnects nodes, and closes any AudioContext this engine created. */
    destroy() {
        if (this._destroyed) return;
        this._destroyed = true;
        this._pending.length = 0;
        if (this._workletNode) {
            this._workletNode.port.postMessage({ command: "stop" });
            this._workletNode.disconnect();
            this._workletNode = null;
        }
        if (this._gainNode) {
            this._gainNode.disconnect();
            this._gainNode = null;
        }
        if (this._ownsContext && this._context) {
            this._context.close().catch(() => {});
        }
        this._context = null;
        this._ownsContext = false;
        this._renderer = null;
        this._ready = false;
    }
}
