// Sample-accurate standalone BBC Micro sound renderer: SN76489 + MOS 100 Hz SOUND/ENVELOPE + speech DAC +
// BBC analog output stages + Kaiser-windowed polyphase resampler.

import {
    AudioOutputs,
    DefaultAudioBoard,
    DefaultAudioOutput,
    ResamplerCutoffOfOutputRate,
    ResamplerTaps,
    isAudioOutput,
    outputStages,
} from "../audio-output.js";
import { PolyphaseResampler } from "../resampler.js";
import { SoundChip } from "../soundchip.js";
import { BBCMosEngine, MosTickHz } from "./mos-engine.js";
import {
    ChannelCount,
    MaxAttenuation,
    frequencyToPeriod,
    noiseByte,
    requireChannel,
    requireToneChannel,
    toneBytes,
    volumeByte,
} from "./sn76489.js";
import { encodeExilePulseSample, encodePcmToSnSpeech, unpackSpeech4Bit } from "./speech.js";

const EventEpsilon = 1e-6;
const EventCompactThreshold = 1024;
const DefaultCarrierPeriod = 1;
const DefaultSpeech4BitRate = 6000;
const DefaultPcmRate = 8000;

function nonNegativeFinite(value) {
    return Number.isFinite(value) && value > 0 ? value : 0;
}

function createSilentChip() {
    const chip = new SoundChip(null);
    chip.noisePoked();
    return chip;
}

/**
 * Self-clocked BBC Micro sound renderer that runs identically in Node (headless) and in an AudioWorkletProcessor.
 */
export class SoundRenderer {
    /**
     * @param {number} outputSampleRate output PCM sample rate in Hz
     * @param {object} [options]
     * @param {string} [options.output="speaker"] one of AudioOutputs
     * @param {string} [options.board="bbc"] one of AudioBoards
     * @param {number} [options.filterHz] board low-pass corner override in Hz
     * @param {number} [options.filterQ] board low-pass Q override
     * @param {number} [options.speakerAmount=1] 0..1 Master 128 speaker EQ amount
     * @param {number} [options.resamplerTaps=201] odd Kaiser sinc kernel length
     * @param {number} [options.masterGain=1] output gain multiplier
     */
    constructor(
        outputSampleRate,
        {
            output = DefaultAudioOutput,
            board = DefaultAudioBoard,
            filterHz,
            filterQ,
            speakerAmount = 1,
            resamplerTaps = ResamplerTaps,
            masterGain = 1,
        } = {},
    ) {
        if (!Number.isFinite(outputSampleRate) || outputSampleRate <= 0)
            throw new RangeError(`Expected positive outputSampleRate, got ${outputSampleRate}`);
        if (!isAudioOutput(output)) throw new Error(`Unknown audio output "${output}"`);
        if (!Number.isFinite(speakerAmount))
            throw new RangeError(`Expected finite speakerAmount, got ${speakerAmount}`);
        if (!Number.isFinite(masterGain)) throw new RangeError(`Expected finite masterGain, got ${masterGain}`);
        if (!Number.isInteger(resamplerTaps) || resamplerTaps < 1 || resamplerTaps % 2 === 0)
            throw new RangeError(`Expected positive odd resamplerTaps, got ${resamplerTaps}`);

        this.outputSampleRate = outputSampleRate;
        this.chip = createSilentChip();
        this.mos = new BBCMosEngine((byte) => this.chip.poke(byte));
        this.inputSampleRate = this.chip.soundchipFreq;
        this.samplesPerCycle = this.chip.samplesPerCycle;
        this.sampleRatio = this.inputSampleRate / this.outputSampleRate;

        this.boardOpts = { board, filterHz, filterQ, speakerAmount };
        this.audioOutput = output;
        this.outputFilters = outputStages(this.inputSampleRate, output, this.boardOpts);
        this.resampler = new PolyphaseResampler(
            this.inputSampleRate,
            ResamplerCutoffOfOutputRate * this.outputSampleRate,
            { taps: resamplerTaps },
        );

        this.masterGain = masterGain;
        this._phase = 0;
        this.chipSampleClock = 0;
        this._nextSpeechId = 1;

        this.events = [];
        this.eventHead = 0;
        this.mosTickPeriod = this.inputSampleRate / MosTickHz;
        this.nextMosTick = this.mosTickPeriod;
        this.speechStreams = [];

        this._commands = {
            poke: (m) => this.poke(m.byte),
            pokeAt: (m) => this.pokeAt(m.delaySec, m.byte),
            playRegisterStream: (m) => this.playRegisterStream(m.pokes),
            defineEnvelope: (m) =>
                this.defineEnvelope(
                    m.n,
                    m.t,
                    m.pi1,
                    m.pi2,
                    m.pi3,
                    m.pn1,
                    m.pn2,
                    m.pn3,
                    m.aa,
                    m.ad,
                    m.as,
                    m.ar,
                    m.ala,
                    m.ald,
                ),
            sound: (m) => this.sound(m.channel, m.amp, m.pitch, m.duration),
            flush: (m) => this.flush(m.channel),
            startSpeech: (m) => this.startSpeech(m.stream),
            stopSpeech: (m) => this.stopSpeech(m.channel),
            silence: () => this.silence(),
            reset: () => this.reset(),
            setAudioOutput: (m) => this.setAudioOutput(m.output),
            setSpeakerAmount: (m) => this.setSpeakerAmount(m.amount),
            setBoard: (m) => this.setBoard(m.board),
            setMasterGain: (m) => this.setMasterGain(m.gain),
            setEnabled: (m) => this.setEnabled(m.enabled),
            setChannelMutes: (m) => this.setChannelMutes(m.muted),
        };
    }

