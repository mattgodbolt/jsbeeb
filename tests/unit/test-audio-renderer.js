import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";

import { SoundChip } from "../../src/soundchip.js";
import { loadWorkletProcessor } from "../helpers/stub-audio-context.js";
import { goertzelAmplitude } from "./helpers.js";

const OutputQuantum = 128;
const OutputRate = 48000;
const QuantumMs = (1000 * OutputQuantum) / OutputRate;

let SoundChipProcessor;

beforeAll(async () => {
    SoundChipProcessor = await loadWorkletProcessor(() => import("../../src/web/audio-renderer.js"), OutputRate);
});

afterAll(() => {
    vi.unstubAllGlobals();
});

afterEach(() => {
    vi.restoreAllMocks();
});

const CyclesPerMs = 2000;
const CyclesPerSample = 4; // 2MHz CPU, 500kHz chip

// SN76489 writes for a 1kHz tone on channel 0 at full volume: 4MHz / (32 * 125).
const TonePeriod = 125;
const ToneHz = 4000000 / (32 * TonePeriod);
const toneWrites = (period) => [0x80 | (period & 0x0f), period >> 4, 0x90];
const ToneOn = toneWrites(TonePeriod);
const ToneOff = [0x9f];

// A 1250 Hz tone's 39th harmonic folds about the output rate to a frequency
// no real harmonic occupies; only a filter ahead of the resampler can touch it.
const AliasTonePeriod = 100;
const AliasToneHz = 4000000 / (32 * AliasTonePeriod);
const FoldedSpurHz = 39 * AliasToneHz - OutputRate;

// Sample playback parks a channel on an ultrasonic carrier and modulates its
// volume; period 4 is the usual choice, 31.25 kHz.
const SampledSoundCarrierPeriod = 4;
const SampledSoundCarrierHz = 4000000 / (32 * SampledSoundCarrierPeriod);

// 6250 Hz: its third harmonic sits where the board's filter has bitten hard.
const HighTonePeriod = 20;
const HighToneHz = 4000000 / (32 * HighTonePeriod);

// Stands in for the main thread: a chip that emits events, an epoch that
// advances with emulated time, and a flush that ships both to the worklet.
function makeProducer(proc) {
    const events = [];
    const chip = new SoundChip(null, { onEvent: (event) => events.push(event) });
    return {
        chip,
        get epoch() {
            return chip.scheduler.epoch;
        },
        poke(...values) {
            for (const value of values) chip.poke(value);
        },
        advance(ms) {
            chip.scheduler.epoch += ms * CyclesPerMs;
        },
        flush() {
            proc.onProduced(chip.scheduler.epoch, events.splice(0));
        },
    };
}

const quantum = (proc) => {
    const outputs = [[new Float32Array(OutputQuantum)]];
    proc.process([], outputs);
    return outputs[0][0];
};

// Calibrated sample playback: a carrier at period 7 with a volume write once a cycle of it. Records the carrier's
// counter and output bit as each write is applied; `actions` run on the producer's chip at their cycles.
function carrierRig(proc) {
    const CarrierPeriod = 7;
    const WriteCycles = 4 * CarrierPeriod * CyclesPerSample;
    const producer = makeProducer(proc);
    producer.poke(...toneWrites(CarrierPeriod));
    const phases = new Set();
    const applyEvent = proc.chip.applyEvent.bind(proc.chip);
    vi.spyOn(proc.chip, "applyEvent").mockImplementation((event) => {
        applyEvent(event);
        if (event.kind === "poke") phases.add(`${proc.chip.counter[0]}/${proc.chip.outputBit[0]}`);
    });
    const actions = [];
    const actUpTo = (cycle) => {
        while (actions.length > 0 && actions[0].cycle <= cycle) {
            const { cycle: at, act } = actions.shift();
            producer.chip.scheduler.epoch = at;
            act(producer.chip);
        }
    };
    let nextWrite = producer.epoch;
    const produce = (ms) => {
        const end = producer.epoch + ms * CyclesPerMs;
        for (; nextWrite <= end; nextWrite += WriteCycles) {
            actUpTo(nextWrite);
            producer.chip.scheduler.epoch = nextWrite;
            producer.poke(0x90);
        }
        actUpTo(end);
        producer.chip.scheduler.epoch = end;
        producer.flush();
    };
    const play = (ms) => {
        for (let t = 0; t < ms; t += QuantumMs) {
            produce(QuantumMs);
            quantum(proc);
        }
    };
    const stall = (ms) => {
        for (let t = 0; t < ms; t += QuantumMs) quantum(proc);
    };
    const settledPhases = () => {
        phases.clear();
        play(100);
        return [...phases].sort();
    };
    return { producer, phases, actions, produce, play, stall, settledPhases };
}

