import { resetFromHost } from "../replay.js";
import { createSnapshot, hasCoProcessor, isSameModel, restoreSnapshot, snapshotMedia } from "../snapshot.js";
import { LoadSD } from "../mmc.js";
import { loadData } from "../loader.js";
import { Boot } from "./autoboot.js";
import { describeRef } from "./media-catalogue.js";
import { reloadSnapshotMedia } from "./snapshot-media.js";
import { TickEvent } from "./emulation-loop.js";
import { fittedLights, litLights, LightsEvent } from "./lights.js";

/** The machine was reset: `hard` for power on, after which it has no past to go back to. */
export class ResetEvent extends Event {
    static type = "machine-reset";

    constructor(hard) {
        super(ResetEvent.type);
        this.hard = hard;
    }
}

/** The processor is initialised, its ROMs in, before `start` has the audio ready or loads any media. */
export class InitialisedEvent extends Event {
    static type = "machine-initialised";

    constructor() {
        super(InitialisedEvent.type);
    }
}

const sameLights = (a, b) => a.size === b.size && [...a].every((light) => b.has(light));

/**
 * What is done to the running machine as a whole, by the page or an embedder, with its events. `lights` is the Set
 * of lights on, of those in `fittedLights`, and a LightsEvent says when it changes.
 */
/** Media named to the machine that could not be loaded; a failed load into a slot is also a MediaLoadEvent. */
export class LoadFailureEvent extends Event {
    static type = "load-failure";

    constructor({ description, error }) {
        super(LoadFailureEvent.type);
        /** @type {string} */
        this.description = description;
        /** @type {unknown} */
        this.error = error;
    }
}

export class MachineOperations extends EventTarget {
    constructor({ machine, processor, model, loop, media, autoBoot, audioHandler, onLoadFailure }) {
        super();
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
    }

    /**
     * Initialises the machine and starts every image `media` names, each reporting its own failure without stopping
     * the start (#808). A BASIC program is in place for when the OS goes idle by the time it resolves.
     */
    async start({
        discImage,
        discImageInUrl = true,
        secondDiscImage,
        tape,
        mmcImage,
        loadBasic,
        embedBasic,
        basicNeedsRun,
    } = {}) {
        const { processor, onLoadFailure, autoBoot } = this;
        await Promise.all([
            this.audioHandler.initialise(),
            processor.initialise().then(() => this.dispatchEvent(new InitialisedEvent())),
        ]);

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
            startImageLoad(`MMC image ${mmcImage}`, async () => processor.atommc.SetMMCData(await LoadSD(mmcImage)));
        }

        if (loadBasic) {
            await startImageLoad(`BASIC program ${loadBasic}`, () =>
                autoBoot.insertBasic(
                    (async () => {
                        const data = await loadData(loadBasic);
                        return String.fromCharCode.apply(null, data);
                    })(),
                    basicNeedsRun,
                ),
            );
        }

        if (embedBasic) {
            await startImageLoad("the BASIC program from the URL", () =>
                autoBoot.insertBasic(Promise.resolve(embedBasic), true),
            );
        }

        return Promise.all(imageLoads);
    }

    /** Boots the started machine as `boot`, a Boot, typing `text` for Boot.type. */
    boot(boot, { text = "" } = {}) {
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
    snapshot() {
        return createSnapshot(this.processor, this.model, snapshotMedia(this.media.slots.driveSlots));
    }

    /** Whether `snapshot` was taken of a machine like this one; one that is not needs the page built for it. */
    fits(snapshot) {
        return isSameModel(snapshot.model, this.model.name) && hasCoProcessor(snapshot) === this.processor.hasTube;
    }

    /**
     * Puts the machine back as `snapshot` had it, the discs it names first, so that its own changes to them go over
     * the discs they were made to. A disc that cannot be put back throws before the machine's state is touched.
     */
    async restore(snapshot) {
        const resume = this.loop.hold("restoring state");
        try {
            const { media, model, processor } = this;
            await reloadSnapshotMedia({ media, model, fdc: processor.fdc }, snapshot.media);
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

    /** BREAK, or power off and on again when `hard`. */
    reset(hard) {
        resetFromHost(this.processor, hard);
        this.dispatchEvent(new ResetEvent(hard));
    }

    _followLights() {
        const lit = litLights(this.processor, this.fittedLights);
        if (sameLights(lit, this.lights)) return;
        this.lights = lit;
        this.dispatchEvent(new LightsEvent(lit));
    }
}