    /** Switches the analog filter stage ("speaker", "board", or "off"). */
    setAudioOutput(output) {
        if (!isAudioOutput(output)) throw new Error(`Unknown audio output "${output}"`);
        this.outputFilters = outputStages(this.inputSampleRate, output, this.boardOpts);
        this.audioOutput = output;
    }

    /** Adjusts Master 128 internal speaker EQ amount (0 flat, 1 authentic speaker). */
    setSpeakerAmount(amount) {
        if (!Number.isFinite(amount)) throw new RangeError(`Expected finite speakerAmount, got ${amount}`);
        if (amount === this.boardOpts.speakerAmount) return;
        this.boardOpts.speakerAmount = amount;
        if (this.audioOutput === AudioOutputs.speaker)
            this.outputFilters = outputStages(this.inputSampleRate, this.audioOutput, this.boardOpts);
    }

    /** Selects the BBC board filter ("bbc" or "compact"). */
    setBoard(board) {
        this.outputFilters = outputStages(this.inputSampleRate, this.audioOutput, { ...this.boardOpts, board });
        this.boardOpts.board = board;
    }

    /** Sets the linear output gain multiplier. */
    setMasterGain(gain) {
        if (!Number.isFinite(gain)) throw new RangeError(`Expected finite masterGain, got ${gain}`);
        this.masterGain = gain;
    }

    setEnabled(enabled) {
        this.chip.enabled = Boolean(enabled);
    }

    setChannelMutes(muted) {
        for (let i = 0; i < ChannelCount; ++i) this.chip.channelMuted[i] = Boolean(muted?.[i]);
    }

    /** Silences all channels and cancels scheduled pokes, active MOS notes and speech, keeping defined envelopes. */
    silence() {
        this.events.length = 0;
        this.eventHead = 0;
        this.speechStreams.length = 0;
        this.mos.reset();
        this.chip.silence();
    }

    /** Hard-resets the chip, MOS state and envelopes, scheduled pokes, speech streams, and filter history. */
    reset() {
        const { enabled } = this.chip;
        const channelMuted = [...this.chip.channelMuted];
        this.events.length = 0;
        this.eventHead = 0;
        this.speechStreams.length = 0;
        this.mos.reset({ clearEnvelopes: true });
        this.chip = createSilentChip();
        this.chip.enabled = enabled;
        this.chip.channelMuted = channelMuted;
        this.outputFilters = outputStages(this.inputSampleRate, this.audioOutput, this.boardOpts);
        this.resampler.buffer.fill(0);
        this._phase = 0;
        this.chipSampleClock = 0;
        this.nextMosTick = this.mosTickPeriod;
    }

    /** Current SN76489 register state. */
    inspect() {
        return this.chip.inspect();
    }

    poke(byte) {
        this.chip.poke(byte & 0xff);
    }

    pokeAt(delaySec, byte) {
        const time = this.chipSampleClock + nonNegativeFinite(delaySec) * this.inputSampleRate;
        this._insertEvent({ time, byte: byte & 0xff });
    }

