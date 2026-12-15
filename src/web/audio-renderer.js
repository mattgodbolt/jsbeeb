/* global sampleRate, currentTime, registerProcessor, AudioWorkletProcessor */
import { SoundChip, AtomSoundChip } from "../soundchip.js";
import { PolyphaseResampler } from "../resampler.js";
import {
    AudioOutputs,
    DefaultAudioOutput,
    ResamplerCutoffOfOutputRate,
    ResamplerTaps,
    outputStages,
} from "../audio-output.js";
import { ExcessLeadMs, PersistentExcessSeconds, validTargetLatencyMs } from "../audio-latency.js";

// Smoothing rejects the producer's per-tick bursts. Proportional only, as the
// lead already integrates rate error. A change of rate of at most 0.05% covers
// clock skew and is too small to hear as a change of pitch.
const LeadSmoothingTau = 0.5;
const ProportionalGain = 0.2;
const MaxAdjustFraction = 0.0005;

const ResyncKinds = new Set(["state", "reset"]);
const isResync = (event) => ResyncKinds.has(event.kind);

// Renders the chip from its timestamped state changes, so a producer that
// falls behind leaves the chip sounding its current state (a stall) rather
// than silent; the missed time is skipped once the producer is ahead again,
// as is the excess of one that stays too far ahead.
class SoundChipProcessor extends AudioWorkletProcessor {
    constructor(options) {
        super(options);
        const {
            isAtom = false,
            cpuSpeed = 1000000,
            targetLatencyMs,
            audioOutput = DefaultAudioOutput,
            audioBoard,
            audioFilterFreq,
            audioFilterQ,
            speakerAmount,
        } = options?.processorOptions ?? {};
        this.chip = isAtom ? new AtomSoundChip(null, { cpuSpeed }) : new SoundChip(null);
        this.inputSampleRate = this.chip.soundchipFreq;
        this.samplesPerCycle = this.chip.samplesPerCycle;
        this.boardFilter = { board: audioBoard, filterHz: audioFilterFreq, filterQ: audioFilterQ, speakerAmount };
        this.setAudioOutput(audioOutput);
        this.resampler = new PolyphaseResampler(this.inputSampleRate, ResamplerCutoffOfOutputRate * sampleRate, {
            taps: ResamplerTaps,
        });

        this.events = [];
        this.eventsHead = 0;
        this.clock = 0;
        this.upTo = 0;
        this.stalled = true;
        // The held sound runs the chip on while the clock waits; _restart brings its phase back.
        this.phaseSaved = false;
        this.stalls = 0;
        this.skippedMs = 0;
        this.minLeadMs = Infinity;

        this._phase = 0;
        this.smoothedLeadError = 0;
        this.setTargetLatency(targetLatencyMs);
        this.excessLeadCycles = this._cycles(ExcessLeadMs);
        this.commands = {
            produced: (m) => this.onProduced(m.upTo, m.events),
            setEnabled: (m) => (this.chip.enabled = m.enabled),
            setChannelMutes: (m) => (this.chip.channelMuted = m.muted),
            setTargetLatency: (m) => this.setTargetLatency(m.targetLatencyMs),
            setAudioOutput: (m) => this.setAudioOutput(m.audioOutput),
            setSpeakerAmount: (m) => this.setSpeakerAmount(m.speakerAmount),
            stop: () => (this.stopped = true),
        };
        this.stopped = false;
        this.port.onmessage = (event) => this.onMessage(event.data);
        this.nextStats = 0;
    }

    onMessage(message) {
        const command = this.commands[message.command];
        if (!command) throw new Error(`Unknown sound command ${message.command}`);
        command(message);
    }

    setAudioOutput(audioOutput) {
        this.audioOutput = audioOutput;
        this.outputFilters = outputStages(this.inputSampleRate, audioOutput, this.boardFilter);
    }

    setSpeakerAmount(speakerAmount) {
        if (speakerAmount === this.boardFilter.speakerAmount) return;
        this.boardFilter.speakerAmount = speakerAmount;
        if (this.audioOutput === AudioOutputs.speaker) this.setAudioOutput(this.audioOutput);
    }

    setTargetLatency(ms) {
        this.targetLatencyMs = validTargetLatencyMs(ms);
        this.targetLeadCycles = this._cycles(this.targetLatencyMs);
        this.smoothedLeadError = 0;
        this.excessSeconds = 0;
    }

    _cycles(ms) {
        return ((ms / 1000) * this.inputSampleRate) / this.samplesPerCycle;
    }

    _ms(cycles) {
        return (1000 * cycles * this.samplesPerCycle) / this.inputSampleRate;
    }

    leadMs() {
        return this._ms(this.upTo - this.clock);
    }

    // A resync (restore or reset) starts a new timeline; anything queued
    // before it belongs to the old one. The clock moves to it on arrival, as a
    // stalled renderer waits for a lead measured from the clock.
    onProduced(upTo, events) {
        let from = 0;
        for (let i = events.length - 1; i >= 0; --i) {
            if (isResync(events[i])) {
                from = i + 1;
                this.events = [];
                this.eventsHead = 0;
                this.clock = events[i].cycle;
                this.chip.applyEvent(events[i]);
                this.phaseSaved = false;
                break;
            }
        }
        if (this.eventsHead > 0) {
            this.events = this.events.slice(this.eventsHead);
            this.eventsHead = 0;
        }
        for (let i = from; i < events.length; ++i) this.events.push(events[i]);
        this.upTo = upTo;
    }

