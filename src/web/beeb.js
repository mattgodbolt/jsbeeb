import { FramesPerSecond } from "../emulation-tick.js";
import { savedDisc } from "../fdc.js";
import { cycleCount } from "../lockstep.js";
import { MachineDebug, MachineMemory, registersOf, setRegistersOf, videoStateOf } from "../machine-facets.js";
import { resetFromHost } from "../replay.js";
import {
    assertSnapshotFits,
    createSnapshot,
    machineMismatch,
    restoreSnapshot,
    snapshotFromFile,
    snapshotMedia,
    snapshotToFile,
} from "../snapshot.js";
import { LoadSD } from "../mmc.js";
import { loadData } from "../loader.js";
import { Boot } from "./autoboot.js";
import { describeRef } from "./media-catalogue.js";
import { LoadResult, unlessAborted } from "./media-slots.js";
import { reloadSnapshotMedia } from "./snapshot-media.js";
import { LoopErrorEvent, TickEvent } from "./emulation-loop.js";
import { clearFocusForKeys, keysOnPage } from "./keyboard-setup.js";
import { fittedLights, litLights, LightsEvent } from "./lights.js";

/** The machine was reset: `hard` for power on, after which it has no past to go back to. */
export class ResetEvent extends Event {
    static type = "reset";

    constructor(hard) {
        super(ResetEvent.type);
        this.hard = hard;
    }
}

/** The processor is initialised, its ROMs in, before `initialise` has the audio ready or loads any media. */
export class InitialisedEvent extends Event {
    static type = "machine-initialised";

    constructor() {
        super(InitialisedEvent.type);
    }
}

/** The emulator threw an exception while running the machine, which is now stopped in the debugger. */
export class MachineErrorEvent extends Event {
    static type = "error";

    /** @param {unknown} error */
    constructor(error) {
        super(MachineErrorEvent.type);
        /** @type {unknown} the exception */
        this.error = error;
    }
}

// MachineErrorEvents that at least one listener received. If an event is not in this set after it is dispatched, the
// loop rethrows its exception and the browser reports an uncaught error.
const handledErrors = new WeakSet();

/** The machine's keyboard, as docs/embedding.md describes the `keyboard` facet. */
class BeebKeyboard {
    constructor({ keyboard, autoBoot, lifetime }) {
        this._keyboard = keyboard;
        this._autoBoot = autoBoot;
        this._lifetime = lifetime;
    }

    /**
     * Types `text` as a paste does. Resolves when the last key is up; rejects with an AbortError when cancelled,
     * overtaken by more typing, cut off by a reset or a restore, or when the machine is destroyed.
     */
    async type(text) {
        this._lifetime.signal.throwIfAborted();
        return this._keyboard.sendRawKeyboard(this._autoBoot.stringToMachineKeys(text), true);
    }

    get _destroyed() {
        return this._lifetime.signal.aborted;
    }

    /**
     * Presses a key as the layout's key map names it: by its `KeyboardEvent.code`, except that in the natural layout
     * a key that types a character is named by that character, as the page's keys are. Dropped while typing.
     */
    keyDown(key, shift = false) {
        if (!this._destroyed) this._keyboard.pressMachineKey(key, shift);
    }

    keyUp(key) {
        if (!this._destroyed) this._keyboard.releaseMachineKey(key);
    }

    /** Holds BREAK down, or with false lets it go. */
    setBreak(down) {
        if (!this._destroyed) this._keyboard.setMachineBreak(down);
    }

    /** Lets go of every key, and drops any typing still to come. */
    releaseAll() {
        if (this._destroyed) return;
        this._keyboard.cancelPaste();
        this._keyboard.clearKeys();
    }

    get typing() {
        return this._keyboard.isPasting;
    }

    cancelTyping() {
        if (!this._destroyed) this._keyboard.cancelPaste();
    }

    /** A KeyLayout. */
    get layout() {
        return this._keyboard.keyLayout;
    }

    set layout(layout) {
        if (!this._destroyed) this._keyboard.setKeyLayout(layout);
    }
}

const ApiEntry = "api";

/** What is in the machine's drives and deck, as docs/embedding.md describes the `media` facet. */
class BeebMedia {
    constructor({ loader, fdc, autoBoot, lifetime }) {
        this._loader = loader;
        this._fdc = fdc;
        this._autoBoot = autoBoot;
        this._lifetime = lifetime;
    }

