// TI SN76489 register encoding and frequency helpers.

export const ChipClockHz = 4000000;
export const ToneClockHz = ChipClockHz / 32;
export const MinTonePeriod = 1;
export const MaxTonePeriod = 1023;
export const MaxAttenuation = 15;
export const ToneChannelCount = 3;
export const ChannelCount = 4;

const LatchBit = 0x80;
const VolumeBit = 0x10;
const NoiseLatch = 0xe0;
const WhiteNoiseBit = 0x04;
const NoiseRateMask = 0x03;
const ChannelShift = 5;
const LowPeriodMask = 0x0f;
const HighPeriodMask = 0x3f;
const HighPeriodShift = 4;
const PeriodMask = 0x3ff;

/** Validates `channel` is a tone channel (0..2). */
export function requireToneChannel(channel) {
    if (!Number.isInteger(channel) || channel < 0 || channel >= ToneChannelCount)
        throw new RangeError(`Expected SN76489 tone channel 0..2, got ${channel}`);
    return channel;
}

/** Validates `channel` is an SN76489 channel (0..3). */
export function requireChannel(channel) {
    if (!Number.isInteger(channel) || channel < 0 || channel >= ChannelCount)
        throw new RangeError(`Expected SN76489 channel 0..3, got ${channel}`);
    return channel;
}

/** The two SN76489 bytes that set `channel` (0..2) to 10-bit `period` (0..1023). */
export function toneBytes(channel, period) {
    const ch = requireToneChannel(channel);
    if (!Number.isFinite(period)) throw new RangeError(`Expected finite tone period, got ${period}`);
    const p = Math.trunc(period) & PeriodMask;
    return [LatchBit | (ch << ChannelShift) | (p & LowPeriodMask), (p >>> HighPeriodShift) & HighPeriodMask];
}

/** The SN76489 byte that sets `channel` (0..3) attenuation (0 loudest, 15 silent). */
export function volumeByte(channel, attenuation) {
    const ch = requireChannel(channel);
    if (!Number.isFinite(attenuation)) throw new RangeError(`Expected finite attenuation, got ${attenuation}`);
    const clamped = Math.max(0, Math.min(MaxAttenuation, Math.trunc(attenuation)));
    return LatchBit | VolumeBit | (ch << ChannelShift) | clamped;
}

/** The SN76489 byte that sets the noise channel mode (`white`) and `rate` (0..3). */
export function noiseByte(white, rate) {
    return NoiseLatch | (white ? WhiteNoiseBit : 0) | (rate & NoiseRateMask);
}

/** Nearest 10-bit tone period (1..1023) for `hz`. */
export function frequencyToPeriod(hz) {
    if (!Number.isFinite(hz) || hz <= 0) throw new RangeError(`Expected positive frequency in Hz, got ${hz}`);
    return Math.max(MinTonePeriod, Math.min(MaxTonePeriod, Math.round(ToneClockHz / hz)));
}
