import { FramesPerSecond, TickMs } from "../emulation-tick.js";
import { shortcutLabel } from "./shortcuts.js";

export const RewindCaptureInterval = 50; // emulated frames, ~1 second

/**
 * Why the machine is or is not running: stopped until it is first started, then
 * running, paused, debugging (the debugger is shown exactly then; a breakpoint or
 * an error lands here too) or stepping (one frame, then paused again).
 */
export const RunMode = Object.freeze({
    stopped: "stopped",
    running: "running",
    paused: "paused",
    debugging: "debugging",
    stepping: "stepping",
});

// Under ?audioDebug, one console line per second in which the emulator sat
// idle between ticks or a tick ran long, or the audio queue underran or
// dropped, so a click can be matched to a cause. The sound chip posts samples
// throughout execute(), so only the idle time starves the audio queue.
const AudioDebugLogIntervalMs = 1000;
const AudioDebugSlowTickMs = 30;
const AudioDebugSlowPresentMs = 30;

const DefaultBenchmarkCycles = 10 * 1000 * 1000;
const BenchmarkFrameSkip = 1000000;
const VirtualSpeedRestartSeconds = 10;

/** The loop has started or stopped running the machine. */
export class RunningEvent extends Event {
    static type = "running";

    constructor() {
        super(RunningEvent.type);
    }
}

/** A timer tick, or a vsync that runs the machine; the first tick only takes the time. */
export class TickEvent extends Event {
    static type = "tick";

    constructor() {
        super(TickEvent.type);
    }
}

/** A tick has ended an emulated frame's worth of cycles, at most once a tick. */
export class FrameCaptureEvent extends Event {
    static type = "frame-capture";

    constructor() {
        super(FrameCaptureEvent.type);
    }
}

/**
 * Straight after a FrameCaptureEvent, a tick has ended RewindCaptureInterval frames' worth of cycles, for whoever
 * keeps the machine's history.
 */
export class RewindCaptureEvent extends Event {
    static type = "rewind-capture";

    constructor() {
        super(RewindCaptureEvent.type);
    }
}

/** A pause has started or ended. */
export class PauseEvent extends Event {
    static type = "pause";

    constructor() {
        super(PauseEvent.type);
    }
}

/** Turbo has been toggled. */
export class TurboEvent extends Event {
    static type = "turbo";

    constructor() {
        super(TurboEvent.type);
    }
}

/**
 * The emulator threw an exception while running the machine, and the loop has stopped in the debugger. The loop then
 * rethrows the exception, unless a listener calls `preventDefault()`.
 */
export class LoopErrorEvent extends Event {
    static type = "loop-error";

    /** @param {unknown} error */
    constructor(error) {
        super(LoopErrorEvent.type, { cancelable: true });
        /** @type {unknown} the exception */
        this.error = error;
    }
}

/** The loop's `mode` was set, to the RunMode `mode`; once for each go, stop or step, even to the mode it had. */
export class RunModeEvent extends Event {
    static type = "run-mode";

    constructor(mode) {
        super(RunModeEvent.type);
        /** @type {string} a RunMode */
        this.mode = mode;
    }
}

/** The machine's state is being replaced, so neither a debugger run to a stop nor what was captured before applies. */
export class ReplacingStateEvent extends Event {
    static type = "replacing-state";

    constructor() {
        super(ReplacingStateEvent.type);
    }
}

class VirtualSpeed {
    constructor(cpuSpeed) {
        this.restartCycles = VirtualSpeedRestartSeconds * cpuSpeed;
        this.cycles = 0;
        this.time = 0;
    }

    add(cycles, time) {
        this.cycles += cycles;
        this.time += time;
    }

    take() {
        if (!this.cycles) return null;
        const mhz = this.cycles / this.time / 1000;
        if (this.cycles >= this.restartCycles) this.cycles = this.time = 0;
        return mhz;
    }
}

/**
 * Runs the machine in real time: the tick that turns wall-clock time into
 * cycles, starting and stopping, the audio lead, fast-forward and the speed
 * it runs at. Owns `running`, and dispatches the events above. What it has to
 * say goes to `onNotice`.
 *
 * `mode` is a RunMode. Anything that needs the machine held still while it
 * works (a dialog, a snapshot, the rewind panel, a hidden tab) takes a `hold()`,
 * which stops it without changing the mode; it runs again once every hold has
 * let go, if the mode still wants it running.
 */
