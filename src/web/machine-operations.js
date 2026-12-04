import { resetFromHost } from "../replay.js";
import { LoadSD } from "../mmc.js";
import { loadData } from "../loader.js";
import { Boot } from "./autoboot.js";
import { describeRef } from "./media-catalogue.js";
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

const sameLights = (a, b) => a.size === b.size && [...a].every((light) => b.has(light));

/**
 * What is done to the running machine as a whole, by the page or an embedder, with its events. `lights` is the Set
 * of lights on, of those in `fittedLights`, and a LightsEvent says when it changes.
 */
export class MachineOperations extends EventTarget {
    constructor({ machine, processor, model, loop, media, autoBoot, audioHandler, onLoadFailure }) {
        super();
        this.machine = machine;
        this.processor = processor;
        this.model = model;
        this.media = media;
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
        await Promise.all([this.audioHandler.initialise(), processor.initialise()]);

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