    /**
     * Schedules a batch of cycle-stamped or delay-stamped SN76489 writes.
     * Accepts `{ cycles, bytes }`, `Array<[cycle, byte]>`, or `Array<{ cycle?, delaySec?, byte?, value? }>`.
     */
    playRegisterStream(pokes) {
        if (!pokes) return;
        const base = this.chipSampleClock;
        const spc = this.samplesPerCycle;
        if (pokes.cycles && pokes.bytes) {
            const count = Math.min(pokes.cycles.length, pokes.bytes.length);
            for (let i = 0; i < count; ++i)
                this._insertEvent({
                    time: base + nonNegativeFinite(pokes.cycles[i]) * spc,
                    byte: pokes.bytes[i] & 0xff,
                });
            return;
        }
        for (const entry of pokes) {
            if (Array.isArray(entry)) {
                this._insertEvent({ time: base + nonNegativeFinite(entry[0]) * spc, byte: entry[1] & 0xff });
            } else {
                const offset =
                    entry.cycle !== undefined
                        ? nonNegativeFinite(entry.cycle) * spc
                        : nonNegativeFinite(entry.delaySec) * this.inputSampleRate;
                this._insertEvent({ time: base + offset, byte: (entry.byte ?? entry.value) & 0xff });
            }
        }
    }

    setTonePeriod(channel, period, delaySec = 0) {
        const bytes = toneBytes(channel, period);
        for (const b of bytes) {
            if (delaySec > 0) this.pokeAt(delaySec, b);
            else this.poke(b);
        }
    }

    setFrequency(channel, hz, delaySec = 0) {
        this.setTonePeriod(channel, frequencyToPeriod(hz), delaySec);
    }

    setVolume(channel, attenuation, delaySec = 0) {
        const b = volumeByte(channel, attenuation);
        if (delaySec > 0) this.pokeAt(delaySec, b);
        else this.poke(b);
    }

    setNoise(white, rate, delaySec = 0) {
        const b = noiseByte(white, rate);
        if (delaySec > 0) this.pokeAt(delaySec, b);
        else this.poke(b);
    }

    defineEnvelope(n, t, pi1, pi2, pi3, pn1, pn2, pn3, aa, ad, as, ar, ala, ald) {
        this.mos.defineEnvelope(n, t, pi1, pi2, pi3, pn1, pn2, pn3, aa, ad, as, ar, ala, ald);
    }

    sound(channel, amp, pitch, duration) {
        this.mos.sound(channel, amp, pitch, duration);
    }

    flush(channel) {
        this.mos.flush(channel);
    }

    /** Starts an ultrasonic-carrier speech stream with unpacked attenuation bytes. */
    startSpeech(stream) {
        if (!stream || !Array.isArray(stream.channels) || stream.channels.length === 0)
            throw new RangeError("Speech stream requires at least one tone channel");
        const channels = stream.channels.map(requireToneChannel);
        if (!Number.isFinite(stream.sampleRate) || stream.sampleRate <= 0)
            throw new RangeError(`Expected positive speech sampleRate, got ${stream.sampleRate}`);

        const newSet = new Set(channels);
        for (let i = this.speechStreams.length - 1; i >= 0; --i) {
            const existing = this.speechStreams[i];
            if (existing.channels.some((c) => newSet.has(c))) {
                for (const c of existing.channels) {
                    if (!newSet.has(c)) this.chip.poke(volumeByte(c, MaxAttenuation));
                }
                this.speechStreams.splice(i, 1);
            }
        }

        const carrierPeriod = stream.carrierPeriod ?? DefaultCarrierPeriod;
        for (const ch of channels) {
            for (const b of toneBytes(ch, carrierPeriod)) this.chip.poke(b);
        }

        const id = stream.id || this._nextSpeechId++;
        this.speechStreams.push({
            id,
            data: stream.data,
            channels,
            stride: channels.length,
            numFrames: Math.floor(stream.data.length / channels.length),
            frameIdx: 0,
            samplesPerFrame: this.inputSampleRate / stream.sampleRate,
            nextTime: this.chipSampleClock,
            loop: Boolean(stream.loop),
        });
        return id;
    }

    playSpeech4Bit(nibbles, options = {}) {
        const sampleRate = options.sampleRate ?? DefaultSpeech4BitRate;
        const { data, channels } = unpackSpeech4Bit(nibbles, options);
        return this.startSpeech({
            data,
            channels,
            sampleRate,
            carrierPeriod: options.carrierPeriod,
            loop: options.loop,
        });
    }

    playPcm(samples, options = {}) {
        const sampleRate = options.sampleRate ?? DefaultPcmRate;
        const { data, channels } = encodePcmToSnSpeech(samples, options);
        return this.startSpeech({
            data,
            channels,
            sampleRate,
            carrierPeriod: options.carrierPeriod,
            loop: options.loop,
        });
    }

