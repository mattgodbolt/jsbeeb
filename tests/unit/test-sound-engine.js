import { afterEach, describe, expect, it, vi } from "vitest";

import { AudioOutputs } from "../../src/audio-output.js";
import { SoundRenderer } from "../../src/sound/renderer.js";
import { createAudio } from "../../src/web/audio-handler.js";
import { SoundEngine } from "../../src/web/sound-engine.js";
import { loadWorkletProcessor, stubWebAudio } from "../helpers/stub-audio-context.js";
import { goertzelAmplitude } from "./helpers.js";

const OutputRate = 48000;

const rms = (samples) => Math.sqrt(samples.reduce((sum, x) => sum + x * x, 0) / samples.length);

function render(renderer, length) {
    const out = new Float32Array(length);
    renderer.render(out);
    return out;
}

describe("SoundRenderer", () => {
    it("starts silent and validates constructor options", () => {
        const renderer = new SoundRenderer(OutputRate, { output: AudioOutputs.off });
        expect(rms(render(renderer, 1024))).toBe(0);

        expect(() => new SoundRenderer(0)).toThrow(RangeError);
        expect(() => new SoundRenderer(OutputRate, { output: "bogus" })).toThrow(/bogus/);
        expect(() => new SoundRenderer(OutputRate, { board: "electron" })).toThrow(/electron/);
        expect(() => new SoundRenderer(OutputRate, { masterGain: NaN })).toThrow(RangeError);
        expect(() => new SoundRenderer(OutputRate, { resamplerTaps: 200 })).toThrow(RangeError);
    });

    it("renders a tone at the requested frequency and applies output stages, board filters, gain, and mutes", () => {
        const off = new SoundRenderer(OutputRate, { output: AudioOutputs.off });
        off.setFrequency(0, 1000);
        off.setVolume(0, 0);
        const raw = render(off, OutputRate / 5);
        expect(goertzelAmplitude(raw.subarray(2000), 1000, OutputRate)).toBeGreaterThan(0.1);

        // Master gain scales output linearly.
        off.setMasterGain(2);
        const loud = render(off, OutputRate / 5);
        expect(goertzelAmplitude(loud.subarray(2000), 1000, OutputRate)).toBeCloseTo(
            goertzelAmplitude(raw.subarray(2000), 1000, OutputRate) * 2,
            2,
        );

        // Channel mute silences channel 0 without losing chip registers.
        off.setChannelMutes([true, false, false, false]);
        render(off, 2400);
        expect(goertzelAmplitude(render(off, 2400), 1000, OutputRate)).toBeLessThan(1e-3);
        expect(off.inspect().attenuation[0]).toBe(0);

        // Output stage switching and invalid board/output rejection preserve prior state.
        const filtered = new SoundRenderer(OutputRate, { output: AudioOutputs.board, board: "bbc" });
        filtered.setBoard("compact");
        filtered.setAudioOutput(AudioOutputs.speaker);
        filtered.setSpeakerAmount(0.5);
        expect(() => filtered.setBoard("unknown")).toThrow(/unknown/);
        expect(filtered.boardOpts.board).toBe("compact");
        expect(() => filtered.setAudioOutput("unknown")).toThrow(/unknown/);
        expect(filtered.audioOutput).toBe(AudioOutputs.speaker);
    });

    it("fires scheduled pokes and batches (including out-of-order and SessionSound capture shape) on time", () => {
        const renderer = new SoundRenderer(OutputRate, { output: AudioOutputs.off });
        renderer.setFrequency(0, 1000);

        // Schedule silence at 100 ms first, then tone-on at 50 ms (out-of-order insertion).
        renderer.pokeAt(0.1, 0x9f);
        renderer.playRegisterStream([
            { cycle: 100000, value: 0x90 }, // 50 ms at 2 MHz CPU clock
        ]);

        const out = render(renderer, Math.round(OutputRate * 0.15));
        const before = out.subarray(0, Math.round(OutputRate * 0.04));
        const during = out.subarray(Math.round(OutputRate * 0.06), Math.round(OutputRate * 0.09));
        const after = out.subarray(Math.round(OutputRate * 0.11));

        expect(rms(before)).toBe(0);
        expect(goertzelAmplitude(during, 1000, OutputRate)).toBeGreaterThan(0.1);
        expect(goertzelAmplitude(after, 1000, OutputRate)).toBeLessThan(1e-3);
    });

    it("drives BBC MOS 100 Hz SOUND/ENVELOPE and distinguishes silence() from reset()", () => {
        const renderer = new SoundRenderer(OutputRate, { output: AudioOutputs.off });
        renderer.defineEnvelope(1, 1, 0, 0, 0, 0, 0, 0, 126, 0, 0, -126, 126, 126);
        renderer.sound(0x11, 1, 89, 1); // A4 (440 Hz) for 50 ms

        const during = render(renderer, Math.round(OutputRate * 0.04));
        expect(goertzelAmplitude(during.subarray(500), 440, OutputRate)).toBeGreaterThan(0.08);

        // silence() stops sound but keeps envelope 1 defined.
        renderer.silence();
        expect(renderer.inspect().attenuation[2]).toBe(15);
        renderer.sound(0x11, 1, 89, 1);
        expect(renderer.inspect().attenuation[2]).toBe(0);

        // reset() clears envelopes and silences while keeping channel mutes and enabled flag.
        renderer.setChannelMutes([false, true, false, false]);
        renderer.reset();
        expect(renderer.chip.channelMuted[1]).toBe(true);
        renderer.sound(0x11, 1, 89, 1);
        expect(renderer.inspect().attenuation[2]).toBe(15);
    });

    it("plays 4-bit, 3-channel PCM, and Exile speech streams and silences replaced or stopped channels", () => {
        const renderer = new SoundRenderer(OutputRate, { output: AudioOutputs.board });
        const tonePcm = Float32Array.from({ length: 800 }, (_, i) => Math.sin((2 * Math.PI * 500 * i) / 8000));
        renderer.playPcm(tonePcm, { sampleRate: 8000, use3Channels: true });
        const out = render(renderer, Math.round(OutputRate * 0.08));
        expect(goertzelAmplitude(out.subarray(500), 500, OutputRate)).toBeGreaterThan(0.02);

        // Starting a new speech stream on channel 0 must silence channel 1 and 2 from the replaced 3-channel stream.
        renderer.playSpeech4Bit(new Uint8Array([0, 15, 0, 15]), { sampleRate: 8000, channel: 0, loop: true });
        expect(renderer.inspect().attenuation[1]).toBe(15);
        expect(renderer.inspect().attenuation[2]).toBe(15);

        renderer.stopSpeech(0);
        expect(renderer.speechStreams).toHaveLength(0);
        expect(renderer.inspect().attenuation[0]).toBe(15);

        // Empty looped speech stream must terminate cleanly rather than looping forever.
        renderer.playSpeech4Bit(new Uint8Array(0), { sampleRate: 8000, loop: true });
        render(renderer, 128);
        expect(renderer.speechStreams).toHaveLength(0);

        const exileDur = renderer.playExilePulseSample([0x14, 0x14, 0x14, 0x00]);
        expect(exileDur).toBeGreaterThan(0);
        expect(rms(render(renderer, Math.round(OutputRate * exileDur)))).toBeGreaterThan(0.005);
    });

    it("rejects unknown AudioWorklet commands", () => {
        const renderer = new SoundRenderer(OutputRate);
        expect(() => renderer.applyCommand({ command: "nope" })).toThrow(/Unknown sound command/);
    });
});

