import { describe, expect, it } from "vitest";

import { AudioBoards, AudioOutputs, DefaultAudioOutput, isAudioOutput, outputStages } from "../../src/audio-output.js";

const ChipRate = 500000;
const chainDb = (stages, hz) => 20 * Math.log10(stages.reduce((g, s) => g * s.magnitudeAt(ChipRate, hz), 1));
const relativeDb = (stages, hz, refHz = 1000) => chainDb(stages, hz) - chainDb(stages, refHz);
const OutputFilterHz = AudioBoards.bbc.lowPassHz;

// The Compact's RC ladder from its component values (drawing 0158,000/C), as a voltage divider.
function compactLadderDb(hz) {
    const [C3, R2, C4, R4, C5] = [47e-9, 27e3, 1e-9, 68e3, 2.2e-9];
    const R3AndLm386 = 1 / (1 / 12e3 + 1 / 50e3);
    const s = { re: 0, im: 2 * Math.PI * hz };
    const add = (a, b) => ({ re: a.re + b.re, im: a.im + b.im });
    const mul = (a, b) => ({ re: a.re * b.re - a.im * b.im, im: a.re * b.im + a.im * b.re });
    const inv = (a) => {
        const d = a.re * a.re + a.im * a.im;
        return { re: a.re / d, im: -a.im / d };
    };
    const real = (x) => ({ re: x, im: 0 });
    const zB = inv(add(real(1 / R3AndLm386), mul(s, real(C5))));
    const z4 = add(real(R4), zB);
    const zA = inv(add(mul(s, real(C4)), inv(z4)));
    const zIn = add(add(inv(mul(s, real(C3))), real(R2)), zA);
    const h = mul(mul(zA, inv(zIn)), mul(zB, inv(z4)));
    return 10 * Math.log10(h.re * h.re + h.im * h.im);
}

describe("audio output stages", () => {
    it("recognises the outputs and defaults to the speaker", () => {
        expect(Object.values(AudioOutputs).every(isAudioOutput)).toBe(true);
        expect(isAudioOutput("loud")).toBe(false);
        expect(isAudioOutput(undefined)).toBe(false);
        expect(isAudioOutput(DefaultAudioOutput)).toBe(true);
    });

    it("runs nothing when off, or when the board filter is set to zero", () => {
        expect(outputStages(ChipRate, AudioOutputs.off)).toEqual([]);
        expect(outputStages(ChipRate, AudioOutputs.board, { filterHz: 0 })).toEqual([]);
        expect(outputStages(ChipRate, AudioOutputs.speaker, { filterHz: 0 })).toEqual([]);
    });

    it("gives the board output the Sallen-Key and the coupling capacitors' corners", () => {
        const board = outputStages(ChipRate, AudioOutputs.board);
        expect(board).toHaveLength(1 + AudioBoards.bbc.highPassHz.length);
        expect(relativeDb(board, OutputFilterHz, 2000)).toBeCloseTo(20 * Math.log10(0.696), 0);
        expect(relativeDb(board, 15625)).toBeLessThan(-12);
        expect(relativeDb(board, 122)).toBeCloseTo(-12.4, 0);
        expect(relativeDb(board, 3000)).toBeCloseTo(0, 0);
    });

    it("gives the Compact its RC ladder, and C6 into its 16 ohm speaker", () => {
        const board = outputStages(ChipRate, AudioOutputs.board, { board: "compact" });
        const c6CornerHz = 1 / (2 * Math.PI * 16 * 47e-6);
        const c6Db = (hz) => -10 * Math.log10(1 + (c6CornerHz / hz) ** 2);
        const circuitDb = (hz) => compactLadderDb(hz) + c6Db(hz) - compactLadderDb(1000) - c6Db(1000);
        for (const hz of [50, 122, 212, 500, 2000, 5000, 8000, 12500, 20000])
            expect(Math.abs(relativeDb(board, hz) - circuitDb(hz))).toBeLessThan(0.1);
    });

    it("refuses a board it does not know", () => {
        expect(() => outputStages(ChipRate, AudioOutputs.board, { board: "electron" })).toThrow(/electron/);
    });

    it("lets the board's low-pass be overridden, and falls back when it cannot be built", () => {
        const custom = outputStages(ChipRate, AudioOutputs.board, { filterHz: 3000, filterQ: 0.7 });
        const board = outputStages(ChipRate, AudioOutputs.board);
        expect(chainDb(custom, 3000) - chainDb(board, 3000)).toBeCloseTo(20 * Math.log10(0.7), 0);
        for (const bad of [{ filterHz: 1e6 }, { filterQ: 0 }, { filterQ: NaN }, { filterHz: NaN }]) {
            const fallback = outputStages(ChipRate, AudioOutputs.board, bad);
            expect(relativeDb(fallback, OutputFilterHz, 2000)).toBeCloseTo(20 * Math.log10(0.696), 0);
        }
    });

    it("scales the speaker fit toward the board output as the amount falls", () => {
        const board = outputStages(ChipRate, AudioOutputs.board);
        const flat = outputStages(ChipRate, AudioOutputs.speaker, { speakerAmount: 0 });
        const half = outputStages(ChipRate, AudioOutputs.speaker, { speakerAmount: 0.5 });
        const full = outputStages(ChipRate, AudioOutputs.speaker, { speakerAmount: 1 });
        const whole = outputStages(ChipRate, AudioOutputs.speaker, { speakerAmount: 7 });
        for (const hz of [200, 488, 1000, 2750, 8000]) {
            expect(relativeDb(flat, hz)).toBeCloseTo(relativeDb(board, hz), 0);
            const lo = Math.min(relativeDb(board, hz), relativeDb(full, hz)) - 0.5;
            const hi = Math.max(relativeDb(board, hz), relativeDb(full, hz)) + 0.5;
            expect(relativeDb(half, hz)).toBeGreaterThanOrEqual(lo);
            expect(relativeDb(half, hz)).toBeLessThanOrEqual(hi);
            expect(relativeDb(whole, hz)).toBeCloseTo(relativeDb(full, hz), 5);
        }
    });

    it("shapes the speaker output like the measured Master, never above unity", () => {
        const speaker = outputStages(ChipRate, AudioOutputs.speaker);
        expect(relativeDb(speaker, 488)).toBeGreaterThan(4);
        expect(relativeDb(speaker, 2700)).toBeGreaterThan(6);
        expect(relativeDb(speaker, 8000)).toBeLessThan(-12);
        expect(relativeDb(speaker, 200)).toBeLessThan(-20);
        let peak = 0;
        for (let hz = 20; hz < ChipRate / 2; hz *= 1.02) peak = Math.max(peak, chainDb(speaker, hz));
        expect(peak).toBeLessThanOrEqual(0.01);
        expect(peak).toBeGreaterThan(-0.5);
    });
});