export class EmulationLoop extends EventTarget {
    constructor({
        processor,
        display,
        audioHandler,
        gamepad,
        clocksPerSecond,
        cpuSpeed,
        fastTape,
        audioStatsNode,
        onNotice,
        loadWhileHidden = true,
    }) {
        super();
        this.onNotice = onNotice;
        this.processor = processor;
        this.display = display;
        this.audioHandler = audioHandler;
        this.gamepad = gamepad;
        this.clocksPerSecond = clocksPerSecond;
        this.maxCyclesPerTick = clocksPerSecond / 10;
        this.frameCycles = clocksPerSecond / FramesPerSecond;
        this.rewindCaptureCycles = RewindCaptureInterval * this.frameCycles;
        this.fastTape = fastTape;
        this.audioStatsNode = audioStatsNode;
        this.loadWhileHidden = loadWhileHidden;

        this.mode = RunMode.stopped;
        this.running = false;
        this.fastAsPossible = false;
        this.emulatedTo = 0;
        this.lastEnd = 0;
        this.nextTickDue = 0;
        this.overran = false;
        this.tickToken = null;
        this.vsyncToken = null;
        this.emulationLeadMs = 0;
        this.frameCycleCounter = 0;
        this.rewindCycleCounter = 0;
        this.holds = new Set();
        this.resumeOnVisible = null;
        this.lockstep = null;
        this.disposed = false;

        this.virtualSpeed = new VirtualSpeed(cpuSpeed);
        this.audioDebugLog = { start: 0, ticks: 0, cycles: 0, maxIdle: 0, maxExecute: 0, maxPaint: 0, maxSnapshot: 0 };

        this.pageListeners = new AbortController();
        document.addEventListener("visibilitychange", () => this.holdWhileHidden(), {
            signal: this.pageListeners.signal,
        });
        this.holdWhileHidden();
    }

    /** Stops the loop permanently and removes its page listeners. It cannot be started, stopped or stepped again. */
    dispose() {
        this.hold("disposal");
        this.pageListeners.abort();
        this.disposed = true;
    }

    isRunning() {
        return this.running;
    }

    replacingState() {
        this.dispatchEvent(new ReplacingStateEvent());
    }

    go() {
        this.setMode(RunMode.running);
    }

    /** Runs one frame from a pause, then pauses again. */
    step() {
        this.setMode(RunMode.stepping);
    }

    stop(debug) {
        this.setMode(debug ? RunMode.debugging : RunMode.paused);
    }

    setMode(mode) {
        if (this.disposed) return;
        const wasPaused = this.isPaused();
        this.mode = mode;
        if (this.isPaused() !== wasPaused) this.dispatchEvent(new PauseEvent());
        // Debugging is announced once the machine has stopped, and anything else before it starts or stops.
        const debugging = mode === RunMode.debugging;
        if (!debugging) this.dispatchEvent(new RunModeEvent(mode));
        if (!this.wanted()) {
            if (this.running) this.halt();
        } else if (this.holds.size === 0) {
            this.start();
        } else {
            console.warn(
                `Emulator held by ${[...this.holds].map((hold) => hold.reason).join(", ")}; it runs when they let go`,
            );
        }
        if (debugging) this.dispatchEvent(new RunModeEvent(mode));
    }

    // A step is taken inside a pause, not out of it.
    isPaused() {
        return this.mode === RunMode.paused || this.mode === RunMode.stepping;
    }

    wanted() {
        return this.mode === RunMode.running || this.mode === RunMode.stepping;
    }

    /**
     * Holds the machine stopped until the returned function is called. Holds
     * nest, and letting go twice counts once. `reason` names the holder when a
     * go() has to wait, so a hold that is never released can be found.
     */
    hold(reason) {
        if (this.holds.size === 0 && this.running) this.halt();
        const hold = { reason };
        this.holds.add(hold);
        return () => {
            if (!this.holds.delete(hold)) return;
            if (this.holds.size === 0 && this.wanted()) this.start();
        };
    }

    start() {
        if (this.running) return;
        this.audioHandler.unmute();
        this.running = true;
        // Time spent stopped is not emulated, even when no tick fell in it.
        this.emulatedTo = 0;
        this.dispatchEvent(new RunningEvent());
        this.run();
    }

    halt() {
        this.running = false;
        this.dispatchEvent(new RunningEvent());
        this.processor.stop();
        this.audioHandler.mute();
    }

    run() {
        this.nextTickDue = 0;
        this.overran = false;
        this.scheduleTick(0);
        this.scheduleVsyncTick();
    }

    toggleFastAsPossible() {
        if (this.lockstep) {
            this.onNotice({ message: "Turbo is not available in a shared session.", title: "Turbo" });
            return;
        }
        this.fastAsPossible = !this.fastAsPossible;
        this.dispatchEvent(new TurboEvent());
        const [now, next] = this.fastAsPossible ? ["on", "off"] : ["off", "on"];
        this.onNotice({ message: `Turbo is ${now}. ${shortcutLabel("Alt-T")} turns it ${next}.`, title: "Turbo" });
    }