// Producer ticks every tickMs of simulated time, consumer runs 128-frame
// quanta. Returns the effective rates and output collected after collectAfter.
// nominalRate pins the resampling ratio, for spectral measurements.
function simulate(
    proc,
    producer,
    seconds,
    { tickMs = 10, collectAfter = 0, ticking = () => true, nominalRate = false } = {},
) {
    const rates = [];
    const output = [];
    const originalRate = proc._effectiveSampleRate.bind(proc);
    let simTime = 0;
    proc._effectiveSampleRate = (dt) => {
        const rate = nominalRate ? proc.inputSampleRate : originalRate(dt);
        if (simTime >= collectAfter) rates.push(rate);
        return rate;
    };
    try {
        const dtOut = OutputQuantum / OutputRate;
        let nextTick = 0;
        while (simTime < seconds) {
            if (simTime >= nextTick) {
                if (ticking(simTime)) {
                    producer.advance(tickMs);
                    producer.flush();
                }
                nextTick += tickMs / 1000;
            }
            const out = quantum(proc);
            if (simTime >= collectAfter) output.push(...out);
            simTime += dtOut;
        }
    } finally {
        proc._effectiveSampleRate = originalRate;
    }
    return { rates, output };
}

// A processor already running with a target's lead, playing the test tone.
function startedWithTone(proc, writes = ToneOn) {
    const producer = makeProducer(proc);
    producer.poke(...writes);
    producer.advance(proc.targetLatencyMs);
    producer.flush();
    quantum(proc);
    expect(proc.stalled).toBe(false);
    return producer;
}

// The speaker output is several dB down at the test tone, so the rendering
// and timing tests, which only care about the tone being there, use the board's.
const BoardOutput = { processorOptions: { audioOutput: "board" } };

