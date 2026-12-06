// The stages between the sound chip and the device, shared by the worklet and
// by tools that replay the same path headlessly. Values and their sources are
// in docs/audio-path.md.

import { Biquad } from "./biquad.js";

// Each board's output filter, a low-pass run at the chip rate ahead of the
// resampler, then the coupling capacitors' first-order high-passes.
export const AudioBoards = Object.freeze({
    // The Sallen-Key (Service Manual section 3.8: 10K and 2n2 twice, gain
    // 1 + 22/39); C10 into the LM386's 50K, C79 (Master only), C18 into 8 ohms.
    bbc: Object.freeze({ lowPassHz: 7234, lowPassQ: 0.696, highPassHz: [32, 85, 423] }),
    // An RC ladder whose three real poles make C3's high-pass and this
    // low-pass (drawing 0158,000/C); C6 into 16 ohms.
    compact: Object.freeze({ lowPassHz: 8286, lowPassQ: 0.491, highPassHz: [32, 212] }),
});
export const DefaultAudioBoard = "bbc";

// The internal speaker and case, fitted to microphone captures of a Master 128
// (the driver's resonance, a presence bump, and the roll-off above 6 kHz).
const SpeakerStages = [
    { type: "highPass", frequency: 550, q: 1.56 },
    { type: "peaking", frequency: 460, q: 3.5, gainDb: 16.5 },
    { type: "peaking", frequency: 2750, q: 0.5, gainDb: 13.9 },
    { type: "highShelf", frequency: 5600, q: 1.3, gainDb: -16.7 },
    { type: "lowPass", frequency: 11700, q: 1.7 },
];

// The resampler's sinc is cut off below the output Nyquist so that its
// transition band has finished before anything folds; sampled sound rides on
// a 31 kHz or higher carrier that would otherwise land in the audible band.
export const ResamplerCutoffOfOutputRate = 0.4;
export const ResamplerTaps = 201;

export const AudioOutputs = Object.freeze({
    speaker: "speaker",
    board: "board",
    off: "off",
});
export const DefaultAudioOutput = AudioOutputs.speaker;

export function isAudioOutput(value) {
    return Object.values(AudioOutputs).includes(value);
}

const stageFactories = {
    lowPass: (rate, s) => Biquad.lowPass(rate, s.frequency, s.q),
    highPass: (rate, s) => Biquad.highPass(rate, s.frequency, s.q),
    peaking: (rate, s) => Biquad.peaking(rate, s.frequency, s.q, s.gainDb),
    highShelf: (rate, s) => Biquad.highShelf(rate, s.frequency, s.q, s.gainDb),
};

const GainProbeHz = [...Array(400).keys()].map((i) => 20 * 2 ** (i / 40));

function chainMagnitude(stages, sampleRate, hz) {
    return stages.reduce((gain, stage) => gain * stage.magnitudeAt(sampleRate, hz), 1);
}

const FlatQ = Math.SQRT1_2;
const FlatHighPassHz = 20;
const FlatLowPassHz = 20000;
const lerp = (from, to, t) => from + (to - from) * t;
const lerpLog = (from, to, t) => from * (to / from) ** t;

// The fit scaled toward flat: gains shrink, the resonant Q falls to
// Butterworth, and the band edges move out of the way.
function scaledStage(stage, amount) {
    switch (stage.type) {
        case "peaking":
        case "highShelf":
            return { ...stage, gainDb: stage.gainDb * amount };
        case "highPass":
            return {
                ...stage,
                frequency: lerpLog(FlatHighPassHz, stage.frequency, amount),
                q: lerp(FlatQ, stage.q, amount),
            };
        case "lowPass":
            return {
                ...stage,
                frequency: lerpLog(FlatLowPassHz, stage.frequency, amount),
                q: lerp(FlatQ, stage.q, amount),
            };
        default:
            throw new Error(`Unknown stage type ${stage.type}`);
    }
}

// The speaker's presence bump would push loud chords past full scale, so the
// chain is scaled to peak at unity across the band.
function speakerStages(sampleRate, amount) {
    const stages = SpeakerStages.map((stage) => stageFactories[stage.type](sampleRate, scaledStage(stage, amount)));
    const peak = Math.max(...GainProbeHz.map((hz) => chainMagnitude(stages, sampleRate, hz)));
    return [...stages, Biquad.gain(1 / peak)];
}

// Zero turns the whole path off; a setting the biquad cannot realise
// (non-finite, at or above Nyquist, non-positive Q) falls back to the board's
// own values.
function lowPass(sampleRate, circuit, frequency = circuit.lowPassHz, q = circuit.lowPassQ) {
    const usable = frequency < sampleRate / 2 && q > 0;
    if (!usable) return Biquad.lowPass(sampleRate, circuit.lowPassHz, circuit.lowPassQ);
    return Biquad.lowPass(sampleRate, frequency, q);
}

/**
 * The filters to run on the chip's output, in order, for the chosen output.
 *
 * @param {number} sampleRate the chip's rate
 * @param {string} output one of AudioOutputs
 * @param {{board?: string, filterHz?: number, filterQ?: number, speakerAmount?: number}} options which of
 *     AudioBoards the machine has, overrides for its low-pass, and how much of the speaker fit to apply (1 is the
 *     fit, 0 is flat)
 * @returns {Biquad[]}
 */
export function outputStages(
    sampleRate,
    output,
    { board = DefaultAudioBoard, filterHz, filterQ, speakerAmount = 1 } = {},
) {
    const circuit = AudioBoards[board];
    if (!circuit) throw new Error(`Unknown audio board "${board}"`);
    if (output === AudioOutputs.off || filterHz <= 0) return [];
    const boardStages = [
        lowPass(sampleRate, circuit, filterHz, filterQ),
        ...circuit.highPassHz.map((hz) => Biquad.firstOrderHighPass(sampleRate, hz)),
    ];
    if (output === AudioOutputs.board) return boardStages;
    const amount = Number.isFinite(speakerAmount) ? Math.min(Math.max(speakerAmount, 0), 1) : 1;
    return [...boardStages, ...speakerStages(sampleRate, amount)];
}