describe("BBCSoundProcessor worklet", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("renders mono into stereo output, handles commands, and stops on stop", async () => {
        const Processor = await loadWorkletProcessor(() => import("../../src/web/bbc-sound-worklet.js"), OutputRate);
        const proc = new Processor({ processorOptions: { output: AudioOutputs.off } });

        proc.port.onmessage({ data: { command: "poke", byte: 0x8d } });
        proc.port.onmessage({ data: { command: "poke", byte: 0x07 } });
        proc.port.onmessage({ data: { command: "poke", byte: 0x90 } });

        const left = new Float32Array(128);
        const right = new Float32Array(128);
        expect(proc.process([], [[left, right]])).toBe(true);
        expect(rms(left)).toBeGreaterThan(0);
        expect(Array.from(right)).toEqual(Array.from(left));

        proc.port.onmessage({ data: { command: "stop" } });
        expect(proc.process([], [[left, right]])).toBe(false);
    });
});

describe("SoundEngine", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("renders offline in headless mode without mutating caller register streams", async () => {
        const engine = new SoundEngine({ headless: true, sampleRate: OutputRate, output: AudioOutputs.off });
        expect(engine.ready).toBe(true);
        expect(engine.audioContext).toBeNull();
        expect(() => engine.renderSamples(-1)).toThrow(RangeError);
        await engine.start();

        const stream = {
            cycles: Uint32Array.from([0, 4, 8]),
            bytes: Uint8Array.from([0x8d, 0x07, 0x90]),
        };
        engine.playRegisterStream(stream);
        expect(stream.cycles.length).toBe(3);
        expect(stream.bytes.length).toBe(3);

        const pcm = engine.renderSamples(4096);
        expect(rms(pcm)).toBeGreaterThan(0.05);

        const dur = engine.playExilePulseSample([0x14, 0x00]);
        expect(dur).toBeGreaterThan(0);
        engine.destroy();
    });

    it("queues commands before start(), shares one start() in flight, and closes only contexts it owns", async () => {
        const { contexts, worklets } = stubWebAudio();
        const engine = new SoundEngine({ output: AudioOutputs.board, workletUrl: "/worklets/bbc-sound.js" });
        expect(() => engine.renderSamples(128)).toThrow(/headless/);

        engine.setMuted(true);
        engine.defineEnvelope(1, 1, 0, 0, 0, 0, 0, 0, 126, 0, 0, -126, 126, 126);
        engine.sound(0x11, 1, 89, 2);

        await Promise.all([engine.start(), engine.start()]);
        expect(contexts).toHaveLength(1);
        expect(worklets).toHaveLength(1);
        expect(worklets[0].name).toBe("bbc-sound-processor");
        expect(worklets[0].port.posted.map((m) => m.command)).toEqual(["setEnabled", "defineEnvelope", "sound"]);

        engine.setMuted(false);
        expect(engine.muted).toBe(false);
        expect(worklets[0].port.posted.at(-1)).toEqual({ command: "setEnabled", enabled: true });

        engine.destroy();
        expect(worklets[0].port.posted.at(-1)).toEqual({ command: "stop" });
        expect(contexts[0].close).toHaveBeenCalledTimes(1);

        // Idempotent destroy, ignored commands, rejected start after destroy.
        engine.destroy();
        engine.poke(0x90);
        await expect(engine.start()).rejects.toThrow(/destroyed/);
    });

    it("integrates with a shared BeebAudio without closing it on destroy()", async () => {
        const addModule = vi.fn(async () => {});
        const { contexts, worklets } = stubWebAudio({ addModule });
        const audio = createAudio();
        const engine = new SoundEngine({ audio, workletUrl: "/worklets/bbc-sound.js" });

        await engine.start();
        expect(addModule).toHaveBeenCalledWith("/worklets/bbc-sound.js");
        expect(engine.audioContext).toBe(audio.context);
        expect(worklets).toHaveLength(1);

        engine.destroy();
        expect(contexts[0].close).not.toHaveBeenCalled();
        audio.close();
    });

    it("cleans up on start failure and allows retry, closes context when worklet is absent, and cancels mid-start", async () => {
        const noWorklet = stubWebAudio({ hasWorklet: false });
        const unsupported = new SoundEngine({ workletUrl: "/worklets/bbc-sound.js" });
        await expect(unsupported.start()).rejects.toThrow(/No audio worklet/);
        expect(noWorklet.contexts[0].close).toHaveBeenCalledTimes(1);

        let shouldFail = true;
        const { contexts, worklets } = stubWebAudio({
            addModule: async () => {
                if (shouldFail) throw new Error("network error");
            },
        });
        const engine = new SoundEngine({ workletUrl: "/worklets/bbc-sound.js" });
        await expect(engine.start()).rejects.toThrow("network error");
        expect(contexts[0].close).toHaveBeenCalledTimes(1);
        expect(engine.ready).toBe(false);

        shouldFail = false;
        await engine.start();
        expect(engine.ready).toBe(true);
        expect(worklets).toHaveLength(1);
        engine.destroy();

        // Destroy while addModule is still in flight.
        let finishLoad;
        const pending = stubWebAudio({
            addModule: () => new Promise((resolve) => (finishLoad = resolve)),
        });
        const aborted = new SoundEngine({ workletUrl: "/worklets/bbc-sound.js" });
        const starting = aborted.start();
        aborted.destroy();
        finishLoad();
        await starting;
        expect(pending.worklets).toHaveLength(0);
        expect(pending.contexts[0].close).toHaveBeenCalledTimes(1);
    });
});