describe("SoundChipProcessor rendering", () => {
    it("asks to be kept running until it is told to stop", () => {
        const proc = new SoundChipProcessor(BoardOutput);
        const outputs = () => [[new Float32Array(OutputQuantum)]];
        const before = proc.process([], outputs());
        proc.port.onmessage({ data: { command: "stop" } });
        expect([before, proc.process([], outputs())]).toEqual([true, false]);
    });

    it("should render the chip's tone from its register writes", () => {
        const proc = new SoundChipProcessor(BoardOutput);
        const producer = startedWithTone(proc);
        const { output } = simulate(proc, producer, 0.5, { collectAfter: 0.1 });
        expect(goertzelAmplitude(output, ToneHz, OutputRate)).toBeGreaterThan(0.1);
        expect(goertzelAmplitude(output, ToneHz * 1.5, OutputRate)).toBeLessThan(0.02);
    });

    const spectralLine = (options, writes, hz) => {
        const proc = new SoundChipProcessor({ processorOptions: { audioOutput: "board", ...options } });
        const producer = startedWithTone(proc, writes);
        const { output } = simulate(proc, producer, 0.5, { collectAfter: 0.1, nominalRate: true });
        return goertzelAmplitude(output, hz, OutputRate);
    };

    it("should not fold a harmonic from above the output rate into the audible band", () => {
        const writes = toneWrites(AliasTonePeriod);
        const fundamental = spectralLine({}, writes, AliasToneHz);
        expect(fundamental).toBeGreaterThan(0.1);
        expect(spectralLine({}, writes, FoldedSpurHz)).toBeLessThan(fundamental / 3000);
        expect(spectralLine({ audioFilterFreq: 0 }, writes, FoldedSpurHz)).toBeLessThan(fundamental / 3000);
    });

    it("should not fold the carrier of sampled sound into the audible band", () => {
        const writes = toneWrites(SampledSoundCarrierPeriod);
        const folded = spectralLine({ audioFilterFreq: 0 }, writes, OutputRate - SampledSoundCarrierHz);
        expect(folded).toBeLessThan(1e-4);
    });

    it("should apply the board's filter at the chip rate, ahead of the resampler", () => {
        const writes = toneWrites(HighTonePeriod);
        const harmonic = 3 * HighToneHz;
        const unfiltered = spectralLine({ audioFilterFreq: 0 }, writes, harmonic);
        expect(unfiltered).toBeGreaterThan(0.01);
        expect(spectralLine({}, writes, harmonic)).toBeLessThan(unfiltered / 4);
    });

    it("should shape the sound with the machine's own board", () => {
        const writes = toneWrites(HighTonePeriod);
        const bbc = spectralLine({}, writes, HighToneHz);
        expect(spectralLine({ audioBoard: "compact" }, writes, HighToneHz)).toBeLessThan(bbc * 0.9);
    });

    it("should switch outputs on request, and run the speaker's shaping on top of the board's", () => {
        const writes = toneWrites(HighTonePeriod);
        const harmonic = 3 * HighToneHz;
        const off = spectralLine({ audioOutput: "off" }, writes, harmonic);
        const board = spectralLine({ audioOutput: "board" }, writes, harmonic);
        const speaker = spectralLine({ audioOutput: "speaker" }, writes, harmonic);
        expect(board).toBeLessThan(off / 4);
        expect(speaker).toBeLessThan(board / 4);

        const proc = new SoundChipProcessor({ processorOptions: { audioOutput: "off" } });
        const producer = startedWithTone(proc, writes);
        proc.onMessage({ command: "setAudioOutput", audioOutput: "board" });
        const { output } = simulate(proc, producer, 0.5, { collectAfter: 0.1, nominalRate: true });
        expect(goertzelAmplitude(output, harmonic, OutputRate)).toBeLessThan(off / 4);
    });

    it("should only rebuild the chain for an amount that matters", () => {
        const proc = new SoundChipProcessor({ processorOptions: { audioOutput: "board" } });
        const before = proc.outputFilters;
        proc.onMessage({ command: "setSpeakerAmount", speakerAmount: 0.5 });
        expect(proc.outputFilters).toBe(before);
        proc.onMessage({ command: "setAudioOutput", audioOutput: "speaker" });
        const speaker = proc.outputFilters;
        proc.onMessage({ command: "setSpeakerAmount", speakerAmount: 0.5 });
        expect(proc.outputFilters).toBe(speaker);
        proc.onMessage({ command: "setSpeakerAmount", speakerAmount: 0.25 });
        expect(proc.outputFilters).not.toBe(speaker);
    });

    it("should fall back to the board's filter when the settings cannot be realised", () => {
        for (const options of [{ audioFilterQ: 0 }, { audioFilterQ: NaN }, { audioFilterFreq: 1e6 }]) {
            const proc = new SoundChipProcessor({ processorOptions: { audioOutput: "board", ...options } });
            const producer = startedWithTone(proc);
            const { output } = simulate(proc, producer, 0.3, { collectAfter: 0.1 });
            expect(output.every(Number.isFinite)).toBe(true);
            expect(goertzelAmplitude(output, ToneHz, OutputRate)).toBeGreaterThan(0.1);
        }
    });

    it("should apply a write at its cycle, part way through a quantum", () => {
        const proc = new SoundChipProcessor(BoardOutput);
        const producer = startedWithTone(proc);
        const rendered = new Float32Array(1000);
        // The tone goes quiet at a cycle in the middle of the samples rendered.
        const offCycle = proc.clock + 500 * CyclesPerSample;
        producer.chip.scheduler.epoch = offCycle;
        producer.poke(...ToneOff);
        producer.advance(10);
        producer.flush();
        proc._renderInput(rendered, 0, rendered.length);
        const loud = rendered.subarray(0, 500);
        const quiet = rendered.subarray(520, 1000);
        expect(Math.max(...loud) - Math.min(...loud)).toBeGreaterThan(0.1);
        expect(Math.max(...quiet) - Math.min(...quiet)).toBeLessThan(0.01);
    });

    it("should wait out a stall the producer resumes from at real time, skipping none of it", () => {
        const proc = new SoundChipProcessor(BoardOutput);
        const producer = startedWithTone(proc);
        simulate(proc, producer, 0.3, { ticking: (t) => !(t > 0.1 && t < 0.2) });
        expect(proc.stalls).toBe(1);
        expect(proc.stalled).toBe(false);
        expect(proc.skippedMs).toBeLessThan(1);
    });

    it("should skip the missed time when the producer catches up in one burst", () => {
        const proc = new SoundChipProcessor(BoardOutput);
        const producer = startedWithTone(proc);
        for (let i = 0; i < 200; ++i) quantum(proc);
        expect(proc.stalled).toBe(true);
        producer.advance(100);
        producer.flush();
        quantum(proc);
        expect(proc.stalled).toBe(false);
        expect(proc.skippedMs).toBeCloseTo(100 - proc.targetLatencyMs, 0);
    });

    it("should skip a lead kept far past the target back to it, after a while", () => {
        const proc = new SoundChipProcessor(BoardOutput);
        const producer = startedWithTone(proc);
        producer.advance(1000);
        producer.flush();
        simulate(proc, producer, 0.45);
        expect(proc.skippedMs).toBe(0);
        simulate(proc, producer, 0.1);
        expect(proc.skippedMs).toBeGreaterThan(900);
        expect(proc.leadMs()).toBeLessThan(proc.targetLatencyMs + 20);
        expect(proc.stalls).toBe(0);
    });

    it("should skip the excess a producer keeps up at real time, once it has lasted", () => {
        const proc = new SoundChipProcessor(BoardOutput);
        const producer = startedWithTone(proc);
        producer.advance(100);
        producer.flush();
        simulate(proc, producer, 2);
        expect(proc.skippedMs).toBeGreaterThan(50);
        expect(proc.leadMs()).toBeLessThan(proc.targetLatencyMs + 20);
    });

    it("should leave a lead just inside the margin to rate control", () => {
        const proc = new SoundChipProcessor(BoardOutput);
        const producer = startedWithTone(proc);
        producer.advance(40);
        producer.flush();
        simulate(proc, producer, 2);
        expect(proc.skippedMs).toBe(0);
    });

    it("should drain the excess of a fall in the target while the producer waits, not skip it", () => {
        // Focus, blur and focus again in quick succession: two blurs' worth of lead against the focused target.
        const proc = new SoundChipProcessor({ processorOptions: { audioOutput: "board", targetLatencyMs: 200 } });
        const producer = startedWithTone(proc);
        producer.advance(180);
        producer.flush();
        proc.setTargetLatency(20);
        simulate(proc, producer, 1, { ticking: (t) => t >= 0.34 });
        expect(proc.skippedMs).toBe(0);
        expect(proc.stalls).toBe(0);
    });

    const mute = (proc) => proc.onMessage({ command: "setEnabled", enabled: false });

    it("should reject a message it does not know", () => {
        const proc = new SoundChipProcessor(BoardOutput);
        expect(() => proc.onMessage({ upTo: 0, events: [] })).toThrow(/Unknown sound command/);
    });

    it("should leave a muted channel out of what is heard, and play it again once unmuted", () => {
        const proc = new SoundChipProcessor(BoardOutput);
        const producer = startedWithTone(proc);
        const heard = () => goertzelAmplitude(simulate(proc, producer, 0.1).output, ToneHz, OutputRate);
        proc.onMessage({ command: "setChannelMutes", muted: [true, false, false, false] });
        expect(heard()).toBeLessThan(0.01);
        proc.onMessage({ command: "setChannelMutes", muted: [false, false, false, false] });
        expect(heard()).toBeGreaterThan(0.1);
    });

    it("should go silent when muted as the producer stops", () => {
        const proc = new SoundChipProcessor(BoardOutput);
        const producer = startedWithTone(proc);
        mute(proc);
        producer.flush();
        const { output } = simulate(proc, producer, 0.5, { collectAfter: 0.25, ticking: () => false });
        expect(goertzelAmplitude(output, ToneHz, OutputRate)).toBeLessThan(1e-3);
        expect(Math.max(...output.map(Math.abs))).toBeLessThan(1e-3);
    });

    it("should go silent when muted while stalled, without waiting for a lead it will never get", () => {
        const proc = new SoundChipProcessor(BoardOutput);
        const producer = startedWithTone(proc);
        simulate(proc, producer, 0.2, { ticking: () => false });
        expect(proc.stalled).toBe(true);
        producer.advance(1);
        mute(proc);
        producer.flush();
        const { output } = simulate(proc, producer, 0.5, { collectAfter: 0.25, ticking: () => false });
        expect(Math.max(...output.map(Math.abs))).toBeLessThan(1e-3);
    });

    it("should carry on with the tone, not silence, while stalled", () => {
        const proc = new SoundChipProcessor(BoardOutput);
        startedWithTone(proc);
        // No more production: the lead drains, then the chip is held.
        const output = [];
        for (let i = 0; i < 200; ++i) output.push(...quantum(proc));
        expect(proc.stalled).toBe(true);
        const held = output.slice(output.length - 2000);
        expect(goertzelAmplitude(held, ToneHz, OutputRate)).toBeGreaterThan(0.1);
    });

    it("should be in the producer's state after skipping, having applied the writes it skipped", () => {
        const proc = new SoundChipProcessor(BoardOutput);
        const producer = startedWithTone(proc);
        for (let i = 0; i < 200; ++i) quantum(proc);
        expect(proc.stalled).toBe(true);
        producer.advance(50);
        producer.poke(...ToneOff);
        producer.advance(50);
        producer.flush();
        quantum(proc);
        expect(proc.stalled).toBe(false);
        expect(proc.leadMs()).toBeLessThanOrEqual(proc.targetLatencyMs);
        expect(proc.leadMs()).toBeGreaterThan(proc.targetLatencyMs - 3);
        const output = [];
        for (let i = 0; i < 40; ++i) output.push(...quantum(proc));
        expect(goertzelAmplitude(output.slice(1000), ToneHz, OutputRate)).toBeLessThan(0.01);
    });

    it("should bring a carrier's phase at each write back into step with the write's cycle after a stall and a skip", () => {
        const proc = new SoundChipProcessor(BoardOutput);
        const rig = carrierRig(proc);
        rig.play(300);
        const steady = rig.settledPhases();
        expect(steady).toHaveLength(1);
        for (const { gapMs, burstMs, skips } of [
            { gapMs: 250, burstMs: 0, skips: false },
            { gapMs: 1001, burstMs: 61, skips: true },
            { gapMs: 333, burstMs: 97, skips: true },
        ]) {
            const { stalls, skippedMs } = proc;
            rig.stall(gapMs);
            rig.phases.clear();
            rig.produce(burstMs);
            rig.play(150);
            expect(proc.stalls).toBe(stalls + 1);
            expect(proc.skippedMs - skippedMs > QuantumMs).toBe(skips);
            expect([...rig.phases]).not.toEqual(steady);
            rig.play(150);
            expect(rig.settledPhases()).toEqual(steady);
        }
    });

    // Each pair plays the same writes at the same cycles; only the first stalls, so the carriers must end up alike.
    const stalledAndSteady = (stallAndQueueChanges, finishStall) => {
        const [stalled, steady] = [0, 1].map(() => carrierRig(new SoundChipProcessor(BoardOutput)));
        for (const rig of [stalled, steady]) rig.play(300);
        stallAndQueueChanges(stalled, steady);
        finishStall(stalled, steady);
        for (const rig of [stalled, steady]) rig.play(400);
        return [stalled.settledPhases(), steady.settledPhases()];
    };

    it("should run a skip through a change of note at the change's own cycle", () => {
        const [stalled, steady] = stalledAndSteady(
            (stalled, steady) => {
                stalled.stall(300);
                const changeAt = stalled.producer.epoch + 20 * CyclesPerMs;
                for (const rig of [stalled, steady])
                    rig.actions.push({ cycle: changeAt, act: (chip) => chip.poke(...toneWrites(14).slice(0, 2)) });
            },
            (stalled, steady) => {
                stalled.produce(80);
                steady.play(80);
            },
        );
        expect(stalled).toEqual(steady);
    });

    it("should hold the carrier again after a restore or reset while stalled", () => {
        for (const resync of [
            (chip) => chip.restoreState(chip.snapshotState()),
            (chip) => {
                chip.reset(true);
                chip.poke(...toneWrites(7));
            },
        ]) {
            const [stalled, steady] = stalledAndSteady(
                (stalled, steady) => {
                    stalled.stall(150);
                    for (const rig of [stalled, steady])
                        rig.actions.push({ cycle: stalled.producer.epoch, act: resync });
                    stalled.produce(0);
                },
                (stalled) => stalled.stall(150),
            );
            expect(stalled).toEqual(steady);
        }
    });

    it("should make no step in a steady tone where a stall ends, nor in the skip that follows it", () => {
        const PeriodOutputSamples = OutputRate / ToneHz;
        const WindowSamples = OutputRate / 100;
        const proc = new SoundChipProcessor(BoardOutput);
        const producer = startedWithTone(proc);
        const rms = (values) => Math.sqrt(values.reduce((sum, v) => sum + v * v, 0) / values.length);
        const { output } = simulate(proc, producer, 0.8, { tickMs: 7, ticking: (t) => t < 0.2 || t > 0.5 });
        expect(proc.stalls).toBe(1);
        expect(proc.skippedMs).toBeGreaterThan(0);
        const toneRms = rms(output.slice(0.1 * OutputRate, 0.15 * OutputRate));
        for (let start = 0.1 * OutputRate; start + WindowSamples <= output.length; start += WindowSamples) {
            const steps = [];
            for (let i = start; i < start + WindowSamples; ++i) steps.push(output[i] - output[i - PeriodOutputSamples]);
            expect(rms(steps)).toBeLessThan(0.1 * toneRms);
        }
    });

    it("should jump to a restored state's timeline and discard what came before it", () => {
        const proc = new SoundChipProcessor(BoardOutput);
        const producer = startedWithTone(proc);
        const state = producer.chip.snapshotState();
        producer.poke(...ToneOff);
        // A rewind: the epoch goes backwards and the chip is restored.
        producer.chip.scheduler.epoch = 1000;
        producer.chip.restoreState(state);
        producer.advance(proc.targetLatencyMs);
        producer.flush();
        quantum(proc);
        expect(proc.clock).toBeGreaterThanOrEqual(1000);
        expect(proc.clock).toBeLessThan(1000 + proc.targetLatencyMs * CyclesPerMs);
        const output = [];
        for (let i = 0; i < 10; ++i) output.push(...quantum(proc));
        expect(goertzelAmplitude(output, ToneHz, OutputRate)).toBeGreaterThan(0.1);
    });

    it("should play a state restored while paused straight away, not hold the old one for the rewound time", () => {
        const RewoundMs = 3000;
        const TickMs = 10;
        const proc = new SoundChipProcessor(BoardOutput);
        const producer = makeProducer(proc);
        producer.poke(...toneWrites(AliasTonePeriod));
        const restoredState = producer.chip.snapshotState();
        producer.advance(RewoundMs);
        producer.poke(...ToneOn);
        producer.advance(proc.targetLatencyMs);
        producer.flush();
        simulate(proc, producer, 0.2, { tickMs: TickMs });
        mute(proc);
        producer.flush();
        simulate(proc, producer, 0.2, { ticking: () => false });
        expect(proc.stalled).toBe(true);

        producer.chip.scheduler.epoch -= RewoundMs * CyclesPerMs;
        producer.chip.restoreState(restoredState);
        producer.flush();
        proc.onMessage({ command: "setEnabled", enabled: true });
        const waiting = simulate(proc, producer, (proc.targetLatencyMs + TickMs) / 1000, { tickMs: TickMs });
        expect(proc.stalled).toBe(false);
        const { output } = simulate(proc, producer, 0.1, { tickMs: TickMs });
        for (const heard of [waiting.output, output]) {
            expect(goertzelAmplitude(heard, AliasToneHz, OutputRate)).toBeGreaterThan(0.1);
            expect(goertzelAmplitude(heard, ToneHz, OutputRate)).toBeLessThan(0.01);
        }
    });

    it("should keep the writes that follow a restore in the same batch", () => {
        const proc = new SoundChipProcessor(BoardOutput);
        const producer = startedWithTone(proc);
        const silentState = makeProducer(proc).chip.snapshotState();
        producer.chip.restoreState(silentState);
        producer.poke(...toneWrites(AliasTonePeriod));
        producer.advance(proc.targetLatencyMs);
        producer.flush();
        const { output } = simulate(proc, producer, 0.2, { collectAfter: 0.05 });
        expect(goertzelAmplitude(output, AliasToneHz, OutputRate)).toBeGreaterThan(0.1);
        expect(goertzelAmplitude(output, ToneHz, OutputRate)).toBeLessThan(0.01);
    });
});