    /**
     * Loads a disc from a reference a link takes, or `{ name, bytes }` with the bytes an ArrayBuffer or Uint8Array.
     * Rejects when it fails, with an AbortError when a later load into the drive or `destroy()` overtakes it, and
     * tells no `mediaerror` listener.
     * @returns {Promise<{ name: string, ref: string }>}
     */
    async loadDisc(source, { drive = 0 } = {}) {
        this._lifetime.signal.throwIfAborted();
        return this._load(this._drive(drive), "disc", source);
    }

    /** As `loadDisc`, into the deck. */
    async loadTape(source) {
        return this._load(this._loader.slots.deck, "tape", source);
    }

    /**
     * The disc in `drive` with what the machine has written, as an SSD or DSD for `loadDisc`, or null if it is empty.
     * Throws if a sector will not fit one, which includes a sector the machine is part way through writing; between
     * sectors, a file may be only partly there.
     * @returns {{ name: string, bytes: Uint8Array } | null}
     */
    saveDisc(drive = 0) {
        const { disc } = this._fdc.drives[this._drive(drive).index];
        return disc ? savedDisc(disc) : null;
    }

    ejectDisc(drive = 0) {
        if (!this._lifetime.signal.aborted) this._loader.slots.eject(this._drive(drive));
    }

    _drive(index) {
        const slot = this._loader.slots.drive(index);
        if (!slot || !this._loader.model.hasDiscDrives) throw new RangeError(`This machine has no drive ${index}`);
        return slot;
    }

    ejectTape() {
        if (!this._lifetime.signal.aborted) this._loader.slots.eject(this._loader.slots.deck);
    }

    /**
     * Puts a BASIC program, `{ text }` or a reference (`{ ref }` or the bare string), into memory once the OS is
     * idle, and with `run` runs it.
     */
    async loadBasic(source, { run = false } = {}) {
        const { signal } = this._lifetime;
        signal.throwIfAborted();
        const ref = typeof source === "string" ? source : source.ref;
        const text =
            ref === undefined
                ? source.text
                : String.fromCharCode.apply(null, await unlessAborted(loadData(ref), signal));
        await unlessAborted(this._autoBoot.insertBasic(Promise.resolve(text), run), signal);
    }

    async _load(slot, kind, source) {
        const { signal } = this._lifetime;
        signal.throwIfAborted();
        const loader = this._loader;
        const { slots } = loader;
        const fromBytes = typeof source !== "string";
        const descriptor = fromBytes
            ? { ...describeRef(source.name, kind), ref: undefined, source: "session" }
            : describeRef(source, kind);
        let name = descriptor.title;
        // A copy, so that a caller who reuses its buffer leaves this disc, and the file kept for it, as they were.
        const bytes = fromBytes
            ? new Uint8Array(source.bytes instanceof ArrayBuffer ? source.bytes.slice(0) : source.bytes)
            : null;
        const fetch = !fromBytes
            ? undefined
            : async () => {
                  const made = await loader.mediaFromFile(source.name, bytes, slot.index, kind);
                  name = made.name;
                  return made;
              };
        const { result, ref = descriptor.ref, error } = await slots.attempt(slot, descriptor, { fetch, awaited: true });
        slots.reportLoad({ slot, entry: ApiEntry, ref, source: descriptor.source, result, error });
        signal.throwIfAborted();
        if (result === LoadResult.failed) throw error;
        if (result === LoadResult.overtaken)
            throw new DOMException(`${slot.name} was changed while ${name} was loading`, "AbortError");
        if (result === LoadResult.nothing) throw new Error(`${name} gave nothing to load`);
        return { name, ref };
    }
}

const sameLights = (a, b) => a.size === b.size && [...a].every((light) => b.has(light));

/** Media named to the machine that could not be loaded; a failed load into a slot is also a MediaLoadEvent. */
export class LoadFailureEvent extends Event {
    static type = "mediaerror";

    constructor({ description, error }) {
        super(LoadFailureEvent.type);
        /** @type {string} */
        this.description = description;
        /** @type {unknown} */
        this.error = error;
    }
}

/** `beeb.video`: the picture, and the chips that make it. */
class BeebVideo {
    constructor(display, processor) {
        this._display = display;
        this._processor = processor;
    }

    /** The frame hook docs/embedding.md describes. */
    onFrame(callback) {
        return this._display.onFrame(callback);
    }

    /**
     * `{ left, top, right, bottom }`, the framebuffer pixels left off each side of the picture and the canvas, as
     * `display.crop` first had it. Set from `onFrame`, it applies to the frame just told of.
     */
    get crop() {
        return this._display.crop;
    }

    set crop(crop) {
        this._display.crop = crop;
    }

