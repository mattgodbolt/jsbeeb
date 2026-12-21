// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { Scheduler } from "../../src/scheduler.js";
import { AudioHandler, AudioState, AudioStateEvent, createAudio } from "../../src/web/audio-handler.js";
import { FileBackedXhr } from "../helpers/file-backed-xhr.js";
import { stubWebAudio } from "../helpers/stub-audio-context.js";
import { deferred, teardownDom } from "./helpers.js";

describe("AudioHandler", () => {
    let contexts;
    let worklets;
    let states;
    let notices;

    function stubAudio(options) {
        ({ contexts, worklets } = stubWebAudio(options));
    }

    /** The worklet node built under `name`, once the handler has built it. */
    async function worklet(name) {
        await vi.waitFor(() => expect(worklets.map((node) => node.name)).toContain(name));
        return worklets.find((node) => node.name === name);
    }
    /** What the handler posts to the sound chip's worklet from here on. */
    async function chipPosts() {
        const { port } = await worklet("sound-chip-processor");
        port.posted.length = 0;
        return port.posted;
    }

    function makeHandler(options = {}) {
        return new AudioHandler({
            onAudioState: (state, reason) => states.push(reason === undefined ? [state] : [state, reason]),
            onNotice: ({ message }) => notices.push(message),
            noSeek: true,
            cpuSpeed: 2000000,
            ...options,
        });
    }

    beforeEach(() => {
        contexts = [];
        worklets = [];
        states = [];
        notices = [];
        vi.stubGlobal("AudioContext", undefined);
        vi.stubGlobal("webkitAudioContext", undefined);
    });

    afterEach(teardownDom);

    describe("without an audio worklet API", () => {
        beforeEach(() => stubAudio({ hasWorklet: false }));

        it("says so, and is ready at once, as unavailable", async () => {
            const handler = makeHandler();

            expect(states).toEqual([[AudioState.noWorklet]]);
            expect(handler.failure).toBe("No audio worklet API was found");
            await expect(handler.ready).resolves.toBe("unavailable");
        });

        it("says nothing more when the audio status is checked", () => {
            const handler = makeHandler();

            handler.checkStatus();

            expect(states).toEqual([[AudioState.noWorklet]]);
        });

        it("closes the context it cannot use", () => {
            makeHandler();
            expect(contexts.map(({ state }) => state)).toEqual(["closed"]);
        });
    });

    describe("with an audio worklet API", () => {
        beforeEach(() => stubAudio());

        it("says whether the audio is suspended each time its status is checked, and nothing before", () => {
            const handler = makeHandler();
            expect(states).toEqual([]);

            for (const state of ["suspended", "running"]) {
                for (const context of contexts) context.state = state;
                handler.checkStatus();
            }

            expect(states).toEqual([[AudioState.suspended], [AudioState.running]]);
        });

        it("ships the chip's writes with the emulator's position on flush", async () => {
            const handler = makeHandler();
            const posted = await chipPosts();

            handler.soundChip.scheduler.epoch = 5000;
            handler.soundChip.poke(0x8d);
            handler.flushChipEvents();
            handler.flushChipEvents();

            expect(posted).toEqual([
                { command: "produced", upTo: 5000, events: [{ cycle: 5000, kind: "poke", value: 0x8d }] },
                { command: "produced", upTo: 5000, events: [] },
            ]);
        });

        it("ships events as the emulation progresses, not only at the end of a tick", async () => {
            const handler = makeHandler();
            const scheduler = new Scheduler();
            handler.soundChip.setScheduler(scheduler);
            const posted = await chipPosts();

            handler.soundChip.poke(0x8d);
            scheduler.polltime(4000);

            expect(posted).toEqual([
                { command: "produced", upTo: 4000, events: [{ cycle: 0, kind: "poke", value: 0x8d }] },
            ]);
        });

        it("queues no chip events for a suspended worklet, and sends the chip's registers each time it runs again", async () => {
            const handler = makeHandler();
            const posted = await chipPosts();
            const setContexts = (state) => {
                for (const context of contexts) context.state = state;
            };

            for (const epoch of [5000, 9000]) {
                setContexts("suspended");
                handler.soundChip.poke(0x8d);
                handler.flushChipEvents();
                handler.flushChipEvents();
                expect(posted).toEqual([]);

                setContexts("running");
                handler.soundChip.scheduler.epoch = epoch;
                handler.flushChipEvents();
                handler.flushChipEvents();
                const sent = posted.splice(0);
                expect(sent[0].events[0].value.registers[0]).not.toBe(0);
                expect(sent).toEqual([
                    {
                        command: "produced",
                        upTo: epoch,
                        events: [{ cycle: epoch, kind: "state", value: handler.soundChip.snapshotState() }],
                    },
                    { command: "produced", upTo: epoch, events: [] },
                ]);
            }
        });

        it("still posts commands to a suspended worklet, but not the flushes of a mute", async () => {
            const handler = makeHandler();
            const posted = await chipPosts();
            for (const context of contexts) context.state = "suspended";

            handler.mute();
            handler.unmute();

            expect(posted).toEqual([
                { command: "setEnabled", enabled: false },
                { command: "setEnabled", enabled: true },
            ]);
        });

        it("mutes ahead of the chip's timeline, unmutes behind what changed while stopped, and flushes both", async () => {
            const handler = makeHandler();
            const posted = await chipPosts();

            handler.mute();
            handler.unmute();

            expect(posted).toEqual([
                { command: "setEnabled", enabled: false },
                { command: "produced", upTo: 0, events: [] },
                { command: "produced", upTo: 0, events: [] },
                { command: "setEnabled", enabled: true },
            ]);
        });

        it("stays silent while the page mutes it, whatever the machine does, and is audible again after", async () => {
            const handler = makeHandler({ hasMusic5000: true });
            const posted = await chipPosts();
            const music5000 = await worklet("music5000");
            for (const context of contexts) context.state = "running";
            const audible = [];
            for (const change of [
                () => handler.unmute(),
                () => handler.setMutedByPage(true),
                () => handler.mute(),
                () => handler.unmute(),
                () => handler.setMutedByPage(false),
                () => handler.mute(),
                () => handler.setMutedByPage(false),
            ]) {
                change();
                const before = music5000.port.posted.length;
                handler._onBufferMusic5000(new Float32Array(2));
                audible.push([
                    handler.masterGain.gain.value === 1,
                    posted.findLast(({ command }) => command === "setEnabled").enabled,
                    music5000.port.posted.length > before,
                ]);
            }
            expect(audible).toEqual([true, false, false, false, true, false, false].map((on) => [on, on, on]));
        });

        it("tells a worklet built after a mute that it starts muted", async () => {
            const handler = makeHandler();
            handler.mute();

            expect((await worklet("sound-chip-processor")).port.posted).toContainEqual({
                command: "setEnabled",
                enabled: false,
            });
        });

        it("tells a worklet built after a channel is muted which channels are muted", async () => {
            const Muted = [false, true, false, true];
            makeHandler().setChannelMutes(Muted);
            expect((await worklet("sound-chip-processor")).port.posted).toContainEqual({
                command: "setChannelMutes",
                muted: Muted,
            });
        });

        it("hands the board and the output filter settings to the worklet", async () => {
            makeHandler({ audioOutput: "board", audioBoard: "compact", audioFilterFreq: 1234, audioFilterQ: 0.5 });

            expect((await worklet("sound-chip-processor")).options.processorOptions).toMatchObject({
                audioOutput: "board",
                audioBoard: "compact",
                audioFilterFreq: 1234,
                audioFilterQ: 0.5,
            });
        });

        it("tells the worklet when the output changes", async () => {
            const handler = makeHandler();
            const posted = await chipPosts();

            handler.setAudioOutput("off");

            expect(posted).toEqual([{ command: "setAudioOutput", audioOutput: "off" }]);
        });

        it("creates no Music 5000 audio context unless one is fitted", () => {
            makeHandler();

            expect(contexts).toHaveLength(1);
        });

        it("creates a Music 5000 audio context at the board's sample rate when one is fitted", () => {
            makeHandler({ hasMusic5000: true });

            expect(contexts).toHaveLength(2);
            expect(contexts[1].options).toEqual({ sampleRate: 46875 });
        });

        it("says nothing of a sound setup that fails after it was disposed", async () => {
            const setup = deferred();
            stubAudio({ addModule: () => setup.promise });
            const handler = makeHandler({ hasMusic5000: true });

            handler.dispose();
            setup.reject(new Error("closed"));

            await expect(handler.ready).resolves.toBeDefined();
            await new Promise((resolve) => setTimeout(resolve, 0));
            expect({ states, notices }).toEqual({ states: [], notices: [] });
        });

        it("closes both its audio contexts when disposed, and hears no more of their state", () => {
            const handler = makeHandler({ hasMusic5000: true });

            handler.dispose();
            for (const context of contexts) context.dispatchEvent(new Event("statechange"));

            expect(contexts.map((context) => context.close.mock.calls.length)).toEqual([1, 1]);
            expect(states).toEqual([]);
        });

        it("stops its stats chart when disposed", async () => {
            const handler = makeHandler({ statsNode: document.createElement("canvas") });
            await vi.waitFor(() => expect(handler.chart).toBeDefined());
            const stop = vi.spyOn(handler.chart, "stop");

            handler.dispose();

            expect(stop).toHaveBeenCalledTimes(1);
        });

        it("draws no stats chart when disposed before the chart's library has loaded", async () => {
            const handler = makeHandler({ statsNode: document.createElement("canvas") });

            handler.dispose();
            await import("smoothie");
            await new Promise((resolve) => setTimeout(resolve, 0));

            expect(handler.chart).toBeUndefined();
        });

        it("gives the Music 5000 worklet the latency target, and its changes, along with the main one", async () => {
            vi.spyOn(document, "hasFocus").mockReturnValue(true);
            const handler = makeHandler({ hasMusic5000: true, audioLatencyMs: 40 });
            const music5000 = await worklet("music5000");

            handler.setWindowFocused(false);

            expect(music5000.options.processorOptions).toEqual({ targetLatencyMs: 40 });
            expect(music5000.port.posted).toEqual([{ command: "setTargetLatency", targetLatencyMs: 200 }]);
        });

        it("ships Music 5000 blocks to its worklet as samples", async () => {
            const handler = makeHandler({ hasMusic5000: true });
            const music5000 = await worklet("music5000");
            const block = new Float64Array(256);

            handler._onBufferMusic5000(block);

            expect(music5000.port.posted).toEqual([{ command: "samples", samples: block }]);
        });

        it("ships no Music 5000 samples to a worklet that is suspended", async () => {
            const handler = makeHandler({ hasMusic5000: true });
            const music5000 = await worklet("music5000");
            const block = new Float64Array(256);

            contexts[1].state = "suspended";
            handler._onBufferMusic5000(block);
            expect(music5000.port.posted).toEqual([]);

            contexts[1].state = "running";
            handler._onBufferMusic5000(block);
            expect(music5000.port.posted).toEqual([{ command: "samples", samples: block }]);
        });
    });

    describe("when muted", () => {
        beforeEach(() => stubAudio());

        it("makes no audio context, not even for a Music 5000, never says a state, and is ready as muted", async () => {
            const handler = makeHandler({ muted: true, hasMusic5000: true });
            handler.checkStatus();

            expect(contexts).toHaveLength(0);
            expect(states).toEqual([]);
            expect(handler.failure).toBe(null);
            await expect(handler.ready).resolves.toBe("muted");
        });

        it("keeps the real sound chip, so a muted page's saved state restores on a page with sound", () => {
            const muted = makeHandler({ muted: true });
            const heard = makeHandler();
            for (const handler of [muted, heard]) handler.soundChip.setScheduler(new Scheduler());
            muted.soundChip.poke(0x8d);

            heard.soundChip.restoreState(muted.soundChip.snapshotState());

            expect(heard.soundChip.snapshotState()).toEqual(muted.soundChip.snapshotState());
        });

        it("drops the chip's events, as nothing will ever take them", () => {
            const handler = makeHandler({ muted: true });
            handler.soundChip.setScheduler(new Scheduler());

            handler.soundChip.poke(0x8d);
            handler.flushChipEvents();

            expect(handler._chipEvents).toEqual([]);
        });
    });

    describe("when a worklet module fails to load", () => {
        const rejectModule = (name) => async (url) => {
            if (url.includes(name)) throw new Error("Blocked by an extension");
        };

        beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

        it("says why it failed, and nothing more, and is ready as unavailable", async () => {
            stubAudio({ addModule: rejectModule("audio-renderer") });

            const handler = makeHandler();

            await expect(handler.ready).resolves.toBe("unavailable");
            expect(handler.failure).toBe("The audio system could not be started (Blocked by an extension)");
            handler.checkStatus();
            expect(states).toEqual([[AudioState.failed, "Blocked by an extension"]]);
        });

        it("lets the next machine on the same audio ask for the module again", async () => {
            let refusals = 1;
            stubAudio({
                addModule: async () => {
                    if (refusals-- > 0) throw new Error("Blocked by an extension");
                },
            });
            const shared = createAudio();
            const ready = [];
            for (let machine = 0; machine < 2; ++machine) ready.push(await makeHandler({ audio: shared }).ready);
            expect(ready).toEqual(["unavailable", "ok"]);
        });

        it("keeps no chip events, as nothing will ever take them", async () => {
            stubAudio({ addModule: rejectModule("audio-renderer") });
            const handler = makeHandler();
            await expect(handler.ready).resolves.toBe("unavailable");

            handler.soundChip.poke(0x8d);
            expect(handler._chipEvents).toHaveLength(1);
            handler.flushChipEvents();

            expect(handler._chipEvents).toEqual([]);
        });

        it("keeps chip events while the worklet is still being built, for it to take", () => {
            stubAudio({ addModule: () => new Promise(() => {}) });
            const handler = makeHandler();

            handler.soundChip.poke(0x8d);
            handler.flushChipEvents();

            expect(handler._chipEvents).toHaveLength(1);
        });

        it("gives notice about the Music 5000, and has the main sound still to come", async () => {
            stubAudio({ addModule: rejectModule("music5000") });

            makeHandler({ hasMusic5000: true });

            await vi.waitFor(() =>
                expect(notices).toEqual([expect.stringMatching(/^The Music 5000 will be silent: .*\)\.$/)]),
            );
            expect(states).toEqual([]);
        });

        it("survives its notice and a state change when built without onAudioState or onNotice", async () => {
            stubAudio({ addModule: rejectModule("music5000") });

            new AudioHandler({ noSeek: true, cpuSpeed: 2000000, hasMusic5000: true });

            await vi.waitFor(() =>
                expect(console.error).toHaveBeenCalledWith("Unable to initialise Music 5000 audio", expect.anything()),
            );
            expect(() => contexts[0].dispatchEvent(new Event("statechange"))).not.toThrow();
        });
    });

    describe("when drive sounds fail to load", () => {
        const named = (names, url) => names.some((name) => url.includes(`/${name}.wav`));

        /** A handler whose `unfetchable` sounds fail to fetch and whose `undecodable` ones come back as a web page. */
        async function initialisedWithout(unfetchable, undecodable = []) {
            stubAudio();
            vi.stubGlobal(
                "XMLHttpRequest",
                class extends FileBackedXhr {
                    send() {
                        if (named(unfetchable, this._url)) return this.onerror();
                        if (!named(undecodable, this._url)) return super.send();
                        this.response = new TextEncoder().encode("<!doctype html>");
                        this.status = 200;
                        this.onload();
                    }
                },
            );
            const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
            const handler = makeHandler({ noSeek: false });
            await handler.initialise();
            const { ddNoise } = handler;
            return { ddNoise, warn, played: () => ddNoise.playing.map((source) => source.buffer) };
        }

        it("still initialises, warning once, with those seeks silent and the rest playing", async () => {
            const { ddNoise, warn, played } = await initialisedWithout(["seek06in"], ["stepin"]);

            expect(warn).toHaveBeenCalledOnce();
            expect(warn.mock.calls[0][0]).toContain("seek06in.wav");
            expect(warn.mock.calls[0][0]).toContain("stepin.wav (Decoding failed)");
            ddNoise.seekStart(10, 6);
            ddNoise.seekStart(1, 6);
            expect(played()).toEqual([]);
            ddNoise.seekStart(-10, 6);
            expect(played()).toEqual([ddNoise.sounds.seek06out]);
        });

        it.each(["motoron", "motor"])(
            "without %s, still loops the motor if it has one and plays the stop sound",
            async (missing) => {
                const { ddNoise, played } = await initialisedWithout([missing]);

                ddNoise.spinUp();
                expect(played()).not.toContain(undefined);
                for (const source of [...ddNoise.playing]) source.onended();
                await new Promise((resolve) => setTimeout(resolve));
                expect(played()).toEqual([ddNoise.sounds.motor].filter(Boolean));
                ddNoise.spinDown();

                expect(played()).toContain(ddNoise.sounds.motorOff);
            },
        );
    });

    describe("its failure", () => {
        const rejectModule = async () => {
            throw new Error("Blocked by an extension");
        };

        beforeEach(() => vi.spyOn(console, "error").mockImplementation(() => {}));

        it("has no failure while the audio comes up", async () => {
            stubAudio();
            const handler = makeHandler();

            await expect(handler.ready).resolves.toBe("ok");
            expect(handler.failure).toBe(null);
        });

        it.each([
            ["a missing audio worklet API", { hasWorklet: false }, "No audio worklet API was found"],
            [
                "a worklet module that fails to load",
                { addModule: rejectModule },
                "The audio system could not be started (Blocked by an extension)",
            ],
        ])("reports %s as its failure", async (_name, audio, failure) => {
            stubAudio(audio);
            const handler = makeHandler();

            await expect(handler.ready).resolves.toBe("unavailable");
            expect(handler.failure).toBe(failure);
        });
    });

    describe("on a shared BeebAudio", () => {
        beforeEach(() => stubAudio());

        it("stops the destroyed machine's worklets and drive motor and takes them off, leaving the other's and the contexts", async () => {
            const shared = createAudio();
            const handlers = [0, 1].map(() => makeHandler({ audio: shared, hasMusic5000: true }));
            await vi.waitFor(() => expect(worklets).toHaveLength(4));
            const nodes = handlers.map((handler) => [handler._jsAudioNode, handler._music5000workletnode]);
            const disconnects = nodes.flat().map((node) => vi.spyOn(node, "disconnect"));
            const gains = handlers.map(({ masterGain }) => vi.spyOn(masterGain, "disconnect"));
            const motors = handlers.map(({ ddNoise }) => vi.spyOn(ddNoise, "spinDown"));

            handlers[0].dispose();

            expect(contexts.map((context) => context.close.mock.calls.length)).toEqual([0, 0]);
            expect(
                nodes
                    .flat()
                    .map((node, index) => [
                        node.port.posted,
                        !!node.port.onmessage,
                        disconnects[index].mock.calls.length,
                    ]),
            ).toEqual([
                [[{ command: "stop" }], false, 1],
                [[{ command: "stop" }], false, 1],
                [[], true, 0],
                [[], false, 0],
            ]);
            expect([gains, motors].map((spies) => spies.map((spy) => spy.mock.calls.length))).toEqual([
                [1, 0],
                [1, 0],
            ]);
        });

        it("makes each context once, registers each module once, and puts every machine's nodes on them", async () => {
            const addModule = vi.fn(async () => {});
            stubAudio({ addModule });
            const shared = createAudio();
            const handlers = [
                makeHandler({ audio: shared, hasMusic5000: true }),
                makeHandler({ audio: shared, hasMusic5000: true }),
            ];
            await vi.waitFor(() => expect(worklets).toHaveLength(4));

            expect(contexts).toHaveLength(2);
            expect(addModule).toHaveBeenCalledTimes(2);
            expect(handlers.map(({ audioContext, audioContextM5000 }) => [audioContext, audioContextM5000])).toEqual([
                [contexts[0], contexts[1]],
                [contexts[0], contexts[1]],
            ]);
        });

        it("builds a silent machine on one that the page has closed, the Music 5000 included", async () => {
            const shared = createAudio();
            shared.close();
            const handler = makeHandler({ audio: shared, hasMusic5000: true });
            shared.close();
            await expect(handler.ready).resolves.toBe("unavailable");
            handler.checkStatus();
            expect([states, handler.failure]).toEqual([
                [["failed", "The page closed its audio"]],
                "The page closed its audio",
            ]);
            expect([contexts.length, worklets.length, contexts[0].close.mock.calls.length]).toEqual([1, 0, 1]);
        });

        it.each([
            ["load", (modules) => modules.resolve()],
            ["fail to load", (modules) => modules.reject(new Error("closed"))],
        ])(
            "makes nothing, and reports only the close, when the page closes it before its modules %s",
            async (_, settle) => {
                const modules = deferred();
                stubAudio({ addModule: () => modules.promise });
                const shared = createAudio();
                const handler = makeHandler({ audio: shared, hasMusic5000: true });
                // A browser fires statechange some time after close() is called.
                for (const context of contexts) context.close = async () => {};
                shared.close();
                settle(modules);
                await expect(handler.ready).resolves.toBe("unavailable");
                expect(handler.failure).toBe("The page closed its audio");
                expect([worklets, notices, states]).toEqual([[], [], []]);
                contexts[0].dispatchEvent(new Event("statechange"));
                expect(states).toEqual([["failed", "The page closed its audio"]]);

                handler.soundChip.setScheduler(new Scheduler());
                handler.soundChip.poke(0x8d);
                handler.flushChipEvents();
                expect(handler._chipEvents).toEqual([]);
            },
        );

        it("asks again for a module that failed to load for an earlier machine", async () => {
            stubAudio({ addModule: vi.fn().mockRejectedValueOnce(new Error("offline")).mockResolvedValue() });
            const shared = createAudio();
            const first = await makeHandler({ audio: shared }).ready;
            const second = await makeHandler({ audio: shared }).ready;
            expect([first, second]).toEqual(["unavailable", "ok"]);
        });

        it("says each change of its state as machines on it do, a context they do not use and the page's close included", () => {
            stubAudio({ state: "suspended" });
            const shared = createAudio();
            const said = [];
            shared.addEventListener(AudioStateEvent.type, ({ state, reason }) => said.push([state, reason]));
            const withoutBoard = [];
            makeHandler({ audio: shared, onAudioState: (...state) => withoutBoard.push(state) });
            const resume = (context) => {
                context.state = "running";
                context.dispatchEvent(new Event("statechange"));
            };

            resume(contexts[0]);
            makeHandler({ audio: shared, hasMusic5000: true });
            resume(contexts[1]);
            shared.close();

            const closed = ["failed", "The page closed its audio"];
            const expected = [["running", undefined], ["suspended", undefined], ["running", undefined], closed, closed];
            expect([said, withoutBoard]).toEqual([expected, expected]);
        });
    });

    it("resumes a suspended context on tryResume, but not until unmuted while the page mutes it", async () => {
        stubAudio();
        const handler = makeHandler();
        const resume = vi.fn(async () => {});
        for (const context of contexts) {
            context.state = "suspended";
            context.resume = resume;
        }

        await handler.tryResume();

        expect(resume).toHaveBeenCalledOnce();

        handler.setMutedByPage(true);
        await handler.tryResume();
        expect(resume).toHaveBeenCalledOnce();

        handler.setMutedByPage(false);
        expect(resume).toHaveBeenCalledTimes(2);

        handler.dispose();
        handler.setMutedByPage(false);
        expect(resume).toHaveBeenCalledTimes(2);
    });

    it("says no state when there is no audio at all, gives why as its failure, and is ready as unavailable", async () => {
        const handler = makeHandler();

        expect(states).toEqual([]);
        expect(handler.failure).toBe("This browser has no Web Audio");
        const { state, reason } = createAudio();
        expect([state, reason]).toEqual(["failed", "This browser has no Web Audio"]);
        await expect(handler.ready).resolves.toBe("unavailable");
    });

    it("is ready, as ok, once its output is set up", async () => {
        stubAudio();
        await expect(makeHandler().ready).resolves.toBe("ok");
    });

    it("initialises without waiting for its output to be set up", async () => {
        stubAudio({ addModule: () => new Promise(() => {}) });
        const handler = makeHandler();
        vi.spyOn(handler.relayNoise, "initialise").mockResolvedValue();
        const ready = vi.fn();
        handler.ready.then(ready);
        await handler.initialise();
        expect(ready).not.toHaveBeenCalled();
    });
});
