// SN76489 ultrasonic-carrier sampled speech encoders (4-bit, 1/3-channel PCM, Exile RLE).

import { volumeTable } from "../soundchip.js";
import { MaxAttenuation, requireToneChannel, toneBytes, volumeByte } from "./sn76489.js";

const CpuClockHz = 2000000;
const ExileDefaultCyclesPerUnit = 256;
const ExileCarrierPeriod = 1;
const ExileSetupDelayCycles = 16;
const ExileMaxAttenuation = MaxAttenuation - 1;
const ExileSilenceMarker = 0x0f;
const TripleDacChannels = Object.freeze([0, 1, 2]);
const TripleDacLevels = 256;

const NormVolume = Float32Array.from(volumeTable, (v) => v / volumeTable[0]);

let tripleDacLut = null;

function getTripleDacLut() {
    if (tripleDacLut) return tripleDacLut;
    const triples = [];
    for (let a = 0; a <= MaxAttenuation; ++a) {
        const va = NormVolume[a];
        for (let b = a; b <= MaxAttenuation; ++b) {
            const vab = va + NormVolume[b];
            for (let c = b; c <= MaxAttenuation; ++c) triples.push([a, b, c, (vab + NormVolume[c]) / 3]);
        }
    }
    const lut = new Uint8Array(TripleDacLevels * 3);
    for (let level = 0; level < TripleDacLevels; ++level) {
        const target = level / (TripleDacLevels - 1);
        let best = triples[0];
        let bestErr = Infinity;
        for (const triple of triples) {
            const err = Math.abs(triple[3] - target);
            if (err < bestErr) {
                bestErr = err;
                best = triple;
            }
        }
        lut[level * 3] = best[0];
        lut[level * 3 + 1] = best[1];
        lut[level * 3 + 2] = best[2];
    }
    tripleDacLut = lut;
    return lut;
}

function resolveToneChannels(channel, channels) {
    if (Array.isArray(channels) && channels.length > 0) return channels.map(requireToneChannel);
    return [requireToneChannel(channel)];
}

/** Quantizes a normalized linear amplitude (0..1) to the nearest SN76489 attenuation (0 loudest, 15 silent). */
export function linearToSnAttenuation(amp01) {
    if (!Number.isFinite(amp01) || amp01 <= 0) return MaxAttenuation;
    if (amp01 >= 1) return 0;
    let best = MaxAttenuation;
    let bestErr = Math.abs(NormVolume[MaxAttenuation] - amp01);
    for (let i = 0; i < MaxAttenuation; ++i) {
        const err = Math.abs(NormVolume[i] - amp01);
        if (err < bestErr) {
            bestErr = err;
            best = i;
        }
    }
    return best;
}

/**
 * Unpacks 4-bit SN76489 speech nibbles into per-frame attenuation bytes ready for a speech stream.
 *
 * @param {Uint8Array | number[]} input raw 4-bit values (0..15) or nibble-packed bytes
 * @param {object} [options]
 * @param {boolean} [options.packed=false] two 4-bit nibbles per byte
 * @param {boolean} [options.msbFirst=true] high nibble first when packed
 * @param {boolean} [options.inverted=false] true when 0 is silent and 15 is loudest
 * @param {string} [options.format] "amplitude" is an alias for `inverted: true`
 * @param {number} [options.channel=0] single SN76489 tone channel (0..2)
 * @param {number[]} [options.channels] target SN76489 tone channels (0..2)
 * @param {boolean} [options.interleaved=false] true if `input` already alternates channels per frame
 * @returns {{ data: Uint8Array, channels: number[] }}
 */
export function unpackSpeech4Bit(
    input,
    { packed = false, msbFirst = true, inverted = false, format, channel = 0, channels, interleaved = false } = {},
) {
    const targetChannels = resolveToneChannels(channel, channels);
    let raw;
    if (packed) {
        raw = new Uint8Array(input.length * 2);
        for (let i = 0; i < input.length; ++i) {
            const b = input[i] & 0xff;
            const hi = (b >>> 4) & 0x0f;
            const lo = b & 0x0f;
            raw[i * 2] = msbFirst ? hi : lo;
            raw[i * 2 + 1] = msbFirst ? lo : hi;
        }
    } else {
        raw = Uint8Array.from(input, (v) => v & 0x0f);
    }

    if (inverted || format === "amplitude") {
        for (let i = 0; i < raw.length; ++i) raw[i] = MaxAttenuation - raw[i];
    }

    if (targetChannels.length > 1 && !interleaved) {
        const expanded = new Uint8Array(raw.length * targetChannels.length);
        for (let i = 0; i < raw.length; ++i) {
            const base = i * targetChannels.length;
            expanded.fill(raw[i], base, base + targetChannels.length);
        }
        return { data: expanded, channels: targetChannels };
    }
    return { data: raw, channels: targetChannels };
}