    /** The video chips' registers, as videoStateOf gives them, or null on an Atom. */
    state() {
        return videoStateOf(this._processor);
    }

    /**
     * Shows the frame being drawn down to the beam, marked with a dot, with the last whole frame below it, for a paused
     * machine. The next whole frame, or `showWholeFrame()`, takes it off.
     */
    paintToBeam() {
        this._processor.video.debugPaint();
    }

    /** Shows the last whole frame again after `paintToBeam()`. */
    showWholeFrame() {
        this._display.showWholeFrame();
    }
}

/** `beeb.sound`. */
class BeebSound {
    constructor(audioHandler) {
        this._audioHandler = audioHandler;
    }

    /**
     * Whether the machine is silent; it runs the same. One built with the `sound.muted` option makes no audio at all, so
     * is always muted.
     */
    get muted() {
        return this._audioHandler.mutedByPage || !this._audioHandler.audio;
    }

    set muted(muted) {
        this._audioHandler.setMutedByPage(muted);
    }
}

/**
 * A BBC Micro on the page, as the site and an embedder drive it: what is done to the machine as a whole, and its
 * events. `lights` is the Set of lights on, of those in `fittedLights`, and a LightsEvent says when it changes.
 */
export class Beeb extends EventTarget {
    constructor({
        machine,
        processor,
        model,
        loop,
        loader,
        autoBoot,
        audioHandler,
        keyboard,
        keyTarget,
        display,
        printer,
        onLoadFailure,
        dispose,
    }) {
        super();
        this._errorListenerWrappers = new WeakMap();
        this._lifetime = new AbortController();
        this._release = dispose;
        this._keyTarget = keyTarget;
        this.keyboard = new BeebKeyboard({ keyboard, autoBoot, lifetime: this._lifetime });
        this.media = new BeebMedia({ loader, fdc: processor.fdc, autoBoot, lifetime: this._lifetime });
        this._display = display;
        this._runCut = false;
        this.memory = new MachineMemory(processor);
        this.debug = new MachineDebug(processor, this.memory);
        this.video = new BeebVideo(display, processor);
        this.sound = new BeebSound(audioHandler);
        this.printer = printer;
        this.machine = machine;
        this.processor = processor;
        this.model = model;
        this.loader = loader;
        this.loop = loop;
        this.autoBoot = autoBoot;
        this.audioHandler = audioHandler;
        this.onLoadFailure = onLoadFailure;
        this.fittedLights = fittedLights(model, processor);
        this.lights = new Set();
        loop.addEventListener(TickEvent.type, () => this._followLights());
        loop.addEventListener(LoopErrorEvent.type, (loopError) => {
            const event = new MachineErrorEvent(loopError.error);
            this.dispatchEvent(event);
            if (handledErrors.has(event)) loopError.preventDefault();
        });
    }

    addEventListener(type, listener, options) {
        super.addEventListener(
            type,
            type === MachineErrorEvent.type ? this._markingHandled(listener) : listener,
            options,
        );
    }

    removeEventListener(type, listener, options) {
        super.removeEventListener(
            type,
            type === MachineErrorEvent.type ? this._markingHandled(listener) : listener,
            options,
        );
    }

    /**
     * Wraps an `error` listener so that each event it receives is marked as handled. A listener always gets the same
     * wrapper, so that removeEventListener can find it.
     */
    _markingHandled(listener) {
        if (!listener) return listener;
        let wrapper = this._errorListenerWrappers.get(listener);
        if (!wrapper) {
            wrapper = function (event) {
                handledErrors.add(event);
                return typeof listener === "function" ? listener.call(this, event) : listener.handleEvent(event);
            };
            this._errorListenerWrappers.set(listener, wrapper);
        }
        return wrapper;
    }

    get destroyed() {
        return this._lifetime.signal.aborted;
    }

    /** Settles as `promise` does, or rejects with an AbortError if the machine is destroyed first. */
    _unlessDestroyed(promise) {
        return unlessAborted(promise, this._lifetime.signal);
    }

