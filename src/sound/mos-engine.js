// Acorn BBC MOS 100 Hz SOUND (OSWORD 7) and ENVELOPE (OSWORD 8) engine.

import {
    ChannelCount,
    MaxAttenuation,
    MaxTonePeriod,
    MinTonePeriod,
    ToneClockHz,
    noiseByte,
    requireChannel,
    toneBytes,
    volumeByte,
} from "./sn76489.js";

/**
 * BBC MOS channel to SN76489 channel mapping:
 * MOS 0 -> noise (3), MOS 1 -> tone 2 (clock source for noise modes 3 and 7), MOS 2 -> tone 1, MOS 3 -> tone 0.
 */
export const MosToSnChannel = Object.freeze([3, 2, 1, 0]);
export const MosTickHz = 100;

const MinEnvelope = 1;
const MaxEnvelope = 16;
const MaxPitch = 255;
const ReferencePitch = 89;
const ReferenceHz = 440;
const QuarterSemitonesPerOctave = 48;
const TicksPerTwentiethSecond = 5;
const QueueCapacity = 32;
const MaxAmplitudeLevel = 126;
const AmplitudeToVolumeShift = 3;
const PitchPhaseCount = 3;
const ChannelMask = 0x03;
const HoldFlag = 0x04;
const FlushFlag = 0x10;
const StepLengthMask = 0x7f;
const NoRepeatFlag = 0x80;
const NoisePitchMask = 0x07;

const AmpPhase = Object.freeze({
    attack: 0,
    decay: 1,
    sustain: 2,
    release: 3,
});

/** Converts a BBC MOS pitch (0..255 in quarter-semitones; 53 = Middle C, 89 = A4) to an SN76489 10-bit period. */
export function mosPitchToSnPeriod(pitch) {
    if (!Number.isFinite(pitch)) throw new RangeError(`Expected finite MOS pitch, got ${pitch}`);
    const clamped = Math.max(0, Math.min(MaxPitch, pitch));
    const hz = ReferenceHz * 2 ** ((clamped - ReferencePitch) / QuarterSemitonesPerOctave);
    return Math.max(MinTonePeriod, Math.min(MaxTonePeriod, Math.round(ToneClockHz / hz)));
}

/** Validates `n` is a BBC MOS envelope number (1..16). */
export function requireEnvelopeNumber(n) {
    if (!Number.isInteger(n) || n < MinEnvelope || n > MaxEnvelope)
        throw new RangeError(`Expected envelope number ${MinEnvelope}..${MaxEnvelope}, got ${n}`);
    return n;
}

/**
 * Pure-JS BBC MOS SOUND and ENVELOPE scheduler. Call {@link tick} at {@link MosTickHz} (100 Hz); register writes are
 * delivered to the `poke` callback.
 */
export class BBCMosEngine {
    /** @param {(byte: number) => void} poke receives each SN76489 register write */
    constructor(poke) {
        this._poke = poke;
        this.envelopes = new Array(MaxEnvelope + 1).fill(null);
        this.channels = Array.from({ length: ChannelCount }, (_, mosChannel) => ({
            mosChannel,
            snChannel: MosToSnChannel[mosChannel],
            queue: [],
            active: null,
        }));
    }

    /** Clears queued and active notes on every channel, and optionally defined envelopes. */
    reset({ clearEnvelopes = false } = {}) {
        for (const ch of this.channels) {
            ch.queue.length = 0;
            ch.active = null;
        }
        if (clearEnvelopes) this.envelopes.fill(null);
    }

