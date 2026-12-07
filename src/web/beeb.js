import { resetFromHost } from "../replay.js";
import { assertSnapshotFits, createSnapshot, machineMismatch, restoreSnapshot, snapshotMedia } from "../snapshot.js";
import { LoadSD } from "../mmc.js";
import { loadData } from "../loader.js";
import { Boot } from "./autoboot.js";
import { describeRef } from "./media-catalogue.js";
import { reloadSnapshotMedia } from "./snapshot-media.js";
import { LoopErrorEvent, TickEvent } from "./emulation-loop.js";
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
        // A shared session's input keeps no keys of its own to clear, so the facet lets go of its own by name.
        this._held = new Set();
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
        if (this._destroyed || this.typing) return;
        this._held.add(key);
        this._keyboard.input.keyDown(key, shift);
    }

    keyUp(key) {
        if (this._destroyed) return;
        this._held.delete(key);
        this._keyboard.input.keyUp(key);
    }

    /** Lets go of every key, and drops any typing still to come. */
    releaseAll() {
        if (this._destroyed) return;
        this._keyboard.cancelPaste();
        for (const key of this._held) this._keyboard.input.keyUp(key);
        this._held.clear();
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
        media,
        autoBoot,
        audioHandler,
        keyboard,
        keyTarget,
        onLoadFailure,
        dispose,
    }) {
        super();
        this._errorListenerWrappers = new WeakMap();
        this._lifetime = new AbortController();
        this._release = dispose;
        this._keyTarget = keyTarget;
        this.keyboard = new BeebKeyboard({ keyboard, autoBoot, lifetime: this._lifetime });
        this.machine = machine;
        this.processor = processor;
        this.model = model;
        this.media = media;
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
        const { signal } = this._lifetime;
        return new Promise((resolve, reject) => {
            signal.throwIfAborted();
            const onAbort = () => reject(signal.reason);
            signal.addEventListener("abort", onAbort, { once: true });
            const settle = (then) => (value) => {
                signal.removeEventListener("abort", onAbort);
                then(value);
            };
            promise.then(settle(resolve), settle(reject));
        });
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
        const { processor, onLoadFailure, autoBoot } = this;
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
        const { slots } = this.media;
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
                    autoBoot.insertBasic(
                        (async () => {
                            const data = await loadData(loadBasic);
                            return String.fromCharCode.apply(null, data);
                        })(),
                        basicNeedsRun,
                    ),
                ),
            );
        }

        if (embedBasic) {
            await this._unlessDestroyed(
                startImageLoad("the BASIC program from the URL", () =>
                    autoBoot.insertBasic(Promise.resolve(embedBasic), true),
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
        return createSnapshot(this.processor, this.model, snapshotMedia(this.media.slots.driveSlots));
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
            const { media, model, processor } = this;
            await this._unlessDestroyed(reloadSnapshotMedia({ media, model, fdc: processor.fdc }, snapshot.media));
            await this.replaceState(() => restoreSnapshot(processor, model, snapshot));
        } finally {
            resume();
        }
    }

    /**
     * Replaces the machine's state by `apply()`, telling everything that kept what came before (the debugger's run
     * to a stop, the rewind history, the slots' view of the drives' pitch and the recorder's latch) and stopping in the debugger if the new state
     * was saved stopped there.
     */
    async replaceState(apply) {
        this.loop.replacingState();
        await apply();
        this.media.slots.restored();
        if (this.processor.debugInstruction.stopped) this.loop.stop(true);
    }

    /**
     * Runs the machine and its sound. Call this from a click or key handler: browsers block sound until the user
     * interacts with the page.
     */
    start() {
        if (this.destroyed) return;
        this.loop.go();
        this.audioHandler.tryResume();
    }

    pause() {
        this.loop.stop(false);
    }

    /** Gives the machine the keys, when they are listened for on an element, and resumes its sound. */
    focus() {
        if (this.destroyed) return;
        const target = this._keyTarget;
        if (target instanceof Element && target !== document.body)
            target.focus({ preventScroll: true, focusVisible: false });
        else if (document.activeElement !== document.body) document.activeElement?.blur();
        this.audioHandler.tryResume();
    }

    /** BREAK, or power off and on again when `hard`. */
    reset({ hard = false } = {}) {
        if (this.destroyed) return;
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