    /**
     * Initialises the machine and loads every image `media` names, each reporting its own failure without stopping
     * the rest (#808). A BASIC program is in place for when the OS goes idle by the time it resolves.
     */
    async initialise({
        discImage,
        discImageInUrl = true,
        secondDiscImage,
        tape,
        mmcImage,
        loadBasic,
        embedBasic,
        basicNeedsRun,
    } = {}) {
        this._lifetime.signal.throwIfAborted();
        const { processor, onLoadFailure } = this;
        await this._unlessDestroyed(
            Promise.all([
                this.audioHandler.initialise(),
                processor.initialise().then(() => {
                    if (!this.destroyed) this.dispatchEvent(new InitialisedEvent());
                }),
            ]),
        );

        // Wire up the composite RS-423 handler now that the touchscreen exists.
        this.machine.setupRs423Handler();

        // Ideally would start the loads first. But their completion needs the FDC from the processor
        const imageLoads = [];

        function startImageLoad(description, load) {
            const loading = (async () => {
                try {
                    await load();
                } catch (error) {
                    onLoadFailure(description, error);
                }
            })();
            imageLoads.push(loading);
            return loading;
        }

        // The slots report their own failures; the page's default disc is not named in the URL.
        const { slots } = this.loader;
        if (discImage)
            startImageLoad(`disc ${discImage}`, () =>
                slots.load(slots.drive(0), describeRef(discImage, "disc"), {
                    inUrl: discImageInUrl,
                    recent: false,
                    entry: discImageInUrl ? "url" : "default",
                }),
            );
        if (secondDiscImage)
            startImageLoad(`disc ${secondDiscImage}`, () =>
                slots.load(slots.drive(1), describeRef(secondDiscImage, "disc"), { recent: false, entry: "url" }),
            );
        if (tape)
            startImageLoad(`tape ${tape}`, () =>
                slots.load(slots.deck, describeRef(tape, "tape"), { recent: false, entry: "url" }),
            );

        if (mmcImage && this.model.isAtom) {
            startImageLoad(`MMC image ${mmcImage}`, async () => {
                const data = await LoadSD(mmcImage);
                if (!this.destroyed) processor.atommc.SetMMCData(data);
            });
        }

        if (loadBasic) {
            await this._unlessDestroyed(
                startImageLoad(`BASIC program ${loadBasic}`, () =>
                    this.media.loadBasic(loadBasic, { run: basicNeedsRun }),
                ),
            );
        }

        if (embedBasic) {
            await this._unlessDestroyed(
                startImageLoad("the BASIC program from the URL", () =>
                    this.media.loadBasic({ text: embedBasic }, { run: true }),
                ),
            );
        }

        return this._unlessDestroyed(Promise.all(imageLoads));
    }

    /** Boots the initialised machine as `boot`, a Boot, typing `text` for Boot.type. */
    boot(boot, { text = "" } = {}) {
        if (this.destroyed) return;
        const { autoBoot } = this;
        switch (boot) {
            case Boot.none:
                break;
            case Boot.disc:
                autoBoot.boot();
                break;
            case Boot.tapeChain:
                autoBoot.chainTape();
                break;
            case Boot.tapeRun:
                autoBoot.runTape();
                break;
            case Boot.type:
                autoBoot.type(text);
                break;
            default:
                throw new Error(`Unknown boot: ${boot}`);
        }
    }

    /** The machine's state now, with what puts its discs back, as `createSnapshot` gives it. */
    saveSnapshot() {
        return createSnapshot(this.processor, this.model, snapshotMedia(this.loader.slots.driveSlots));
    }

    /** Whether `snapshot` was taken of a machine like this one; one that is not needs the page built for it. */
    fits(snapshot) {
        return machineMismatch(this.processor, this.model, snapshot) === null;
    }

    /**
     * Restores `snapshot`. Its discs are put in the drives first, because the snapshot's changes to them are applied
     * on top. Rejects without changing anything if the snapshot is from a different kind of machine. If a disc is
     * missing or has changed since the snapshot was saved, it rejects before restoring any state, though an earlier
     * drive may already have its new disc.
     */
    async loadSnapshot(snapshot) {
        this._lifetime.signal.throwIfAborted();
        assertSnapshotFits(this.processor, this.model, snapshot);
        const resume = this.loop.hold("restoring state");
        try {
            const { loader, model, processor } = this;
            await this._unlessDestroyed(
                reloadSnapshotMedia({ media: loader, model, fdc: processor.fdc }, snapshot.media),
            );
            await this.replaceState(() => restoreSnapshot(processor, model, snapshot));
        } finally {
            resume();
        }
    }

    /**
     * The bytes of a save file, as the page's Save state writes: `saveSnapshot()`'s object as gzipped JSON, which a page
     * can store or send.
     * @returns {Promise<Uint8Array>}
     */
    saveSnapshotFile() {
        return snapshotToFile(this.saveSnapshot());
    }