    /**
     * Hands the running of the machine to a shared session's lockstep
     * (src/lockstep.js), whose `execute(cycles)` stands in for the processor's, or
     * back with null. While it lasts the loop runs nothing only this machine would:
     * no speedy frame skip, no gamepad keys, and no pause in a hidden tab.
     */
    setLockstep(lockstep) {
        this.lockstep = lockstep;
        this.holdWhileHidden();
    }

    execute(cycles) {
        return this.lockstep ? this.lockstep.execute(cycles) : this.processor.execute(cycles);
    }

    // A user-blocking task runs ahead of rendering and ordinary timers, so a stuck
    // compositor does not hold the tick off too.
    scheduleTick(delayMs, priority = "user-blocking") {
        const token = (this.tickToken = {});
        const fire = () => {
            if (this.tickToken === token) this.tick();
        };
        if (window.scheduler?.postTask) window.scheduler.postTask(fire, { delay: delayMs, priority });
        else window.setTimeout(fire, delayMs);
    }

    // Booked from the previous due time, not from now, so the period averages
    // TickMs and a flyback lands at the same point of a tick every frame. A tick
    // a whole period late starts afresh rather than a burst of catch-up ticks.
    nextTickDelay(now) {
        if (now - this.nextTickDue > TickMs) this.nextTickDue = now;
        this.nextTickDue += TickMs;
        return this.nextTickDue - now;
    }

    scheduleVsyncTick() {
        const token = (this.vsyncToken = {});
        window.requestAnimationFrame((vsyncTime) => {
            if (this.vsyncToken !== token || !this.running) return;
            this.scheduleVsyncTick();
            this.vsyncTick(vsyncTime);
        });
    }

    // Emulates up to the vsync and presents at once, so a flyback is shown at the
    // first vsync after it; two share a refresh only if a timer tick reached the
    // next flyback before this callback ran.
    vsyncTick(vsyncTime) {
        // While speedy the timer ticks run flat out.
        if (this.emulatedTo !== 0 && !this.isSpeedy() && vsyncTime > this.emulatedTo) this.advance(vsyncTime, false);
        this.display.present(vsyncTime);
    }

    isSpeedy() {
        if (this.lockstep) return false;
        return this.fastAsPossible || (this.fastTape && this.processor.tapeInterface.motorOn);
    }

    /**
     * The emulated speed in MHz since the measurement last started afresh, or null before anything has run. Taking it
     * starts afresh once ten emulated seconds have gone into it, so a reader every few seconds sees a steady average.
     */
    takeVirtualMhz() {
        return this.virtualSpeed.take();
    }

    tick() {
        if (!this.running) {
            this.emulatedTo = 0;
            return;
        }
        const now = performance.now();
        const speedy = this.isSpeedy();
        this.display.setSpeedy(speedy);
        // Ticks longer than their period run back to back, which would leave the page no turn of its own.
        this.scheduleTick(speedy ? 0 : this.nextTickDelay(now), this.overran ? "user-visible" : "user-blocking");
        this.advance(now, speedy);
        this.overran = !speedy && performance.now() - now > TickMs;
    }

    advance(now, speedy) {
        // now can be a vsync timestamp, before this ran; the timings use start.
        const start = performance.now();
        const { processor, display, audioHandler } = this;
        if (!this.lockstep) this.gamepad.update(processor);
        this.dispatchEvent(new TickEvent());
        if (this.disposed) return;
        if (this.emulatedTo !== 0) {
            let cycles;
            if (!speedy) {
                const sinceLast = Math.max(0, now - this.emulatedTo);
                cycles = (sinceLast * this.clocksPerSecond) / 1000;
                cycles = Math.min(cycles, this.maxCyclesPerTick);
            } else {
                cycles = this.frameCycles;
            }
            cycles |= 0;
            try {
                if (!this.execute(cycles)) {
                    this.stop(true);
                }
                audioHandler.flushChipEvents();
                const end = performance.now();
                this.virtualSpeed.add(cycles, end - start);
                const paintMs = display.takePaintMs();
                let snapshotMs = 0;
                this.frameCycleCounter += cycles;
                this.rewindCycleCounter += cycles;
                const rewindDue = this.rewindCycleCounter >= this.rewindCaptureCycles;
                if (rewindDue || this.frameCycleCounter >= this.frameCycles) {
                    // A tick of several frames captures once, and leaves no backlog of frames behind it.
                    this.frameCycleCounter %= this.frameCycles;
                    this.dispatchEvent(new FrameCaptureEvent());
                    if (this.disposed) return;
                    if (rewindDue) {
                        this.rewindCycleCounter -= this.rewindCaptureCycles;
                        this.dispatchEvent(new RewindCaptureEvent());
                        if (this.disposed) return;
                    }
                    snapshotMs = performance.now() - end;
                }
                if (this.audioStatsNode)
                    this.logAudioDebugTick(
                        start,
                        cycles,
                        speedy ? 0 : start - this.lastEnd,
                        end - start,
                        paintMs,
                        snapshotMs,
                    );
            } catch (e) {
                this.stop(true);
                const loopError = new LoopErrorEvent(e);
                this.dispatchEvent(loopError);
                if (!loopError.defaultPrevented) throw e;
                return;
            }
            if (this.mode === RunMode.stepping) this.stop(false);
        }
        this.emulatedTo = Math.max(this.emulatedTo, now);
        this.lastEnd = performance.now();
    }