function normaliseSample(value, isUint8) {
    if (!Number.isFinite(value)) return 0.5;
    return Math.max(0, Math.min(1, isUint8 ? value / 255 : value * 0.5 + 0.5));
}

/**
 * Quantizes 8-bit unsigned (0..255) or Float32 (-1..1) PCM into SN76489 ultrasonic-carrier attenuation frames.
 *
 * @param {Uint8Array | Float32Array | number[]} samples
 * @param {object} [options]
 * @param {boolean} [options.use3Channels=false] sum all three tone channels via optimal 256-level LUT
 * @param {number} [options.channel=0] single SN76489 tone channel (0..2)
 * @param {number[]} [options.channels] target SN76489 tone channels (0..2)
 * @returns {{ data: Uint8Array, channels: number[] }}
 */
export function encodePcmToSnSpeech(samples, { use3Channels = false, channel = 0, channels } = {}) {
    const isUint8 = samples instanceof Uint8Array;
    const n = samples.length;

    if (use3Channels) {
        const lut = getTripleDacLut();
        const out = new Uint8Array(n * 3);
        for (let i = 0; i < n; ++i) {
            const u = normaliseSample(samples[i], isUint8);
            const idx = Math.round(u * (TripleDacLevels - 1)) * 3;
            out[i * 3] = lut[idx];
            out[i * 3 + 1] = lut[idx + 1];
            out[i * 3 + 2] = lut[idx + 2];
        }
        return { data: out, channels: [...TripleDacChannels] };
    }

    const targetChannels = resolveToneChannels(channel, channels);
    const out = new Uint8Array(n * targetChannels.length);
    for (let i = 0; i < n; ++i) {
        const atten = linearToSnAttenuation(normaliseSample(samples[i], isUint8));
        const base = i * targetChannels.length;
        out.fill(atten, base, base + targetChannels.length);
    }
    return { data: out, channels: targetChannels };
}

/**
 * Decodes a BBC Micro Exile Sideways RAM pulse-duration RLE speech sample into cycle-stamped SN76489 writes.
 *
 * @param {Uint8Array | number[]} sampleBytes
 * @param {object} [options]
 * @param {number} [options.channel=0] SN76489 tone channel (0..2)
 * @param {number} [options.attenuation=0] active pulse attenuation (0..14)
 * @param {number} [options.cyclesPerUnit=256] 2 MHz CPU cycles per sample unit (256 = 7812.5 Hz)
 * @returns {{ cycles: Uint32Array, bytes: Uint8Array, durationSec: number }}
 */
export function encodeExilePulseSample(
    sampleBytes,
    { channel = 0, attenuation = 0, cyclesPerUnit = ExileDefaultCyclesPerUnit } = {},
) {
    const ch = requireToneChannel(channel);
    if (!Number.isFinite(attenuation)) throw new RangeError(`Expected finite attenuation, got ${attenuation}`);
    if (!Number.isFinite(cyclesPerUnit) || cyclesPerUnit <= 0)
        throw new RangeError(`Expected positive cyclesPerUnit, got ${cyclesPerUnit}`);

    const activeAtten = Math.max(0, Math.min(ExileMaxAttenuation, Math.trunc(attenuation)));
    const volOn = volumeByte(ch, activeAtten);
    const volOff = volumeByte(ch, MaxAttenuation);
    const [latch, data] = toneBytes(ch, ExileCarrierPeriod);

    const cyclesList = [0, ExileSetupDelayCycles];
    const bytesList = [latch, data];
    let cyc = ExileSetupDelayCycles * 2;

    for (let i = 0; i < sampleBytes.length; ++i) {
        const b = sampleBytes[i] & 0xff;
        if (b === 0) break;
        const lo = b & 0x0f;
        if (lo === ExileSilenceMarker) {
            cyclesList.push(cyc);
            bytesList.push(volOff);
            cyc += b * cyclesPerUnit;
        } else {
            const hi = b >>> 4;
            if (hi > 0) {
                cyclesList.push(cyc);
                bytesList.push(volOff);
                cyc += hi * cyclesPerUnit;
            }
            if (lo > 0) {
                cyclesList.push(cyc);
                bytesList.push(volOn);
                cyc += lo * cyclesPerUnit;
            }
        }
    }
    cyclesList.push(cyc);
    bytesList.push(volOff);

    return {
        cycles: Uint32Array.from(cyclesList),
        bytes: Uint8Array.from(bytesList),
        durationSec: cyc / CpuClockHz,
    };
}