    /**
     * Restores a save file from `saveSnapshotFile()`, the page or a `MachineSession`, as `loadSnapshot()` does.
     * @param {Uint8Array | ArrayBuffer} bytes the file, gzipped or plain JSON
     */
    async loadSnapshotFile(bytes) {
        await this.loadSnapshot(await snapshotFromFile(bytes));
    }

    /**
     * Replaces the machine's state by `apply()`, telling everything that kept what came before (the debugger's run
     * to a stop, the rewind history, the slots' view of the drives' pitch and the recorder's latch) and stopping in the debugger if the new state
     * was saved stopped there.
     */
    async replaceState(apply) {
        this.keyboard.cancelTyping();
        this.loop.replacingState();
        await apply();
        this.loader.slots.restored();
        if (this.processor.debugInstruction.stopped) this.loop.stop(true);
    }

    /**
     * Runs the machine and its sound. Call this from a click or key handler: browsers block sound until the user
     * interacts with the page.
     */
    start() {
        if (this.destroyed) return;
        this._runCut = true;
        this.loop.go();
        this.audioHandler.tryResume();
    }

    pause() {
        this._runCut = true;
        this.loop.stop(false);
    }

    /** Whether it is started, rather than paused or stopped by a breakpoint or an error. A hidden page still counts. */
    get running() {
        return !this.destroyed && this.loop.wanted();
    }

    /**
     * Runs a paused machine for `cycles` of its time as fast as it will go, silently, and leaves it paused. It takes the
     * page's thread until it is done. `completed` is false if it was cut short: by a breakpoint, or by a listener or
     * frame hook calling `start()`, `pause()` or `destroy()`. Rejects if the emulator throws.
     * @returns {Promise<{cyclesRun: number, completed: boolean}>}
     */
    async run(cycles) {
        this._lifetime.signal.throwIfAborted();
        if (this.running) throw new Error("run() needs the machine paused");
        const { processor } = this;
        // The sound is on until the first pause, even of a machine not yet started.
        this.audioHandler.mute();
        const from = this.cycles;
        const step = this.model.cyclesPerSecond / FramesPerSecond;
        this._runCut = false;
        // execute() adds to what is left of the last run, which one stopped short leaves some of.
        const dropLeftover = () => (processor.targetCycles = processor.currentCycles);
        dropLeftover();
        let completed = true;
        try {
            for (let left = cycles; left > 0 && completed; left -= step)
                completed = processor.execute(Math.min(left, step)) && !this._runCut;
        } finally {
            dropLeftover();
        }
        if (!this.destroyed) this._followLights();
        return { cyclesRun: this.cycles - from, completed };
    }

    /** The emulated cycles since power-on. */
    get cycles() {
        return cycleCount(this.processor);
    }

    /** The processor's registers, `{ pc, a, x, y, s, p }`, `p` being the flags as a byte. */
    registers() {
        return registersOf(this.processor);
    }

    /** Sets those of the registers that `values` has. */
    setRegisters(values) {
        setRegistersOf(this.processor, values);
    }

    /**
     * A PNG Blob of the last whole frame, 1024 by 625, or with `displayed` the 6845's displayed area of it (the whole
     * frame on a machine or frame without one).
     */
    async screenshot({ displayed = false } = {}) {
        this._lifetime.signal.throwIfAborted();
        return this._unlessDestroyed(this._display.screenshot({ displayed }));
    }

    /** Gives the machine the keys as a click on its screen does, and resumes its sound. */
    focus() {
        if (this.destroyed) return;
        const target = this._keyTarget;
        window.focus();
        if (!keysOnPage(target)) target.focus({ preventScroll: true, focusVisible: false });
        clearFocusForKeys(target);
        this.audioHandler.tryResume();
    }

    /** BREAK, or power off and on again when `hard`. */
    reset({ hard = false } = {}) {
        if (this.destroyed) return;
        this.keyboard.cancelTyping();
        resetFromHost(this.processor, hard);
        this.dispatchEvent(new ResetEvent(hard));
    }

    /**
     * Stops the machine permanently and releases everything it uses on the page (buildMachine lists what). An
     * unfinished `initialise` or `loadSnapshot` rejects with an AbortError, and does not go on to load media or
     * restore state. Calling it again does nothing.
     */
    destroy() {
        if (this.destroyed) return;
        this._runCut = true;
        this._lifetime.abort(new DOMException("The machine was destroyed", "AbortError"));
        this._release();
    }

    _followLights() {
        const lit = litLights(this.processor, this.fittedLights);
        if (sameLights(lit, this.lights)) return;
        this.lights = lit;
        this.dispatchEvent(new LightsEvent(lit));
    }
}