    playExilePulseSample(sampleBytes, options = {}) {
        const { cycles, bytes, durationSec } = encodeExilePulseSample(sampleBytes, options);
        this.playRegisterStream({ cycles, bytes });
        return durationSec;
    }

    /** Stops active speech playback on `channel` (0..3), or all speech streams if omitted. */
    stopSpeech(channel) {
        const target = channel === undefined || channel === null ? null : requireChannel(channel);
        for (let i = this.speechStreams.length - 1; i >= 0; --i) {
            const s = this.speechStreams[i];
            if (target === null || s.channels.includes(target)) {
                for (const ch of s.channels) this.chip.poke(volumeByte(ch, MaxAttenuation));
                this.speechStreams.splice(i, 1);
            }
        }
    }

    /** Dispatches a command object from an AudioWorklet MessagePort. */
    applyCommand(message) {
        const handler = this._commands[message.command];
        if (!handler) throw new Error(`Unknown sound command ${message.command}`);
        handler(message);
    }

    /** Renders `out.length` mono output samples at `outputSampleRate` into `out`. */
    render(out) {
        const end = this._phase + out.length * this.sampleRatio;
        const numInputSamples = Math.floor(end);
        const { resampler } = this;
        resampler.reserve(numInputSamples);
        this._renderChipBlock(resampler.buffer, resampler.inputOffset, numInputSamples);
        for (const filter of this.outputFilters)
            filter.process(resampler.buffer, resampler.inputOffset, numInputSamples);
        resampler.read(out, this._phase, this.sampleRatio);
        resampler.commit();
        this._phase = end - numInputSamples;
        if (this.masterGain !== 1) {
            for (let i = 0; i < out.length; ++i) out[i] *= this.masterGain;
        }
    }

    _insertEvent(ev) {
        const arr = this.events;
        const head = this.eventHead;
        if (arr.length === head || arr[arr.length - 1].time <= ev.time) {
            arr.push(ev);
            return;
        }
        let lo = head;
        let hi = arr.length;
        while (lo < hi) {
            const mid = (lo + hi) >>> 1;
            if (arr[mid].time <= ev.time) lo = mid + 1;
            else hi = mid;
        }
        arr.splice(lo, 0, ev);
    }

    _nextBoundary(limitTime) {
        let t = limitTime;
        if (this.nextMosTick < t) t = this.nextMosTick;
        if (this.eventHead < this.events.length && this.events[this.eventHead].time < t)
            t = this.events[this.eventHead].time;
        for (const s of this.speechStreams) {
            if (s.nextTime < t) t = s.nextTime;
        }
        return t;
    }

    _processDueEvents() {
        const now = this.chipSampleClock;
        while (this.eventHead < this.events.length && this.events[this.eventHead].time <= now + EventEpsilon)
            this.chip.poke(this.events[this.eventHead++].byte);
        if (this.eventHead > EventCompactThreshold && this.eventHead * 2 >= this.events.length) {
            this.events = this.events.slice(this.eventHead);
            this.eventHead = 0;
        } else if (this.eventHead === this.events.length && this.eventHead > 0) {
            this.events.length = 0;
            this.eventHead = 0;
        }

        for (let i = this.speechStreams.length - 1; i >= 0; --i) {
            const s = this.speechStreams[i];
            while (s.nextTime <= now + EventEpsilon) {
                if (s.frameIdx >= s.numFrames) {
                    if (s.loop && s.numFrames > 0) {
                        s.frameIdx = 0;
                    } else {
                        for (const ch of s.channels) this.chip.poke(volumeByte(ch, MaxAttenuation));
                        this.speechStreams.splice(i, 1);
                        break;
                    }
                }
                const base = s.frameIdx * s.stride;
                for (let c = 0; c < s.stride; ++c) this.chip.poke(volumeByte(s.channels[c], s.data[base + c]));
                s.frameIdx++;
                s.nextTime += s.samplesPerFrame;
            }
        }

        while (this.nextMosTick <= now + EventEpsilon) {
            this.mos.tick();
            this.nextMosTick += this.mosTickPeriod;
        }
    }

    _renderChipBlock(out, offset, length) {
        let remaining = length;
        let off = offset;
        while (remaining > 0) {
            this._processDueEvents();
            const targetEnd = this.chipSampleClock + remaining;
            const next = this._nextBoundary(targetEnd);
            const step = Math.min(remaining, Math.max(1, Math.floor(next - this.chipSampleClock)));
            this.chip.generate(out, off, step);
            this.chipSampleClock += step;
            off += step;
            remaining -= step;
        }
    }
}
