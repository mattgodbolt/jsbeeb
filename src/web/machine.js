import { cmosFor, machineSpec } from "../machine-spec.js";
import { describeRef } from "./media-catalogue.js";
import { localStoragePersistence } from "../cmos.js";
import { EepromStorageFormat } from "../pcd8572.js";
import { Econet } from "../econet.js";
import { LoadSD } from "../mmc.js";
import { tubeModelFor } from "../models.js";
import { loadData } from "../loader.js";
import { errorText, NoticeEvent } from "../notice.js";

/** The fittings the settings ask for that their model can take, as the CPU wants them handed over. */
export function fittingsFor({ model, coProcessor, hasMusic5000, hasTeletextAdaptor, hasMidiInterface }) {
    return {
        tube: coProcessor && model.takesCoProcessor ? tubeModelFor(model) : null,
        hasMusic5000: hasMusic5000 && model.has1MHzBus,
        hasTeletextAdaptor: hasTeletextAdaptor && model.has1MHzBus,
        hasMidiInterface: hasMidiInterface && model.has1MHzBus,
    };
}

/**
 * The machine's fittings as the CPU wants them handed over. Pure, so the bank
 * and flag decisions are testable on their own.
 */
export function buildEmulationConfig({
    settings,
    parsedQuery,
    keyLayout,
    cpuMultiplier,
    extraRoms,
    bankRoms,
    userPort,
    printer,
    vdfsStore,
    midiOutput,
}) {
    return machineSpec({
        keyLayout,
        cpuMultiplier,
        tubeCpuMultiplier: settings.tubeCpuMultiplier,
        videoCyclesBatch: parsedQuery.videoCyclesBatch,
        ...fittingsFor(settings),
        hasAmxMouse: settings.hasAmxMouse,
        vdfsStore,
        midiAddress: settings.midiAddress,
        midiInterrupt: settings.midiInterrupt,
        midiOutput,
        bankRoms,
        extraRoms,
        userPort,
        printerPort: printer,
        getGamepads: function () {
            // Gamepads are only available in secure contexts. If e.g. loading from http:// urls they aren't there.
            return navigator.getGamepads ? navigator.getGamepads() : [];
        },
    });
}

/**
 * The emulated machine itself: the processor with everything bolted to it, and its start-up. The CMOS is kept in the
 * storage `cmosStorage()` gives. What it has to say goes to `onNotice`, and an image that fails to load to
 * `onLoadFailure(description, error)`.
 */
export class Machine {
    constructor({
        model,
        settings,
        parsedQuery,
        keyLayout,
        cpuMultiplier,
        extraRoms,
        bankRoms,
        stationId,
        userPort,
        printer,
        vdfsStore = null,
        speechOutput,
        midiOutput,
        video,
        audioHandler,
        dbgr,
        gamepad,
        cmosStorage,
        onNotice,
        onLoadFailure,
        build = (cpuModel, options) => new cpuModel.Cpu(cpuModel, options),
    }) {
        this.model = model;
        this.audioHandler = audioHandler;
        this.speechOutput = speechOutput;
        this.onLoadFailure = onLoadFailure;
        this.econet = settings.hasEconet ? new Econet(stationId, model.cyclesPerSecond) : null;

        this.cmos = cmosFor(
            model,
            localStoragePersistence(
                cmosStorage,
                (error) =>
                    onNotice({
                        message: `Settings changed with *CONFIGURE will not be kept (${errorText(error)}). Check that this site is allowed to store data, and that its storage is not full.`,
                        title: "Settings",
                        quietKey: "quietCmosSave",
                    }),
                model.hasEeprom ? EepromStorageFormat : undefined,
            ),
            this.econet,
        );

        this.spec = buildEmulationConfig({
            settings,
            parsedQuery,
            keyLayout,
            cpuMultiplier,
            extraRoms,
            bankRoms,
            userPort,
            printer,
            vdfsStore,
            midiOutput,
        });

        this.processor = build(model, {
            dbgr,
            video,
            soundChip: audioHandler.soundChip,
            ddNoise: audioHandler.ddNoise,
            relayNoise: audioHandler.relayNoise,
            music5000: this.spec.hasMusic5000 ? audioHandler.music5000 : null,
            cmos: this.cmos,
            econet: this.econet,
            config: this.spec,
        });

        printer.attach(this.processor);
        // The same pad presses the Atom's keys too.
        if (model.isAtom) this.processor.atommc.attachGamepad(gamepad);
        this.processor.teletextAdaptor?.addEventListener(NoticeEvent.type, onNotice);
        this.processor.acia.addEventListener(NoticeEvent.type, onNotice);
    }

    /**
     * Attach an RS-423 composite handler to the ACIA that combines the touchscreen
     * (which sends position data to the BBC) with the speech output (which speaks
     * text the BBC sends out).
     */
    setupRs423Handler() {
        const { processor, speechOutput } = this;
        processor.acia.setRs423Handler({
            onTransmit(val) {
                processor.touchScreen.onTransmit(val);
                if (!processor.replaying) speechOutput.onTransmit(val);
            },
            tryReceive(rts) {
                return processor.touchScreen.tryReceive(rts);
            },
        });
    }

    /**
     * Initialises the machine and starts every image the URL asked for, each
     * reporting its own failure without stopping the boot (#808).
     */
    async start({
        media,
        autoBoot,
        discImage,
        discImageInUrl = true,
        secondDiscImage,
        tape,
        mmcImage,
        loadBasic,
        embedBasic,
        basicNeedsRun,
    }) {
        const { processor, onLoadFailure } = this;
        await Promise.all([this.audioHandler.initialise(), processor.initialise()]);

        // Wire up the composite RS-423 handler now that the touchscreen exists.
        this.setupRs423Handler();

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
        const { slots } = media;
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
}
