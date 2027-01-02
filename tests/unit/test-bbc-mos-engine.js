import { describe, expect, it } from "vitest";

import { BBCMosEngine, MosToSnChannel, mosPitchToSnPeriod } from "../../src/sound/mos-engine.js";
import { frequencyToPeriod, noiseByte, toneBytes, volumeByte } from "../../src/sound/sn76489.js";
import { SoundChip } from "../../src/soundchip.js";

describe("SN76489 register helpers", () => {
    it("encodes tone period latch and data bytes and validates channel and period", () => {
        expect(toneBytes(0, 0x123)).toEqual([0x83, 0x12]);
        expect(toneBytes(2, 1)).toEqual([0xc1, 0x00]);
        expect(toneBytes(1, 0)).toEqual([0xa0, 0x00]);
        expect(() => toneBytes(3, 100)).toThrow(RangeError);
        expect(() => toneBytes(-1, 100)).toThrow(RangeError);
        expect(() => toneBytes(0, NaN)).toThrow(RangeError);
    });

    it("encodes volume bytes, clamps attenuation to 0..15, and validates inputs", () => {
        expect(volumeByte(0, 0)).toBe(0x90);
        expect(volumeByte(3, 15)).toBe(0xff);
        expect(volumeByte(1, -5)).toBe(0xb0);
        expect(volumeByte(2, 99)).toBe(0xdf);
        expect(() => volumeByte(4, 0)).toThrow(RangeError);
        expect(() => volumeByte(0, NaN)).toThrow(RangeError);
    });

    it("encodes noise bytes and converts frequencies to clamped 10-bit periods", () => {
        expect(noiseByte(true, 0)).toBe(0xe4);
        expect(noiseByte(false, 3)).toBe(0xe3);
        expect(frequencyToPeriod(1000)).toBe(125);
        expect(frequencyToPeriod(1e9)).toBe(1);
        expect(frequencyToPeriod(1)).toBe(1023);
        expect(() => frequencyToPeriod(0)).toThrow(RangeError);
        expect(() => frequencyToPeriod(-440)).toThrow(RangeError);
        expect(() => frequencyToPeriod(NaN)).toThrow(RangeError);
    });
});

describe("mosPitchToSnPeriod", () => {
    it("maps BBC MOS quarter-semitone pitches to SN76489 periods", () => {
        // Pitch 89 = A4 (440 Hz -> 125000 / 440 = 284); pitch 53 = Middle C (261.63 Hz -> 478).
        expect(mosPitchToSnPeriod(89)).toBe(284);
        expect(mosPitchToSnPeriod(53)).toBe(478);
        // 48 quarter-semitones up halves the period (one octave higher).
        expect(mosPitchToSnPeriod(89 + 48)).toBe(142);
        expect(mosPitchToSnPeriod(-10)).toBe(mosPitchToSnPeriod(0));
        expect(mosPitchToSnPeriod(300)).toBe(mosPitchToSnPeriod(255));
        expect(() => mosPitchToSnPeriod(NaN)).toThrow(RangeError);
    });
});