    stats(sampleRatio) {
        if (currentTime < this.nextStats) return;
        this.nextStats = currentTime + 0.25;
        this.port.postMessage({
            sampleRate: sampleRate,
            inputSampleRate: this.inputSampleRate,
            stalls: this.stalls,
            skippedMs: this.skippedMs,
            leadMs: this.leadMs(),
            leadMinMs: this.minLeadMs,
            queuedEvents: this.events.length - this.eventsHead,
            sampleRatio: sampleRatio,
        });
        this.minLeadMs = Infinity;
    }

    _notify(event, count) {
        this.port.postMessage({ event, count });
    }

    _effectiveSampleRate(dtSeconds) {
        const error = this.upTo - this.clock - this.targetLeadCycles;
        const alpha = Math.min(1, dtSeconds / LeadSmoothingTau);
        this.smoothedLeadError += alpha * (error - this.smoothedLeadError);
        const adjustment = ProportionalGain * this.smoothedLeadError * this.samplesPerCycle;
        const maxAdjust = this.inputSampleRate * MaxAdjustFraction;
        return this.inputSampleRate + Math.min(maxAdjust, Math.max(-maxAdjust, adjustment));
    }

    _applyHead() {
        this.chip.applyEvent(this.events[this.eventsHead++]);
    }

    // Runs the chip silently through every queued change up to `cycle`, so
    // the sound continues from the producer's state without a gap.
    _skipTo(cycle) {
        const from = this.clock;
        while (this.eventsHead < this.events.length && this.events[this.eventsHead].cycle <= cycle) {
            this._skipClockTo(this.events[this.eventsHead].cycle);
            this._applyHead();
        }
        this._skipClockTo(cycle);
        this.skippedMs += this._ms(this.clock - from);
    }

    // Whole samples only, as in _renderInput, so the chip's phase follows the clock.
    _skipClockTo(cycle) {
        const samples = Math.floor((cycle - this.clock) * this.samplesPerCycle);
        if (samples <= 0) return;
        this.chip.skip(samples);
        this.clock += samples / this.samplesPerCycle;
    }

    _restart() {
        if (this.phaseSaved) {
            this.chip.resumePhase();
            this.phaseSaved = false;
        }
        const skipTo = this.upTo - this.targetLeadCycles;
        if (skipTo > this.clock) {
            this._notify("skip", this._ms(skipTo - this.clock));
            this._skipTo(skipTo);
        }
        this.stalled = false;
    }

    _stall(out, offset, length) {
        if (!this.stalled) {
            this.stalled = true;
            this.stalls++;
            this._notify("stall", 1);
        }
        if (!this.phaseSaved) {
            this.chip.savePhase();
            this.phaseSaved = true;
        }
        this.chip.renderAt(this.clock, out, offset, length);
    }

    // Input samples before the next change of state: the head event, or
    // the producer's position, whichever the clock reaches first.
    _samplesUntilNextChange() {
        const head = this.events[this.eventsHead];
        const boundary = head === undefined ? this.upTo : Math.min(head.cycle, this.upTo);
        return Math.floor((boundary - this.clock) * this.samplesPerCycle);
    }

    _renderInput(out, offset, length) {
        if (this.stalled) {
            this._stall(out, offset, length);
            return;
        }
        while (length > 0) {
            const n = Math.min(length, this._samplesUntilNextChange());
            if (n > 0) {
                this.chip.renderAt(this.clock, out, offset, n);
                this.clock += n / this.samplesPerCycle;
                offset += n;
                length -= n;
                continue;
            }
            const head = this.events[this.eventsHead];
            if (head === undefined) {
                this._stall(out, offset, length);
                return;
            }
            this._applyHead();
        }
    }

    // Rate control, held to MaxAdjustFraction, would take half an hour to play off a second of excess
    // lead; a fall in the target drains its excess well inside PersistentExcessSeconds, as the producer
    // waits for it.
    _skipPersistentExcess(dtSeconds) {
        const excess = this.upTo - this.clock > this.targetLeadCycles + this.excessLeadCycles;
        this.excessSeconds = excess ? this.excessSeconds + dtSeconds : 0;
        if (this.excessSeconds >= PersistentExcessSeconds) {
            this.excessSeconds = 0;
            this._restart();
        }
    }

    process(inputs, outputs) {
        if (this.stopped) return false;
        const channel = outputs[0][0];
        const dtSeconds = channel.length / sampleRate;
        if (this.stalled) {
            if (this.upTo - this.clock >= this.targetLeadCycles) this._restart();
        } else {
            this._skipPersistentExcess(dtSeconds);
        }

        const effectiveSampleRate = this._effectiveSampleRate(dtSeconds);
        const sampleRatio = effectiveSampleRate / sampleRate;

        // The fractional read position carries across quanta, so consumption
        // averages exactly sampleRatio and the pitch never steps at a rounding
        // boundary.
        const end = this._phase + channel.length * sampleRatio;
        const numInputSamples = Math.floor(end);
        const resampler = this.resampler;
        resampler.reserve(numInputSamples);
        this._renderInput(resampler.buffer, resampler.inputOffset, numInputSamples);
        for (const filter of this.outputFilters)
            filter.process(resampler.buffer, resampler.inputOffset, numInputSamples);
        resampler.read(channel, this._phase, sampleRatio);
        resampler.commit();
        this._phase = end - numInputSamples;
        this.minLeadMs = Math.min(this.minLeadMs, this.leadMs());
        this.stats(sampleRatio);
        return true;
    }
}

registerProcessor("sound-chip-processor", SoundChipProcessor);