describe("SoundChipProcessor rate control", () => {
    it("should not modulate the playback rate at the producer's tick rate", () => {
        const proc = new SoundChipProcessor(BoardOutput);
        const producer = startedWithTone(proc);
        const { rates } = simulate(proc, producer, 3, { collectAfter: 2 });
        const mean = rates.reduce((a, b) => a + b, 0) / rates.length;
        const wobble = goertzelAmplitude(
            rates.map((r) => r - mean),
            100,
            OutputRate / OutputQuantum,
        );
        expect(wobble).toBeLessThan(50);
        expect(Math.max(...rates) - Math.min(...rates)).toBeLessThan(400);
        expect(proc.stalls).toBe(0);
    });

    it("should speed up when the lead is over target and slow down when under", () => {
        const over = new SoundChipProcessor(BoardOutput);
        const overProducer = startedWithTone(over);
        overProducer.advance(3 * over.targetLatencyMs);
        overProducer.flush();
        for (let i = 0; i < 20; ++i) quantum(over);
        expect(over._effectiveSampleRate(0)).toBeGreaterThan(over.inputSampleRate);

        const under = new SoundChipProcessor(BoardOutput);
        startedWithTone(under);
        for (let i = 0; i < 3; ++i) quantum(under);
        expect(under._effectiveSampleRate(0)).toBeLessThan(under.inputSampleRate);
    });

    it("should never bend pitch audibly, however far the lead is from target", () => {
        const over = new SoundChipProcessor(BoardOutput);
        const producer = startedWithTone(over);
        producer.advance(20 * over.targetLatencyMs);
        producer.flush();
        for (let i = 0; i < 100; ++i) quantum(over);
        expect(over.skippedMs).toBe(0);
        expect(over._effectiveSampleRate(0)).toBeLessThanOrEqual(over.inputSampleRate + over.inputSampleRate * 0.0005);

        const under = new SoundChipProcessor(BoardOutput);
        startedWithTone(under);
        for (let i = 0; i < 400; ++i) quantum(under);
        expect(under._effectiveSampleRate(0)).toBeGreaterThanOrEqual(
            under.inputSampleRate - under.inputSampleRate * 0.0005,
        );
    });

    it("should converge the lead to the target without stalling", () => {
        const proc = new SoundChipProcessor(BoardOutput);
        const producer = startedWithTone(proc);
        simulate(proc, producer, 20);
        expect(Math.abs(proc.smoothedLeadError)).toBeLessThan(proc.targetLeadCycles * 0.1);
        expect(proc.stalls).toBe(0);
    });
});

describe("SoundChipProcessor target latency", () => {
    it("should fall back to the default for a missing, zero or non-numeric target", () => {
        const fallback = new SoundChipProcessor(BoardOutput).targetLatencyMs;
        for (const targetLatencyMs of [undefined, 0, -5, NaN, Infinity, "abc"]) {
            const proc = new SoundChipProcessor({ processorOptions: { targetLatencyMs } });
            expect(proc.targetLatencyMs).toBe(fallback);
        }
        expect(new SoundChipProcessor({ processorOptions: { targetLatencyMs: 35 } }).targetLatencyMs).toBe(35);
    });

    it("should cap the target and keep playing through a change of it", () => {
        const proc = new SoundChipProcessor(BoardOutput);
        const producer = startedWithTone(proc);
        proc.setTargetLatency(100000);
        expect(proc.targetLatencyMs).toBeLessThanOrEqual(250);
        proc.setTargetLatency(2 * proc.targetLatencyMs);
        quantum(proc);
        expect(proc.stalled).toBe(false);
        producer.advance(100);
        producer.flush();
        proc.setTargetLatency();
        quantum(proc);
        expect(proc.stalled).toBe(false);
        expect(proc.skippedMs).toBe(0);
    });
});