describe("BBCMosEngine", () => {
    function makeEngine() {
        const chip = new SoundChip(null);
        chip.noisePoked();
        const writes = [];
        const mos = new BBCMosEngine((byte) => {
            writes.push(byte);
            chip.poke(byte);
        });
        return { chip, mos, writes };
    }

    it("maps MOS channels 0..3 to SN76489 noise and tones 2..0", () => {
        expect(MosToSnChannel).toEqual([3, 2, 1, 0]);
        const { chip, mos } = makeEngine();
        mos.sound(0, -15, 5, 1);
        mos.sound(1, -12, 89, 1);
        mos.sound(2, -10, 53, 1);
        mos.sound(3, -8, 137, 1);

        const state = chip.inspect();
        expect(state.noise).toBe(5);
        expect(state.tone).toEqual([mosPitchToSnPeriod(137), mosPitchToSnPeriod(53), mosPitchToSnPeriod(89)]);
        expect(state.attenuation).toEqual([7, 5, 3, 0]);
    });

    it("plays direct-volume notes for duration * 5 ticks, queues follow-ups, and handles flush and hold", () => {
        const { chip, mos } = makeEngine();
        mos.sound(1, -15, 89, 1);
        mos.sound(1, -7, 53, 1);
        expect(chip.inspect().attenuation[2]).toBe(0);
        expect(chip.inspect().tone[2]).toBe(mosPitchToSnPeriod(89));

        for (let i = 0; i < 4; ++i) mos.tick();
        expect(chip.inspect().tone[2]).toBe(mosPitchToSnPeriod(89));

        // Fifth 100 Hz tick finishes the first 50 ms note and starts the queued note.
        mos.tick();
        expect(chip.inspect().tone[2]).toBe(mosPitchToSnPeriod(53));
        expect(chip.inspect().attenuation[2]).toBe(8);

        // Hold flag (0x04) updates pitch and duration on the active note without queuing.
        mos.sound(1 | 0x04, -7, 137, 2);
        expect(chip.inspect().tone[2]).toBe(mosPitchToSnPeriod(137));
        for (let i = 0; i < 9; ++i) mos.tick();
        expect(chip.inspect().attenuation[2]).toBe(8);

        // Flush flag (0x10) replaces the active note immediately.
        mos.sound(1 | 0x10, -15, 89, 1);
        expect(chip.inspect().tone[2]).toBe(mosPitchToSnPeriod(89));
        expect(chip.inspect().attenuation[2]).toBe(0);

        for (let i = 0; i < 5; ++i) mos.tick();
        expect(chip.inspect().attenuation[2]).toBe(15);
    });

    it("holds negative-duration notes indefinitely until flushed", () => {
        const { chip, mos } = makeEngine();
        mos.sound(2, -15, 89, -1);
        for (let i = 0; i < 200; ++i) mos.tick();
        expect(chip.inspect().attenuation[1]).toBe(0);

        mos.flush(2);
        expect(chip.inspect().attenuation[1]).toBe(15);
    });

    it("steps ADSR amplitude and repeating/one-shot pitch envelopes matching Acorn MOS", () => {
        const { chip, mos } = makeEngine();
        // Attack +63 -> 126 (2 steps), decay -23 -> 80 (2 steps), sustain -10, release -40; pitch +4 for 2 steps.
        mos.defineEnvelope(1, 1, 4, -4, 0, 2, 2, 0, 63, -23, 0, -40, 126, 80);
        mos.sound(0x11, 1, 80, 1); // 5 ticks

        // Initial trigger applies first attack step (amp 63 -> vol 7 -> atten 8) without shifting pitch yet.
        expect(chip.inspect().tone[2]).toBe(mosPitchToSnPeriod(80));
        expect(chip.inspect().attenuation[2]).toBe(8);

        mos.tick(); // attack reaches 126 -> atten 0; first pitch step +4 -> 84
        expect(chip.inspect().tone[2]).toBe(mosPitchToSnPeriod(84));
        expect(chip.inspect().attenuation[2]).toBe(0);

        mos.tick(); // decay 103 -> atten 3; second pitch step +4 -> 88
        expect(chip.inspect().tone[2]).toBe(mosPitchToSnPeriod(88));
        expect(chip.inspect().attenuation[2]).toBe(3);

        mos.tick(); // decay hits ald 80 -> atten 5; pitch enters phase 1 (-4 -> 84)
        expect(chip.inspect().tone[2]).toBe(mosPitchToSnPeriod(84));
        expect(chip.inspect().attenuation[2]).toBe(5);

        mos.tick(); // sustain stays 80; pitch -4 -> 80
        expect(chip.inspect().tone[2]).toBe(mosPitchToSnPeriod(80));

        // 5th tick expires duration -> release (-40 -> 40 -> atten 10); pitch auto-repeats from basePitch (+4 -> 84).
        mos.tick();
        expect(chip.inspect().attenuation[2]).toBe(10);
        expect(chip.inspect().tone[2]).toBe(mosPitchToSnPeriod(84));

        // Release reaches 0 -> channel silenced.
        mos.tick();
        expect(chip.inspect().attenuation[2]).toBe(15);
    });

    it("supports one-shot pitch sweeps (T bit 7 set) and silent pitch-sweep envelopes (AA = 0)", () => {
        const { chip, mos } = makeEngine();
        // Bit 7 set (0x81) disables pitch auto-repeat; AA=0 keeps channel silent while sweeping pitch (Knight Lore jump).
        mos.defineEnvelope(2, 0x81, 10, 0, 0, 2, 0, 0, 0, 0, 0, -127, 90, 80);
        mos.sound(0x11, 2, 50, 2); // 10 ticks

        expect(chip.inspect().attenuation[2]).toBe(15);
        mos.tick();
        expect(chip.inspect().tone[2]).toBe(mosPitchToSnPeriod(60));
        mos.tick();
        expect(chip.inspect().tone[2]).toBe(mosPitchToSnPeriod(70));
        mos.tick();
        // Pitch stays at 70 instead of wrapping back to 50.
        expect(chip.inspect().tone[2]).toBe(mosPitchToSnPeriod(70));
        expect(chip.inspect().attenuation[2]).toBe(15);
    });

    it("validates envelope and channel indices and supports reset with optional clearEnvelopes", () => {
        const { chip, mos } = makeEngine();
        expect(() => mos.defineEnvelope(0, 1, 0, 0, 0, 0, 0, 0, 126, 0, 0, -126, 126, 126)).toThrow(RangeError);
        expect(() => mos.defineEnvelope(17, 1, 0, 0, 0, 0, 0, 0, 126, 0, 0, -126, 126, 126)).toThrow(RangeError);
        expect(() => mos.flush(4)).toThrow(RangeError);

        mos.defineEnvelope(1, 1, 0, 0, 0, 0, 0, 0, 126, 0, 0, -126, 126, 126);
        mos.reset();
        mos.sound(1, 1, 89, 2);
        expect(chip.inspect().attenuation[2]).toBe(0);

        mos.reset({ clearEnvelopes: true });
        mos.sound(1, 1, 89, 2);
        // Undefined envelope falls back to silent.
        expect(chip.inspect().attenuation[2]).toBe(15);
    });
});