    /**
     * Defines BBC MOS envelope `n` (1..16) with the 14 BBC BASIC ENVELOPE parameters:
     * `N, T, PI1, PI2, PI3, PN1, PN2, PN3, AA, AD, AS, AR, ALA, ALD`.
     */
    defineEnvelope(n, t, pi1, pi2, pi3, pn1, pn2, pn3, aa, ad, as, ar, ala, ald) {
        requireEnvelopeNumber(n);
        const tByte = t & 0xff;
        this.envelopes[n] = {
            stepLen: Math.max(1, tByte & StepLengthMask),
            autoRepeat: (tByte & NoRepeatFlag) === 0,
            pi: [pi1 | 0, pi2 | 0, pi3 | 0],
            pn: [Math.max(0, pn1 | 0), Math.max(0, pn2 | 0), Math.max(0, pn3 | 0)],
            aa: aa | 0,
            ad: ad | 0,
            as: as | 0,
            ar: ar | 0,
            ala: Math.max(0, Math.min(MaxAmplitudeLevel, ala | 0)),
            ald: Math.max(0, Math.min(MaxAmplitudeLevel, ald | 0)),
        };
    }

    /** Flushes and silences one MOS channel (0..3), or all four if omitted. */
    flush(mosChannel) {
        if (mosChannel === undefined || mosChannel === null) {
            for (let i = 0; i < ChannelCount; ++i) this.flush(i);
            return;
        }
        const ch = this.channels[requireChannel(mosChannel)];
        ch.queue.length = 0;
        ch.active = null;
        this._poke(volumeByte(ch.snChannel, MaxAttenuation));
    }

    /**
     * Queues or plays a BBC MOS SOUND command.
     *
     * @param {number} channelWord channel 0..3 plus optional 0x10 (flush) and 0x04 (hold) flags
     * @param {number} amplitudeOrEnv -15..0 for direct volume or 1..16 for an envelope
     * @param {number} pitch 0..255 (or 0..7 for MOS noise channel 0)
     * @param {number} duration length in 20ths of a second (50 ms units), or negative for infinite hold
     */
    sound(channelWord, amplitudeOrEnv, pitch, duration) {
        const chIdx = channelWord & ChannelMask;
        const flushFlag = (channelWord & FlushFlag) !== 0;
        const holdFlag = (channelWord & HoldFlag) !== 0;
        const ch = this.channels[chIdx];
        if (flushFlag) {
            ch.queue.length = 0;
            ch.active = null;
        }
        const durTicks =
            duration < 0
                ? Infinity
                : Number.isFinite(duration)
                  ? Math.max(1, Math.round(duration * TicksPerTwentiethSecond))
                  : 1;
        const item = {
            amp: amplitudeOrEnv | 0,
            pitch: pitch & MaxPitch,
            durTicks,
            hold: holdFlag,
        };
        if (!ch.active) {
            this._startNote(ch, item);
        } else if (holdFlag && ch.queue.length === 0) {
            ch.active.basePitch = item.pitch;
            ch.active.curPitch = item.pitch;
            ch.active.ticksLeft = item.durTicks;
            this._writePitch(ch, ch.active.curPitch);
        } else if (ch.queue.length < QueueCapacity) {
            ch.queue.push(item);
        }
    }

    /** Advances all four channels by one 100 Hz MOS tick (10 ms). */
    tick() {
        for (const ch of this.channels) {
            const st = ch.active;
            if (!st) continue;

            if (st.ticksLeft !== Infinity && st.ticksLeft > 0) st.ticksLeft--;

            if (!st.env) {
                if (st.ticksLeft <= 0) this._advanceChannel(ch);
                continue;
            }

            if (st.ticksLeft <= 0 && st.ampPhase < AmpPhase.release) st.ampPhase = AmpPhase.release;
            st.stepCounter--;
            if (st.stepCounter <= 0) {
                st.stepCounter = st.env.stepLen;
                if (!this._stepEnvelope(ch, st, false)) this._advanceChannel(ch);
            }
        }
    }

    _advanceChannel(ch) {
        if (ch.queue.length > 0) {
            this._startNote(ch, ch.queue.shift());
        } else {
            ch.active = null;
            this._poke(volumeByte(ch.snChannel, MaxAttenuation));
        }
    }

