import { describe, expect, it } from "vitest";

import {
    encodeExilePulseSample,
    encodePcmToSnSpeech,
    linearToSnAttenuation,
    unpackSpeech4Bit,
} from "../../src/sound/speech.js";
import { volumeTable } from "../../src/soundchip.js";

describe("linearToSnAttenuation", () => {
    it("maps endpoints, out-of-range values, and volumeTable levels to the nearest attenuation", () => {
        expect(linearToSnAttenuation(0)).toBe(15);
        expect(linearToSnAttenuation(-0.5)).toBe(15);
        expect(linearToSnAttenuation(NaN)).toBe(15);
        expect(linearToSnAttenuation(1)).toBe(0);
        expect(linearToSnAttenuation(2)).toBe(0);

        for (let atten = 0; atten < 16; ++atten) {
            expect(linearToSnAttenuation(volumeTable[atten] / volumeTable[0])).toBe(atten);
        }
    });
});

describe("unpackSpeech4Bit", () => {
    it("unpacks raw, MSB/LSB nibble-packed, inverted, broadcast, and interleaved streams", () => {
        expect(unpackSpeech4Bit([0x1a, 0x05], { channel: 2 })).toEqual({
            data: Uint8Array.from([0x0a, 0x05]),
            channels: [2],
        });

        expect(unpackSpeech4Bit([0x3c], { packed: true, msbFirst: true })).toEqual({
            data: Uint8Array.from([3, 12]),
            channels: [0],
        });

        expect(unpackSpeech4Bit([0x3c], { packed: true, msbFirst: false, format: "amplitude" })).toEqual({
            data: Uint8Array.from([3, 12]),
            channels: [0],
        });

        expect(unpackSpeech4Bit([2, 9], { channels: [0, 1] })).toEqual({
            data: Uint8Array.from([2, 2, 9, 9]),
            channels: [0, 1],
        });

        expect(unpackSpeech4Bit([2, 9], { channels: [0, 1], interleaved: true })).toEqual({
            data: Uint8Array.from([2, 9]),
            channels: [0, 1],
        });

        expect(() => unpackSpeech4Bit([0], { channel: 3 })).toThrow(RangeError);
    });
});

describe("encodePcmToSnSpeech", () => {
    it("quantizes 1-channel and 3-channel PCM and treats NaN as silent centre", () => {
        const single = encodePcmToSnSpeech(Float32Array.from([-1, 0, 1, NaN]), { channels: [0, 2] });
        expect(single.channels).toEqual([0, 2]);
        expect(Array.from(single.data)).toEqual([
            15,
            15,
            linearToSnAttenuation(0.5),
            linearToSnAttenuation(0.5),
            0,
            0,
            linearToSnAttenuation(0.5),
            linearToSnAttenuation(0.5),
        ]);

        const triple = encodePcmToSnSpeech(Uint8Array.from([0, 128, 255]), { use3Channels: true });
        expect(triple.channels).toEqual([0, 1, 2]);
        expect(Array.from(triple.data.subarray(0, 3))).toEqual([15, 15, 15]);
        expect(Array.from(triple.data.subarray(6, 9))).toEqual([0, 0, 0]);

        // Mid-scale 3-channel sum should approximate 128 / 255 within 1%.
        const norm = (a) => volumeTable[a] / volumeTable[0];
        const midSum = (norm(triple.data[3]) + norm(triple.data[4]) + norm(triple.data[5])) / 3;
        expect(midSum).toBeCloseTo(128 / 255, 2);
    });
});

describe("encodeExilePulseSample", () => {
    it("decodes Exile RLE silence markers, pulse pairs, and zero terminators into cycle-stamped writes", () => {
        // 0x23 -> 2 units off, 3 units on; 0x1f -> 31 units off; 0x00 -> end; trailing 0x55 ignored.
        const result = encodeExilePulseSample([0x23, 0x1f, 0x00, 0x55], {
            channel: 1,
            attenuation: 2,
            cyclesPerUnit: 256,
        });

        expect(Array.from(result.bytes)).toEqual([0xa1, 0x00, 0xbf, 0xb2, 0xbf, 0xbf]);
        expect(Array.from(result.cycles)).toEqual([0, 16, 32, 32 + 2 * 256, 32 + 5 * 256, 32 + (5 + 0x1f) * 256]);
        expect(result.durationSec).toBeCloseTo((32 + 36 * 256) / 2000000, 6);

        expect(() => encodeExilePulseSample([0], { channel: 3 })).toThrow(RangeError);
        expect(() => encodeExilePulseSample([0], { cyclesPerUnit: 0 })).toThrow(RangeError);
        expect(() => encodeExilePulseSample([0], { attenuation: NaN })).toThrow(RangeError);
    });
});
