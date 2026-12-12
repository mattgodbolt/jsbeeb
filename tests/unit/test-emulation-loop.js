// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FramesPerSecond, TickMs } from "../../src/emulation-tick.js";
import {
    EmulationLoop,
    FrameCaptureEvent,
    LoopErrorEvent,
    PauseEvent,
    ReplacingStateEvent,
    RewindCaptureEvent,
    RewindCaptureInterval,
    RunMode,
    RunModeEvent,
    RunningEvent,
    TickEvent,
    TurboEvent,
} from "../../src/web/emulation-loop.js";
import { fakeAnimationFrames, teardownDom } from "./helpers.js";

const ClocksPerSecond = 2000000;
const TicksBeforeARewindCapture = (RewindCaptureInterval * 1000) / FramesPerSecond / TickMs - 1;

describe("EmulationLoop", () => {
    let deps;
    let vsyncs;
    let notices;

    beforeEach(() => {
        vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date", "performance"] });
        // Move off zero: the loop uses last === 0 to mean "first tick".
        vi.advanceTimersByTime(1000);
        vsyncs = fakeAnimationFrames();
        notices = [];
        deps = {
            processor: {
                execute: vi.fn(() => true),
                stop: vi.fn(),
                pc: 0x1234,
                tapeInterface: { motorOn: false },
                fdc: { motorOn: [false, false] },
                keyboardInterface: {},
            },
            display: {
                video: { polltime: vi.fn() },
                setSpeedy: vi.fn(),
                takePaintMs: vi.fn(() => 0),
                takePresentMs: vi.fn(() => 0),
                present: vi.fn(),
                frameSkip: 0,
            },
            audioHandler: {
                mute: vi.fn(),
                unmute: vi.fn(),
                flushChipEvents: vi.fn(),
                takeEventCounts: () => ({ leadMinMs: 1, stall: 0, skip: 0 }),
            },
            gamepad: { update: vi.fn() },
            clocksPerSecond: ClocksPerSecond,
            cpuSpeed: ClocksPerSecond,
            fastTape: false,
            audioStatsNode: null,
            onNotice: ({ message }) => notices.push(message),
        };
    });

    // The loop's ticks rearm themselves, so teardownDom cannot run the timers out.
    afterEach(async () => {
        vi.clearAllTimers();
        await teardownDom();
    });

    const make = () => new EmulationLoop(deps);
    const lockstepStub = () => ({ execute: vi.fn(() => true) });
    const cyclesExecuted = () => deps.processor.execute.mock.calls.map(([cycles]) => cycles);

    /** Each RunModeEvent from here on, as the mode and whether the loop was running when it was raised. */
    const modesSeen = (loop) => {
        const seen = [];
        loop.addEventListener(RunModeEvent.type, ({ mode }) => seen.push([mode, loop.isRunning()]));
        return seen;
    };

    const started = () => {
        const loop = make();
        loop.go();
        // The first tick only takes the time; the second emulates what passed.
        vi.advanceTimersByTime(0);
        return loop;
    };

    it("announces running and wakes the audio when started", () => {
        const loop = make();
        const onRunning = vi.fn(() => onRunning.runningWas.push(loop.isRunning()));
        onRunning.runningWas = [];
        loop.addEventListener(RunningEvent.type, onRunning);
        loop.go();
        expect(deps.audioHandler.unmute).toHaveBeenCalled();
        loop.stop(false);
        expect(onRunning.runningWas).toEqual([true, false]);
        expect(deps.processor.stop).toHaveBeenCalled();
        expect(deps.audioHandler.mute).toHaveBeenCalled();
    });

    it("turns the wall clock into cycles", () => {
        started();
        vi.advanceTimersByTime(TickMs);
        expect(cyclesExecuted()).toEqual([(10 * ClocksPerSecond) / 1000]);
        expect(deps.audioHandler.flushChipEvents).toHaveBeenCalled();
        expect(deps.gamepad.update).toHaveBeenCalledWith(deps.processor);
        expect(deps.display.takePaintMs).toHaveBeenCalled();
        expect(deps.display.setSpeedy).toHaveBeenLastCalledWith(false);
    });

    it("never emulates more than a tenth of a second in one tick", () => {
        const loop = started();
        vi.advanceTimersByTime(TickMs);
        // The page stalls for a second before the next tick gets to run.
        const afterTheStall = performance.now() + 1000;
        vi.spyOn(performance, "now").mockReturnValue(afterTheStall);
        loop.tick();
        expect(cyclesExecuted().at(-1)).toBe(ClocksPerSecond / 10);
    });

    it.each([
        ["", () => {}],
        [", and the audio lead drops before the first one", (loop) => loop.setEmulationLead(0)],
    ])("does not emulate the time it spent stopped, even when no tick fell in it%s", (_also, afterwards) => {
        const loop = started();
        loop.setEmulationLead(40);
        deps.processor.execute.mockClear();
        loop.stop(false);
        // The page is busy, so the tick already booked cannot run.
        const busyUntil = performance.now() + 50;
        vi.spyOn(performance, "now").mockReturnValue(busyUntil);
        loop.go();
        afterwards(loop);
        vi.advanceTimersByTime(0);
        expect(cyclesExecuted()).toEqual([]);
    });

    const vsync = (time) => vsyncs.run(time);

    it("averages its speed over at least ten emulated seconds, starting afresh only when taken past them", () => {
        const TurboTickCycles = ClocksPerSecond / 50;
        const TicksInTenSeconds = (10 * ClocksPerSecond) / TurboTickCycles;
        let now = performance.now();
        let executeMs;
        vi.spyOn(performance, "now").mockImplementation(() => now);
        deps.processor.execute.mockImplementation(() => {
            now += executeMs;
            return true;
        });
        const loop = started();
        loop.toggleFastAsPossible();
        expect(loop.takeVirtualMhz()).toBeNull();
        const EarlyTicks = 10;
        const run = (ticks, ms) => {
            executeMs = ms;
            for (let i = 0; i < ticks; i++) loop.tick();
        };
        run(EarlyTicks, 5);
        expect(loop.takeVirtualMhz()).toBeCloseTo(TurboTickCycles / 5 / 1000);
        run(TicksInTenSeconds, 10);
        const totalMs = EarlyTicks * 5 + TicksInTenSeconds * 10;
        expect(loop.takeVirtualMhz()).toBeCloseTo(
            ((EarlyTicks + TicksInTenSeconds) * TurboTickCycles) / totalMs / 1000,
        );
        run(1, 5);
        expect(loop.takeVirtualMhz()).toBeCloseTo(TurboTickCycles / 5 / 1000);
    });

    describe("on a vsync", () => {
        it("runs the machine up to the vsync and presents in the same callback", () => {
            started();
            vi.advanceTimersByTime(TickMs);
            const vsyncTime = performance.now() + 5;
            vi.advanceTimersByTime(7);
            vsync(vsyncTime);
            expect(cyclesExecuted().at(-1)).toBe((5 * ClocksPerSecond) / 1000);
            expect(deps.display.present).toHaveBeenCalledWith(vsyncTime);
            expect(vsyncs.pending).toBe(1);
        });

        it("times the run from when the callback ran, not from the vsync", () => {
            const loop = started();
            const update = vi.spyOn(loop.virtualSpeed, "add");
            vi.advanceTimersByTime(TickMs);
            const vsyncTime = performance.now() + 5;
            vi.advanceTimersByTime(7);
            vsync(vsyncTime);
            expect(update).toHaveBeenLastCalledWith((5 * ClocksPerSecond) / 1000, 0);
        });

        it("presents but emulates nothing for a vsync a timer tick has already passed", () => {
            started();
            vi.advanceTimersByTime(TickMs);
            const executed = cyclesExecuted().length;
            vsync(performance.now() - 5);
            expect(cyclesExecuted().length).toBe(executed);
            expect(deps.display.present).toHaveBeenCalledTimes(1);
        });

        it("emulates nothing while going as fast as possible", () => {
            const loop = started();
            loop.toggleFastAsPossible();
            vi.advanceTimersByTime(TickMs);
            const executed = cyclesExecuted().length;
            expect(vsyncs.pending).toBe(1);
            vsync(performance.now() + 5);
            expect(cyclesExecuted().length).toBe(executed);
        });

        it("lets go of the vsyncs once stopped", () => {
            const loop = started();
            loop.stop(false);
            vsync(performance.now() + 5);
            expect(deps.display.present).not.toHaveBeenCalled();
            expect(vsyncs.pending).toBe(0);
        });
    });

    it.each([
        ["books the next from this one's due time, so its wait is shorter", 14, 6],
        ["starts a fresh schedule when it is a whole period late", 500, 10],
    ])("after a late tick, %s", (_, lateMs, nextWaitMs) => {
        const loop = started();
        const setTimeoutSpy = vi.spyOn(window, "setTimeout");
        vi.advanceTimersByTime(TickMs);
        expect(setTimeoutSpy.mock.calls.at(-1)[1]).toBe(TickMs);
        vi.spyOn(performance, "now").mockReturnValue(performance.now() + lateMs);
        loop.tick();
        expect(setTimeoutSpy.mock.calls.at(-1)[1]).toBe(nextWaitMs);
    });

    it.each([
        ["ticks shorter than their period", { tickMs: TickMs - 1 }, "user-blocking"],
        ["ticks longer than their period", { tickMs: TickMs + 1 }, "user-visible"],
        ["a late tick that was itself short", { tickMs: 1, lateMs: 5 * TickMs }, "user-blocking"],
        ["turbo", { tickMs: 2 * TickMs, turbo: true }, "user-blocking"],
    ])("books the next tick behind the page's own work only when ticks run back to back: %s", (_, setup, priority) => {
        const loop = started();
        vi.advanceTimersByTime(TickMs);
        const postTask = vi.fn();
        vi.stubGlobal("scheduler", { postTask });
        if (setup.turbo) loop.toggleFastAsPossible();
        deps.processor.execute.mockImplementation(() => {
            vi.advanceTimersByTime(setup.tickMs);
            return true;
        });
        vi.advanceTimersByTime(setup.lateMs ?? 0);
        loop.tick();
        vi.advanceTimersByTime(1);
        loop.tick();
        expect(postTask.mock.calls.at(-1)[1].priority).toBe(priority);
    });

    it.each([
        ["going as fast as possible", { turbo: true }, true],
        ["fast tape with the cassette motor running", { fastTape: true, motorOn: true }, true],
        ["the cassette motor running without fast tape", { motorOn: true }, false],
    ])("runs speedy, a fiftieth of a second per tick, only when told: %s", (_, setup, speedy) => {
        deps.fastTape = !!setup.fastTape;
        const loop = started();
        if (setup.turbo) loop.toggleFastAsPossible();
        deps.processor.tapeInterface.motorOn = !!setup.motorOn;
        vi.advanceTimersByTime(TickMs);
        expect(cyclesExecuted().at(-1)).toBe(speedy ? ClocksPerSecond / 50 : (TickMs * ClocksPerSecond) / 1000);
        expect(deps.display.setSpeedy).toHaveBeenLastCalledWith(speedy);
        expect(loop.isRunning()).toBe(true);
    });

    it("names turbo's shortcut as a Mac's keyboard prints it, on a Mac", async () => {
        vi.spyOn(Navigator.prototype, "platform", "get").mockReturnValue("MacIntel");
        vi.resetModules();
        const { EmulationLoop: MacEmulationLoop } = await import("../../src/web/emulation-loop.js");
        new MacEmulationLoop(deps).toggleFastAsPossible();
        expect(notices).toEqual([expect.stringContaining("Turbo is on. ⌥T turns it off.")]);
    });

    it("says whether turbo is now on or off each time it is toggled, and raises turbo for each toggle", () => {
        const loop = make();
        const turbos = [];
        loop.addEventListener(TurboEvent.type, () => turbos.push(loop.fastAsPossible));
        loop.toggleFastAsPossible();
        loop.toggleFastAsPossible();
        expect(notices).toEqual([
            expect.stringContaining("Turbo is on. Alt-T turns it off."),
            expect.stringContaining("Turbo is off. Alt-T turns it on."),
        ]);
        expect(turbos).toEqual([true, false]);
    });

    it("raises an error the processor throws, stops into the debugger and throws it on", () => {
        const loop = started();
        const onRunning = vi.fn();
        loop.addEventListener(RunningEvent.type, onRunning);
        const modes = modesSeen(loop);
        const errors = [];
        loop.addEventListener(LoopErrorEvent.type, ({ error }) => errors.push(error.message));
        deps.processor.execute.mockImplementation(() => {
            throw new Error("bad opcode");
        });
        expect(() => vi.advanceTimersByTime(TickMs)).toThrow("bad opcode");
        expect(loop.isRunning()).toBe(false);
        expect(onRunning).toHaveBeenCalledTimes(1);
        expect(deps.processor.stop).toHaveBeenCalled();
        expect(deps.audioHandler.mute).toHaveBeenCalled();
        expect(modes).toEqual([[RunMode.debugging, false]]);
        expect(errors).toEqual(["bad opcode"]);
        expect(loop.mode).toBe(RunMode.debugging);
        loop.hold("the test")();
        expect(loop.isRunning()).toBe(false);
    });

    describe("the run mode", () => {
        const frame = () => vi.advanceTimersByTime(TickMs);
        const pausesSeen = (loop) => {
            const seen = [];
            loop.addEventListener(PauseEvent.type, () => seen.push(loop.isPaused()));
            return seen;
        };

        it("is stopped until first started, and follows go, stop and step", () => {
            const loop = make();
            expect(loop.mode).toBe(RunMode.stopped);
            loop.go();
            expect(loop.mode).toBe(RunMode.running);
            loop.stop(false);
            expect(loop.mode).toBe(RunMode.paused);
            loop.step();
            expect(loop.mode).toBe(RunMode.stepping);
            loop.stop(true);
            expect(loop.mode).toBe(RunMode.debugging);
        });

        it("runs one frame for a step, then is paused again, raising nothing more", () => {
            const loop = started();
            const pauses = pausesSeen(loop);
            loop.stop(false);
            deps.processor.execute.mockClear();
            loop.step();
            expect(loop.isRunning()).toBe(true);
            frame();
            frame();
            frame();
            expect(cyclesExecuted()).toHaveLength(1);
            expect(loop.mode).toBe(RunMode.paused);
            expect(loop.isRunning()).toBe(false);
            expect(pauses).toEqual([true]);
        });

        it("stays in the debugger when a breakpoint stops a step", () => {
            const loop = started();
            loop.stop(false);
            loop.step();
            const modes = modesSeen(loop);
            deps.processor.execute.mockReturnValue(false);
            frame();
            frame();
            expect(loop.mode).toBe(RunMode.debugging);
            expect(modes).toEqual([[RunMode.debugging, false]]);
        });

        it("finishes a step a hold interrupted once the hold lets go", () => {
            const loop = started();
            loop.stop(false);
            loop.step();
            const release = loop.hold("the test");
            release();
            frame();
            frame();
            expect(loop.mode).toBe(RunMode.paused);
            expect(cyclesExecuted()).toHaveLength(1);
        });

        it("forgets a step stopped before its frame, so the next go runs freely", () => {
            const loop = started();
            const pauses = pausesSeen(loop);
            loop.stop(false);
            loop.step();
            loop.stop(true);
            loop.go();
            frame();
            frame();
            frame();
            expect(loop.mode).toBe(RunMode.running);
            expect(loop.isRunning()).toBe(true);
            expect(pauses).toEqual([true, false]);
        });

        it.each([
            ["go", (loop) => loop.go()],
            ["the debugger, then go", (loop) => (loop.stop(true), loop.go())],
            ["a step, then go", (loop) => (loop.step(), frame(), frame(), loop.go())],
            ["go while held", (loop) => (loop.hold("the test"), loop.go())],
        ])("raises pause for a pause left by %s once, and for the next pause entered", (_name, leave) => {
            const loop = started();
            const pauses = pausesSeen(loop);
            loop.stop(false);
            leave(loop);
            loop.stop(false);
            expect(pauses).toEqual([true, false, true]);
        });

        it("raises nothing for the debugger, or for pausing a paused machine again", () => {
            const loop = started();
            const pauses = pausesSeen(loop);
            loop.stop(true);
            loop.go();
            loop.stop(false);
            loop.stop(false);
            expect(pauses).toEqual([true]);
        });

        it.each([
            ["go", (loop) => loop.go(), [[RunMode.running, true]]],
            ["a pause", (loop) => loop.stop(false), [[RunMode.paused, true]]],
            ["a step", (loop) => loop.step(), [[RunMode.stepping, true]]],
            ["the debugger", (loop) => loop.stop(true), [[RunMode.debugging, false]]],
            [
                "the processor stopping itself",
                () => (deps.processor.execute.mockReturnValue(false), frame()),
                [[RunMode.debugging, false]],
            ],
            ["a hold", (loop) => loop.hold("the test")(), []],
        ])(
            "reports the mode %s sets once, the debugger's only once the machine has stopped",
            (_name, act, expected) => {
                const loop = started();
                const modes = modesSeen(loop);
                act(loop);
                expect(modes).toEqual(expected);
            },
        );
    });

    it("emulates ahead at once when the audio queue deepens", () => {
        const loop = started();
        loop.setEmulationLead(50);
        expect(cyclesExecuted()).toEqual([(50 * ClocksPerSecond) / 1000]);
        expect(deps.audioHandler.flushChipEvents).toHaveBeenCalled();
    });

    it("emulates nothing until a shallower queue has drained", () => {
        const loop = started();
        loop.setEmulationLead(50);
        deps.processor.execute.mockClear();
        loop.setEmulationLead(20);
        expect(deps.processor.execute).not.toHaveBeenCalled();
        // The 30ms handed back come out of the next ticks' budget.
        vi.advanceTimersByTime(TickMs);
        expect(cyclesExecuted()).toEqual([0]);
        vi.advanceTimersByTime(40);
        expect(cyclesExecuted().at(-1)).toBe((10 * ClocksPerSecond) / 1000);
    });

    it("ignores a lead change while stopped", () => {
        const loop = make();
        loop.setEmulationLead(50);
        expect(deps.processor.execute).not.toHaveBeenCalled();
    });

    it.each([
        [TickEvent.type, []],
        [FrameCaptureEvent.type, ["execute", "frame"]],
        [RewindCaptureEvent.type, ["execute", "frame", "rewind"]],
    ])("runs nothing more of a tick whose %s listener disposed of it", (type, ran) => {
        const loop = started();
        vi.advanceTimersByTime(TicksBeforeARewindCapture * TickMs);
        const seen = [];
        deps.processor.execute.mockImplementation(() => (seen.push("execute"), true));
        loop.addEventListener(FrameCaptureEvent.type, () => seen.push("frame"));
        loop.addEventListener(RewindCaptureEvent.type, () => seen.push("rewind"));
        loop.addEventListener(TickEvent.type, () => seen.push("tick"));
        loop.addEventListener(type, () => loop.dispose());
        vi.advanceTimersByTime(TickMs);
        expect(seen.filter((what) => what !== "tick")).toEqual(ran);
    });

    it("announces every tick it runs the machine on", () => {
        const loop = started();
        const ticks = vi.fn();
        loop.addEventListener(TickEvent.type, ticks);
        vi.advanceTimersByTime(10 * TickMs);
        expect(ticks).toHaveBeenCalledTimes(10);
    });

    it("asks for a frame capture every frame, and a rewind capture straight after every fiftieth", () => {
        const loop = started();
        const captures = [];
        loop.addEventListener(FrameCaptureEvent.type, () => captures.push("frame"));
        loop.addEventListener(RewindCaptureEvent.type, () => captures.push("rewind"));
        vi.advanceTimersByTime(1500);
        expect(captures.slice(0, 52)).toEqual([...Array(50).fill("frame"), "rewind", "frame"]);
        vi.advanceTimersByTime(1000);
        expect(captures.filter((capture) => capture === "rewind")).toHaveLength(2);
    });

    it("keeps rewind captures a second of cycles apart, and frames from piling up, when ticks run long", () => {
        const loop = started();
        const captures = [];
        loop.addEventListener(FrameCaptureEvent.type, () => captures.push("frame"));
        loop.addEventListener(RewindCaptureEvent.type, () => captures.push("rewind"));
        // A machine too slow for real time: every tick catches up a tenth of a second, five frames.
        const now = vi.spyOn(performance, "now");
        const start = performance.now();
        for (let tick = 1; tick <= 10; tick++) {
            now.mockReturnValue(start + 100 * tick);
            loop.tick();
        }
        expect(captures).toEqual([...Array(10).fill("frame"), "rewind"]);
        captures.length = 0;
        for (let tick = 1; tick <= 4; tick++) {
            now.mockReturnValue(start + 1000 + TickMs * tick);
            loop.tick();
        }
        expect(captures).toEqual(["frame", "frame"]);
    });

    it("starts once however often it is asked to go", () => {
        const loop = started();
        loop.go();
        expect(deps.audioHandler.unmute).toHaveBeenCalledTimes(1);
    });

    it("tells its listeners when the machine's state is replaced", () => {
        const loop = make();
        const replacing = vi.fn();
        loop.addEventListener(ReplacingStateEvent.type, replacing);
        loop.replacingState();
        expect(replacing).toHaveBeenCalled();
    });

    describe("being held", () => {
        it("stops while held and runs again once let go", () => {
            const loop = started();
            const resume = loop.hold("the test");
            expect(loop.isRunning()).toBe(false);
            expect(deps.audioHandler.mute).toHaveBeenCalled();
            resume();
            expect(loop.isRunning()).toBe(true);
        });

        it("counts letting go twice as once", () => {
            const loop = started();
            const first = loop.hold("the test");
            const second = loop.hold("the test");
            first();
            first();
            expect(loop.isRunning()).toBe(false);
            second();
            expect(loop.isRunning()).toBe(true);
        });

        it("stays stopped if the user stopped it while held", () => {
            const loop = started();
            const resume = loop.hold("the test");
            loop.stop(false);
            resume();
            expect(loop.isRunning()).toBe(false);
        });

        it("waits for the hold to end before honouring a go, and says who is holding", () => {
            const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
            const loop = make();
            const resume = loop.hold("the test");
            loop.hold("another test");
            loop.go();
            expect(loop.isRunning()).toBe(false);
            expect(warn).toHaveBeenCalledWith(expect.stringContaining("held by the test, another test"));
            resume();
            expect(loop.isRunning()).toBe(false);
        });

        it("leaves a stopped machine stopped when let go", () => {
            const loop = make();
            loop.hold("the test")();
            expect(loop.isRunning()).toBe(false);
            expect(deps.audioHandler.unmute).not.toHaveBeenCalled();
        });
    });

    describe("a hidden tab", () => {
        let visibility;
        beforeEach(() => {
            visibility = "visible";
            Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
        });
        afterEach(() => delete document.visibilityState);
        const hide = () => {
            visibility = "hidden";
            document.dispatchEvent(new Event("visibilitychange"));
        };
        const show = () => {
            visibility = "visible";
            document.dispatchEvent(new Event("visibilitychange"));
        };

        it("pauses while hidden and resumes on return", () => {
            const loop = started();
            hide();
            expect(loop.isRunning()).toBe(false);
            show();
            expect(loop.isRunning()).toBe(true);
        });

        it("waits for a tab that was hidden from the start to be shown", () => {
            visibility = "hidden";
            const loop = started();
            expect(loop.isRunning()).toBe(false);
            show();
            expect(loop.isRunning()).toBe(true);
        });

        it("stops for good when disposed, and no longer follows the tab", () => {
            const loop = started();
            loop.dispose();
            expect(loop.isRunning()).toBe(false);
            const hold = vi.spyOn(loop, "hold");
            hide();
            show();
            expect(hold).not.toHaveBeenCalled();
            expect(loop.isRunning()).toBe(false);
        });

        it("keeps running in a shared session, which would otherwise wait on this tab", () => {
            const loop = started();
            loop.setLockstep(lockstepStub());
            hide();
            expect(loop.isRunning()).toBe(true);
        });

        it("runs again when a session starts in a tab already hidden", () => {
            const loop = started();
            hide();
            loop.setLockstep(lockstepStub());
            expect(loop.isRunning()).toBe(true);
        });

        it("holds when a session ends in a hidden tab, as if the tab had been hidden with no session", () => {
            const loop = started();
            loop.setLockstep(lockstepStub());
            hide();
            loop.setLockstep(null);
            loop.setLockstep(null);
            expect(loop.isRunning()).toBe(false);
            show();
            expect(loop.isRunning()).toBe(true);
            loop.setLockstep(lockstepStub());
            loop.setLockstep(null);
            expect(loop.isRunning()).toBe(true);
        });

        it("keeps running while a motor is on", () => {
            const loop = started();
            deps.processor.fdc.motorOn[0] = true;
            hide();
            expect(loop.isRunning()).toBe(true);
        });

        it("stays stopped on return when it was stopped before", () => {
            const loop = started();
            loop.stop(false);
            hide();
            show();
            expect(loop.isRunning()).toBe(false);
        });

        it("stays held for whoever else is holding it when the tab comes back", () => {
            const loop = started();
            const resume = loop.hold("the test");
            hide();
            show();
            expect(loop.isRunning()).toBe(false);
            resume();
            expect(loop.isRunning()).toBe(true);
        });
    });

    describe("in a shared session", () => {
        let lockstep;
        beforeEach(() => {
            lockstep = lockstepStub();
        });
        const lockstepCycles = () => lockstep.execute.mock.calls.map(([cycles]) => cycles);

        it("runs the machine through the session, gamepads aside", () => {
            const loop = started();
            loop.setLockstep(lockstep);
            deps.gamepad.update.mockClear();
            vi.advanceTimersByTime(TickMs);
            loop.setEmulationLead(50);
            expect(lockstepCycles()).toEqual([(10 * ClocksPerSecond) / 1000, (50 * ClocksPerSecond) / 1000]);
            expect(cyclesExecuted()).toEqual([]);
            expect(deps.gamepad.update).not.toHaveBeenCalled();
        });

        it("never goes speedy, even with turbo on from before the session, which applies again once it ends", () => {
            const loop = started();
            loop.toggleFastAsPossible();
            vi.advanceTimersByTime(TickMs);
            expect(deps.display.setSpeedy).toHaveBeenLastCalledWith(true);
            loop.setLockstep(lockstep);
            vi.advanceTimersByTime(TickMs);
            expect(lockstepCycles().reduce((sum, cycles) => sum + cycles)).toBe((TickMs * ClocksPerSecond) / 1000);
            expect(deps.display.setSpeedy).toHaveBeenLastCalledWith(false);
            loop.setLockstep(null);
            vi.advanceTimersByTime(TickMs);
            expect(deps.display.setSpeedy).toHaveBeenLastCalledWith(true);
        });

        it("refuses turbo, saying why, rather than arming it for after the session", () => {
            const loop = started();
            const turbo = vi.fn();
            loop.addEventListener(TurboEvent.type, turbo);
            loop.setLockstep(lockstep);
            loop.toggleFastAsPossible();
            loop.setLockstep(null);
            expect(loop.isSpeedy()).toBe(false);
            expect(notices).toEqual([expect.stringContaining("not available in a shared session")]);
            expect(turbo).not.toHaveBeenCalled();
        });

        it("runs the processor again once the session is over", () => {
            const loop = started();
            loop.setLockstep(lockstep);
            loop.setLockstep(null);
            vi.advanceTimersByTime(TickMs);
            expect(cyclesExecuted()).toEqual([(10 * ClocksPerSecond) / 1000]);
        });
    });

    it("does nothing once stopped, even with a tick in flight", () => {
        const loop = started();
        vi.advanceTimersByTime(TickMs);
        const executed = cyclesExecuted().length;
        loop.stop(false);
        vi.advanceTimersByTime(100);
        expect(cyclesExecuted().length).toBe(executed);
    });
});