    _startNote(ch, item) {
        const env = item.amp >= MinEnvelope && item.amp <= MaxEnvelope ? this.envelopes[item.amp] : null;
        if (env) {
            const state = {
                env,
                basePitch: item.pitch,
                curPitch: item.pitch,
                ticksLeft: item.durTicks,
                stepCounter: env.stepLen,
                pitchPhase: 0,
                pitchStepsLeft: env.pn[0],
                ampPhase: AmpPhase.attack,
                ampVal: 0,
            };
            ch.active = state;
            this._writePitch(ch, state.curPitch);
            this._stepEnvelope(ch, state, true);
        } else {
            const vol = Math.max(0, Math.min(MaxAttenuation, -item.amp));
            const attenuation = MaxAttenuation - vol;
            ch.active = {
                env: null,
                basePitch: item.pitch,
                curPitch: item.pitch,
                ticksLeft: item.durTicks,
                attenuation,
            };
            this._writePitch(ch, item.pitch);
            this._poke(volumeByte(ch.snChannel, attenuation));
        }
    }

    _writePitch(ch, pitch) {
        const p = ((pitch % 256) + 256) % 256;
        if (ch.mosChannel === 0) {
            const bits = p & NoisePitchMask;
            this._poke(noiseByte((bits & 4) !== 0, bits & 3));
        } else {
            for (const byte of toneBytes(ch.snChannel, mosPitchToSnPeriod(p))) this._poke(byte);
        }
    }

    _stepEnvelope(ch, st, isInitial) {
        const { env } = st;
        if (st.ampPhase === AmpPhase.attack) {
            st.ampVal += env.aa;
            if ((env.aa > 0 && st.ampVal >= env.ala) || (env.aa < 0 && st.ampVal <= env.ala)) {
                st.ampVal = env.ala;
                st.ampPhase = AmpPhase.decay;
            }
        } else if (st.ampPhase === AmpPhase.decay) {
            st.ampVal += env.ad;
            if ((env.ad > 0 && st.ampVal >= env.ald) || (env.ad < 0 && st.ampVal <= env.ald)) {
                st.ampVal = env.ald;
                st.ampPhase = AmpPhase.sustain;
            }
        } else if (st.ampPhase === AmpPhase.sustain) {
            st.ampVal += env.as;
        } else if (st.ampPhase === AmpPhase.release) {
            st.ampVal += env.ar;
        }

        if (st.ampVal > MaxAmplitudeLevel) st.ampVal = MaxAmplitudeLevel;
        if (st.ampVal <= 0) {
            st.ampVal = 0;
            if (st.ampPhase === AmpPhase.release || (st.ampPhase === AmpPhase.sustain && env.as <= 0)) {
                this._poke(volumeByte(ch.snChannel, MaxAttenuation));
                return false;
            }
        }
        this._poke(volumeByte(ch.snChannel, MaxAttenuation - (st.ampVal >> AmplitudeToVolumeShift)));

        // Pitch changes start on the step after note trigger, matching Acorn MOS.
        if (!isInitial && st.pitchPhase < PitchPhaseCount) {
            let guard = 0;
            while (st.pitchPhase < PitchPhaseCount && st.pitchStepsLeft <= 0 && guard++ < PitchPhaseCount + 1) {
                st.pitchPhase++;
                if (st.pitchPhase >= PitchPhaseCount) {
                    if (env.autoRepeat) {
                        st.pitchPhase = 0;
                        st.curPitch = st.basePitch;
                        st.pitchStepsLeft = env.pn[0];
                    } else {
                        break;
                    }
                } else {
                    st.pitchStepsLeft = env.pn[st.pitchPhase];
                }
            }
            if (st.pitchPhase < PitchPhaseCount && st.pitchStepsLeft > 0) {
                st.curPitch = (st.curPitch + env.pi[st.pitchPhase]) & MaxPitch;
                st.pitchStepsLeft--;
                this._writePitch(ch, st.curPitch);
            }
        }
        return true;
    }
}