    // A change of audio buffer depth is taken by the picture, not the sound:
    // gaining lead emulates ahead at once; losing it moves `emulatedTo` forward
    // so the ticks emulate nothing until the queue has drained by that much.
    setEmulationLead(leadMs) {
        if (!this.running) return;
        const aheadMs = leadMs - this.emulationLeadMs;
        this.emulationLeadMs = leadMs;
        if (aheadMs > 0) {
            if (!this.execute((aheadMs * this.clocksPerSecond) / 1000)) this.stop(true);
            this.audioHandler.flushChipEvents();
        } else if (this.emulatedTo !== 0) {
            this.emulatedTo -= aheadMs;
        }
    }

    holdWhileHidden() {
        const { processor } = this;
        const motorOn = processor.tapeInterface.motorOn || processor.fdc.motorOn[0] || processor.fdc.motorOn[1];
        const loading = this.loadWhileHidden && motorOn;
        const holdWanted = document.visibilityState === "hidden" && !this.lockstep && !loading;
        if (holdWanted && !this.resumeOnVisible) {
            this.resumeOnVisible = this.hold("the hidden tab");
        } else if (!holdWanted && this.resumeOnVisible) {
            this.resumeOnVisible();
            this.resumeOnVisible = null;
        }
    }

    logAudioDebugTick(now, cycles, idleMs, executeMs, paintMs, snapshotMs) {
        const log = this.audioDebugLog;
        if (log.start === 0) log.start = now;
        log.ticks++;
        log.cycles += cycles;
        log.maxIdle = Math.max(log.maxIdle, idleMs);
        log.maxExecute = Math.max(log.maxExecute, executeMs);
        log.maxPaint = Math.max(log.maxPaint, paintMs);
        log.maxSnapshot = Math.max(log.maxSnapshot, snapshotMs);
        if (now - log.start < AudioDebugLogIntervalMs) return;
        const audio = this.audioHandler.takeEventCounts();
        const present = this.display.takePresentMs();
        const leadMin = Number.isFinite(audio.leadMinMs) ? `${audio.leadMinMs.toFixed(1)}ms` : "(no stats)";
        if (
            log.maxIdle > AudioDebugSlowTickMs ||
            log.maxExecute > AudioDebugSlowTickMs ||
            present > AudioDebugSlowPresentMs ||
            audio.stall ||
            audio.skip
        ) {
            console.log(
                `${(now / 1000).toFixed(0)}s: ${log.ticks} ticks emulating ${((1000 * log.cycles) / this.clocksPerSecond).toFixed(0)}ms, ` +
                    `idle max ${log.maxIdle.toFixed(0)}ms, ` +
                    `execute max ${log.maxExecute.toFixed(0)}ms (paint ${log.maxPaint.toFixed(1)}ms), ` +
                    `present max ${present.toFixed(0)}ms, snapshot ${log.maxSnapshot.toFixed(1)}ms; ` +
                    `audio lead min ${leadMin}, stalls ${audio.stall}, skipped ${audio.skip.toFixed(0)}ms`,
            );
        }
        log.start = now;
        log.ticks = log.cycles = log.maxIdle = log.maxExecute = log.maxPaint = log.maxSnapshot = 0;
    }

    benchmarkCpu(numCycles) {
        this._timeCycles("cycles", numCycles, (cycles) => this.processor.execute(cycles));
    }

    benchmarkVideo(numCycles) {
        this._timeCycles("video cycles", numCycles, (cycles) => this.display.video.polltime(cycles));
    }

    _timeCycles(label, numCycles, run) {
        numCycles = numCycles || DefaultBenchmarkCycles;
        const oldFS = this.display.frameSkip;
        this.display.frameSkip = BenchmarkFrameSkip;
        const startTime = performance.now();
        run(numCycles);
        const msTaken = performance.now() - startTime;
        this.display.frameSkip = oldFS;
        console.log(`Took ${msTaken}ms to execute ${numCycles} ${label}`);
        console.log(`Virtual ${(numCycles / msTaken / 1000).toFixed(2)}MHz`);
    }

    profileCpu(arg) {
        console.profile("CPU");
        this.benchmarkCpu(arg);
        console.profileEnd();
    }

    profileVideo(arg) {
        console.profile("Video");
        this.benchmarkVideo(arg);
        console.profileEnd();
    }
}
